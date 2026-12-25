"""Добавляет системный медиаплеер в проект, созданный `tauri android init`."""
import pathlib
import re

here = pathlib.Path(__file__).resolve().parent
main = here.parent / "src-tauri/gen/android/app/src/main"

activity = next(main.rglob("MainActivity.kt"))
code = activity.read_text()
package = re.search(r"^package .+$", code, re.M).group(0)

(activity.parent / "MediaService.kt").write_text(
    package + "\n\n" + (here / "MediaService.kt").read_text()
)

code = code.replace(
    package,
    package + "\n\nimport android.content.Intent\nimport android.webkit.WebView",
    1,
)
methods = """
  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    MediaHub.webView = webView
    // команды из шторки приходят без касания экрана
    webView.settings.mediaPlaybackRequiresUserGesture = false
    if (android.os.Build.VERSION.SDK_INT >= 26) {
      webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
    }
    webView.addJavascriptInterface(MediaBridge(applicationContext), "AndroidMedia")
    if (android.os.Build.VERSION.SDK_INT >= 33) {
      requestPermissions(arrayOf("android.permission.POST_NOTIFICATIONS"), 1)
    }
  }

  override fun onDestroy() {
    stopService(Intent(this, MediaService::class.java))
    MediaHub.webView = null
    super.onDestroy()
  }
"""
header = re.search(r"class MainActivity\s*:\s*TauriActivity\(\)\s*(\{)?", code)
assert header, "MainActivity не найден"
if header.group(1):
    code = code[: header.end()] + methods + code[header.end() :]
else:
    code = code[: header.end()].rstrip() + " {" + methods + "}\n" + code[header.end() :]
activity.write_text(code)

manifest = main / "AndroidManifest.xml"
xml = manifest.read_text()
permissions = "".join(
    f'    <uses-permission android:name="android.permission.{name}" />\n'
    for name in [
        "FOREGROUND_SERVICE",
        "FOREGROUND_SERVICE_MEDIA_PLAYBACK",
        "POST_NOTIFICATIONS",
        "WAKE_LOCK",
    ]
)
xml = xml.replace("    <application", permissions + "\n    <application", 1)
xml = xml.replace(
    "</application>",
    '    <service android:name=".MediaService" android:exported="false" '
    'android:foregroundServiceType="mediaPlayback" />\n    </application>',
    1,
)
assert "FOREGROUND_SERVICE" in xml and ".MediaService" in xml
manifest.write_text(xml)
print("медиаплеер добавлен")
