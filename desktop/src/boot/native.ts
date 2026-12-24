import { defineBoot } from "#q-app/wrappers";
import { isMobile } from "@/lib/platform";
import { initLocalStream } from "@/lib/stream";

function isEditable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.closest) return false;
  return Boolean(el.closest("input, textarea, [contenteditable='true']"));
}

export default defineBoot(async () => {
  document.documentElement.classList.toggle("mobile", isMobile);
  if (isMobile) await initLocalStream();

  document.addEventListener(
    "contextmenu",
    (event) => {
      if (isEditable(event.target)) return;
      event.preventDefault();
    },
    { capture: true },
  );

  document.addEventListener("dragstart", (event) => {
    const el = event.target as HTMLElement | null;
    if (el && el.tagName === "IMG") event.preventDefault();
  });
});
