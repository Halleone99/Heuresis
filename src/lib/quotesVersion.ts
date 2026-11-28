import { useSyncExternalStore } from "react";

export type QuotesVersion = "classic" | "2.0";
const KEY = "heuresis.quotes.version.v1";
const EVENT = "heuresis:quotes.version-changed";
let fallback: QuotesVersion = "classic";

function readQuotesVersion(): QuotesVersion {
  try { return localStorage.getItem(KEY) === "2.0" ? "2.0" : "classic"; }
  catch { return fallback; }
}

export function writeQuotesVersion(version: QuotesVersion) {
  fallback = version;
  try { localStorage.setItem(KEY, version); } catch { /* Optional device preference. */ }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => { if (event.key === KEY || event.key === null) onChange(); };
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function useQuotesVersion() {
  return useSyncExternalStore<QuotesVersion>(subscribe, readQuotesVersion, () => "classic");
}
