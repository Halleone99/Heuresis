import type { Collection } from "../../lib/heuresis";
import { DocumentsPage } from "../documents/DocumentsPage";
import "./catalogue.css";

/** The Documents section: see components/documents. */
export default function ArchiveSection({ userId, collections, ready }: { userId: string; collections: Collection[]; ready: boolean }) {
  return <div className="ct-root"><DocumentsPage userId={userId} collections={collections} ready={ready} /></div>;
}
