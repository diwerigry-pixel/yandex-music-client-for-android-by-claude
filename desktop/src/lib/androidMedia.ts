import { watch } from "vue";
import { usePlayerStore } from "@/stores/player/index";

interface Bridge {
  update(
    title: string,
    artist: string,
    cover: string,
    playing: boolean,
    position: number,
    duration: number,
    speed: number,
  ): void;
}

declare global {
  interface Window {
    AndroidMedia?: Bridge;
    __mediaAction?: (action: string) => void;
  }
}

/** Связывает плеер с системным медиаплеером Android. */
export function bindAndroidMedia(): void {
  const player = usePlayerStore();

  // сколько секунд ещё добиваемся, чтобы новый трек заиграл
  let retries = 0;
  let stuck = 0;
  let last = -1;

  // вызывается раз в секунду из службы Android
  const tick = () => {
    if (player.loading) return;
    if (retries > 0) {
      retries -= 1;
      if (player.isPlaying) retries = 0;
      else player.toggle();
      return;
    }
    if (!player.isPlaying) return;
    const stalled = player.progress === last;
    last = player.progress;
    send(stalled);
    // звук дошёл до конца, а событие окончания не пришло
    const atEnd =
      player.duration > 0 && player.duration - player.progress < 1.5;
    stuck = stalled && atEnd ? stuck + 1 : 0;
    if (stuck >= 3) {
      stuck = 0;
      retries = 15;
      void player.next(true);
    }
  };

  window.__mediaAction = (action) => {
    if (action === "tick") return tick();
    if (action === "pause") retries = 0;
    if (action === "next" || action === "prev") retries = 15;
    if (action === "play" && !player.isPlaying) void player.toggle();
    else if (action === "pause" && player.isPlaying) void player.toggle();
    else if (action === "next") void player.next(false);
    else if (action === "prev") void player.prev();
    else if (action.startsWith("seek:"))
      void player.seek(Number(action.slice(5)) / 1000);
  };

  // трек доиграл сам: следующий должен заиграть без участия человека
  watch(
    () => player.current?.id,
    () => {
      const ended =
        player.duration > 0 && player.duration - player.progress < 3;
      if (ended) retries = 15;
    },
    { flush: "sync" },
  );

  const send = (stalled = false) => {
    const track = player.current;
    if (!track) return;
    window.AndroidMedia?.update(
      track.title,
      (track.artists ?? []).map((a) => a.name).join(", "),
      (track.cover_url_large || track.cover_url || "").replace(
        /\/\d+x\d+(?=$|\?)/,
        "/400x400",
      ),
      player.isPlaying,
      Math.round(player.progress * 1000),
      Math.round(player.duration * 1000),
      stalled ? 0 : player.playbackRate,
    );
  };

  watch(
    () => [player.current?.id, player.isPlaying, player.duration],
    () => send(),
    { immediate: true },
  );

  // перемотка на паузе
  watch(
    () => player.progress,
    () => {
      if (!player.isPlaying) send();
    },
  );
}
