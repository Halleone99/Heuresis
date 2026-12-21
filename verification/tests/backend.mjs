// A complete, separate Heuresis (database, API, storage, app) for suites that need their own copy.
import { execFileSync, spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

export const here = fileURLToPath(new URL("..", import.meta.url));
export const USER = "11111111-1111-4111-8111-111111111111";
/** The app to test: this checkout, or another one to show that a test detects an earlier fault. */
const APP = process.env.HEURESIS_APP ?? `${here}..`;
const HOST = process.env.PGHOST ?? "/tmp", PORT = process.env.PGPORT ?? "54329";
const SECRET = "local-heuresis-test-secret-at-least-32-chars";

export const sqlOn = (database) => (query) => execFileSync("psql", ["-h", HOST, "-p", PORT, "-U", "postgres", "-d", database, "-v", "ON_ERROR_STOP=1", "-At", "-c", query], { encoding: "utf8", maxBuffer: 1 << 28 }).trim();
export const databaseUrl = (database) => `postgres://postgres@localhost:${PORT}/${database}?host=${encodeURIComponent(HOST)}`;
export function buildDatabase(kind, name, user = USER) {
  execFileSync("bash", [`${here}build-db.sh`, kind, name, user], { stdio: ["ignore", "ignore", "ignore"] });
}
export function serviceKey() {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const body = `${part({ alg: "HS256", typ: "JWT" })}.${part({ role: "service_role", exp: Math.floor(Date.now() / 1000) + 86400 })}`;
  return `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`;
}

const running = new Set();
process.on("exit", () => running.forEach((stop) => stop()));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => process.exit(1));
async function answers(url, what) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try { if ((await fetch(url)).status < 500) return; } catch { /* not yet */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`${what} did not start`);
}

/** `index` keeps the ports of several copies apart. */
export async function startHeuresis(database, { index, user = USER, app = true }) {
  const [rest, api, web] = [3100 + index, 54400 + index, 1500 + index];
  const storage = `${here}storage-${database}`;
  rmSync(storage, { recursive: true, force: true }); mkdirSync(storage, { recursive: true });
  const conf = `${here}.${database}.postgrest.conf`;
  writeFileSync(conf, `db-uri = "postgres://authenticator:authpass@localhost:${PORT}/${database}?host=${HOST}"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${SECRET}"\nserver-port = ${rest}\nserver-host = "127.0.0.1"\ndb-pool = 10\n`);
  const children = [
    spawn("./postgrest", [conf], { cwd: here, stdio: "ignore" }),
    spawn(process.execPath, ["gateway.mjs"], { cwd: here, stdio: "ignore", env: { ...process.env, GATEWAY_PORT: String(api), POSTGREST_URL: `http://127.0.0.1:${rest}`, STORAGE_DIR: storage, STORAGE_DB: database, TEST_USER_ID: user, JWT_SECRET: SECRET } }),
    ...(app ? [spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--port", String(web), "--strictPort"], { cwd: APP, stdio: "ignore", env: { ...process.env, VITE_SUPABASE_URL: `http://localhost:${api}`, VITE_SUPABASE_PUBLISHABLE_KEY: "local" } })] : []),
  ];
  const stop = () => { children.forEach((child) => child.kill()); running.delete(stop); rmSync(conf, { force: true }); };
  running.add(stop);
  await answers(`http://localhost:${api}/rest/v1/`, "The test API");
  if (app) await answers(`http://localhost:${web}/`, "The app");
  return { database, sql: sqlOn(database), apiUrl: `http://localhost:${api}`, appUrl: `http://localhost:${web}/`, storage, stop };
}

export async function openApp(backend, { context: options = {}, init, initArg, signIn = true } = {}) {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, ...options });
  if (init) await context.addInitScript(init, initArg);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  if (signIn) {
    await page.goto(backend.appUrl);
    await page.fill("input[type=email]", "thomas@example.test");
    await page.fill("input[type=password]", "heuresis");
    await page.click("button[type=submit]");
    await page.waitForSelector(".heuresis-section-sidebar", { timeout: 60000 });
  }
  return { browser, context, page, errors };
}

/** Puts a file into the test storage, the way the app's own uploads arrive there. */
export async function upload(backend, bucket, path, bytes, type, metadata) {
  const response = await fetch(`${backend.apiUrl}/storage/v1/object/${bucket}/${USER}/${path}`, { method: "POST", body: bytes,
    headers: { authorization: `Bearer ${serviceKey()}`, "content-type": type, ...(metadata ? { "x-metadata": Buffer.from(JSON.stringify(metadata)).toString("base64") } : {}) } });
  if (!response.ok) throw new Error(`${path} was not stored: ${await response.text()}`);
}

let failures = 0;
export function check(condition, message, detail) {
  if (condition) console.log(`  ✓ ${message}`);
  else { failures += 1; process.exitCode = 1; console.log(`  ✗ ${message}${detail === undefined ? "" : `\n      ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`); }
  return Boolean(condition);
}
export async function runScenarios(scenarios) {
  const filter = process.argv[2]?.toLowerCase();
  for (const [name, run] of scenarios) {
    if (filter && !name.toLowerCase().includes(filter)) continue;
    console.log(name);
    try { await run(); } catch (error) { check(false, `${name} stopped`, String(error.stack ?? error).slice(0, 900)); }
  }
  console.log(failures ? `${failures} checks failed.` : "All checks passed.");
  process.exit(process.exitCode ?? 0);
}
