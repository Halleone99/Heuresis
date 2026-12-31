import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const css = readFileSync("src/theme/palettes.css", "utf8");
const html = readFileSync("index.html", "utf8");
const js = readFileSync("src/lib/theme.ts", "utf8");
const expected = ["slate", "neutral"];
// Designs with their own colours: one fixed mode each.
const ownColours = [["nocturne", "dark"], ["ledger", "light"]];
const keys = ["ws-page", "ws-surface", "ws-raised", "ws-sunken", "ws-ink", "ws-text", "ws-muted", "ws-accent", "ws-primary", "ws-on-primary", "ws-card", "ws-card-secondary"];
function luminance(hex) {
  const values = hex.slice(1).match(/.{2}/g).map((value) => parseInt(value, 16) / 255)
    .map((value) => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
  return values[0] * .2126 + values[1] * .7152 + values[2] * .0722;
}
function ratio(a, b) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
}
let combinations = 0;
// Classic's palettes are light only since 2026-12-31: Nocturne is the one dark mode.
const combos = [...expected.map((palette) => [palette, "light"]), ...ownColours];
for (const palette of expected) assert.ok(!css.includes(':root[data-palette="' + palette + '"][data-theme="dark"]'), `${palette} must not keep an unreachable dark palette`);
for (const [palette, mode] of combos) {
  const re = new RegExp('\\[data-(?:palette|design)-preview="' + palette + '"\\]\\s*\\{([^}]+)\\}');
  const start = css.indexOf(':root[data-palette="' + palette + '"][data-theme="' + mode + '"],');
  const match = start >= 0 ? css.slice(start, css.indexOf("}", start) + 1).match(re) : null;
  assert.ok(match, `Missing ${palette}/${mode}`);
  const tokens = Object.fromEntries([...match[1].matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/gi)].map((item) => [item[1], item[2]]));
  for (const key of keys) assert.ok(tokens[key], `Missing ${key} in ${palette}/${mode}`);
  for (const [foreground, background, minimum] of [
    ["ws-ink", "ws-surface", 7], ["ws-text", "ws-surface", 7],
    ["ws-muted", "ws-sunken", 4.5], ["ws-muted", "ws-surface", 4.5], ["ws-accent", "ws-sunken", 4.5],
    ["ws-on-primary", "ws-primary", 7],
    ["ws-ink", "ws-card", 7], ["ws-text", "ws-card", 4.5], ["ws-muted", "ws-card-secondary", 4.5],
  ]) {
    const value = ratio(tokens[foreground], tokens[background]);
    assert.ok(value >= minimum, `${palette}/${mode}: ${foreground} on ${background} is ${value.toFixed(2)}:1`);
  }
  const pageLightness = luminance(tokens["ws-page"]);
  const cardLightness = luminance(tokens["ws-surface"]);
  const raisedLightness = luminance(tokens["ws-raised"]);
  assert.ok(pageLightness < cardLightness && cardLightness < raisedLightness,
    `${palette}/${mode}: require frame → workspace → card → raised luminance ordering`);
  if (mode === "dark") {
    assert.ok(cardLightness - pageLightness >= .009,
      `${palette}/dark: reading surface must be visibly lighter than workspace`);
    assert.ok(raisedLightness - cardLightness >= .012,
      `${palette}/dark: controls must be visibly lifted above reading cards`);
  }
  combinations++;
}
for (const key of ["heuresis.theme.v1", "heuresis.palette.v1", "heuresis.design.v1"]) {
  assert.ok(html.includes(key), `Pre-paint script missing ${key}`);
  assert.ok((js + readFileSync("src/lib/workspaceMemory.ts", "utf8")).includes(key), `Appearance logic missing ${key}`);
}


