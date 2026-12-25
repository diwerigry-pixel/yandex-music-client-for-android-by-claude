import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.drawable.Icon
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import java.net.URL
import kotlin.concurrent.thread

data class NowPlaying(
  val title: String,
  val artist: String,
  val cover: String,
  val playing: Boolean,
  val position: Long,
  val duration: Long,
  val speed: Float
)

object MediaHub {
  var webView: WebView? = null
  var service: MediaService? = null
  var now: NowPlaying? = null
  val main = Handler(Looper.getMainLooper())

  fun send(action: String) {
    main.post { webView?.evaluateJavascript("window.__mediaAction && window.__mediaAction('$action')", null) }
  }
}

class MediaBridge(private val context: Context) {
  @JavascriptInterface
  fun update(title: String, artist: String, cover: String, playing: Boolean, position: Double, duration: Double, speed: Double) {
    MediaHub.main.post {
      MediaHub.now = NowPlaying(title, artist, cover, playing, position.toLong(), duration.toLong(), speed.toFloat())
      val running = MediaHub.service
      if (running != null) {
        running.render()
      } else if (playing) {
        try {
          val intent = Intent(context, MediaService::class.java)
          if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
        } catch (e: Exception) {
          android.util.Log.w("MediaBridge", "service start failed", e)
        }
      }
    }
  }
}

class MediaService : Service() {
  private lateinit var session: MediaSession
  private var wakeLock: PowerManager.WakeLock? = null
  private var coverUrl = ""
  private var cover: Bitmap? = null
  private var shown = ""
  // таймеры страницы в фоне замедляются, поэтому раз в секунду её будит служба
  private var activeUntil = 0L
  private val tick = object : Runnable {
    override fun run() {
      if (MediaHub.now?.playing == true) activeUntil = System.currentTimeMillis() + 90_000L
      if (System.currentTimeMillis() < activeUntil) MediaHub.send("tick")
      MediaHub.main.postDelayed(this, 1000L)
    }
  }
  // между треками плеер на секунды «не играет»: процессору нельзя засыпать
  private val releaseLock = Runnable { wakeLock?.let { if (it.isHeld) it.release() } }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    if (Build.VERSION.SDK_INT >= 26) {
      val channel = NotificationChannel(CHANNEL, "Воспроизведение", NotificationManager.IMPORTANCE_LOW)
      getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }
    session = MediaSession(this, "mashiro")
    session.setCallback(object : MediaSession.Callback() {
      override fun onPlay() = MediaHub.send("play")
      override fun onPause() = MediaHub.send("pause")
      override fun onSkipToNext() = MediaHub.send("next")
      override fun onSkipToPrevious() = MediaHub.send("prev")
      override fun onSeekTo(pos: Long) = MediaHub.send("seek:$pos")
    })
    session.isActive = true
    wakeLock = getSystemService(PowerManager::class.java)
      .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "mashiro:playback")
      .apply { setReferenceCounted(false) }
    MediaHub.service = this
    MediaHub.main.post(tick)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      "prev", "play", "pause", "next" -> MediaHub.send(intent.action!!)
    }
    shown = ""
    render()
    return START_NOT_STICKY
  }

  fun render() {
    val now = MediaHub.now ?: return
    if (now.cover != coverUrl) loadCover(now.cover)

    val metadata = MediaMetadata.Builder()
      .putString(MediaMetadata.METADATA_KEY_TITLE, now.title)
      .putString(MediaMetadata.METADATA_KEY_ARTIST, now.artist)
      .putLong(MediaMetadata.METADATA_KEY_DURATION, now.duration)
    cover?.let { metadata.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, it) }
    session.setMetadata(metadata.build())

    val state = if (now.playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED
    session.setPlaybackState(
      PlaybackState.Builder()
        .setActions(
          PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or
            PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_SKIP_TO_PREVIOUS or PlaybackState.ACTION_SEEK_TO
        )
        .setState(state, now.position, if (now.playing) now.speed else 0f)
        .build()
    )

    MediaHub.main.removeCallbacks(releaseLock)
    if (now.playing) wakeLock?.acquire(60 * 60 * 1000L) else MediaHub.main.postDelayed(releaseLock, 90_000L)

    // позиция приходит часто, а уведомление пересобираем только при изменениях
    val key = "${now.title}|${now.artist}|${now.playing}|${cover?.hashCode()}"
    if (key == shown) return
    shown = key

    val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL) else Notification.Builder(this)
    packageManager.getLaunchIntentForPackage(packageName)?.let {
      builder.setContentIntent(PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE))
    }
    builder
      .setSmallIcon(android.R.drawable.ic_media_play)
      .setContentTitle(now.title)
      .setContentText(now.artist)
      .setLargeIcon(cover)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setOnlyAlertOnce(true)
      .setOngoing(now.playing)
      .addAction(button(android.R.drawable.ic_media_previous, "Назад", "prev", 1))
      .addAction(
        if (now.playing) button(android.R.drawable.ic_media_pause, "Пауза", "pause", 2)
        else button(android.R.drawable.ic_media_play, "Играть", "play", 3)
      )
      .addAction(button(android.R.drawable.ic_media_next, "Дальше", "next", 4))
      .setStyle(Notification.MediaStyle().setMediaSession(session.sessionToken).setShowActionsInCompactView(0, 1, 2))

    if (Build.VERSION.SDK_INT >= 29) {
      startForeground(1, builder.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
    } else {
      startForeground(1, builder.build())
    }
  }

  private fun button(icon: Int, label: String, action: String, code: Int): Notification.Action {
    val intent = Intent(this, MediaService::class.java).setAction(action)
    val pending = PendingIntent.getService(this, code, intent, PendingIntent.FLAG_IMMUTABLE)
    return Notification.Action.Builder(Icon.createWithResource(this, icon), label, pending).build()
  }

  private fun loadCover(url: String) {
    coverUrl = url
    cover = null
    if (!url.startsWith("http")) return
    thread {
      val bitmap = try {
        URL(url).openStream().use { BitmapFactory.decodeStream(it) }
      } catch (e: Exception) {
        null
      }
      MediaHub.main.post {
        if (coverUrl == url && bitmap != null && MediaHub.service === this) {
          cover = bitmap
          render()
        }
      }
    }
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    stopSelf()
  }

  override fun onDestroy() {
    MediaHub.main.removeCallbacks(tick)
    MediaHub.main.removeCallbacks(releaseLock)
    wakeLock?.let { if (it.isHeld) it.release() }
    session.release()
    MediaHub.service = null
    super.onDestroy()
  }

  companion object {
    private const val CHANNEL = "playback"
  }
}
