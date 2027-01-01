// Browser checks for the January 2027 stabilisation, driving the real app:
//   - a card edited in the topic editor keeps data written by another client (C1);
//   - a topic with a duplicate review direction: the launcher offers exactly the cards the Review
//     window accepts, history under the duplicate counts, new grades use the topic's direction (R1);
//   - import keeps a quoted cell with a line break as one card and adds no second direction (C2, C5).
// Each scenario starts from a fresh copy of the showcase database.
//   node tests/stabilisation.mjs            (all scenarios)
//   node tests/stabilisation.mjs import     (scenarios whose name contains "import")
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { check, launch, signIn, sql } from "./lib.mjs";

const here = fileURLToPath(new URL("..", import.meta.url));
const only = process.argv[2] ?? "";
const USER = "11111111-1111-4111-8111-111111111111";
const HSK = "a0000000-0000-4000-8000-000000000001";
const TYPE = "00000000-0000-4000-8000-000000000001";
const REC = "00000000-0000-4000-8000-000000000101"; // Chinese → English (built in)
const PRO = "00000000-0000-4000-8000-000000000102"; // English → Chinese (built in)
const DUP = "dddddddd-0000-4000-8000-000000000001"; // a second "Chinese → English", made the topic default
const SESSION = "eeeeeeee-0000-4000-8000-000000000001";

function restore() { execFileSync("./db.sh", ["restore", "heuresis_showcase"], { cwd: here, stdio: "ignore" }); }

async function openTopic(page) {
  await page.click('.hw-sections button:has-text("Study")');
  if (await page.locator(".heuresis-desktop").getAttribute("data-sidebar") === "rail") {
    await page.keyboard.press("Control+Backslash");
    await page.locator('.heuresis-desktop[data-sidebar="full"]').waitFor();
  }
  await page.locator(".study-desk").waitFor({ state: "visible", timeout: 15000 });
  const topic = page.locator(".study-desk-topic").filter({ hasText: "HSK 2 — Time" });
  if (!(await topic.waitFor({ state: "visible", timeout: 5000 }).then(() => true).catch(() => false))) {
    const all = page.locator(".study-desk-all");
    if (await all.count() && await all.isVisible()) await all.click();
    await page.locator(".study-desk-mini").filter({ hasText: "Chinese" }).click();
    await topic.waitFor({ state: "visible", timeout: 15000 });
  }
  await page.locator(".study-desk-title").click();
  await page.locator('.topic-card-main:has-text("HSK 2 — Time")').first().click();
  await page.locator(".topic-browse-hub").waitFor();
  const showAll = page.locator('.topic-browse-actions button:has-text("Show all")');
  if (await showAll.count()) await showAll.click();
  await page.locator(".modern-topic-row").first().waitFor();
  await page.waitForTimeout(500);
}

/** The topic as found in the live library: a second copy of the default direction, with history under both. */
async function seedDuplicateDirection(inProgress) {
  await sql(`insert into heuresis_study_templates (id, user_id, card_type_id, name, front, back, details, sort_order)
    values ('${DUP}', '${USER}', '${TYPE}', 'Chinese + Pinyin → English', '["term","reading"]', '["meaning"]', '[]', 14)`);
  await sql(`update heuresis_packs set default_template_id = '${DUP}' where id = '${HSK}'`);
  await sql(`update heuresis_cards set data = data || jsonb_build_object('_sorted_at', now()::text) where pack_id = '${HSK}' and role = 'main'`);
  await sql(`delete from heuresis_card_events where pack_id = '${HSK}'`);
  await sql(`update heuresis_card_stats set encounter_count = 0, study_count = 0, known_count = 0, again_count = 0, hard_count = 0, good_count = 0, easy_count = 0, by_template = '{}'
    where card_id in (select id from heuresis_cards where pack_id = '${HSK}')`);
  await sql(`insert into heuresis_sessions (id, user_id, pack_id, mode) values ('${SESSION}', '${USER}', '${HSK}', 'flashcards')`);
  const ids = (await sql(`select id from heuresis_cards where pack_id = '${HSK}' and role = 'main' order by created_at, id`)).split("\n").filter(Boolean);
  const event = (card, template, grade, daysAgo) => `(gen_random_uuid(), '${USER}', '${card}', '${HSK}', '${SESSION}', '${template}', '${grade}', now() - interval '${daysAgo} days')`;
  const rows = [];
  ids.forEach((card, index) => {
    // Mastered in the topic's own pair (the default copy and its reverse)…
    if (!(inProgress && index === 0)) rows.push(event(card, DUP, "easy", 6), event(card, PRO, "easy", 5), event(card, DUP, "good", 4), event(card, PRO, "good", 3));
    // …or in progress, with its first success recorded under the other copy of the direction.
    else rows.push(event(card, REC, "good", 3), event(card, PRO, "good", 2));
  });
  await sql(`insert into heuresis_card_events (client_event_id, user_id, card_id, pack_id, session_id, template_id, event_type, created_at) values ${rows.join(",")}`);
  return ids;
}

async function openLauncher(page) {
  await page.locator('button.review-command:has-text("Review")').click();
  await page.locator(".review-launcher").waitFor();
  await page.locator(".compact-study-meta b").waitFor();
  await page.waitForTimeout(800); // history loads after the dialog opens
  return Number(await page.locator(".compact-study-meta b").first().innerText());
}

