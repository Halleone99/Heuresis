import { useEffect, useState } from "react";
import HeuresisMark from "../HeuresisMark";
import { holdOpening, openingShowing } from "../../lib/opening";

/**
 * "Heuresis is still opening." While the opening from index.html is on screen, this keeps it there
 * (src/lib/opening.ts) and draws nothing itself. Otherwise, and in the secondary windows (`compact`),
 * it shows the mark, still.
 */
export function BootScreen({ compact = false }: { compact?: boolean }) {
  const [underOpening] = useState(() => !compact && openingShowing());
  useEffect(() => (underOpening ? holdOpening() : undefined), [underOpening]);
  if (underOpening) return null;
  return <div className={`heuresis-boot${compact ? " heuresis-boot--compact" : ""}`} role="status" aria-label="Heuresis is opening">
    <HeuresisMark />
  </div>;
}

export default function LoadingState({ variant = "list" }: { variant?: "list" | "page" }) {
  const [visible, setVisible] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const reveal = window.setTimeout(() => setVisible(true), 250);
    const label = window.setTimeout(() => setSlow(true), 4000);
    return () => { window.clearTimeout(reveal); window.clearTimeout(label); };
  }, []);
  return <div className={`heuresis-loading heuresis-loading--${variant}`} role="status" aria-label="Loading">
    {visible ? <div className="heuresis-loading-shapes" aria-hidden="true">
      {Array.from({ length: variant === "page" ? 4 : 5 }, (_, n) => <div key={n} />)}
    </div> : null}{slow ? <span>Still loading…</span> : null}
  </div>;
}
