import { HEURESIS_MARK_GLYPH } from "../lib/catalogue/mark";

/** The header uses the same custom epsilon artwork as the installed app icon. */
export default function HeuresisMark({ className = "" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 1024 1024" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="heuresis-brand-bordeaux" x1="0" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor="#792029" />
          <stop offset=".45" stopColor="#630d19" />
          <stop offset="1" stopColor="#3e0710" />
        </linearGradient>
        <linearGradient id="heuresis-brand-ivory" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff8e8" />
          <stop offset=".95" stopColor="#f5e7d5" />
        </linearGradient>
      </defs>
      <rect x="12" y="12" width="1000" height="1000" rx="205" fill="url(#heuresis-brand-bordeaux)" />
      <path d={HEURESIS_MARK_GLYPH} fill="url(#heuresis-brand-ivory)" />
    </svg>
  );
}