for (const design of ["classic", "refined", "nocturne", "ledger"]) {
  assert.ok(html.includes(`"${design}"`), `Pre-paint script must support ${design}`);
  assert.ok(js.includes(`id: "${design}"`), `Design choices must support ${design}`);
}
for (const retired of ["aperture", "forma", "studio", "forest", "sepia", "editorial", "atelier", "aegean", "marigold"]) {
  assert.ok(!js.includes(`id: "${retired}"`), `${retired} is retired and must not be offered in Settings`);
  assert.ok(!/\[[^\]]*"slate"[^\]]*\]\.includes\(saved\)/.test(html) || !html.match(/\[[^\]]*"slate"[^\]]*\]\.includes\(saved\)/)[0].includes(`"${retired}"`),
    `${retired} is retired and must not be restored before paint`);
}

const files = {
  palette: css,
  chrome: readFileSync("src/theme/chrome.css", "utf8"),
  capture: readFileSync("src/popup-system.css", "utf8"),
  related: readFileSync("src/components/related.css", "utf8"),
  study: readFileSync("src/topic-elegance-pass.css", "utf8"),
  sort: readFileSync("src/components/sort.css", "utf8"),
  account: readFileSync("src/App.tsx", "utf8"),
  auth: readFileSync("src/auth.css", "utf8"),
};
for (const mode of ["light", "dark"]) {
  const start = css.indexOf(':root[data-theme="' + mode + '"] {');
  const block = css.slice(start, css.indexOf("}", start));
  assert.ok(block.includes("--ws-scrim:"), `Missing dialog scrim for ${mode}`);
}
assert.match(css, /--ws-on-chrome-accent:/, "Chrome buttons have a foreground token");
assert.match(files.chrome, /\.desktop-account-popover :is\(button,button span,button svg\)/, "Account popover must override dark chrome text");
assert.match(css, /:is\(input,textarea,select\)::placeholder \{ color:var\(--ws-muted\); opacity:1; \}/, "Input placeholder contrast");
assert.match(files.capture, /capture-slot textarea::placeholder \{ color: var\(--ws-muted\)/, "Capture placeholder contrast");
assert.doesNotMatch(files.capture, /(?:^|[;{])\s*color:\s*var\(--ws-line(?:-strong)?\)/m, "Capture separators must not use border tokens as text");
assert.doesNotMatch(files.related, /#[0-9a-f]{3,8}\b/i, "Related editor must use palette or semantic tokens");
assert.match(files.auth, /\.auth-form input \{/, "Sign-in form inputs must be styled");
assert.doesNotMatch(files.auth, /#[0-9a-f]{3,8}\b/i, "Sign-in takes every colour from the active design");
for (const key of ["heuresis.followSystem.v1"]) {
  assert.ok(html.includes(key), `Pre-paint script missing ${key}`);
  assert.ok(js.includes(key), `Appearance logic missing ${key}`);
}
assert.match(files.sort, /\.sort-backdrop\{[^}]*background:var\(--ws-scrim\)/, "Sort modal must use a neutral scrim");
assert.match(files.study, /\.sort-command b \{[^}]*color: var\(--ws-on-primary\)/, "Sort badge must use contrast-safe text");
const main = readFileSync("src/main.tsx", "utf8");
const cssImports = [...main.matchAll(/^import ["'](\.\/[^"']+\.css)["'];?$/gm)].map((m) => m[1]);
assert.equal(cssImports.at(-1), "./theme/chrome.css", "Canonical chrome must be the last CSS import");
for (const file of ["library-home-modern.css", "library-shell-elegance.css", "desktop-density-pass.css"]) {
  const old = readFileSync("src/" + file, "utf8");
  assert.doesNotMatch(old, /(?:^|\n)\.desktop-chrome\s*\{/, file + " still owns duplicated header styles");
}
assert.doesNotMatch(readFileSync("src/components/workspace/workspace.css", "utf8"), /\.hw-theme-row/, "Obsolete account theme controls should be removed");
assert.match(files.chrome, /\.desktop-account-popover \{/, "Account popover appearance must be defined by shared chrome");
assert.match(files.chrome, /--ws-chrome-accent/, "Header uses the selected palette accent");
console.log(`Appearance: ${combinations} palette/mode token-contrast checks and canonical header integration checks passed.`);
