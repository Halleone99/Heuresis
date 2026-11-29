import { useState } from "react";
import { ArrowUpRight, PanelsTopLeft, Pencil, Pin, PinOff, Search } from "lucide-react";
import { entryTitle, friendlyError, type KnowledgeEntry } from "../../lib/knowledgeWorkspace";
import { findNotebookLink } from "../../lib/noteReference";
import { NoteWindowBlockedError, openNoteWindow } from "../../lib/noteWindow";
import { prefersSingleWindowNavigation } from "../../lib/platform";
import { quickQueueKind } from "../../lib/quickQueue";
import { NoteLessonView } from "./NoteLessonView";
import { ReferenceNoteList } from "./ReferenceNoteList";
import { useWorkspace } from "./WorkspaceContext";

export function NotebookBoard({ notes, query, topicTitle, showNoteList, selectedId, onSelect, onOpen, onEdit }: {
  notes: KnowledgeEntry[];
  query: string;
  topicTitle: string;
  showNoteList: boolean;
  selectedId?: string;
  onSelect: (id: string) => void;
  onOpen: (entry: KnowledgeEntry) => void;
  onEdit: (entry: KnowledgeEntry) => void;
}) {
  const selected = notes.find((entry) => entry.id === selectedId) ?? notes[0];
  if (!selected) return <p className="nb-v2-empty">No notes match. Try a different search or filter.</p>;

  return <div className={`nb-v2-board${showNoteList ? "" : " is-single-note"}`} aria-label="Notes board">
    {showNoteList ? <aside className="nb-v2-board-nav" aria-label="Choose a note">
      <ReferenceNoteList notes={notes} activeId={selected.id} resetKey={query}
        onChoose={(entry) => onSelect(entry.id)}/>
    </aside> : null}
    <BoardNote key={selected.id} selected={selected} query={query} topicTitle={topicTitle}
      onSelect={onSelect} onOpen={onOpen} onEdit={onEdit}/>
  </div>;
}

function BoardNote({ selected, query, topicTitle, onSelect, onOpen, onEdit }: {
  selected: KnowledgeEntry;
  query: string;
  topicTitle: string;
  onSelect: (id: string) => void;
  onOpen: (entry: KnowledgeEntry) => void;
  onEdit: (entry: KnowledgeEntry) => void;
}) {
  const workspace = useWorkspace();
  const [pinning, setPinning] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const title = entryTitle(selected);
  async function togglePin(entry: KnowledgeEntry) {
    setPinning(true);
    try { await workspace.patchEntry(entry.id, { pinned: !entry.pinned }); }
    catch (error) { workspace.toast(friendlyError(error), { tone: "error" }); }
    finally { setPinning(false); }
  }

  return <section className="nb-v2-board-preview" aria-label="Note preview">
      <header className="nb-v2-board-head">
        <div>
          <h2>{title}</h2>
          {!quickQueueKind(selected) && selected.description.trim() ? <p>{selected.description}</p> : null}
        </div>
        <div className="nb-v2-actions">
          {selected.body.trim() ? <button type="button" className="ws-icon-button" aria-label="Find in this note"
            title="Find in this note" aria-pressed={searchOpen} onClick={() => setSearchOpen(!searchOpen)}><Search size={16}/></button> : null}
          {workspace.writable ? <button type="button" className="ws-icon-button" disabled={pinning}
            aria-label={selected.pinned ? "Unpin note" : "Pin note"} title={selected.pinned ? "Unpin note" : "Pin note"}
            onClick={() => { onSelect(selected.id); void togglePin(selected); }}>
            {selected.pinned ? <PinOff size={16}/> : <Pin size={16}/>}
          </button> : null}
          {!prefersSingleWindowNavigation() ? <button type="button" className="ws-icon-button"
            aria-label="Pop out note" title="Pop out note into the lesson companion"
            onClick={() => void openNoteWindow({ noteId: selected.id, companion: true }).catch((error) => {
              if (error instanceof NoteWindowBlockedError) workspace.toast("Pop-up blocked. You can use the preview here.");
              else workspace.toast(friendlyError(error), { tone: "error" });
            })}><PanelsTopLeft size={17}/></button> : null}
          <button type="button" className={workspace.writable ? "ws-icon-button" : "ws-button nb-v2-open"}
            aria-label="Open note" title="Open note" onClick={() => onOpen(selected)}>
            {workspace.writable ? null : "Open note"}<ArrowUpRight size={16}/>
          </button>
          {workspace.writable ? <button type="button" className="ws-button nb-v2-edit" onClick={() => onEdit(selected)}><Pencil size={14}/> Edit</button> : null}
        </div>
      </header>
      <NoteLessonView text={selected.body} suggestedQuery={query} searchOpen={searchOpen} previewTitle={title} topicTitle={topicTitle} resolve={(target) => {
        const match = findNotebookLink(target, selected.topic_id, workspace.snapshot.entries, workspace.topicById);
        return { exists: Boolean(match), open: match ? () => onOpen(match) : undefined };
      }}/>
  </section>;
}
