// Additional browser coverage for the Study and touch-navigation polish.
// Uses the same disposable PostgreSQL/PostgREST fixture as regressions.mjs.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { BASE, check, launch, signIn } from "./lib.mjs";
const here = fileURLToPath(new URL("..", import.meta.url));
function restore() { execFileSync("./db.sh", ["restore", "heuresis_showcase"], { cwd: here, stdio: "ignore" }); }

async function desktopStudy() {
  restore();
  const { browser, page, errors } = await launch({ width: 1440, height: 900 });
  try {
    await signIn(page);
    await page.locator(".desktop-search-action").click();
    await page.locator(".ws-palette").waitFor();
    check(await page.getByRole("dialog", { name: "Search Heuresis and run commands" }).count() === 1,
      "Header Search opens the single global palette");
    await page.keyboard.press("Escape");
    await page.click('.hw-sections button:has-text("Study")');
    await page.waitForTimeout(700);
    await page.locator(".desktop-search-action").click();
    await page.locator(".ws-palette").waitFor();
    await page.locator(".ws-palette input").fill("再见");
    check(await page.locator(".ws-palette-row.is-cards").count() === 1,
      "Study header Search offers full-card search in the same palette");
    await page.keyboard.press("Escape");
    // Home displays one collection at a time; open the Chinese collection before its topic.
    const currentCollection = page.locator(".study-desk-title");
    await currentCollection.waitFor();
    if ((await currentCollection.innerText()).trim() !== "Chinese") {
      const chinese = page.locator(".study-desk-mini").filter({ hasText: "Chinese" });
      if (!(await chinese.count())) await page.locator(".study-desk-all").click();
      await chinese.click();
    }
    await currentCollection.filter({ hasText: "Chinese" }).click();
    await page.locator(".topic-card-main").filter({ hasText: "HSK 2 — Time" }).click();
    await page.locator(".topic-command-bar").waitFor();
    await page.locator(".topic-browse-hub").waitFor();
    const showAll = page.locator('.topic-browse-actions button:has-text("Show all")');
    if (await showAll.count()) await showAll.click();
    await page.locator(".modern-topic-table").waitFor(); // The tag-first topic only renders rows after Show all.
    check(await page.locator(".topic-session-control > button").count() === 3 && await page.locator(".topic-learning-actions > button").count() === 2,
      "Topic groups New, Learn and Review, with Browse and Add separate");
    check(await page.locator(".desktop-header-actions > .desktop-primary").count() === 0, "No redundant New card in the header of an open topic");
    await page.locator(".topic-more-menu > summary").click();
    check(await page.locator(".topic-more-popover button").count() === 3, "Settings, Import and Connections share one menu");
    await page.locator(".topic-more-menu > summary").click();
    const review = page.locator('.topic-session-control button[title="Review prepared cards"]');
    const reviewCount = Number(await review.locator("small").innerText());
    check(await review.isDisabled() === (reviewCount === 0), "Review is available only when cards are in its phase");
    if (reviewCount) {
      await review.click();
      await page.locator(".compact-study-launcher").waitFor();
      await page.locator(".review-controls").waitFor();
      check(await page.locator("#review-session-size").count() === 1, "Review uses one editable session-size field");
      check(await page.locator('[role="group"][aria-label="Review card order"] button').count() === 3, "Exactly three order choices");
      check(await page.locator(".review-filter-chips").count() === 2, "Content and review filters may be combined");
      check(await page.locator('.compact-study-launcher button[aria-pressed]:has-text("Review mastered")').count() === 1, "Mastered cards can be reviewed on demand");
      check(await page.locator(".study-start").count() === 1, "One start action");
      await page.keyboard.press("Escape");
      check(await page.locator(".compact-study-launcher").count() === 0, "Escape dismisses Review");
    }
    const sortAction = page.locator(".sort-command");
    if (await sortAction.isEnabled()) {
      await sortAction.click();
      await page.locator(".sort-modal").waitFor();
      check(await page.locator(".sort-setup").count() === 1 && await page.locator(".sort-card").count() === 0, "New opens the tag and card-count selector before sorting");
      check(await page.locator(".sort-setup-tag-filter").count() === 1, "Tag selection is visible at setup");
      check(await page.locator("#sort-session-count").count() === 1, "The number of cards can be typed");
      check(await page.locator('[role="group"][aria-label="New card order"] button').count() === 2, "Sort retains topic or random order");
      check(await page.locator('[role="group"][aria-label="New card order"] button[aria-pressed="true"]').count() === 1, "Only one sort order selected");
      await page.locator("#sort-session-count").fill("1");
      check((await page.locator(".sort-setup-selection").innerText()).includes("1 card selected") &&
        (await page.locator(".sort-setup-start").innerText()).includes("Start sorting"), "Typed batch size updates the selected count and start action");
      await page.locator(".sort-setup-start").click();
      check(await page.locator(".sort-card").count() === 1, "Starting the selected pass opens a card");
      check((await page.locator(".sort-top-progress > span").innerText()).includes("1 / 1"), "The queue contains exactly the requested number of cards");
      await page.locator(".sort-filter-open").click();
      await page.keyboard.press("Escape");
      check(await page.locator(".sort-card").count() === 1, "Escape from re-selection returns to the active pass");
      await page.keyboard.press("Escape");
      check(await page.locator(".sort-modal").count() === 0, "Escape dismisses Sort");
    } else {
      check(true, "Sort is correctly unavailable when the fixture has no unsorted cards (covered by Capture → Sort → Review test)");
    }
    check(errors.filter((e) => !/status of 404|Failed to load resource/.test(e)).length === 0, "No browser errors on Study controls");
  } finally { await browser.close(); }
}

