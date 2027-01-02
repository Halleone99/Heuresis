// The faults found in the audit of 21 December 2026, each as the learner would meet it,
// in a library of about 1,000 cards.   node tests/reliability.mjs [part of a name]
//   HEURESIS_APP=<other checkout>   runs the same checks against that version of the app
import { buildDatabase, check, openApp, runScenarios, startHeuresis, upload } from "./backend.mjs";

const NOTE_A2 = "e0000000-0000-4000-8000-0000000000a2"; // 以前 / 以后
const card = (topic, n) => `b0000000-0000-4000-8000-${String(topic * 1000 + n).padStart(12, "0")}`;
const RAW_DATABASE_TEXT = /violates|constraint|relation "|RPC|PGRST|knowledge_|heuresis_|HTTP 4/;
const DESKTOP = { viewport: { width: 1440, height: 900 } };

buildDatabase("library", "reliability");
const app = await startHeuresis("reliability", { index: 5 });
const { sql } = app;
await upload(app, "heuresis-catalogue-files", "doc-1", Buffer.from("%PDF-1.7 test"), "application/pdf", { filename: "Lingoda.pdf" });

const syncLabel = (page) => page.getAttribute(".hw-sync-indicator", "aria-label");
async function synced(page) { await page.waitForFunction(() => /Synced/.test(document.querySelector(".hw-sync-indicator")?.getAttribute("aria-label") ?? ""), null, { timeout: 60000 }); }
async function open(options) { const opened = await openApp(app, { context: DESKTOP, ...options }); opened.page.setDefaultTimeout(12000); await synced(opened.page); return opened; }
const go = async (page, digit) => { await page.keyboard.press(`Alt+Digit${digit}`); await page.waitForTimeout(500); };
const queue = (page) => page.evaluate(() => new Promise((resolve) => {
  const request = indexedDB.open("heuresis-offline-network-v1");
  request.onsuccess = () => { const all = request.result.transaction("queue").objectStore("queue").getAll(); all.onsuccess = () => resolve(all.result.map((row) => ({ url: row.url.split("/rest/v1/")[1], refused: row.rejected?.message ?? null }))); };
}));
async function openTopic(page, name) {
  await go(page, 2);
  if (await page.locator(".desktop-nav-item:has-text('Home')").count()) await page.locator(".desktop-nav-item:has-text('Home')").click();
  await page.locator(".study-desk-topic-open", { hasText: name }).first().click();
  await page.locator(".modern-card-title").first().waitFor();
}
async function editCard(page, word) {
  await page.getByPlaceholder("Search a word, meaning or tag…").fill(word);
  await page.locator(".modern-card-title", { hasText: word }).first().click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.locator(".card-editor-modal").waitFor();
}
async function openNote(page, query) {
  await page.keyboard.press("Control+KeyK");
  await page.waitForSelector(".ws-palette input");
  await page.keyboard.type(query); await page.waitForTimeout(400);
  await page.locator(".ws-palette-row:not(.is-command):not(.is-cards)").first().click();
  await page.waitForSelector(".nb-doc-title");
}
/** What Windows and the browser do when the learner comes back to the window. */
const refocus = (page) => page.evaluate(() => { window.dispatchEvent(new Event("blur")); window.dispatchEvent(new Event("focus")); document.dispatchEvent(new Event("visibilitychange")); });
const answered = async (page, choice) => { await page.locator(".ws-dialog").last().getByRole("button", { name: choice }).click(); await page.waitForTimeout(250); };
const asked = (page) => page.getByText("Discard what you entered?").count();

