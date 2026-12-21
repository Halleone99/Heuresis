// Puts the pictures and documents of a backup into Supabase Storage.
import { BackupError } from "./backup.mjs";

export async function restoreFiles({ apiUrl, serviceKey, media, onProgress = () => undefined }) {
  const base = `${apiUrl.replace(/\/+$/, "")}/storage/v1/object`;
  const auth = { apikey: serviceKey, authorization: `Bearer ${serviceKey}` };
  const result = { added: 0, same: 0, kept: [] };
  for (const [index, file] of media.entries()) {
    const target = `${file.bucket}/${file.path.split("/").map(encodeURIComponent).join("/")}`;
    const response = await fetch(`${base}/${target}`, {
      method: "POST", body: file.bytes,
      headers: { ...auth, "content-type": file.type, "x-upsert": "false", "cache-control": "max-age=3600",
        // Documents keep their own name and folder here, not in a table.
        ...(file.metadata ? { "x-metadata": Buffer.from(JSON.stringify(file.metadata)).toString("base64") } : {}) },
    });
    if (response.ok) result.added += 1;
    else {
      const text = await response.text();
      if (response.status !== 409 && !/"statusCode"\s*:\s*"409"|already exists|Duplicate/i.test(text)) throw new BackupError(`The file ${target} could not be stored (HTTP ${response.status}): ${text.slice(0, 200)}`);
      const existing = await fetch(`${base}/authenticated/${target}`, { headers: auth });
      if (existing.ok && Buffer.from(await existing.arrayBuffer()).equals(file.bytes)) result.same += 1;
      else result.kept.push(target);
    }
    onProgress(index + 1, media.length);
  }
  return result;
}
