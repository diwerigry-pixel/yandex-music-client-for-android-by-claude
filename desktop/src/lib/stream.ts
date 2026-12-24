import { convertFileSrc, invoke } from "@tauri-apps/api/core";

const SCHEME = "ymstream";

let localBase = "";

/** На телефоне звук идёт через локальный HTTP-сервер. */
export async function initLocalStream(): Promise<void> {
  try {
    localBase = await invoke<string>("stream_base");
  } catch (error) {
    console.warn("local stream", error);
  }
}

export function proxyStream(url: string): string {
  if (!url.startsWith("http://") && !url.startsWith("https://")) return url;
  if (localBase) return localBase + encodeURIComponent(url);
  try {
    return convertFileSrc(url, SCHEME);
  } catch {
    return url;
  }
}
