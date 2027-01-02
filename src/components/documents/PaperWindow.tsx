/** One document in front of the page: the paper itself and the little there is to say about it, or the paper alone to read. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { endingOf, isImage, isPdf, type DocumentFolder } from "../../lib/catalogue/documentKinds";
import { fetchSavedFile, type SavedFile } from "../../lib/catalogue/files";
import { drawPage, openPdf } from "../../lib/catalogue/paper";
import { safeFileName, saveDownloadedFile } from "../../lib/catalogue/save";
import { catalogueError } from "../../lib/catalogue/store";
import { formatDay, Portal } from "../workspace/ui";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { FolderChoice } from "./FolderParts";
import { titleOf, type Documents } from "./useDocuments";

const sizeOf = (bytes: number) => bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

export function PaperWindow({ file, picture, folders, documents, onClose, onMove, onDelete, onPrevious, onNext }: {
  file: SavedFile; picture?: string; folders: DocumentFolder[]; documents: Documents; onClose: () => void;
  onMove: (folder: string) => void; onDelete: () => void; onPrevious?: () => void; onNext?: () => void;
}) {
  const workspace = useWorkspace(), title = titleOf(file);
  const [blob, setBlob] = useState<Blob | null>(null), [problem, setProblem] = useState(false), [reading, setReading] = useState(false);
  const shell = useRef<HTMLDivElement>(null), pages = useRef<HTMLDivElement>(null), place = useRef<{ page: number; at: number } | null>(null);
  const readable = isPdf({ name: file.filename }) || isImage({ name: file.filename });
  useEffect(() => {
    let here = true;
    fetchSavedFile(file.path).then((got) => { if (here) setBlob(got); }, () => { if (here) setProblem(true); });
    return () => { here = false; };
  }, [file.path]);
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    shell.current?.focus({ preventScroll: true });
    return () => { if (before && document.contains(before)) before.focus({ preventScroll: true }); };
  }, []);

  /** Reading goes on at the place in view, and so does the window after it. */
  const read = (on: boolean) => {
    const box = pages.current, all = [...box?.querySelectorAll<HTMLElement>("[data-page]") ?? []], line = box?.getBoundingClientRect().top ?? 0;
    const page = Math.max(0, all.filter((item) => item.getBoundingClientRect().top <= line + 60).length - 1), rect = all[page]?.getBoundingClientRect();
    place.current = rect ? { page, at: Math.max(0, line - rect.top) / rect.height } : null;
    setReading(on);
  };
  useLayoutEffect(() => {
    const box = pages.current, at = place.current, item = at && box?.querySelectorAll<HTMLElement>("[data-page]")[at.page];
    if (!box || !at || !item) return;
    if (at.page || at.at > 0.02) box.scrollTop += item.getBoundingClientRect().top - box.getBoundingClientRect().top + at.at * item.getBoundingClientRect().height;
    place.current = null;
    box.focus({ preventScroll: true });
  }, [reading]);

  // Heard on the window: what had the focus can be gone (a button that is disabled or hidden now).
  const keys = useRef((_: KeyboardEvent) => undefined as void);
  keys.current = (event) => {
    if (event.defaultPrevented || document.querySelector('[role="alertdialog"]')) return;
    const typing = event.target instanceof HTMLTextAreaElement;
    if (event.key === "Escape" && !typing) { event.preventDefault(); if (reading) read(false); else onClose(); }
    else if (event.key === "ArrowRight" && !typing && onNext) { event.preventDefault(); onNext(); }
    else if (event.key === "ArrowLeft" && !typing && onPrevious) { event.preventDefault(); onPrevious(); }
    else if (event.key === "Tab") {
      const stops = [...shell.current!.querySelectorAll<HTMLElement>("button:not(:disabled), textarea, [tabindex='0']")].filter((item) => item.offsetParent !== null);
      const at = stops.indexOf(document.activeElement as HTMLElement), to = at < 0 ? (event.shiftKey ? stops.length - 1 : 0) : event.shiftKey ? (at ? -1 : stops.length - 1) : at === stops.length - 1 ? 0 : -1;
      if (to >= 0) { event.preventDefault(); stops[to]?.focus(); }
    }
  };
  useEffect(() => {
    const heard = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener("keydown", heard);
    return () => window.removeEventListener("keydown", heard);
  }, []);
  async function download() {
    if (!blob) return;
    const ending = endingOf(file.filename).toLowerCase();
    try {
      const name = !file.title ? file.filename : ending === "file" ? title : safeFileName(title, ending);
      workspace.toast(`Download sent to ${(await saveDownloadedFile(blob, name)).where}.`);
    } catch (cause) { workspace.toast(catalogueError(cause), { tone: "error" }); }
  }

  return <Portal><div className="dcs-veil" data-reading={reading || undefined} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={shell} className="dcs-window" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
      <div ref={pages} className="dcs-pages" tabIndex={0} aria-label="Document">
        {problem ? <p className="dcs-cannot" role="alert">This document could not be opened. Check your connection and try again.</p>
          : isPdf({ name: file.filename }) ? <PdfPages blob={blob} picture={picture} />
          : isImage({ name: file.filename }) ? <Picture blob={blob} title={title} picture={picture} />
          : <p className="dcs-cannot">This kind of file cannot be shown here. Download it to open it.</p>}
      </div>
      <div className="dcs-info">
        <div className="dcs-tools">
          <button type="button" aria-label="Previous document" disabled={!onPrevious} onClick={onPrevious}><ChevronLeft size={20} /></button>
          <button type="button" aria-label="Next document" disabled={!onNext} onClick={onNext}><ChevronRight size={20} /></button>
          <button type="button" aria-label={reading ? "Close the reader" : "Close"} onClick={() => reading ? read(false) : onClose()}><X size={20} /></button>
        </div>
        <Title title={title} onSave={(next) => void documents.change(file, { title: next })} />
        <FolderChoice folders={folders} value={file.folder ?? ""} onPick={(name) => onMove(name === file.folder ? "" : name)} />
        <p className="dcs-facts">{endingOf(file.filename)}{blob ? `, ${sizeOf(blob.size)}` : ""}, added {formatDay(file.created_at)}<br />
          {file.backed_up_at ? <><DriveMark />In Google Drive</> : documents.copying.includes(file.path) ? "Copying to Google Drive…" : documents.trouble === "soon" ? "On its way to Google Drive" : "Not in Google Drive yet"}</p>
        <div className="dcs-acts">
          {readable && !problem ? <button type="button" className="ws-button is-primary" disabled={!blob} onClick={() => read(true)}>Read</button> : null}
          <button type="button" className="ws-button is-quiet" disabled={!blob} onClick={() => void download()}>Download</button>
          <button type="button" className="ws-button is-quiet" onClick={onDelete}>Delete</button>
        </div>
      </div>
    </div>
  </div></Portal>;
}

