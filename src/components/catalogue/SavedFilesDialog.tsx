import { useEffect, useRef, useState } from "react";
import { Download, FileUp, Search, Trash2, FolderClosed, FileText, Files, Pencil, FolderPlus } from "lucide-react";
import { backupSavedFile, createDocumentFolder, listDocumentFolders, deleteSavedFile, editSavedFile, fetchSavedFile, listSavedFiles, uploadSavedFile, type SavedFile } from "../../lib/catalogue/files";
import { normaliseSearch } from "../../lib/catalogue/model";
import { saveDownloadedFile } from "../../lib/catalogue/save";
import { catalogueError } from "../../lib/catalogue/store";
import { useConfirm } from "../workspace/ui";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { Dialog, formatDate } from "./parts";

export function SavedFilesDialog({ userId, onClose, embedded = false }: { userId: string; onClose: () => void; embedded?: boolean }) {
  const workspace = useWorkspace();
  const [confirmElement, confirm] = useConfirm();
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<SavedFile[] | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState("");
  const [query, setQuery] = useState("");
  const [folder, setFolder] = useState("");
  const [folderFilter, setFolderFilter] = useState("");
  const [preview, setPreview] = useState<{ file: SavedFile; url: string } | null>(null);
  const [pending, setPending] = useState<string[]>([]);
  const [editing, setEditing] = useState<SavedFile | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editFolder, setEditFolder] = useState("");
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolder, setNewFolder] = useState("");
  const [draftFolders, setDraftFolders] = useState<string[]>([]);
  useEffect(() => {
    if (!embedded) return;
    let active = true;
    void listDocumentFolders(userId).then(names => { if (active) setDraftFolders(names); }).catch(cause => { if (active) setError(catalogueError(cause)); });
    return () => { active = false; };
  }, [userId, embedded, retry]);
  async function addFolder() {
    const name = newFolder.trim();
    if (!name || name === "__unfiled__") return;
    setBusy("Creating folder…"); setError("");
    try {
      await createDocumentFolder(userId, name);
      setDraftFolders(items => [...items, name]); selectFolder(name); setCreatingFolder(false); setNewFolder("");
    } catch (cause) { setError(catalogueError(cause)); }
    finally { setBusy(""); }
  }
  const displayTitle = (file: SavedFile) => file.title || (embedded ? file.filename.replace(/\.pdf$/i, "") : file.filename);
  function selectFolder(name: string) { setFolderFilter(name); setFolder(name === "__unfiled__" ? "" : name); setPreview(null); }
  async function saveEdit() {
    if (!editing || !editTitle.trim()) return;
    setBusy("Saving…"); setError("");
    try {
      const title = editTitle.trim(), folder = editFolder.trim();
      if (folder === "__unfiled__") throw new Error("Choose another folder name.");
      await editSavedFile(editing.path, title, folder);
      setFiles((items) => items?.map((item) => item.path === editing.path ? { ...item, title, folder } : item) ?? []);
      setEditing(null); workspace.toast("Document updated.");
    } catch (cause) { setError(catalogueError(cause)); }
    finally { setBusy(""); }
  }
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);

  async function backUp(file: SavedFile) {
    setPending((paths) => [...paths, file.path]);
    try {
      const confirmed = await backupSavedFile(file.path);
      if (confirmed) setFiles((items) => items?.map((item) => item.path === file.path ? { ...item, backed_up_at: confirmed } : item) ?? []);
    } catch { /* primary copy remains intact; the badge offers retry */ }
    finally { setPending((paths) => paths.filter((path) => path !== file.path)); }
  }

  async function openFile(file: SavedFile) {
    if (!/\.pdf$/i.test(file.filename)) { await download(file); return; }
    setError("");
    setBusy("Opening PDF…");
    try {
      const blob = await fetchSavedFile(file.path);
      if (await blob.slice(0, 5).text() !== "%PDF-") throw new Error("This file is not a valid PDF.");
      setPreview({ file, url: URL.createObjectURL(new Blob([blob], { type: "application/pdf" })) });
    } catch (cause) { setError(catalogueError(cause)); }
    finally { setBusy(""); }
  }

  useEffect(() => {
    let active = true;
    void listSavedFiles().then((items) => {
      if (!active) return;
      if (items) setFiles(items);
      else setError("Saved files storage has not been set up yet.");
    }).catch((cause) => { if (active) setError(catalogueError(cause)); });
    return () => { active = false; };
  }, [retry, userId]);

  async function upload(selected: File[]) {
    if (!selected.length) return;
    setError("");
    setBusy("Uploading…");
    const failed: string[] = [];
    for (const file of selected) {
      try {
        const saved = await uploadSavedFile(userId, file, folder.trim().slice(0, 120));
        setFiles((items) => [saved, ...(items ?? [])]);
        void backUp(saved);
      } catch (cause) {
        failed.push(`${file.name} — ${catalogueError(cause)}`);
      }
    }
    const savedCount = selected.length - failed.length;
    if (savedCount) {
      setQuery("");
      if (!embedded) setFolderFilter("");
      workspace.toast(savedCount === 1 ? "File saved." : `${savedCount} files saved.`);
    }
    setError(failed.join("\n"));
    setBusy("");
  }

  async function download(file: SavedFile) {
    setError("");
    setBusy("Downloading…");
    try {
      const result = await saveDownloadedFile(await fetchSavedFile(file.path), file.filename);
      workspace.toast(`Download sent to ${result.where}.`);
    } catch (cause) { setError(catalogueError(cause)); }
    finally { setBusy(""); }
  }

  async function remove(file: SavedFile) {
    if (!await confirm({
      title: `Delete “${file.filename}”?`, body: "This removes the copy from Docs. Any Google Drive backup is kept.",
      confirmLabel: "Delete file", danger: true,
    })) return;
    setError("");
    setBusy("Deleting…");
    try {
      await deleteSavedFile(file.path);
      setFiles((items) => items?.filter((item) => item.path !== file.path) ?? []);
      workspace.toast("File deleted.");
    } catch (cause) { setError(catalogueError(cause)); }
    finally { setBusy(""); }
  }

  const search = normaliseSearch(query);
  const folders = [...new Set([...draftFolders, ...(files ?? []).map((file) => file.folder ?? "").filter(Boolean)])].sort();
  const matches = files?.filter((file) => (!folderFilter || (folderFilter === "__unfiled__" ? !file.folder : file.folder === folderFilter)) && normaliseSearch(`${file.title ?? ""} ${file.filename}`).includes(search)) ?? [];
  const content = <>
    {confirmElement}
    <input ref={input} type="file" multiple hidden onChange={(event) => {
      const selected = Array.from(event.currentTarget.files ?? []);
      event.currentTarget.value = "";
      void upload(selected);
    }} />
    <div className="ct-row ct-files-toolbar">
      <label className="ct-search"><Search size={15} aria-hidden="true" />
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a file…" aria-label="Find a file" />
      </label>
      <button type="button" className="ws-button is-primary" disabled={files === null || Boolean(busy)} onClick={() => input.current?.click()}>
        <FileUp size={15} aria-hidden="true" /> Add files
      </button>
    </div>
    {!embedded ? <div className="ct-row ct-files-toolbar">
      <label className="ct-field"><span>Folder</span><select aria-label="Filter folders" value={folderFilter} onChange={(event) => { setFolderFilter(event.target.value); setFolder(event.target.value); }}>
        <option value="">All files</option>{folders.map((name) => <option key={name}>{name}</option>)}
      </select></label>
      <label className="ct-field"><span>Upload to (optional)</span><input list="ct-file-folders" maxLength={120} value={folder} onChange={(event) => setFolder(event.target.value)} placeholder="New or existing folder" /></label>
      <datalist id="ct-file-folders">{folders.map((name) => <option key={name} value={name} />)}</datalist>
    </div> : null}
    {embedded ? <datalist id="ct-doc-folders">{folders.map((name) => <option key={name} value={name} />)}</datalist> : null}
    {preview ? <div className="ct-files-preview">
      <div className="ct-row"><strong>{displayTitle(preview.file)}</strong><button type="button" className="ws-button" onClick={() => setPreview(null)}>Back to files</button>
      <button type="button" className="ws-button" onClick={() => void download(preview.file)}>Download PDF</button></div>
      <iframe title={preview.file.filename} src={preview.url} style={{width: "100%", height: embedded ? "72vh" : "55vh", border: 0}} />
    </div> : null}
    {busy || (files === null && !error) ? <p className="ct-quiet" role="status">{busy || "Loading saved files…"}</p> : null}
    {error ? <p className="ct-error ct-files-error" role="alert">{error}</p> : null}
    {files === null && error ? <button type="button" className="ws-button" onClick={() => { setError(""); setRetry((value) => value + 1); }}>Try again</button> : null}
    {files !== null && matches.length === 0 ? <p className="ct-quiet" role="status">
      {query ? "No files match your search." : embedded ? "No documents here yet. Add a PDF or another important file." : files.length ? "No files match your search." : "Add PDFs, scans or other files you want to keep. Up to 25 MB per file."}
    </p> : null}
    {!preview && matches.length ? <ul className={embedded ? "ct-doc-list" : "ct-deleted ct-files-list"}>
      {matches.map((file) => <li key={file.path}>
        {embedded ? <FileText size={22} className="ct-doc-file-icon" aria-hidden="true" /> : null}
        <span className="ct-doc-copy"><button type="button" className={embedded ? "ct-doc-title" : "ct-link"} style={{textAlign:"left"}} disabled={Boolean(busy)} onClick={() => void openFile(file)}><strong>{displayTitle(file)}</strong></button>
        <small>{embedded ? (file.filename.split(".").pop() || "File").toUpperCase() + " · " : ""}{file.folder && !folderFilter ? <>{file.folder} · </> : null}{formatDate(file.created_at)}</small></span>
        <button type="button" className="ws-icon-button" style={{opacity: file.backed_up_at ? 1 : .45}} disabled={Boolean(file.backed_up_at) || pending.includes(file.path)}
          title={file.backed_up_at ? "Copied to Google Drive" : pending.includes(file.path) ? "Copying to Google Drive…" : "Not backed up · retry Google Drive"}
          aria-label={file.backed_up_at ? "Copied to Google Drive" : pending.includes(file.path) ? "Copying to Google Drive" : "Retry Google Drive backup"}
          onClick={() => void backUp(file)}>
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path fill={file.backed_up_at ? "#34A853" : "currentColor"} d="M8 3H15L5 22L1 15Z"/><path fill={file.backed_up_at ? "#FBBC04" : "currentColor"} d="M8 3H15L23 16H16Z"/><path fill={file.backed_up_at ? "#4285F4" : "currentColor"} d="M1 16H23L19 22H5Z"/></svg>
        </button>
        {embedded ? <button type="button" className="ws-icon-button" title="Rename or move" aria-label={`Rename or move ${displayTitle(file)}`} disabled={Boolean(busy)} onClick={() => {setEditing(file); setEditTitle(displayTitle(file)); setEditFolder(file.folder || "");}}><Pencil size={15}/></button> : null}
        <button type="button" className="ws-icon-button" title="Download" aria-label={`Download ${file.filename}`} disabled={Boolean(busy)}
          onClick={() => void download(file)}><Download size={16} aria-hidden="true" /></button>
        <button type="button" className="ws-icon-button" title="Delete" aria-label={`Delete ${file.filename}`} disabled={Boolean(busy)}
          onClick={() => void remove(file)}><Trash2 size={16} aria-hidden="true" /></button>
      </li>)}
    </ul> : null}
  </>;
  return embedded ? <section className="ct-library ct-docs">
    <header className="ct-doc-head"><div><h1>Documents</h1><p>Your important PDFs and other documents.</p></div></header>
    <div className="ct-doc-layout">
      <aside className="ct-doc-folders" aria-label="Document folders">
        <div className="ct-doc-folder-heading"><span>Folders</span><button type="button" className="ws-icon-button" title="New folder" aria-label="New folder" onClick={() => setCreatingFolder((value) => !value)}><FolderPlus size={17}/></button></div>
        <button type="button" className={!folderFilter ? "is-selected" : ""} onClick={() => selectFolder("")}><Files size={16}/> <span>All documents</span><small>{files?.length ?? 0}</small></button>
        <button type="button" className={folderFilter === "__unfiled__" ? "is-selected" : ""} onClick={() => selectFolder("__unfiled__")}><FolderClosed size={16}/><span>Unfiled</span><small>{files?.filter(f => !f.folder).length ?? 0}</small></button>
        {folders.map(name => <button key={name} type="button" className={folderFilter === name ? "is-selected" : ""} onClick={() => selectFolder(name)}><FolderClosed size={16}/><span>{name}</span><small>{files?.filter(f => f.folder === name).length ?? 0}</small></button>)}
        {creatingFolder ? <form className="ct-doc-new-folder" onSubmit={(event) => { event.preventDefault(); void addFolder(); }}><input aria-label="Folder name" autoFocus maxLength={120} value={newFolder} onChange={event => setNewFolder(event.target.value)} placeholder="Folder name"/><button className="ws-button" type="submit" disabled={Boolean(busy) || !newFolder.trim()}>Create</button></form> : null}
      </aside>
      <div className="ct-doc-main"><div className="ct-doc-location"><h2>{folderFilter === "__unfiled__" ? "Unfiled" : folderFilter || "All documents"}</h2><small>{matches.length} {matches.length === 1 ? "document" : "documents"}</small></div>{content}</div>
    </div>
    {editing ? <Dialog title="Edit document" onClose={() => { if (!busy) setEditing(null); }}>
      <form onSubmit={event => {event.preventDefault(); void saveEdit();}}>
        <label className="ct-field"><span>Title</span><input autoFocus value={editTitle} maxLength={240} onChange={event => setEditTitle(event.target.value)}/></label>
        <label className="ct-field"><span>Folder (optional)</span><input list="ct-doc-edit-folders" value={editFolder} maxLength={120} onChange={event => setEditFolder(event.target.value)}/><datalist id="ct-doc-edit-folders">{folders.map(name => <option key={name} value={name}/>)}</datalist></label>
        {error ? <p className="ct-error" role="alert">{error}</p> : null}
        <div className="ws-dialog-actions"><button type="button" className="ws-button" disabled={Boolean(busy)} onClick={() => setEditing(null)}>Cancel</button><button type="submit" className="ws-button is-primary" disabled={Boolean(busy) || !editTitle.trim()}>Save</button></div>
      </form>
    </Dialog> : null}
  </section> : <Dialog wide title="Saved files" onClose={() => { if (!busy) onClose(); }}>{content}</Dialog>;
}
