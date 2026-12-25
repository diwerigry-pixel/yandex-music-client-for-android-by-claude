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

  // после переключения из шторки добиваемся, чтобы трек действительно заиграл
  let retry: number | undefined;
  const ensurePlaying = () => {
    window.clearInterval(retry);
    let tries = 0;
    retry = window.setInterval(() => {
      tries += 1;
      if (tries > 20) window.clearInterval(retry);
      if (player.loading) return;
      if (player.isPlaying) window.clearInterval(retry);
      else player.toggle();
    }, 700);
  };

  window.__mediaAction = (action) => {
    if (action === "pause") window.clearInterval(retry);
    if (action === "next" || action === "prev") ensurePlaying();
    if (action === "play" && !player.isPlaying) void player.toggle();
    else if (action === "pause" && player.isPlaying) void player.toggle();
    else if (action === "next") void player.next(false);
    else if (action === "prev") void player.prev();
    else if (action.startsWith("seek:"))
      void player.seek(Number(action.slice(5)) / 1000);
  };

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

  // раз в секунду сверяем время: если звук подвис, шторка тоже стоит
  let last = -1;
  window.setInterval(() => {
    if (!player.isPlaying) return;
    send(player.progress === last);
    last = player.progress;
  }, 1000);
  // перемотка на паузе
  watch(
    () => player.progress,
    () => {
      if (!player.isPlaying) send();
    },
  );
}