await runScenarios([
  ["1 a repeated mistake is recorded with Made again", async () => {
    const { browser, page, errors } = await open();
    const [id, attempt] = sql("select id||'~'||attempt from knowledge_records where kind='mistake' and deleted_at is null and coalesce(attempt,'')<>'' and body not like '%~%' order by id limit 1").split("~");
    const correction = sql(`select coalesce(correction,'') from knowledge_records where id='${id}'`);
    const before = sql(`select count(*) from knowledge_practice_events where record_id='${id}'`);
    const topic = sql(`select t.name from knowledge_records r join knowledge_topics t on t.id=r.topic_id where r.id='${id}'`);
    await go(page, 4);
    await page.click(".hc-add-button");
    await page.fill("textarea[aria-label='What you wrote']", attempt);
    const right = page.locator("textarea[aria-label=\"What's right\"]");
    await right.focus(); await page.waitForTimeout(200); await right.fill(correction);
    if (!(await page.locator(".hc-destination").innerText()).includes(topic)) {
      await page.click(".hc-destination"); await page.waitForTimeout(300); await page.keyboard.type(topic); await page.waitForTimeout(300);
      await page.getByText(topic, { exact: true }).last().click(); await page.waitForTimeout(300);
    }
    await page.click(".hc-addform button[type=submit]");
    await page.getByRole("button", { name: "Made again" }).click();
    await page.getByText("Recorded as made again.").waitFor({ timeout: 5000 });
    check(sql(`select count(*)||' '||max(source) from knowledge_practice_events where record_id='${id}' and source='repeated'`).endsWith("repeated") && Number(sql(`select count(*) from knowledge_practice_events where record_id='${id}'`)) === Number(before) + 1, "the occurrence is in the database once");
    check(!errors.length, "no page errors", errors);
    await browser.close();
  }],

  ["2 a refused change does not hold back the others", async () => {
    const { browser, context, page, errors } = await open();
    await openTopic(page, "Topic 8");
    const grades = () => Number(sql("select count(*) from heuresis_card_events where pack_id='a1000000-0000-4000-8000-000000000008' and event_type in ('again','hard','good','easy')"));
    const graded = grades();
    await page.locator(".topic-session-control button[title='Review prepared cards']").click();
    await page.locator("#review-session-size").fill("3");
    const popup = context.waitForEvent("page"); await page.click(".study-start");
    const review = await popup; await review.locator(".review-top-progress > span:first-child").waitFor({ timeout: 20000 }); await review.waitForTimeout(800);
    await openTopic(page, "Topic 10");
    await context.setOffline(true);
    // A tag change on a card that is deleted on another device meanwhile…
    await editCard(page, "词21");
    await page.locator(".card-editor-modal").getByText("Spoken").first().click();
    await page.locator(".card-editor-modal").getByRole("button", { name: /^Save/ }).first().click();
    await page.locator(".card-editor-modal").waitFor({ state: "detached" });
    // …then a second card, a note, a new capture and the same first card again.
    await editCard(page, "词23");
    await page.locator(".card-editor-modal textarea").last().fill("written offline");
    await page.locator(".card-editor-modal").getByRole("button", { name: /^Save/ }).first().click();
    await page.locator(".card-editor-modal").waitFor({ state: "detached" });
    await openNote(page, "以前 / 以后");
    await page.keyboard.press("e");
    await page.locator(".nb-doc-editor [contenteditable=true]").click();
    await page.keyboard.press("Control+End"); await page.keyboard.type(" OFFLINE-NOTE");
    await page.waitForTimeout(2500);
    // A review that was open when the connection went, finished offline.
    for (let n = 0; n < 3; n += 1) {
      await review.keyboard.press(" "); await review.locator(".review-ratings").waitFor();
      const shown = await review.locator(".review-top-progress > span:first-child").innerText().catch(() => "");
      await review.keyboard.press("3");
      await review.waitForFunction((before) => document.querySelector(".cosmos-summary") || document.querySelector(".review-top-progress > span:first-child")?.innerText !== before, shown); await review.waitForTimeout(300);
    }
    const waiting = await queue(page);
    check(waiting.length >= 4, "the changes wait on the device", waiting);
    sql(`delete from heuresis_cards where id='${card(10, 21)}'`);
    await context.setOffline(false);
    await page.waitForTimeout(500);
    await page.waitForFunction(() => !/Synchronising|Syncing/.test(document.querySelector(".hw-sync-indicator").getAttribute("aria-label")), null, { timeout: 60000 });
    for (let n = 0; n < 40 && !sql(`select body from knowledge_records where id='${NOTE_A2}'`).includes("OFFLINE-NOTE"); n += 1) await page.waitForTimeout(500);
    await page.waitForTimeout(1500);
    check(sql(`select body from knowledge_records where id='${NOTE_A2}'`).includes("OFFLINE-NOTE"), "the note reached the server");
    check(sql(`select note from heuresis_cards where id='${card(10, 23)}'`) === "written offline", "the other card reached the server");
    check(grades() === graded + 3, "the three review results reached the server, once each", [graded, grades()]);
    const left = await queue(page);
    check(left.length >= 1 && left.every((item) => item.refused), "only refused changes are left", left);
    check(!left.some((item) => RAW_DATABASE_TEXT.test(item.refused ?? "")), "the reason is in plain words", left);
    await page.click(".hw-sync-indicator"); await page.waitForSelector(".hw-sync-dialog");
    const dialog = await page.locator(".hw-sync-dialog").innerText();
    check(/refused/.test(dialog) && !RAW_DATABASE_TEXT.test(dialog), "the sync window explains it in plain words", dialog);
    await page.click('.hw-sync-dialog button:has-text("Review changes")', { timeout: 5000 });
    await page.waitForSelector(".held-recovery");
    const listed = await page.locator(".held-recovery").innerText();
    check(await page.locator(".held-recovery .legacy-recovery-entry").count() === left.length && /Card (details|tags)/.test(listed) && !RAW_DATABASE_TEXT.test(listed), "every refused change is listed for review", listed);
    const [file] = await Promise.all([page.waitForEvent("download"), page.locator(".held-recovery button").filter({ hasText: /back ?up|export|download/i }).first().click()]);
    check(Boolean(file.suggestedFilename()), "it can be saved to a file");
    for (const box of await page.locator(".held-recovery input[type=checkbox]").all()) await box.check();
    await page.locator(".held-recovery button.is-quiet").click(); await page.waitForTimeout(300);
    await page.locator(".ws-dialog .is-danger").last().click(); await page.waitForTimeout(1200);
    check(!(await queue(page)).length, "it can be discarded after the file was saved");
    await page.keyboard.press("Escape"); await page.waitForTimeout(500);
    check(!/problem|attention|review/i.test(await syncLabel(page)), "the sync indicator is calm again", await syncLabel(page));
    check(!errors.length, "no page errors", errors);
    await browser.close();
  }],

  ["2 an interrupted upload keeps the order and is tried again", async () => {
    const { browser, context, page } = await open();
    await openTopic(page, "Topic 10");
    await context.setOffline(true);
    await editCard(page, "词27");
    await page.locator(".card-editor-modal textarea").last().fill("after the outage");
    await page.locator(".card-editor-modal").getByRole("button", { name: /^Save/ }).first().click();
    await page.locator(".card-editor-modal").waitFor({ state: "detached" });
    // The network is back but the server answers with a fault: nothing is refused for good.
    await context.route(/\/rest\/v1\//, (route) => ["GET", "HEAD", "OPTIONS"].includes(route.request().method()) ? route.continue() : route.fulfill({ status: 503, contentType: "application/json", body: '{"message":"relation \\"heuresis_cards\\" is not reachable"}', headers: { "access-control-allow-origin": "*" } }));
    await context.setOffline(false);
    await page.waitForTimeout(5000);
    const waiting = await queue(page);
    check(waiting.length >= 1 && waiting.every((item) => !item.refused), "a server fault leaves the change waiting, not refused", waiting);
    await page.click(".hw-sync-indicator"); await page.waitForSelector(".hw-sync-dialog");
    const text = await page.locator(".hw-sync-dialog").innerText();
    check(!RAW_DATABASE_TEXT.test(text) && /tried again|try again/i.test(text), "and says so in plain words", text);
    await context.unroute(/\/rest\/v1\//);
    await page.locator(".hw-sync-dialog .is-primary").click();
    for (let n = 0; n < 40 && (await queue(page)).length; n += 1) await page.waitForTimeout(500);
    check(sql(`select note from heuresis_cards where id='${card(10, 27)}'`) === "after the outage", "the next synchronisation delivers it");
    await browser.close();
  }],

  ["3 a section that cannot be loaded does not empty the app", async () => {
    for (const [digit, name, file] of [[7, "Catalogue", "CatalogueSection"], [8, "Docs", "ArchiveSection"], [3, "Polysemy", "PolysemySection"]]) {
      const { browser, page } = await open();
      const pattern = new RegExp(`/${file}\\.tsx`);
      await page.route(pattern, (route) => route.fulfill({ status: 404, contentType: "text/html", body: "gone after a new release" }));
      await go(page, digit); await page.waitForTimeout(1500);
      check(await page.locator(".heuresis-section-sidebar").count() === 1, `${name}: the app stays on screen`);
      const panel = await page.locator("main [role=alert]").innerText({ timeout: 3000 }).catch(() => "");
      check(/could not be opened/.test(panel) && /Reload/.test(panel), `${name}: the page says what happened and what to do`, panel);
      await go(page, 2);
      check(await page.locator(".study-desk-topic-open").first().waitFor({ timeout: 5000 }).then(() => true, () => false), `${name}: other sections open`);
      await page.unroute(pattern);
      await go(page, digit);
      await page.getByRole("button", { name: "Try again" }).click({ timeout: 3000 }).catch(() => undefined);
      check(await page.locator("main h1").first().waitFor({ timeout: 15000 }).then(() => true, () => false) && !(await page.locator("main [role=alert]").count()), `${name}: Try again opens it, without a reload`);
      await browser.close();
    }
    const { browser, context, page } = await open();
    await context.setOffline(true);
    await go(page, 7); await page.waitForTimeout(1500);
    const panel = await page.locator("main [role=alert]").innerText({ timeout: 3000 }).catch(() => "");
    check(/Reconnect/.test(panel), "offline: a section not opened before says to reconnect", panel);
    await openTopic(page, "Topic 10").catch(() => undefined);
    check(await page.locator(".modern-card-title").count() > 0, "offline: Study still works");
    await context.setOffline(false); await go(page, 7);
    await page.getByRole("button", { name: "Try again" }).click({ timeout: 3000 }).catch(() => undefined);
    check(await page.getByText("Didactica").first().waitFor({ timeout: 15000 }).then(() => true, () => false), "after reconnecting the section opens");
    await browser.close();
  }],

  ["4 messages and Undo are above the article designer", async () => {
    const { browser, page } = await open();
    await go(page, 7);
    await page.getByText("Didactica").first().click(); await page.waitForTimeout(700);
    await page.locator(".ct-create", { hasText: "New article" }).click(); await page.waitForTimeout(800);
    await page.locator(".ws-dialog textarea").first().fill("# Wohnen\n\nEin erster Absatz.\n\nEin zweiter Absatz.");
    await page.getByRole("button", { name: "Create document" }).click();
    const paragraph = page.locator(".ct-live-page [data-block-id]", { hasText: "Ein zweiter Absatz." }).last();
    await paragraph.click(); await page.waitForTimeout(300);
    const blocks = () => page.locator(".ct-live-page [data-block-id]", { hasText: "Ein zweiter Absatz." }).count();
    const had = await blocks();
    await page.keyboard.press("Escape"); await page.waitForTimeout(200); await page.keyboard.press("Delete"); await page.waitForTimeout(500);
    const toast = page.locator(".ws-toast").last();
    await toast.waitFor({ timeout: 4000 });
    const onTop = () => toast.evaluate((element) => { const box = element.getBoundingClientRect(); const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2); return element.contains(top) && box.top >= 0 && box.bottom <= innerHeight; });
    check(await onTop(), "the message is visible over the full-screen designer", await toast.innerText());
    check(await blocks() < had, "a block was removed");
    await toast.getByRole("button", { name: "Undo" }).click({ timeout: 3000 }).catch(() => undefined); await page.waitForTimeout(500);
    check(await blocks() === had, "Undo brings it back");
    await browser.close();
  }],

  ["5 All cards stays in place while the app refreshes", async () => {
    const { browser, page, errors } = await open();
    await go(page, 2);
    await page.locator(".desktop-nav-item:has-text('All cards')").click();
    const total = Number(sql("select count(*) from heuresis_cards c join heuresis_packs p on p.id=c.pack_id where c.role='main' and p.archived_at is null and c.data->>'_discarded_at' is null"));
    const count = () => page.evaluate(() => Number(document.querySelector("main").innerText.match(/([\d,.\s]+) cards · /i)?.[1].replace(/\D/g, "") ?? 0));
    await page.waitForFunction((n) => document.querySelector("main").innerText.toLowerCase().includes(`${n} cards · `), total, { timeout: 60000 });
    check(total > 850, `the list holds ${total} cards`);
    const more = page.getByRole("button", { name: /show more|more cards/i });
    for (let n = 0; n < 3 && await more.count(); n += 1) { await more.first().click(); await page.waitForTimeout(200); }
    await page.evaluate(() => { const scroller = [document.scrollingElement, ...document.querySelectorAll("main, main *")].filter((node) => node.scrollHeight > node.clientHeight + 400 && /auto|scroll|visible/.test(getComputedStyle(node).overflowY)).sort((a, b) => b.scrollHeight - a.scrollHeight)[0]; window.__scroller = scroller; scroller.scrollTop = 3000; });
    await page.waitForTimeout(300);
    const at = await page.evaluate(() => window.__scroller.scrollTop);
    await page.evaluate(() => { window.__least = 1e9; window.__watch = setInterval(() => { const found = document.querySelector("main").innerText.match(/([\d,.\s]+) cards · /i); window.__least = Math.min(window.__least, found ? Number(found[1].replace(/\D/g, "")) : 0); }, 15); });
    for (let n = 0; n < 3; n += 1) { await refocus(page); await page.waitForTimeout(1500); }
    check(await page.evaluate(() => window.__least) === total, "returning to the window never empties the list", await page.evaluate(() => window.__least));
    check(Math.abs(await page.evaluate(() => window.__scroller.scrollTop) - at) < 3 && at > 1000, "the scroll position is unchanged", [at, await page.evaluate(() => window.__scroller.scrollTop)]);
    await page.click(".hw-sync-indicator"); await page.locator(".hw-sync-dialog .is-primary").click(); await page.waitForTimeout(800); await synced(page); await page.waitForTimeout(2500);
    await page.getByRole("button", { name: "Close synchronisation details" }).click();
    check(await page.evaluate(() => window.__least) === total, "a synchronisation never empties the list");
    check(Math.abs(await page.evaluate(() => window.__scroller.scrollTop) - at) < 3, "nor moves it");

    // Something changed elsewhere does arrive.
    sql(`delete from heuresis_cards where id='${card(6, 40)}'`);
    await refocus(page); await page.waitForTimeout(4000);
    check(await count() === total - 1, "a card deleted on another device disappears after the refresh", await count());

    await page.evaluate(() => { clearInterval(window.__watch); window.__scroller.scrollTop = 0; });
    await page.getByRole("button", { name: /^Browse cards/ }).click(); await page.waitForTimeout(800);
    for (let n = 0; n < 4; n += 1) { await page.keyboard.press("ArrowRight"); await page.waitForTimeout(250); }
    const session = () => page.evaluate(() => document.body.innerText.match(/\d+\s*(?:\/|of)\s*\d+/)?.[0] ?? "");
    const where = await session();
    sql(`delete from heuresis_cards where id='${card(6, 41)}'`);
    await refocus(page); await page.waitForTimeout(4000);
    check(where && await session() === where, "an open session stays on its card", [where, await session()]);
    check(!errors.length, "no page errors", errors);
    await browser.close();
  }],

  ["6 Docs lists the documents offline", async () => {
    const { browser, context, page, errors } = await open();
    // The document is in its folder, which is opened first.
    const docs = async () => { await go(page, 8); await page.locator('.dcs-folder[data-folder="Lingoda"]').click({ timeout: 20000 }); };
    await docs();
    await page.getByText("Lingoda B1.2 — Wohnen").waitFor({ timeout: 20000 });
    await context.setOffline(true);
    await go(page, 2); await docs(); await page.waitForTimeout(2500);
    check(await page.getByText("Lingoda B1.2 — Wohnen").count() > 0, "the documents seen before are listed", (await page.locator("main").innerText()).slice(0, 300));
    check(!/Nothing in it yet/.test(await page.locator("main").innerText()), "Docs does not claim to be empty");
    for (let n = 0; n < 3; n += 1) { await go(page, 2); await docs(); await page.waitForTimeout(700); }
    check(!(await queue(page)).length, "looking at Docs leaves nothing waiting to upload", await queue(page));
    await context.setOffline(false); await page.waitForTimeout(1500); await synced(page);
    check(await page.getByText("Lingoda B1.2 — Wohnen").count() > 0, "nor does reconnecting empty it");
    check(!errors.length, "no page errors", errors);
    await browser.close();
  }],

  ["7 typed text in a dialog is never lost by accident", async () => {
    const { browser, page, errors } = await open();
    /** open(): shows the dialog; box: its panel; field: a text field in it. */
    const dialogs = [
      ["Edit card", async () => { await openTopic(page, "Topic 10"); await editCard(page, "词31"); }, ".card-editor-modal", "textarea"],
      ["Import cards", async () => { await openTopic(page, "Topic 10"); await page.locator("main").getByText("Settings").first().click(); await page.getByText(/Import/).first().click(); }, ".import-modal", "textarea"],
      ["Edit topic", async () => { await openTopic(page, "Topic 10"); await page.locator("main").getByText("Settings").first().click(); await page.getByText(/Edit topic|Topic settings|Topic details/).first().click(); }, ".topic-modal", "input:not([type=checkbox]):not([type=color]):not([type=file])"],
      ["New collection", async () => { await go(page, 2); await page.locator(".desktop-nav-item:has-text('Home')").click(); await page.getByRole("button", { name: "New collection" }).click(); }, ".management-modal", "input:not([type=checkbox])"],
      ["Make a flashcard", async () => { await openNote(page, "以前 / 以后"); await page.click('button[aria-label="More actions"]'); await page.click('button[role=menuitem]:has-text("Make a flashcard")'); await page.waitForTimeout(800); }, ".ws-dialog:has(#fc-title)", "textarea, input[type=text], input:not([type])"],
      ["Add book", async () => { await go(page, 5); await page.getByRole("button", { name: "Library", exact: true }).click(); await page.getByRole("button", { name: "Add book" }).click(); }, ".lit-dialog", "input:not([type=checkbox])"],
      ["Add author", async () => { await go(page, 5); await page.getByRole("button", { name: "Authors", exact: true }).click(); await page.getByRole("button", { name: "Add author", exact: true }).click(); }, ".lit-dialog", "input:not([type=file])"],
      ["Add quotation", async () => { await go(page, 5); await page.getByRole("button", { name: "Quotations", exact: true }).last().click(); await page.waitForTimeout(600); await page.getByRole("button", { name: /Add quot|Save a quot|New quot|Capture quot/i }).first().click(); }, ".lit-dialog, .q2-dialog", "textarea"],
      ["New polysemy collection", async () => { await go(page, 3); await page.getByRole("button", { name: "New collection" }).click(); }, ".ws-dialog", "input"],
      ["New Catalogue folder", async () => { await go(page, 7); await page.getByText("Didactica").first().click(); await page.locator(".ct-create", { hasText: "New folder" }).click(); }, ".ws-dialog", "input:not([type=color])"],
      ["Edit subject", async () => { await go(page, 6); await page.getByRole("button", { name: "Customise German" }).click(); await page.waitForTimeout(300); if (!(await page.locator(".nb-cover-backdrop").count())) await page.getByText(/Edit subject|Edit/).last().click(); }, ".nb-cover-backdrop > *:not(.ws-dialog-backdrop)", "input:not([type=file]):not([type=color])"],
    ];
    const outside = async (box) => { // a point of the backdrop beside the panel
      const area = await page.locator(box).first().boundingBox();
      const x = area.x > 40 ? area.x - 20 : area.x + area.width + 20;
      await page.mouse.click(Math.min(Math.max(x, 3), 1437), Math.max(area.y + 30, 70));
      await page.waitForTimeout(250);
    };
    for (const [name, show, box, field] of dialogs) {
      try {
        await show(); await page.locator(box).first().waitFor({ timeout: 6000 }); await page.waitForTimeout(400);
        await outside(box);
        const closedUntouched = await page.locator(box).count() === 0 && !(await asked(page));
        if (!closedUntouched) { check(false, `${name}: closes at once when nothing was typed`); await page.keyboard.press("Escape"); }
        else await show();
        await page.locator(box).first().waitFor({ timeout: 6000 }); await page.waitForTimeout(400);
        const input = page.locator(box).first().locator(field).first();
        await input.click(); await page.keyboard.press("End"); await page.keyboard.type(" TYPED");
        const typed = await input.inputValue();
        await outside(box);
        const kept = await asked(page) === 1 && await page.locator(box).count() >= 1;
        if (!check(kept, `${name}: a click beside it asks first`)) continue;
        await answered(page, "Keep editing");
        const still = await input.inputValue() === typed;
        // Escape first leaves the field in some dialogs, and does nothing in others; it never drops the text.
        await input.focus(); let escape = false;
        for (let n = 0; n < 2 && !escape; n += 1) { await page.keyboard.press("Escape"); await page.waitForTimeout(250); escape = await asked(page) === 1; }
        if (escape) { await page.keyboard.press("Escape"); await page.waitForTimeout(250); } // Escape in the question keeps the text too
        const stillThere = !(await asked(page)) && await input.inputValue().catch(() => null) === typed;
        await page.locator(box).first().locator("button[aria-label^='Close'], .editor-head-actions .text-button").first().click(); await page.waitForTimeout(250);
        const cross = await asked(page) === 1;
        await answered(page, "Discard");
        check(still && stillThere && cross && await page.locator(box).count() === 0, `${name}: the text stays after Keep editing, Escape and the close button; Discard closes`, { still, stillThere, cross, left: await page.locator(box).count() });
      } catch (error) { check(false, `${name}: could be tried`, String(error).slice(0, 400)); }
      for (let n = 0; n < 3; n += 1) { if (await asked(page)) await answered(page, "Discard"); await page.keyboard.press("Escape"); await page.waitForTimeout(150); }
    }

    // Text pasted for a lesson sheet: often long, and prepared elsewhere.
    await go(page, 7); await page.getByText("Didactica").first().click();
    await page.locator(".ct-create", { hasText: "New article" }).click();
    const paste = page.locator(".ws-dialog textarea").first(); await paste.fill("# Wohnen\n\nLang vorbereitet.");
    await outside(".ws-dialog");
    if (check(await asked(page) === 1, "New lesson sheet: a click beside it asks first")) { await answered(page, "Keep editing"); check(/Lang vorbereitet/.test(await paste.inputValue()), "New lesson sheet: the pasted text is kept"); await page.keyboard.press("Escape"); await answered(page, "Discard"); }

    // Settings saves most things itself; a badge being typed does not.
    await page.click(".desktop-account-menu summary"); await page.locator(".desktop-account-menu").getByRole("button", { name: /Settings/ }).first().click();
    await page.getByRole("button", { name: "Sorting", exact: true }).click();
    await page.locator(".sorting-settings input").last().waitFor();
    const badge = page.locator(".sorting-settings input:not([type=color]):not([type=checkbox])").first(); await badge.click(); await page.keyboard.press("End"); await page.keyboard.type("Tricky");
    const badgeText = await badge.inputValue();
    await page.getByRole("button", { name: "Study", exact: true }).last().click(); await page.waitForTimeout(250);
    if (check(await asked(page) === 1, "Settings: another tab asks first when a badge is unsaved")) {
      await answered(page, "Keep editing"); check(await badge.inputValue() === badgeText, "Settings: the badge text is kept");
      await page.getByRole("button", { name: "Close settings" }).click(); await page.waitForTimeout(250);
      check(await asked(page) === 1, "Settings: so does closing"); await answered(page, "Discard");
    }
    check(await page.locator(".settings-layer").count() === 0, "Settings: Discard closes");

    // The card editor inside a review.
    await openTopic(page, "Topic 8");
    await page.locator(".topic-session-control button[title='Review prepared cards']").click();
    const window2 = page.context().waitForEvent("page"); await page.click(".study-start");
    const review = await window2; review.setDefaultTimeout(12000);
    await review.locator(".review-top-progress > span:first-child").waitFor({ timeout: 20000 });
    await review.keyboard.press(" "); await review.locator(".review-ratings").waitFor();
    await review.locator("button[title^='Modify this card']").first().click();
    const text = review.locator("[aria-label='Modify card'] input, [aria-label='Modify card'] textarea, [aria-label^='Modify'][role=dialog] input").first();
    await text.click(); await review.keyboard.press("End"); await review.keyboard.type("TYPED");
    await review.getByRole("button", { name: "Close card editor" }).click(); await review.waitForTimeout(250);
    if (check(await asked(review) === 1, "Review › Modify: closing asks first")) {
      await answered(review, "Keep editing"); check(/TYPED/.test(await text.inputValue()), "Review › Modify: the text is kept");
      await review.keyboard.press("Escape"); await review.waitForTimeout(250); if (!(await asked(review))) { await review.keyboard.press("Escape"); await review.waitForTimeout(250); }
      await answered(review, "Discard"); check(await review.locator(".review-ratings").count() === 1, "Review › Modify: Discard returns to the same card");
    }
    await review.close();

    // Saving never asks.
    await openTopic(page, "Topic 10"); await editCard(page, "词33");
    await page.locator(".card-editor-modal textarea").last().fill("saved as usual");
    await page.locator(".card-editor-modal").getByRole("button", { name: /^Save/ }).first().click();
    await page.locator(".card-editor-modal").waitFor({ state: "detached" });
    check(!(await asked(page)) && sql(`select note from heuresis_cards where id='${card(10, 33)}'`) === "saved as usual", "saving closes the dialog without a question");
    check(!errors.length, "no page errors", errors);
    await browser.close();
  }],
]);
