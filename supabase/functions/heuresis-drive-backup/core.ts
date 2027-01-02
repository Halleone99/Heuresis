/**
 * Documents and Google Drive, both ways. The method is the one of Engines (e1-drive-backup, docs/E1_DOCUMENTS.md there):
 * - a saved file is copied once: its Drive ID is reserved before anything is sent, and the copy counts only once Drive
 *   has shown it back. Nothing in Drive is ever deleted, moved or overwritten;
 * - a file put in the folder "Heuresis Documents" becomes a document, and the file itself is then its copy.
 */
const API = "https://www.googleapis.com/drive/v3";
const FOLDER = "application/vnd.google-apps.folder";
export const FOLDER_NAME = "Heuresis Documents";
export const MOST_BYTES = 25 * 1024 * 1024;

type Ask = (address: string, init?: RequestInit) => Promise<Response>;
export type Receipt = { path: string; drive_id: string; backed_up_at: string | null };
export type Tools = {
  ask: Ask;
  /** Keeps the first Drive ID given for this path, and answers with the receipt that was kept. */
  reserve: (path: string, driveId: string) => Promise<Receipt>;
  confirm: (path: string) => Promise<string>;
};
/** A file as Drive lists it. The marks are public `properties`: each Google connection counts as another app, and could
 *  not read a private `appProperty` left by a different one. */
export type Found = { id: string; name: string; mimeType: string; size?: string; properties?: { heuresisSource?: string; heuresisFolder?: string } };

const bearer = (pass: string) => ({ Authorization: `Bearer ${pass}` });
const cleanType = (type: string) => /^[\w.+-]+\/[\w.+-]+$/.test(type) && !type.startsWith("application/vnd.google-apps.") ? type : "application/octet-stream";

/** Whether a lent pass opens the Drive it is meant for: the documents never go to another. */
export async function opens(pass: string, account: string, ask: Ask): Promise<"yes" | "no" | "unknown"> {
  const about = await ask(`${API}/about?fields=user(permissionId)`, { headers: bearer(pass) });
  if (!about.ok) return about.status === 401 || about.status === 403 ? "no" : "unknown";
  return (await about.json()).user?.permissionId === account ? "yes" : "no";
}

async function reserved(path: string, known: Receipt | undefined, pass: string, tools: Tools): Promise<Receipt> {
  if (known) return known;
  const made = await tools.ask(`${API}/files/generateIds?count=1&space=drive`, { headers: bearer(pass) });
  const id = made.ok ? (await made.json()).ids?.[0] : null;
  if (typeof id !== "string") throw new Error("No Drive ID");
  return tools.reserve(path, id);
}

/** The folder in Drive, made once and known by its ID: it can be renamed or moved there. */
export async function folderIn(path: string, user: string, known: Receipt | undefined, pass: string, tools: Tools): Promise<string> {
  const { drive_id: id } = await reserved(path, known, pass, tools), madeBefore = Boolean(known?.backed_up_at);
  const look = () => tools.ask(`${API}/files/${encodeURIComponent(id)}?fields=id,trashed,mimeType,properties`, { headers: bearer(pass) });
  let place = await look();
  if (place.status === 404 && !madeBefore) {
    const made = await tools.ask(`${API}/files?fields=id`, {
      method: "POST", headers: { ...bearer(pass), "Content-Type": "application/json" },
      body: JSON.stringify({ id, name: FOLDER_NAME, mimeType: FOLDER, properties: { heuresisOwner: user } }),
    });
    if (!made.ok && made.status !== 409) throw new Error("No folder");
    place = await look();
  }
  const there = place.ok ? await place.json() : null;
  if (there?.id !== id || there.trashed || there.mimeType !== FOLDER || there.properties?.heuresisOwner !== user) throw new Error("Unexpected folder");   // put in the bin by hand: left so, and nothing is sent
  if (!madeBefore) await tools.confirm(path);
  return id;
}

