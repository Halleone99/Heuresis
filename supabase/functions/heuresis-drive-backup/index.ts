import { createClient } from "npm:@supabase/supabase-js@2.57.4";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const env = (key: string) => Deno.env.get(key) || "";
const table = "heuresis_catalogue_drive_receipts";
const drive = "https://www.googleapis.com/drive/v3";
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ status: "failed" }, 405);
  try {
    const authorization = req.headers.get("authorization") || "";
    const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return json({ status: "unauthorized" }, 401);
    const url = env("SUPABASE_URL");
    const scoped = createClient(url, env("SUPABASE_ANON_KEY"), {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: identityError } = await scoped.auth.getUser(token);
    if (identityError || !user) return json({ status: "unauthorized" }, 401);
    // Single-owner backup: never send other users' documents to this Drive.
    if (!env("HEURESIS_DRIVE_OWNER") || user.id !== env("HEURESIS_DRIVE_OWNER")) return json({ status: "not_configured" });
    const { path } = await req.json();
    if (typeof path !== "string" || !path.startsWith(user.id + "/") ||
      !/^[0-9a-f-]{36}\/[0-9a-f-]{36}$/i.test(path)) return json({ status: "failed" }, 400);
    const { data: file, error: fileError } = await scoped.rpc("heuresis_catalogue_saved_files").eq("path", path).maybeSingle();
    if (fileError || !file) return json({ status: "not_found" }, 404);
    const admin = createClient(url, env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false, autoRefreshToken: false } });
    const readReceipt = () => admin.from(table).select("drive_id,backed_up_at").eq("path", path).eq("user_id", user.id).maybeSingle();
    let { data: receipt, error: receiptError } = await readReceipt();
    if (receiptError) throw receiptError;
    if (receipt?.backed_up_at) return json({ status: "backed_up", backed_up_at: receipt.backed_up_at });
    const clientId = env("HEURESIS_DRIVE_CLIENT_ID"), clientSecret = env("HEURESIS_DRIVE_CLIENT_SECRET");
    const refresh = env("HEURESIS_DRIVE_REFRESH_TOKEN"), folder = env("HEURESIS_DRIVE_FOLDER_ID");
    if (!clientId || !clientSecret || !refresh || !folder) return json({ status: "not_configured" });
    const oauth = await fetch("https://oauth2.googleapis.com/token", { method: "POST",
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refresh, grant_type: "refresh_token" }),
    });
    if (!oauth.ok) return json({ status: "failed" }, 502);
    const { access_token } = await oauth.json();
    if (typeof access_token !== "string") return json({ status: "failed" }, 502);
    const headers = { Authorization: "Bearer " + access_token };
    const { data: blob, error: downloadError } = await scoped.storage.from("heuresis-catalogue-files").download(path);
    if (downloadError || !blob || !blob.size || blob.size > 25 * 1024 * 1024) return json({ status: "failed" }, 422);
    if (!receipt) {
      const generated = await fetch(drive + "/files/generateIds?count=1&space=drive", { headers });
      if (!generated.ok) return json({ status: "failed" }, 502);
      const id = (await generated.json()).ids?.[0];
      if (typeof id !== "string") return json({ status: "failed" }, 502);
      const reserved = await admin.from(table).upsert({ path, user_id: user.id, drive_id: id }, { onConflict: "path", ignoreDuplicates: true });
      if (reserved.error) throw reserved.error;
      const result = await readReceipt();
      if (result.error || !result.data) throw new Error("No receipt");
      receipt = result.data;
    }
    const id = receipt.drive_id;
    const source = path.split("/")[1];
    const fields = "id,size,trashed,appProperties,parents";
    const lookup = () => fetch(drive + "/files/" + encodeURIComponent(id) + "?fields=" + fields, { headers });
    let existing = await lookup();
    if (existing.status === 404) {
      // Resumable upload supports the full existing 25 MB file limit.
      const init = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=" + fields, {
        method: "POST", headers: { ...headers, "Content-Type": "application/json",
          "X-Upload-Content-Type": "application/octet-stream", "X-Upload-Content-Length": String(blob.size) },
        body: JSON.stringify({ id, name: file.filename, parents: [folder], appProperties: { heuresisSource: source } }),
      });
      if (init.ok) {
        const location = init.headers.get("location");
        if (!location || new URL(location).origin !== "https://www.googleapis.com") return json({ status: "failed" }, 502);
        const upload = await fetch(location, { method: "PUT", headers: { ...headers, "Content-Type": "application/octet-stream" }, body: blob });
        if (!upload.ok && upload.status !== 409) return json({ status: "failed" }, 502);
      } else if (init.status !== 409) return json({ status: "failed" }, 502);
      existing = await lookup();
    }
    if (!existing.ok) return json({ status: "failed" }, 502);
    const confirmed = await existing.json();
    if (confirmed.id !== id || confirmed.trashed || Number(confirmed.size) !== blob.size ||
      confirmed.appProperties?.heuresisSource !== source || !confirmed.parents?.includes(folder)) return json({ status: "failed" }, 502);
    const backed_up_at = new Date().toISOString();
    const update = await admin.from(table).update({ backed_up_at }).eq("path", path).eq("user_id", user.id);
    if (update.error) throw update.error;
    return json({ status: "backed_up", backed_up_at });
  } catch {
    // Do not leak credentials, filenames or provider error bodies.
    return json({ status: "failed" }, 502);
  }
});
