import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (name) => readFileSync(new URL("../" + name, import.meta.url), "utf8");
const library = read("src/components/LibraryView.tsx");
const panel = read("src/components/TodayStudyPanel.tsx");
const overview = read("src/lib/reviewOverview.ts");
const sort = read("src/components/SortModal.tsx");
const style = read("src/study-home.css");
const storage = read("src/lib/studySessionMemory.ts");

assert.match(library, /selection=\{selection\} onSelectionChange=\{chooseStudyScope\}/);
// The prominent numbers are live workload, not the number of cards assigned to a stage.
assert.match(overview, /"learnCards", "learnDue", "learnReady"/);
assert.match(overview, /!learningState\?\.blockedToday\) summary\.learnDue \+= 1/);
assert.match(overview, /reviewEligible\(progress, grades/);
assert.match(panel, /learnActionable = overview\?\.learnAvailable \? learnDue \+ learnReady : 0/);
assert.match(library, /stats\.learnDue \+ stats\.learnReady/);
assert.match(library, /stats\.ready\] : null/);
assert.match(library, /const canStudy = actionable \? actionable\.some/);
assert.match(library, /className="library-desk study-desk"/);
assert.match(library, /readOpenStudy\(pack.id\)/);
assert.match(library, /startNewCards\(\[pack\], session.remainingIds.length, pack.id, \{ resume: session \}\)/);
assert.doesNotMatch(library, /className="library-resume"|className="library-stack"/);
assert.match(panel, /onSelectionChange\(value\)/);
assert.doesNotMatch(panel, /const \[selection, setSelection\] = useState\("all"\)/);
assert.doesNotMatch(panel, /onMouseEnter=\{\(\) => setHover/);
assert.doesNotMatch(panel, /hoverCollection|hoverPacks|const delta/);
// Collections are chosen on a rail (All, a remembered hide/show toggle, one symbol per collection).
assert.match(panel, /className="sh-rail"/);
assert.match(panel, /RAIL_KEY = "heuresis\.study\.rail\.v1"/);
// Start opens one popup titled by the chosen stage: size, then decks and filters on one line each.
assert.match(panel, /"sh-session-pop sh-launch tone-" \+ mode/);
assert.match(panel, /<LaunchPick label="Decks"/);
assert.match(panel, /<LaunchPick label="Filter"/);
assert.doesNotMatch(panel + style, /sh-slider|PillSlider/, "Start popup choices never scroll sideways");
// Red flags are one click away, not a filter that needs a second confirmation.
assert.match(panel, /setSessionOpen\(false\); onRedFlags\(\);/);
assert.match(panel, /onStartReview\(sessionSize, withCards, idsByPack\)/);
assert.match(panel, /sh-week-captions/);
assert.match(panel, /Previous 7 days/);
assert.match(panel, /Last 7 days/);
assert.match(sort, /total: number; remainingIds: string\[\]; validated\?: number/);
assert.match(sort, /rememberOpenStudy\(!goalReached && remainingIds\.length \? \{/);
assert.match(sort, /validated: learned/);
assert.match(storage, /heuresis.study.open.v1/);
assert.match(storage, /7 \* 24 \* 60 \* 60 \* 1000/);
assert.match(style, /\.study-desk-feature/);
assert.match(style, /@media\(max-width:899px\)/);
console.log("Study Desk integration invariants: OK");
