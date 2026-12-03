import { useEffect, useState } from "react";

export const CAPTURE_OPTIONS = [
  { key: "flashcard", label: "Flashcards", description: "Show a front and back editor for vocabulary or questions." },
  { key: "mistake", label: "Mistakes", description: "Show separate mistake and correction fields." },
  { key: "handwriting", label: "Handwriting", description: "Enable the pen and drawing pad." },
  { key: "keepOpen", label: "Keep open after saving", description: "Capture several ideas in succession in the main app." },
] as const;
export type CaptureOption = typeof CAPTURE_OPTIONS[number]["key"];
export type CaptureOptions = Record<CaptureOption, boolean>;
const DEFAULT_OPTIONS: CaptureOptions = { flashcard: false, mistake: false, handwriting: false, keepOpen: false };
const storageKey = (userId: string) => `heuresis.quick.capture.options.v1:${userId}`;
const EVENT = "heuresis:quick-capture-options";

export function readCaptureOptions(userId: string): CaptureOptions {
  const options = { ...DEFAULT_OPTIONS };
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(userId)) ?? "null") as Partial<CaptureOptions> | null;
    for (const { key } of CAPTURE_OPTIONS) options[key] = saved?.[key] === true;
  } catch { /* Optional, device-local preferences. */ }
  return options;
}
export function writeCaptureOptions(userId: string, options: CaptureOptions) {
  try { localStorage.setItem(storageKey(userId), JSON.stringify(options)); } catch { /* optional */ }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { userId, options } }));
}
export function useCaptureOptions(userId: string) {
  const [options, setOptions] = useState(() => readCaptureOptions(userId));
  useEffect(() => {
    const refresh = () => setOptions(readCaptureOptions(userId));
    const onStorage = (event: StorageEvent) => { if (!event.key || event.key === storageKey(userId)) refresh(); };
    const onLocal = (event: Event) => {
      const detail = (event as CustomEvent<{ userId: string; options: CaptureOptions }>).detail;
      if (detail?.userId === userId) setOptions(detail.options);
    };
    refresh();
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", refresh);
    window.addEventListener(EVENT, onLocal);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", refresh);
      window.removeEventListener(EVENT, onLocal);
    };
  }, [userId]);
  return options;
}
