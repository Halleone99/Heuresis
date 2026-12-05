import type { ReactNode } from "react";
import type { SidebarStyle } from "../lib/theme";

/**
 * Heuresis section symbols, drawn for the 2026-12 sidebar redesign.
 * One 24-unit grid, 18-unit live area, stroke set by CSS (`--hw-icon-stroke`).
 *
 * Library family (Scholarly Library, Private Athenaeum): classical objects in a single thin line.
 * Instrument family (Intellectual Instrument): the same metaphors reduced to compass-and-ruler geometry.
 */
export type SectionIconId =
  | "overview" | "study" | "polysemy" | "mistakes" | "reading" | "notebook"
  | "reference" | "archive" | "queue" | "quill";

export type IconFamily = "library" | "instrument";

const LIBRARY: Record<SectionIconId, ReactNode> = {
  // Compass rose in a ring: orientation.
  overview: <><circle cx="12" cy="12" r="8.5" /><path d="M12 6.2 13.9 12 12 17.8 10.1 12Z" /><path d="M3.5 12h2M18.5 12h2" /></>,
  // Oil lamp: study by lamplight.
  study: <><path d="M3.6 15.3c0-1.55 2.9-2.45 6.9-2.45h4.1l5.15-1.55-2.45 3.6c-.95 1.75-3.6 2.95-7.1 2.95-3.65 0-6.6-.95-6.6-2.55Z" /><path d="M8.2 17.75v1.75h5.2v-1.75" /><path d="M19.9 9.4c-1.15-.85-1.05-2.45.05-3.65.45 1.2 1.6 1.65 1.3 2.85-.15.6-.7.95-1.35.8Z" /><path d="M9.2 12.9c0-1.05.65-1.75 1.6-1.75s1.6.7 1.6 1.75" /></>,
  // One root, three diverging senses.
  polysemy: <><circle cx="5.6" cy="12" r="2.1" /><path d="M7.7 12h8.2M7.6 11.3c3.3-.2 3.9-4.8 8.3-4.8M7.6 12.7c3.3.2 3.9 4.8 8.3 4.8" /><circle cx="18" cy="6.5" r="1.6" /><circle cx="18" cy="12" r="1.6" /><circle cx="18" cy="17.5" r="1.6" /></>,
  // Proof-reader's correction: an insertion caret and the amended reading above it.
  mistakes: <><path d="M3.5 14.5h6.3M14.2 14.5h6.3" /><path d="M9.9 18.6 12 15.2l2.1 3.4" /><path d="M8 9.6c1-1.3 2-1.3 3 0s2 1.3 3 0 2-1.3 3 0" /></>,
  // An open volume with its ribbon.
  reading: <><path d="M12 7.3C10 5.9 7 5.4 3.5 5.9v12.2c3.5-.5 6.5 0 8.5 1.4 2-1.4 5-1.9 8.5-1.4V5.9C17 5.4 14 5.9 12 7.3Z" /><path d="M12 7.3v12.2" /><path d="M15.4 5.85v4.65l1.05-.95 1.05.95V5.6" /></>,
  // A nib over a written line.
  notebook: <><g transform="rotate(38 13.5 10)"><path d="M10.9 3.2h5.2l1.6 5.6-4.2 7.4-4.2-7.4Z" /><path d="M13.5 16.2v-5.4" /><circle cx="13.5" cy="9.3" r=".9" /></g><path d="M3.5 19.6c1.5-1.1 2.8-1.3 4-.35 1.2.95 2.4.95 3.7.1" /></>,
  // The card-catalogue drawer.
  reference: <><path d="M3.5 11h17v8.5h-17Z" /><path d="M9.4 13.6h5.2v2.1H9.4Z" /><path d="M6 11V7.6h12V11" /><path d="M8.2 7.6V5h7.6v2.6" /></>,
  // Sheets closed by a seal.
  archive: <><path d="M8.5 6.5V3.5h7.2l3.8 3.8V17h-3" /><path d="M4.5 6.5h7.7l3.8 3.8v10.2H4.5Z" /><path d="M12.2 6.5v3.8H16" /><circle cx="9.2" cy="15.9" r="2.1" /><path d="M8.3 17.8 7.7 20.5M10.1 17.8l.6 2.7" /></>,
  // A vessel receiving a falling leaf.
  queue: <><path d="M3.5 13.2h17c0 4-3.8 6.5-8.5 6.5s-8.5-2.5-8.5-6.5Z" /><path d="M16.8 3.4c-3.6.9-5.7 3.6-5.9 7.3 3.1-.5 5.5-3.2 5.9-7.3Z" /><path d="M10.9 10.7 9.9 12.1" /></>,
  // Quick Capture: the quill.
  quill: <><path d="M19.5 4.2c-6.2.6-10.6 4.7-11.6 11.4 5.9-.7 10.3-5 11.6-11.4Z" /><path d="M7.9 15.6 5 19.8" /><path d="M10.2 13.3h4.3M12.2 10.2h4" /></>,
};

const INSTRUMENT: Record<SectionIconId, ReactNode> = {
  overview: <><path d="M4 4h16v16H4Z" /><path d="M12 4 20 12 12 20 4 12Z" /><circle cx="12" cy="12" r="1.1" /></>,
  study: <><path d="M4.5 13.5h15a7.5 7.5 0 0 1-15 0Z" /><path d="M12 3.8l2.1 3.6-2.1 3.6-2.1-3.6Z" /></>,
  polysemy: <><circle cx="9.2" cy="12" r="5.6" /><circle cx="14.8" cy="12" r="5.6" /><circle cx="12" cy="12" r=".9" /></>,
  mistakes: <><path d="M3.5 12h17" /><path d="M5 15.5 10.5 8.5" /><path d="M13.5 18.5 16 14.5l2.5 4" /></>,
  reading: <><path d="M12 6.5 3.8 4.8v13l8.2 1.7 8.2-1.7v-13Z" /><path d="M12 6.5v13" /></>,
  notebook: <><path d="M8 3.8h8l2.2 7.2L12 20.2 5.8 11Z" /><path d="M12 20.2V12.6" /><circle cx="12" cy="11" r="1.1" /></>,
  reference: <><path d="M3.5 20h17" /><path d="M5 20V7h3.6v13M10.2 20V4h3.6v16" /><path d="M15.2 20l1.4-12.4 3.5.4-1.4 12" /></>,
  archive: <><path d="M8.5 3.8h11v12.5" /><path d="M4.5 7.8h11v12.4h-11Z" /><circle cx="10" cy="14" r="2.2" /></>,
  queue: <><path d="M4 10.5v9h16v-9" /><path d="M12 3.6v3.2M8.6 6.2v2.6M15.4 6.2v2.6" /><path d="M8.5 14.5h7" /></>,
  quill: <><path d="M19.6 4.4 16.9 13 8.6 15.6 11 7.1Z" /><path d="M19.6 4.4 4.4 19.6" /></>,
};

export function iconFamily(style: SidebarStyle): IconFamily {
  return style === "instrument" ? "instrument" : "library";
}

export default function SectionIcon({ id, family, size = 18, className = "" }: {
  id: SectionIconId; family: IconFamily; size?: number; className?: string;
}) {
  return (
    <svg className={`hw-section-icon ${className}`.trim()} data-family={family} width={size} height={size}
      viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true" focusable="false">
      {(family === "instrument" ? INSTRUMENT : LIBRARY)[id]}
    </svg>
  );
}
