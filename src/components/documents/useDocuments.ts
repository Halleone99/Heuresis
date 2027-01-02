/**
 * The documents of the Documents page: private files in Heuresis, each in one folder, each offered to Google Drive.
 * A change is shown at once and taken back when it could not be saved.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  backupSavedFile, createDocumentFolder, deleteSavedFile, editSavedFile, listDocumentFolders, listSavedFiles,
  renameDocumentFolder, uploadSavedFile, type SavedFile,
} from "../../lib/catalogue/files";
import { titleFor } from "../../lib/catalogue/documentKinds";
import { forgetPicture } from "../../lib/catalogue/paper";
import { catalogueError } from "../../lib/catalogue/store";

export const titleOf = (file: SavedFile) => file.title?.trim() || titleFor(file.filename);

export function useDocuments(userId: string) {
  const [files, setFiles] = useState<SavedFile[] | null>(null);
  const [made, setMade] = useState<string[]>([]);
  /** Nothing could be loaded; and what went wrong since. */
  const [failed, setFailed] = useState(""), [error, setError] = useState("");
  const [copying, setCopying] = useState<string[]>([]);
  const [trouble, setTrouble] = useState<"soon" | "not_connected" | "failed" | null>(null);
  /** Files on their way in. */
  const [coming, setComing] = useState<{ id: string; title: string }[]>([]);
  const here = useRef(true), line = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);

  /** One copy at a time. The document is safe in Heuresis whatever Drive answers. */
  const copy = useCallback((paths: string[]) => {
    if (!paths.length) return;
    setCopying((now) => [...now, ...paths]);
    line.current = line.current.then(async () => {
      let stop = false;
      for (const path of paths) {
        if (!stop && here.current) {
          const answer = await backupSavedFile(path).catch(() => ({ trouble: "failed" as const }));
          if ("at" in answer) { setTrouble(null); setFiles((now) => now?.map((file) => file.path === path ? { ...file, backed_up_at: answer.at } : file) ?? now); }
          // Without a connection there is no point in asking for the next one; on their way, they all come together.
          else { setTrouble(answer.trouble); stop = answer.trouble !== "failed"; }
        }
        setCopying((now) => now.filter((item) => item !== path));
      }
    });
  }, []);

  const load = useCallback(async () => {
    setFailed("");
    try {
      const [all, names] = await Promise.all([listSavedFiles(), listDocumentFolders(userId)]);
      if (!here.current) return;
      if (!all) { setFailed("Documents storage has not been set up yet."); return; }
      setFiles(all); setMade(names); setError("");
      // What is still missing in Drive is offered again each time the page opens.
      if (navigator.onLine) copy(all.filter((file) => !file.backed_up_at).map((file) => file.path));
    } catch (cause) { if (here.current) setFailed(catalogueError(cause)); }
  }, [userId, copy]);
  useEffect(() => { void load(); }, [load]);

  // Something may have come in from Google Drive, or a copy may have arrived there (docs/DOCUMENTS_DRIVE.md). The page looks
  // when one comes back to it, and every 20 seconds while a copy is on its way. It only adds: what is on screen stays as it is.
  const gone = useRef(new Set<string>()), looked = useRef(Date.now());
  const look = useCallback(async () => {
    if (document.hidden || !navigator.onLine) return;
    looked.current = Date.now();
    const all = await listSavedFiles().catch(() => null);
    if (!all || !here.current) return;
    setFiles((now) => now && [...all.filter((file) => !gone.current.has(file.path) && !now.some((item) => item.path === file.path)),
      ...now.map((item) => item.backed_up_at ? item : { ...item, backed_up_at: all.find((file) => file.path === item.path)?.backed_up_at })]);
  }, []);
  const loaded = files !== null, expecting = trouble === "soon" && Boolean(files?.some((file) => !file.backed_up_at));
  useEffect(() => {
    if (!loaded) return;
    const back = () => { if (Date.now() - looked.current > 20_000) void look(); };
    window.addEventListener("focus", back); document.addEventListener("visibilitychange", back);
    return () => { window.removeEventListener("focus", back); document.removeEventListener("visibilitychange", back); };
  }, [loaded, look]);
  useEffect(() => {
    if (!expecting) return;
    const timer = window.setInterval(() => void look(), 20_000);
    return () => window.clearInterval(timer);
  }, [expecting, look]);

  const patch = (paths: string[], change: Partial<SavedFile>) => setFiles((now) => now?.map((file) => paths.includes(file.path) ? { ...file, ...change } : file) ?? now);

  /** Adds files one after the other. `folderOf` says where each one goes. */
  async function add(selected: File[], folderOf: (file: File) => string, onSaved: (saved: SavedFile, file: File) => void): Promise<SavedFile[]> {
    const waiting = selected.map((file) => ({ id: crypto.randomUUID(), title: titleFor(file.name), file }));
    const saved: SavedFile[] = [], refused: string[] = [];
    setError(""); setComing((now) => [...waiting.map(({ id, title }) => ({ id, title })), ...now]);
    for (const { id, file } of waiting) {
      try {
        const item = await uploadSavedFile(userId, file, folderOf(file));
        saved.push(item); onSaved(item, file);
        if (here.current) setFiles((now) => [item, ...(now ?? []).filter((file) => file.path !== item.path)]);
        copy([item.path]);
      } catch (cause) { refused.push(`${file.name}: ${catalogueError(cause)}`); }
      setComing((now) => now.filter((item) => item.id !== id));
    }
    if (refused.length) setError(refused.join("\n"));
    return saved;
  }

  async function change(file: SavedFile, next: { title?: string; folder?: string }): Promise<boolean> {
    const title = next.title ?? titleOf(file), folder = next.folder ?? file.folder ?? "";
    setError(""); patch([file.path], { title, folder });
    try { await editSavedFile(file.path, title, folder); return true; } catch (cause) {
      patch([file.path], { title: file.title, folder: file.folder });
      setError(`${titleOf(file)} could not be changed. ${catalogueError(cause)}`);
      return false;
    }
  }

  async function makeFolder(name: string): Promise<boolean> {
    setError(""); setMade((now) => [...now, name]);
    try { await createDocumentFolder(userId, name); return true; } catch (cause) {
      setMade((now) => now.filter((item) => item !== name));
      setError(`The folder could not be made. ${catalogueError(cause)}`);
      return false;
    }
  }

  async function renameFolder(from: string, to: string): Promise<void> {
    const inside = (files ?? []).filter((file) => file.folder === from), moved: string[] = [];
    setError(""); setMade((now) => [...now.filter((name) => name !== from), to]);
    patch(inside.map((file) => file.path), { folder: to });
    try { await renameDocumentFolder(userId, from, to, inside.map((file) => ({ path: file.path, title: titleOf(file) })), (path) => moved.push(path)); } catch (cause) {
      const left = inside.filter((file) => !moved.includes(file.path)).map((file) => file.path);
      patch(left, { folder: from });
      if (!moved.length) setMade((now) => [...now.filter((name) => name !== to), from]);
      setError(`${moved.length ? "Some documents kept the earlier folder." : "The folder kept its name."} ${catalogueError(cause)}`);
    }
  }

  async function remove(file: SavedFile): Promise<boolean> {
    setError("");
    try { await deleteSavedFile(file.path); } catch (cause) { setError(`${titleOf(file)} could not be deleted. ${catalogueError(cause)}`); return false; }
    gone.current.add(file.path); void forgetPicture(file.path);
    setFiles((now) => now?.filter((item) => item.path !== file.path) ?? now);
    return true;
  }

  const copyRest = () => copy((files ?? []).filter((file) => !file.backed_up_at && !copying.includes(file.path)).map((file) => file.path));
  return { files, made, failed, error, setError, copying, trouble, coming, load, add, change, makeFolder, renameFolder, remove, copyRest };
}
export type Documents = ReturnType<typeof useDocuments>;
