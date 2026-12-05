// Renders the Study home in every interface design so design work can be judged without an account.
// Usage: node scripts/preview-designs.mjs  →  test-output/designs/<design>-<palette>-<mode>-<width>.png
import { readFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";

function cssImports(file, directory) {
  return [...readFileSync(file, "utf8").matchAll(/^import\s+["'](\.\/[^"']+\.css)["'];?$/gm)]
    .map((match) => resolve(directory, match[1]));
}
const css = cssImports("src/main.tsx", "src").map((file) => readFileSync(file, "utf8")).join("\n");

const icon = (d) => `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const sections = [["Overview", "M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z"], ["Study", "M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5"],
  ["Notebook", "M5 3h12a2 2 0 0 1 2 2v16H7a2 2 0 0 1-2-2z"], ["Mistake Log", "M12 3 2 20h20zM12 9v5"], ["Reading", "M2 5h7a3 3 0 0 1 3 3v12a2 2 0 0 0-2-2H2zM22 5h-7a3 3 0 0 0-3 3v12"],
  ["Catalogue", "M4 4h4v16H4zM10 4h4v16h-4z"], ["Captures", null], ["Docs", "M6 3h9l4 4v14H6z"], ["Polysemy", "M4 6h10M9 4v2c0 5-3 9-6 10"]];
const raw = [[14, 30, 60], [10, 22, 71], [18, 26, 58], [0, 12, 40], [12, 28, 66], [20, 31, 80], [8, 18, 52], [16, 24, 70], [12, 30, 61], [22, 34, 74], [6, 14, 38], [15, 29, 69], [18, 33, 88], [8, 21, 16]];
const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Today"];
const max = Math.max(...raw.map((day) => day[0] + day[1] + day[2]));
const chart = raw.map(([n, l, r], index) => `<div class="sh-chart-column${index === 7 ? " divider" : ""}${index === 13 ? " today" : ""}" tabindex="0">
  <span class="sh-chart-count">${n + l + r}</span>
  <span class="sh-chart-bar" style="height:${Math.max(6, (n + l + r) / max * 100)}%">${r ? `<i class="r" style="flex:${r}"></i>` : ""}${l ? `<i class="l" style="flex:${l}"></i>` : ""}${n ? `<i class="n" style="flex:${n}"></i>` : ""}</span>
  <span class="sh-weekday">${names[index]}</span></div>`).join("");
const stage = (id, label, count, done) => `<button type="button" role="radio" aria-checked="${id === "new"}" class="sh-stage tone-${id}${id === "new" ? " on" : ""}" style="flex-grow:1">
  <span class="sh-stage-label"><i class="sh-dot"></i><span class="sh-stage-name">${label}</span><strong>${count}</strong><small>left today</small></span>
  <i class="sh-stage-track" style="background:linear-gradient(to right, var(--tone) ${done}%, color-mix(in srgb, var(--tone) 15%, transparent) ${done}%)"></i></button>`;
const topic = (title, cards, counts, action, chosen) => `<div class="study-desk-topic${chosen ? " chosen" : ""}"><div class="study-desk-topic-copy"><strong>${title}</strong><small>${cards}</small></div>
  <div class="study-desk-counts">${["new", "learn", "review"].map((s, i) => `<span class="${s}"><i></i>${counts[i]}</span>`).join("")}</div>
  <button type="button" class="study-desk-action${action === "Resume" ? " resume" : ""}">${action}</button></div>`;
const mini = (glyph, title, cards, counts) => `<button type="button" class="study-desk-mini"><span class="study-desk-mini-glyph">${glyph}</span>
  <span class="study-desk-mini-body"><strong>${title}</strong><small>${cards}</small><span class="study-desk-mini-track">${["new", "learn", "review"].map((s, i) => `<i class="${s}" style="flex-grow:${counts[i]}"></i>`).join("")}</span></span>›</button>`;

const page = `<div class="heuresis-desktop" data-section="study" data-sidebar="full">
<header class="desktop-chrome">
  <button class="desktop-wordmark"><span class="desktop-brand-mark"><svg viewBox="0 0 34 34"><circle cx="17" cy="17" r="12" fill="none" stroke="currentColor" stroke-width="1.6"/></svg></span><span class="desktop-wordmark-name">Heuresis</span></button>
  <button type="button" class="desktop-action hw-sidebar-header-toggle">${icon("M3 4h18v16H3zM9 4v16")}</button>
  <nav class="desktop-nav-group"><button class="desktop-nav-item active">${icon("M3 11l9-8 9 8v10H3z")} Home</button><button class="desktop-nav-item">${icon("M2 5h7a3 3 0 0 1 3 3v12")} All cards</button><button class="desktop-nav-item">${icon("M9 15l6-6")} Connections</button><button class="desktop-nav-item">${icon("M3 6h7l2 2h9v11H3z")} Collections</button></nav>
  <span class="desktop-spacer"></span>
  <div class="desktop-header-actions"><button type="button" class="desktop-action hw-sync-indicator" data-sync-tone="synced"><span class="hw-sync-dot"></span></button>
    <button type="button" class="desktop-action desktop-search-action">${icon("M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4")}</button>
    <details class="desktop-account-menu"><summary><span class="desktop-account-avatar">H</span></summary></details></div>
</header>
<nav class="mobile-study-subnav" aria-label="Study pages"><button type="button" aria-current="page">Home</button><button type="button">All cards</button><button type="button">Connections</button><button type="button">Collections</button></nav>
<div class="heuresis-workspace-layout">
  <aside class="heuresis-section-sidebar"><nav class="hw-sections">${sections.map(([label, d]) => `<button type="button" class="${label === "Study" ? "active" : ""}">${d ? icon(d) : '<span class="capture-mark">C</span>'}<span>${label}</span>${label === "Captures" ? '<span class="q-nav-badge">7</span>' : ""}</button>`).join("")}</nav>
    <div class="hw-sidebar-capture-position"><button type="button" class="hw-sidebar-capture">${icon("M20 4 9 15l-2 5 5-2L23 7")}</button></div></aside>
  <main class="desktop-content is-study">
  <section class="library-page intelligent-library">
    <header class="intelligent-library-head"><div class="library-head-copy"><div class="study-knowledge-heading"><h1>Study<span>.</span></h1>
      <div class="study-knowledge-select"><button type="button" class="study-knowledge-trigger"><span class="study-knowledge-dot"></span><span class="study-knowledge-label">Languages</span></button></div></div></div></header>
    <div class="study-workspace">
      <section class="study-home">
        <div class="sh-top"><div class="sh-picker"><button type="button" class="sh-picker-trigger"><span class="sh-picker-glyph">中</span><span class="sh-picker-text"><strong>All subjects</strong></span></button></div>
          <div class="sh-stage-bar" role="radiogroup">${stage("new", "New", 12, 40)}${stage("learn", "Learn", 34, 62)}${stage("review", "Review", 86, 18)}</div>
          <div class="sh-start-area"><button class="sh-start" type="button">▶ Start</button></div></div>
        <div class="sh-statistics"><div class="sh-stats-head"><span class="sh-scope-chip">All stages</span><span class="sh-stats-summary"><strong>1,284</strong> cards · <strong>91.7</strong> a day</span><span class="sh-head-grow"></span>
          <div class="sh-date-nav"><button type="button">‹</button><span>22 Nov – 5 Dec</span><button type="button" disabled>›</button></div>
          <button type="button" class="sh-all on" aria-pressed="true">All</button>
          <div class="sh-view-switch"><button type="button" aria-pressed="true" class="on">Activity</button><button type="button">Today</button><button type="button">Quality</button></div></div>
          <div class="sh-chart all">${chart}</div>
          <div class="sh-chart-foot sh-chart-legend"><span><i class="n"></i>New 199</span><span><i class="l"></i>Learn 352</span><span><i class="r"></i>Review 733</span></div>
          <div class="sh-week-captions"><span>Previous 7 days · 586 cards</span><span>Last 7 days · 698 cards · up 19%</span></div></div>
      </section>
      <div class="library-desk study-desk">
        <section class="study-desk-feature"><span class="study-desk-ghost">中</span><span class="study-desk-eyebrow">CONTINUE</span>
          <div class="study-desk-heading"><button type="button" class="study-desk-title">Mandarin Chinese</button><span class="study-desk-opened"><i></i>Last opened 2 hours ago</span></div>
          <div class="study-desk-topics">${topic("HSK 4 · Verbs of motion", "240 cards · New · 12 of 40 left", [12, 9, 31], "Resume", true)}${topic("Chengyu", "118 cards", [0, 6, 22], "Study")}${topic("Measure words", "76 cards", [0, 2, 14], "Study")}</div></section>
        <aside class="study-desk-side"><span class="study-desk-eyebrow">OTHER COLLECTIONS</span><div class="study-desk-others">
          ${mini("Ж", "Russian", "412 cards · opened yesterday", [8, 9, 33])}${mini("Λ", "Ancient Greek", "186 cards", [2, 4, 13])}${mini("L", "Latin", "97 cards", [1, 1, 8])}
          <button type="button" class="study-desk-new">+ New collection</button></div></aside>
      </div>
    </div>
  </section></main></div>
<nav class="mobile-workspace-nav" aria-label="Heuresis sections"><div class="q-mobile-scroll">${sections.filter(([label]) => label !== "Captures").map(([label, d]) => `<button type="button" class="${label === "Study" ? "is-active" : ""}">${icon(d).replace('width="16" height="16"', 'width="20" height="20"')}<span>${label === "Mistake Log" ? "Mistakes" : label}</span></button>`).join("")}</div>
  <button type="button" class="q-mobile-pinned"><span class="capture-mark">C</span><span>Captures</span><b class="q-nav-badge">7</b></button></nav></div>`;

const combos = (process.argv[2] ? process.argv.slice(2) : [
  "classic/slate/dark", "refined/slate/dark", "classic/slate/light", "classic/neutral/dark", "classic/neutral/light",
  "nocturne/nocturne/dark", "ledger/ledger/light",
]).map((item) => item.split("/"));
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH });
try {
  mkdirSync("test-output/designs", { recursive: true });
  for (const [width, height] of [[1440, 980], [412, 915]]) {
    const phone = width < 600;
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone });
    const view = await context.newPage();
    for (const [design, palette, mode] of combos) {
      await view.setContent(`<!doctype html><html data-theme="${mode}" data-palette="${palette}" data-design="${design}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body>${page}</body></html>`);
      await view.evaluate(() => document.fonts.ready);
      await view.screenshot({ path: `test-output/designs/${design}-${palette}-${mode}-${width}.png`, fullPage: !phone });
    }
    await context.close();
  }
  console.log(`Saved ${combos.length * 2} design previews to test-output/designs.`);
} finally {
  await browser.close();
}
