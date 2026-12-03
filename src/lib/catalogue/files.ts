import { supabase } from "../supabase";

export const CATALOGUE_FILES_BUCKET = "heuresis-catalogue-files";
export const MAX_SAVED_FILE_SIZE = 25 * 1024 * 1024;

export type SavedFile = {
  path: string;
  filename: string;
  created_at: string;
  folder?: string;
  title?: string | null;
  backed_up_at?: string | null;
};

function client() {
  if (!supabase) throw new Error("Sign in to use Saved files.");
  return supabase;
}

export async function listSavedFiles(): Promise<SavedFile[] | null> {
  const pageSize = 200;
  const files: SavedFile[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client().rpc("heuresis_catalogue_saved_files")
      .order("created_at", { ascending: false }).order("path")
      .range(offset, offset + pageSize - 1);
    if (error?.code === "PGRST202" && offset === 0) return null;
    if (error) throw error;
    const page = (data ?? []) as SavedFile[];
    files.push(...page);
    if (page.length < pageSize) return files;
  }
}

export async function uploadSavedFile(userId: string, file: File, folder = ""): Promise<SavedFile> {
  if (!file.size) throw new Error("The file is empty.");
  if (file.size > MAX_SAVED_FILE_SIZE) throw new Error("The file exceeds 25 MB.");
  const path = `${userId}/${crypto.randomUUID()}`;
  const { error } = await client().storage.from(CATALOGUE_FILES_BUCKET).upload(path, file, {
    metadata: { filename: file.name, ...(folder ? { folder } : {}) },
    cacheControl: "0",
    upsert: false,
  });
  if (error) throw error;
  return { path, filename: file.name, folder, created_at: new Date().toISOString() };
}

export async function fetchSavedFile(path: string): Promise<Blob> {
  // A signed GET lets a slow download complete outside the app's short
  // deadline for metadata reads, without making the object public.
  const { data, error } = await client().storage.from(CATALOGUE_FILES_BUCKET).createSignedUrl(path, 60);
  if (error) throw error;
  const response = await fetch(data.signedUrl, { cache: "no-store" });
  if (!response.ok) throw new Error("The file could not be downloaded.");
  return response.blob();
}

export async function deleteSavedFile(path: string): Promise<void> {
  const { error } = await client().storage.from(CATALOGUE_FILES_BUCKET).remove([path]);
  if (error) throw error;
}

export async function backupSavedFile(path: string): Promise<string | null> {
  const { data, error } = await client().functions.invoke("heuresis-drive-backup", { body: { path } });
  if (error || data?.status !== "backed_up" || typeof data.backed_up_at !== "string") return null;
  return data.backed_up_at;
}

export async function editSavedFile(path: string, title: string, folder: string): Promise<void> {
  const { error } = await client().rpc("heuresis_edit_saved_file", { file_path: path, file_title: title, file_folder: folder });
  if (error) throw error;
}

export async function listDocumentFolders(userId: string): Promise<string[]> {
  const { data, error } = await client().from("heuresis_document_folders").select("name").eq("user_id", userId).order("name");
  if (error) throw error;
  return (data ?? []).map(row => row.name);
}
export async function createDocumentFolder(userId: string, name: string): Promise<void> {
  const { error } = await client().from("heuresis_document_folders").upsert({ user_id: userId, name }, { onConflict: "user_id,name", ignoreDuplicates: true });
  if (error) throw error;
}