/** One saved file, copied under its original name. Answers with the time at which Drive had it. */
export async function copyToDrive(file: { path: string; filename: string; blob: Blob }, folder: string, known: Receipt | undefined, pass: string, tools: Tools): Promise<string> {
  const { path, filename, blob } = file, source = path.split("/")[1];
  if (!blob.size || blob.size > MOST_BYTES) throw new Error("Unexpected size");
  const { drive_id: id } = await reserved(path, known, pass, tools);
  const fields = "id,size,trashed,properties,appProperties,parents";
  const look = () => tools.ask(`${API}/files/${encodeURIComponent(id)}?fields=${fields}`, { headers: bearer(pass) });
  let copy = await look();
  if (copy.status === 404) {
    // Resumable upload supports the full 25 MB file limit.
    const type = cleanType(blob.type);
    const start = await tools.ask(`https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id`, {
      method: "POST",
      headers: { ...bearer(pass), "Content-Type": "application/json", "X-Upload-Content-Type": type, "X-Upload-Content-Length": String(blob.size) },
      body: JSON.stringify({ id, name: filename, mimeType: type, parents: [folder], properties: { heuresisSource: source }, appProperties: { heuresisSource: source } }),
    });
    if (start.ok) {
      const to = start.headers.get("location");
      if (!to || new URL(to).origin !== "https://www.googleapis.com") throw new Error("Unexpected address");
      const sent = await tools.ask(to, { method: "PUT", headers: { ...bearer(pass), "Content-Type": type }, body: blob });
      if (!sent.ok && sent.status !== 409) throw new Error("Not sent");
    } else if (start.status !== 409) throw new Error("Not started");
    copy = await look();
  }
  const shown = copy.ok ? await copy.json() : null;
  const mark = shown?.properties?.heuresisSource ?? shown?.appProperties?.heuresisSource;
  if (shown?.id !== id || shown.trashed || Number(shown.size) !== blob.size || mark !== source || !shown.parents?.includes(folder)) throw new Error("Unexpected copy");
  return tools.confirm(path);
}

/** The files put in the folder that Heuresis does not have. One that it had and deleted is known by its receipt, and stays out. */
export async function foundIn(folder: string, pass: string, known: Set<string>, ask: Ask): Promise<Found[]> {
  const found: Found[] = [];
  for (let page = "", turn = 0; turn < 10; turn++) {
    const query = new URLSearchParams({ q: `'${folder}' in parents and trashed = false`, fields: "nextPageToken,files(id,name,mimeType,size,properties)", orderBy: "createdTime", pageSize: "1000", ...(page ? { pageToken: page } : {}) });
    const answer = await ask(`${API}/files?${query}`, { headers: bearer(pass) });
    if (!answer.ok) throw new Error("Drive did not answer");
    const { files, nextPageToken } = await answer.json();
    found.push(...files); page = nextPageToken ?? "";
    if (!page) break;
  }
  // Heuresis's own copies never come back in. Google's own documents, folders and shortcuts have no file to take.
  return found.filter((file) => !known.has(file.id) && !file.properties?.heuresisSource && !file.mimeType.startsWith("application/vnd.google-apps.") && Number(file.size) > 0 && Number(file.size) <= MOST_BYTES);
}

/** The file as it is in Drive, whole or not at all. */
export async function fetchFile(file: Found, pass: string, ask: Ask): Promise<Blob> {
  const answer = await ask(`${API}/files/${encodeURIComponent(file.id)}?alt=media`, { headers: bearer(pass) });
  const blob = answer.ok ? await answer.blob() : null;
  if (!blob || blob.size !== Number(file.size)) throw new Error("Not received");
  return new Blob([blob], { type: cleanType(file.mimeType) });
}

/** The ID of the document it becomes. It comes from the file, so that taking it in twice gives one document. */
export async function idOf(driveId: string): Promise<string> {
  const print = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`heuresis ${driveId}`)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${print.slice(0, 8)}-${print.slice(8, 12)}-4${print.slice(13, 16)}-8${print.slice(17, 20)}-${print.slice(20, 32)}`;
}

/** One subject, whatever the language of its name: "Deutsch" is the collection German (as in src/lib/catalogue/documentKinds.ts). */
const SUBJECTS = [/^(german|allemand|deutsch)$/i, /^(chinese|chinois|mandarin|中文|汉语|漢語)$/i, /^(russian|russe|русский)$/i];
/** The folder asked for (`heuresisFolder`), spelled as Heuresis already spells it if it has it. Empty: To file. */
export function folderOf(asked: string | undefined, existing: string[]): string {
  const tidy = (name: string) => name.normalize("NFC").replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim();
  const name = [...tidy(asked ?? "")].slice(0, 120).join("").trim();
  if (!name || name === "__unfiled__") return "";
  const subject = SUBJECTS.find((names) => names.test(name));
  return existing.find((one) => tidy(one).toLowerCase() === name.toLowerCase()) ?? existing.find((one) => subject?.test(tidy(one))) ?? name;
}

export async function sameBytes(one: Blob, other: Blob): Promise<boolean> {
  if (one.size !== other.size) return false;
  const [a, b] = (await Promise.all([one.arrayBuffer(), other.arrayBuffer()])).map((buffer) => new Uint8Array(buffer));
  return a.every((byte, index) => byte === b[index]);
}