/** The title, which can be written over. */
function Title({ title, onSave }: { title: string; onSave: (title: string) => void }) {
  const box = useRef<HTMLTextAreaElement>(null), [text, setText] = useState(title), back = useRef(false);
  useEffect(() => setText(title), [title]);
  useLayoutEffect(() => { const node = box.current; if (node) { node.style.height = "0"; node.style.height = `${node.scrollHeight + 2}px`; } }, [text]);
  return <textarea ref={box} className="dcs-title" aria-label="Title" rows={1} maxLength={240} spellCheck={false} value={text} onChange={(event) => setText(event.target.value)}
    onBlur={() => { const next = text.replace(/\s+/g, " ").trim(); if (!back.current && next && next !== title) onSave(next); else setText(title); back.current = false; }}
    onKeyDown={(event) => {
      if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); back.current = true; event.currentTarget.blur(); }
    }} />;
}

/** The small picture stands in until the real page is drawn. */
const Waiting = ({ picture }: { picture?: string }) => <div className="dcs-page" data-page="1">{picture ? <img src={picture} alt="" /> : null}</div>;

function PdfPages({ blob, picture }: { blob: Blob | null; picture?: string }) {
  const [pdf, setPdf] = useState<{ doc: PDFDocumentProxy; shape: number } | null>(null), [locked, setLocked] = useState(false);
  useEffect(() => {
    if (!blob) return;
    let here = true, release: (() => void) | undefined;
    void (async () => {
      try {
        const task = await openPdf(blob);
        release = () => void task.destroy();
        if (!here) return release();
        const doc = await task.promise, size = (await doc.getPage(1)).getViewport({ scale: 1 });
        if (here) setPdf({ doc, shape: size.width / size.height });
      } catch { if (here) setLocked(true); }
    })();
    return () => { here = false; release?.(); };
  }, [blob]);
  if (locked) return <p className="dcs-cannot" role="alert">This PDF is locked or damaged. Download it to open it.</p>;
  if (!pdf) return <Waiting picture={picture} />;
  return <>{Array.from({ length: pdf.doc.numPages }, (_, index) => <PdfPage key={index} doc={pdf.doc} number={index + 1} shape={pdf.shape} picture={index ? undefined : picture} />)}</>;
}
/** Wide enough for the reader, so that a page is drawn once. */
const DRAWN = 820;
function PdfPage({ doc, number, shape, picture }: { doc: PDFDocumentProxy; number: number; shape: number; picture?: string }) {
  const box = useRef<HTMLDivElement>(null), [own, setOwn] = useState(shape), [drawn, setDrawn] = useState(false);
  useEffect(() => { // drawn as it comes close
    const node = box.current!;
    let here = true;
    const watch = new IntersectionObserver((seen) => {
      if (!seen.some((entry) => entry.isIntersecting)) return;
      watch.disconnect();
      drawPage(doc, number, Math.round(DRAWN * Math.min(2, Math.max(1, window.devicePixelRatio || 1))), () => !here).then((canvas) => {
        if (!here || !canvas) return;
        setOwn(canvas.width / canvas.height); setDrawn(true);
        node.querySelector("canvas")?.remove();
        node.append(canvas);
      }, () => undefined);
    }, { rootMargin: "800px" });
    watch.observe(node);
    return () => { here = false; watch.disconnect(); };
  }, [doc, number]);
  return <div ref={box} className="dcs-page" style={{ aspectRatio: own }} data-page={number} role="img" aria-label={`Page ${number} of ${doc.numPages}`}>{picture && !drawn ? <img src={picture} alt="" /> : null}</div>;
}
function Picture({ blob, title, picture }: { blob: Blob | null; title: string; picture?: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => { if (!blob) return; const url = URL.createObjectURL(blob); setSrc(url); return () => URL.revokeObjectURL(url); }, [blob]);
  return src ? <img className="dcs-photo" data-page="1" src={src} alt={title} /> : <Waiting picture={picture} />;
}

/** Google Drive in its colours: the copy has been confirmed. */
const DriveMark = () => <svg className="dcs-drive-mark" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path fill="#34A853" d="M8 3H15L5 22L1 15Z" /><path fill="#FBBC04" d="M8 3H15L23 16H16Z" /><path fill="#4285F4" d="M1 16H23L19 22H5Z" /></svg>;
