/** The parts a folder is made of, on the page and in a document's window. */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Plus } from "lucide-react";
import { endingOf, type DocumentFolder } from "../../lib/catalogue/documentKinds";
import type { SavedFile } from "../../lib/catalogue/files";

/** The letter of a folder. The globe of Study is drawn in the same line as the letters, as an emoji has colours of its own. */
export function Letter({ folder }: { folder: DocumentFolder }) {
  return <i className="dcs-letter" aria-hidden="true">{/^(🌐|🌍|🌎|🌏)/u.test(folder.glyph)
    ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1"><circle cx="12" cy="12" r="9.5" /><path d="M2.5 12h19M12 2.5c3.2 2.6 4.6 5.8 4.6 9.5S15.2 18.9 12 21.5C8.8 18.9 7.4 15.7 7.4 12S8.8 5.1 12 2.5Z" /></svg>
    : folder.glyph}</i>;
}

/** A document as a sheet: its first page, or what kind of file it is. `onSeen` is called once it comes on screen without a picture. */
export function Sheet({ file, picture, onSeen, style }: { file: SavedFile; picture?: string; onSeen?: (file: SavedFile) => void; style?: CSSProperties }) {
  const box = useRef<HTMLSpanElement>(null), waiting = !picture;
  useEffect(() => {
    if (!waiting || !onSeen) return;
    const watch = new IntersectionObserver((seen) => { if (seen.some((entry) => entry.isIntersecting)) { watch.disconnect(); onSeen(file); } }, { rootMargin: "200px" });
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, [file.path, waiting, onSeen]);
  return <span ref={box} className="dcs-sheet" aria-hidden="true" style={style}>{picture ? <img src={picture} alt="" draggable={false} /> : <b>{endingOf(file.filename)}</b>}</span>;
}

/** One tap says what a document is: the folder it goes to. */
export function FolderChoice({ folders, value, onPick }: { folders: DocumentFolder[]; value?: string; onPick: (name: string) => void }) {
  return <div className="dcs-choice" role="group" aria-label="Folder">
    {folders.map((folder) => <button type="button" key={folder.name} data-folder={folder.name} data-colour={folder.colour} aria-pressed={value === undefined ? undefined : value === folder.name} onClick={() => onPick(folder.name)}>
      <Letter folder={folder} />{folder.name}</button>)}
  </div>;
}

/** The back of a folder, with its tab: rounded, or square in Ledger. */
export function Backing() {
  return <svg className="dcs-back" viewBox="0 0 236 190" preserveAspectRatio="none" aria-hidden="true">
    <g className="is-round"><path d="M0 22C0 9 6 4 18 4H74C90 4 90 20 107 20H218C230 20 236 26 236 38V172C236 184 230 190 218 190H18C6 190 0 184 0 172Z" /><path className="is-shade" d="M0 22C0 9 6 4 18 4H74C90 4 90 20 107 20H218C230 20 236 26 236 38V172C236 184 230 190 218 190H18C6 190 0 184 0 172Z" /></g>
    <g className="is-square"><path d="M0 4H80L94 20H236V190H0Z" /><path className="is-shade" d="M0 4H80L94 20H236V190H0Z" /></g>
  </svg>;
}

/** "New folder" becomes the place where its name is written. */
export function NewFolder({ onMake }: { onMake: (name: string) => void }) {
  const [name, setName] = useState<string | null>(null), done = useRef(false);
  const keep = () => { if (done.current) return; done.current = true; if (name?.trim()) onMake(name); setName(null); };
  if (name === null) return <button type="button" className="ws-button is-quiet dcs-new" onClick={() => { done.current = false; setName(""); }}><Plus size={15} aria-hidden="true" /><span>New folder</span></button>;
  return <form className="dcs-field" onSubmit={(event) => { event.preventDefault(); keep(); }}>
    <input autoFocus aria-label="Name of the new folder" placeholder="New folder" maxLength={120} autoComplete="off" spellCheck={false} value={name}
      onChange={(event) => setName(event.target.value)} onBlur={keep}
      onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); done.current = true; setName(null); } }} /></form>;
}

/** The name of a folder made by hand, which can be written over. */
export function FolderName({ name, onSave }: { name: string; onSave: (name: string) => void }) {
  const [text, setText] = useState(name), back = useRef(false);
  return <input className="dcs-name" aria-label="Name of the folder" maxLength={120} autoComplete="off" spellCheck={false} value={text} onChange={(event) => setText(event.target.value)}
    onBlur={() => { if (!back.current) onSave(text); back.current = false; setText(name); }}
    onKeyDown={(event) => {
      if (event.key === "Enter") event.currentTarget.blur();
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); back.current = true; event.currentTarget.blur(); }
    }} />;
}
