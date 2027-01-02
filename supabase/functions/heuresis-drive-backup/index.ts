/**
 * Entry point on Supabase; see core.ts and docs/DOCUMENTS_DRIVE.md. Two callers:
 * - the page, as the person signed in, for one saved file: copied at once if a Google connection is kept in the secrets;
 * - Ordo's function (ordo-drive-backup), every five minutes: the person's own Google script lends Ordo a pass for one run,
 *   and Ordo hands it on with the key of that script, as it does for Engines. The files put in "Heuresis Documents" are
 *   then taken in, and the saved files that have no copy yet are copied. The pass is never kept.
 */
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { copyToDrive, fetchFile, folderIn, folderOf, foundIn, idOf, opens, sameBytes, type Receipt, type Tools } from "./core.ts";

declare const Deno: { serve: (handler: (request: Request) => Promise<Response>) => void; env: { get: (name: string) => string | undefined } };
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const env = (key: string) => Deno.env.get(key) || "";
const still = { auth: { persistSession: false, autoRefreshToken: false } };
function checked<T>(result: { data: T; error: unknown }): T { if (result.error) throw result.error; return result.data; }
const BUCKET = "heuresis-catalogue-files", RECEIPTS = "heuresis_catalogue_drive_receipts";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = 86_400_000, BUDGET = 60_000;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ status: "failed" }, 405);
  try {
    const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), still);
    const receipts = () => admin.from(RECEIPTS);
    const receiptOf = async (user: string, path: string) => (checked(await receipts().select("path,drive_id,backed_up_at").eq("path", path).eq("user_id", user).maybeSingle()) ?? undefined) as Receipt | undefined;
    const toolsFor = (user: string): Tools => ({
      ask: (address, init) => fetch(address, init),
      reserve: async (path, drive_id) => {
        checked(await receipts().upsert({ path, user_id: user, drive_id }, { onConflict: "path", ignoreDuplicates: true }));
        const kept = await receiptOf(user, path);
        if (!kept) throw new Error("No receipt");
        return kept;
      },
      confirm: async (path) => {
        const backed_up_at = new Date().toISOString();
        checked(await receipts().update({ backed_up_at }).eq("path", path).eq("user_id", user));
        return backed_up_at;
      },
    });

    const key = req.headers.get("x-ordo-script");
    if (key) {
      const link = (checked(await admin.rpc("ordo_drive_script", { given: key })) as { user_id: string; account: string | null }[])[0];
      if (!link?.account) return json({ status: "unauthorized" }, 401);
      const { token } = await req.json();
      if (typeof token !== "string" || !token || token.length > 4096) return json({ status: "failed" }, 400);
      const right = await opens(token, link.account, fetch);
      if (right !== "yes") return json({ status: right === "no" ? "authorization_failed" : "failed" });
      return json(await visit(link.user_id, token));
    }

    async function visit(user: string, pass: string) {
      const until = Date.now() + BUDGET, tools = toolsFor(user), bucket = admin.storage.from(BUCKET);
      const download = async (path: string) => { const { data } = await bucket.download(path); if (!data) throw new Error("No file"); return data; };
      const objects: { path: string; size: number }[] = [];
      for (let offset = 0; ; offset += 1000) {
        const page = checked(await bucket.list(user, { limit: 1000, offset, sortBy: { column: "name", order: "asc" } })) ?? [];
        objects.push(...page.filter(({ name }) => UUID.test(name)).map(({ name, metadata }) => ({ path: `${user}/${name}`, size: Number(metadata?.size) })));
        if (page.length < 1000) break;
      }
      const known: Receipt[] = [];
      for (let from = 0; ; from += 1000) {
        const page = checked(await receipts().select("path,drive_id,backed_up_at").eq("user_id", user).order("path").range(from, from + 999)) as Receipt[];
        known.push(...page);
        if (page.length < 1000) break;
      }
      const place = `${user}/drive-folder`;   // the receipt of the folder itself, beside those of the files
      const folder = await folderIn(place, user, known.find(({ path }) => path === place), pass, tools);

      // In: what was put in the folder. Reserved, then saved, then confirmed: interrupted anywhere, the next visit finishes it.
      let taken = 0, duplicates = 0;
      const files = await foundIn(folder, pass, new Set(known.filter(({ backed_up_at }) => backed_up_at).map(({ drive_id }) => drive_id)), fetch);
      let folders: string[] | null = null;
      const busy = new Set<string>();
      for (const file of files) {
        const started = known.find(({ drive_id }) => drive_id === file.id);
        const own = started?.path ?? `${user}/${await idOf(file.id)}`;
        busy.add(own);
        if (Date.now() > until) continue;
        try {
          const blob = await fetchFile(file, pass, fetch);
          // The same file, byte for byte, is not saved twice, whatever its name or folder.
          let twin: string | undefined;
          for (const other of objects) if (other.path !== own && other.size === blob.size && await sameBytes(blob, await download(other.path))) { twin = other.path; break; }
          // If that document has no copy in Drive yet, this file is its copy.
          const path = twin && !started && !known.some((receipt) => receipt.path === twin) ? twin : own;
          const receipt = await tools.reserve(path, file.id);
          if (receipt.drive_id !== file.id) throw new Error("Unexpected receipt");
          // Already saved by a visit that was interrupted: only its receipt was missing. Nothing saved is ever written over.
          if (!twin && !objects.some((object) => object.path === own)) {
            // The folders there are: the collections of Study, the ones made by hand, and those a document is in.
            folders ??= [
              ...(checked(await admin.from("heuresis_collections").select("title").eq("user_id", user).is("archived_at", null)) as { title: string }[]).map(({ title }) => title.trim()).filter(Boolean),
              ...(checked(await admin.from("heuresis_document_folders").select("name").eq("user_id", user)) as { name: string }[]).map(({ name }) => name),
              ...(checked(await admin.from("heuresis_document_details").select("folder").eq("user_id", user)) as { folder: string }[]).map(({ folder }) => folder).filter(Boolean),
            ];
            const into = folderOf(file.properties?.heuresisFolder, folders);
            if (into && !folders.includes(into)) { checked(await admin.from("heuresis_document_folders").upsert({ user_id: user, name: into }, { onConflict: "user_id,name", ignoreDuplicates: true })); folders.push(into); }
            checked(await bucket.upload(own, blob, { contentType: blob.type, metadata: { filename: file.name, ...(into ? { folder: into } : {}) }, cacheControl: "0", upsert: false }));
            objects.push({ path: own, size: blob.size });
          }
          known.push({ path, drive_id: file.id, backed_up_at: await tools.confirm(path) });
          if (twin) duplicates += 1; else taken += 1;
        } catch { /* this one waits for the next visit, the others do not */ }
      }

      // Out: the saved files that Drive does not have yet.
      let copied = 0, left = 0;
      for (const { path } of objects) {
        if (known.some((receipt) => receipt.path === path && receipt.backed_up_at) || busy.has(path)) continue;
        if (Date.now() > until) { left += 1; continue; }   // the next visit goes on from here
        try {
          const kept = checked(await bucket.info(path))?.metadata as { filename?: string } | undefined;
          if (!kept?.filename) throw new Error("No name");
          await copyToDrive({ path, filename: kept.filename, blob: await download(path) }, folder, known.find((receipt) => receipt.path === path), pass, tools);
          copied += 1;
        } catch { left += 1; }
      }
      return { status: "ok", taken, duplicates, copied, left };
    }

    const authorization = req.headers.get("authorization") || "";
    const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return json({ status: "unauthorized" }, 401);
    // Everything about the file is read as the person who asks, so nobody can name someone else's.
    const scoped = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), { global: { headers: { Authorization: authorization } }, ...still });
    const { data: { user }, error: identityError } = await scoped.auth.getUser(token);
    if (identityError || !user) return json({ status: "unauthorized" }, 401);
    const { path } = await req.json();
    if (typeof path !== "string" || !path.startsWith(user.id + "/") || !UUID.test(path.slice(user.id.length + 1))) return json({ status: "failed" }, 400);
    const { data: file, error: fileError } = await scoped.rpc("heuresis_catalogue_saved_files").eq("path", path).maybeSingle();
    if (fileError || !file) return json({ status: "not_found" }, 404);
    const receipt = await receiptOf(user.id, path);
    if (receipt?.backed_up_at) return json({ status: "backed_up", backed_up_at: receipt.backed_up_at });

    const [owner, client_id, client_secret, refresh_token, folder] = ["OWNER", "CLIENT_ID", "CLIENT_SECRET", "REFRESH_TOKEN", "FOLDER_ID"].map((name) => env(`HEURESIS_DRIVE_${name}`));
    // Single-owner backup: never send other users' documents to this Drive.
    if (owner !== user.id || !client_id || !client_secret || !refresh_token || !folder) {
      // No connection in the secrets: the one of Ordo comes by itself, and its next visit copies this file.
      const link = checked(await admin.from("ordo_drive_links").select("account,seen_at").eq("user_id", user.id).maybeSingle()) as { account: string | null; seen_at: string | null } | null;
      if (!link?.account || !link.seen_at) return json({ status: "not_configured" });
      return json({ status: Date.now() - Date.parse(link.seen_at) > DAY ? "authorization_failed" : "on_its_way" });
    }
    const oauth = await fetch("https://oauth2.googleapis.com/token", { method: "POST",
      body: new URLSearchParams({ client_id, client_secret, refresh_token, grant_type: "refresh_token" }),
    });
    const access = oauth.ok ? (await oauth.json()).access_token : null;
    if (typeof access !== "string") return json({ status: "failed" }, 502);
    const { data: blob } = await scoped.storage.from(BUCKET).download(path);
    if (!blob || !blob.size) return json({ status: "failed" }, 422);
    return json({ status: "backed_up", backed_up_at: await copyToDrive({ path, filename: (file as { filename: string }).filename, blob }, folder, receipt, access, toolsFor(user.id)) });
  } catch {
    // Do not leak credentials, filenames or provider error bodies.
    return json({ status: "failed" }, 502);
  }
});