const scenarios = {
  async "editing a card keeps data written by another client"(page) {
    await sql(`update heuresis_cards set data = data || '{"_stress_positions":[2,5],"_os_number":7,"_os_object":{"a":[1]}}'::jsonb where pack_id = '${HSK}'`);
    await openTopic(page);
    await page.locator(".modern-topic-row").first().dblclick();
    const editor = page.locator(".card-editor-modal");
    await editor.waitFor();
    const fields = editor.locator(".editor-fields .field-row");
    const labels = await fields.locator("span").allInnerTexts();
    const meaning = labels.findIndex((label) => /english|meaning/i.test(label));
    await fields.nth(meaning >= 0 ? meaning : 2).locator("input, textarea").first().fill("edited by the stabilisation test");
    await editor.locator('button:has-text("Save changes")').click();
    await editor.waitFor({ state: "detached", timeout: 15000 });
    const saved = await sql(`select data->'_stress_positions', data->'_os_number', data->'_os_object' from heuresis_cards where pack_id = '${HSK}' and data->>'meaning' = 'edited by the stabilisation test'`);
    check(saved !== "", "the edit was saved");
    check(saved === '[2, 5]|7|{"a": [1]}', `number lists, numbers and objects on the card survive the edit (stored: ${saved || "nothing"})`);
  },

  async "duplicate direction: nothing is offered when every card is Mastered"(page, context) {
    await seedDuplicateDirection(false);
    await openTopic(page);
    const available = await openLauncher(page);
    if (available > 0) {
      // What the learner met before the fix: cards are offered, then Review has nothing to show.
      const opened = context.waitForEvent("page");
      await page.locator(".study-start").click();
      const popup = await opened;
      await popup.locator(".cosmos-state, .review-top-progress").first().waitFor({ timeout: 15000 });
      console.log(`    the Review window then showed: ${(await popup.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 110)}`);
    }
    check(available === 0, `the launcher offers no card for ordinary Review (offered: ${available})`);
    if (available === 0) check(await page.locator(".study-start").isDisabled(), "Start is disabled");
  },

  async "duplicate direction: the launcher offers what Review accepts, and new grades use the topic's direction"(page, context) {
    const [card] = await seedDuplicateDirection(true);
    await openTopic(page);
    const available = await openLauncher(page);
    check(available === 1, `the launcher offers the one card still in progress (offered: ${available})`);
    const opened = context.waitForEvent("page");
    await page.locator(".study-start").click();
    const popup = await opened;
    await popup.locator(".review-top-progress > span:first-child").waitFor({ timeout: 15000 });
    const total = Number((await popup.locator(".review-top-progress > span:first-child").innerText()).split(" of ")[1]);
    check(total === available, `Review opens with the same number of cards (${total})`);
    await popup.keyboard.press(" ");
    await popup.locator(".review-ratings").waitFor();
    await popup.keyboard.press("3");
    let recorded = "";
    for (let tries = 0; tries < 40 && !recorded; tries += 1) {
      await popup.waitForTimeout(250);
      recorded = await sql(`select template_id from heuresis_card_events where card_id = '${card}' and event_type = 'good' and created_at > now() - interval '1 minute'`);
    }
    check(recorded === DUP || recorded === PRO, `the new grade is recorded under the topic's own direction (${recorded === DUP ? "default copy" : recorded === PRO ? "reverse" : recorded || "nothing recorded"})`);
    check(Number(await sql(`select count(*) from heuresis_card_events where card_id = '${card}' and template_id = '${REC}'`)) === 1, "the earlier review under the other copy is still stored, untouched");
  },

  async "import keeps a two-line cell as one card and adds no second direction"(page) {
    await openTopic(page);
    const templatesBefore = Number(await sql(`select count(*) from heuresis_study_templates where card_type_id = '${TYPE}'`));
    const cardsBefore = Number(await sql(`select count(*) from heuresis_cards where pack_id = '${HSK}'`));
    const importButton = page.locator('button:has-text("Import car")');
    await page.locator("details", { has: importButton }).locator("summary").first().click();
    await importButton.click();
    const modal = page.locator(".import-modal");
    await modal.waitFor();
    await modal.locator("textarea").fill('term,reading,meaning,example\n学习,xuéxí,to study,"我在学习。\n他也在学习。"\n工作,gōngzuò,to work,我在工作。');
    const ready = (await modal.locator(".topic-modal-footer span").first().innerText()).trim();
    check(ready === "2 rows ready", `two cards are ready to import (shown: ${ready})`);
    await modal.locator('.topic-modal-footer button.primary-button').click();
    await modal.locator(".settings-note.success").waitFor({ timeout: 15000 });
    check(Number(await sql(`select count(*) from heuresis_cards where pack_id = '${HSK}'`)) === cardsBefore + 2, "exactly two cards were created");
    check(await sql(`select data->>'example' from heuresis_cards where pack_id = '${HSK}' and data->>'term' = '学习'`) === "我在学习。\n他也在学习。", "the example keeps both lines");
    check(Number(await sql(`select count(*) from heuresis_cards where pack_id = '${HSK}' and data->>'term' like '他也%'`)) === 0, "no stray card was made from the second line");
    check(Number(await sql(`select count(*) from heuresis_study_templates where card_type_id = '${TYPE}'`)) === templatesBefore, "no new review direction was added");
    check(await sql(`select default_template_id from heuresis_packs where id = '${HSK}'`) === REC, "the topic reviews in the existing direction");
  },
};

for (const [name, run] of Object.entries(scenarios)) {
  if (only && !name.includes(only)) continue;
  console.log(`— ${name}`);
  restore();
  const { browser, context, page } = await launch();
  try { await signIn(page); await run(page, context); }
  catch (error) { check(false, `scenario failed: ${String(error).slice(0, 300)}`); }
  finally { await browser.close(); }
}
console.log(process.exitCode ? "Stabilisation checks FAILED." : "Stabilisation checks passed.");
