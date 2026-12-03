import { useEffect, useRef, useState } from "react";
import { Download, FileUp, Search, Trash2 } from "lucide-react";
import { deleteSavedFile, fetchSavedFile, listSavedFiles, uploadSavedFile, type SavedFile } from "../../lib/catalogue/files";
import { normaliseSearch } from "../../lib/catalogue/model";
import { saveDownloadedFile } from "../../lib/catalogue/save";
import { catalogueError } from "../../lib/catalogue/store";
import { useConfirm } from "../workspace/ui";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { Dialog, formatDate } from "./parts";

export function SavedFilesDialog({ userId, onClose }: { userId: string; onClose: () => void }) {
  const workspace = useWorkspace();
  const [confirmElement, confirm] = useConfirm();
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<SavedFile[] | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState("");
  const [query, setQuery] = useState("");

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
        const saved = await uploadSavedFile(userId, file);
        setFiles((items) => [saved, ...(items ?? [])]);
      } catch (cause) {
        failed.push(`${file.name} — ${catalogueError(cause)}`);
      }
    }
    const savedCount = selected.length - failed.length;
    if (savedCount) {
      setQuery("");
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
      title: `Delete “${file.filename}”?`, body: "This will permanently remove the saved copy from the Catalogue.",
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
  const matches = files?.filter((file) => normaliseSearch(file.filename).includes(search)) ?? [];
  return <Dialog wide title="Saved files" onClose={() => { if (!busy) onClose(); }}>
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
    {busy || (files === null && !error) ? <p className="ct-quiet" role="status">{busy || "Loading saved files…"}</p> : null}
    {error ? <p className="ct-error ct-files-error" role="alert">{error}</p> : null}
    {files === null && error ? <button type="button" className="ws-button" onClick={() => { setError(""); setRetry((value) => value + 1); }}>Try again</button> : null}
    {files !== null && matches.length === 0 ? <p className="ct-quiet" role="status">
      {files.length ? "No files match your search." : "Add PDFs, scans or other files you want to keep. Up to 25 MB per file."}
    </p> : null}
    {matches.length ? <ul className="ct-deleted ct-files-list">
      {matches.map((file) => <li key={file.path}>
        <span><strong>{file.filename}</strong><small>{formatDate(file.created_at)}</small></span>
        <button type="button" className="ws-icon-button" title="Download" aria-label={`Download ${file.filename}`} disabled={Boolean(busy)}
          onClick={() => void download(file)}><Download size={16} aria-hidden="true" /></button>
        <button type="button" className="ws-icon-button" title="Delete" aria-label={`Delete ${file.filename}`} disabled={Boolean(busy)}
          onClick={() => void remove(file)}><Trash2 size={16} aria-hidden="true" /></button>
      </li>)}
    </ul> : null}
  </Dialog>;
}
