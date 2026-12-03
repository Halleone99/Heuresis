import { SavedFilesDialog } from "./SavedFilesDialog";
import "./catalogue.css";
import "./article.css";

export default function ArchiveSection({ userId }: { userId: string }) {
  return <div className="ct-root"><SavedFilesDialog userId={userId} onClose={() => {}} embedded /></div>;
}
