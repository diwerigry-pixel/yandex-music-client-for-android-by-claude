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

  window.__mediaAction = (action) => {
    if (action === "play" && !player.isPlaying) void player.toggle();
    else if (action === "pause" && player.isPlaying) void player.toggle();
    else if (action === "next") void player.next(false);
    else if (action === "prev") void player.prev();
    else if (action.startsWith("seek:"))
      void player.seek(Number(action.slice(5)) / 1000);
  };

  const send = () => {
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
      player.playbackRate,
    );
  };

  let last = 0;
  watch(
    () => [player.current?.id, player.isPlaying, player.duration],
    send,
    { immediate: true },
  );
  // позицию система досчитывает сама; шлём её только после перемотки
  watch(
    () => player.progress,
    (value) => {
      if (Math.abs(value - last) > 3) send();
      last = value;
    },
  );
}