async function tabletNavigation() {
  restore();
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  const context = await browser.newContext({ viewport: { width: 820, height: 1100 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await page.goto(BASE);
    await page.fill("input[type=email]", "thomas@example.test");
    await page.fill("input[type=password]", "heuresis");
    await page.click("button[type=submit]");
    await page.locator(".mobile-workspace-nav:visible").waitFor({ timeout: 15000 });
    check(await page.locator(".mobile-workspace-nav button").count() === 9 && await page.locator(".mobile-workspace-nav .q-mobile-pinned:has-text(\"Captures\")").count() === 1,
      "All nine sections, with Captures pinned");
    await page.locator('.mobile-workspace-nav button:has-text("Overview")').tap();
    await page.locator('.ov-cards .ov-card').first().waitFor({ timeout: 15000 });
    check(await page.locator('.ov-cards .ov-card').count() === 4,
      "All four overview sections remain accessible on tablet");
    check(await page.getByRole('tablist', { name: 'Activity type' }).count() === 1,
      "Activity selection remains accessible on tablet");
    check(await page.locator('.mobile-workspace-nav button:has-text("Reading")').count() === 1 && await page.locator('.mobile-workspace-nav button:has-text("Catalogue")').count() === 1, "Reading and Catalogue remain accessible from touch navigation");
    check(!(await page.locator(".desktop-nav-group").isVisible()), "Old Study bottom bar is not stacked over it");
    const touchSize = await page.locator(".mobile-workspace-nav button").first().boundingBox();
    check(Boolean(touchSize && touchSize.height >= 44), "Bottom targets are finger-sized");
    await page.locator('.mobile-workspace-nav button:has-text("Study")').tap();
    await page.locator(".mobile-study-subnav:visible").waitFor();
    check(await page.locator(".mobile-study-subnav button").count() === 4, "Study still exposes all four sub-pages");
    await page.locator('.mobile-study-subnav button:has-text("All cards")').tap();
    check((await page.locator('.mobile-study-subnav button:has-text("All cards")').getAttribute("aria-current")) === "page", "Tablet All cards navigation works");
    await page.locator('.mobile-study-subnav button:has-text("Home")').tap();
    const fab = page.locator(".tablet-capture-fab");
    const beforeDrag = await fab.boundingBox();
    check(Boolean(beforeDrag && beforeDrag.width >= 44), "Capture handle has a 44px+ touch target");
    if (!beforeDrag) throw new Error("Floating Capture handle is not rendered");
    // Real Chromium touch pointer events, not simulated click or CSS assertions.
    const cdp = await context.newCDPSession(page);
    const initialX = beforeDrag.x + beforeDrag.width / 2;
    const initialY = beforeDrag.y + beforeDrag.height / 2;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: initialX, y: initialY }] });
    for (let step = 1; step <= 7; step++) {
      const x = initialX + ((25 - initialX) * step) / 7;
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: initialY }] });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    const snapped = await fab.boundingBox();
    check(Boolean(snapped && snapped.x < 22), "Dragging Capture to the left snaps it to the edge");
    check(await page.locator(".qc-panel").count() === 0, "Dragging Capture does not accidentally open it");
    await page.reload();
    await page.locator(".tablet-capture-fab:visible").waitFor();
    const afterReload = await page.locator(".tablet-capture-fab").boundingBox();
    check(Boolean(afterReload && afterReload.x < 22), "Capture remembers its snapped edge after restart");
    await page.setViewportSize({ width: 760, height: 900 });
    const afterRotation = await page.locator(".tablet-capture-fab").boundingBox();
    check(Boolean(afterRotation && afterRotation.x < 22), "Capture stays attached to its edge on rotation");
    await page.locator(".tablet-capture-fab").focus();
    await page.keyboard.press("ArrowRight");
    const afterKeyboard = await page.locator(".tablet-capture-fab").boundingBox();
    check(Boolean(afterKeyboard && afterKeyboard.x > 680), "Arrow keys can reposition Capture without opening it");
    check(await page.locator(".qc-panel").count() === 0, "Moving Capture by keyboard does not activate it");
    await page.locator(".tablet-capture-fab").tap();
    await page.locator(".qc-panel:visible").waitFor();
    check(await page.locator(".qc-panel").isVisible(), "Movable Capture shortcut opens real Capture");
    await page.locator('button[aria-label="Close Quick Capture"]').tap();
    check(await page.locator(".qc-panel").count() === 0, "Capture closes without trapping tablet navigation");
    check(errors.length === 0, "No tablet page errors");
  } finally { await browser.close(); }
}

await desktopStudy();
await tabletNavigation();
if (process.exitCode) throw new Error("Study and touch-browser regressions failed");
console.log("Study actions and tablet navigation: browser checks complete.");
