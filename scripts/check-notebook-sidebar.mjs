import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sidebar=readFileSync("src/components/workspace/NotebookSidebarTree.tsx","utf8");
const app=readFileSync("src/App.tsx","utf8");
const css=readFileSync("src/components/workspace/workspace.css","utf8");
const notebook=readFileSync("src/components/workspace/NotebookView.tsx","utf8");
assert.doesNotMatch(app, /NotebookSidebarTree/,
  "Global sidebar must not include the Notebook subject/topic tree");
assert.match(app, /SECTIONS\.map/,
  "Existing five-section navigation stays intact");
assert.match(sidebar, /snapshot\.subjects/);
assert.match(sidebar, /workspace\.childrenOf\(parentId, subjectId\)/);
assert.match(sidebar, /workspace\.openTopic\(topicId\)/);
assert.match(sidebar, /aria-label="Notebook navigation"/);
assert.match(sidebar, /aria-label="Subjects and topics"/);
assert.match(sidebar, /notebook: \{\s*\.\.\.current\.notebook, subjectId, topicId: null, docId: null/,
  "Selecting a language must clear a stale document");
assert.match(sidebar, /workspace\.addSubject\(clean\)/);
assert.match(sidebar, /workspace\.ensureInbox\(subject\.id\)/);
assert.match(sidebar, /workspace\.addTopic\(creating\.subjectId, clean, creating\.parentId\)/);
assert.match(sidebar, /workspace\.renameSubjectById/);
assert.match(sidebar, /workspace\.changeTopic/);
const removal=readFileSync("src/components/workspace/KnowledgeRemovalDialog.tsx","utf8");
const workspace=readFileSync("src/components/workspace/WorkspaceContext.tsx","utf8");
assert.match(sidebar, /KnowledgeRemovalDialog/, "Sidebar uses shared confirmation and move-first dialog");
assert.match(notebook, /<NotebookSidebarTree drawer/, "Notebook drawer uses the same tree and safe removal flow");
assert.match(removal, /Move contents first/, "Offer relocation before permanent deletion");
assert.match(removal, /Delete everything/, "Destructive removal remains an explicit choice");
assert.match(removal, /verification !== target\.name/, "Require exact-name confirmation for non-empty trees");
assert.match(removal, /workspace\.manageSubjectTree/, "Deletion executes an owner-scoped transaction");
assert.match(removal, /workspace\.manageTopicTree/, "Topic removal can preserve subtopic trees");
assert.match(workspace, /manageSubjectTree/, "Workspace synchronises moved subjects");
assert.match(workspace, /manageTopicTree/, "Workspace synchronises moved topics");
assert.match(notebook, /<NotebookSidebarTree drawer onNavigate=\{navigate\}/,
  "Narrow-window Notebook drawer must use the shared tree");
assert.match(css, /@media \(min-width: 901px\) \{[\s\S]*?\.heuresis-desktop\[data-section="notebook"\] \.nb-rail,[\s\S]*?display: none !important;/);
assert.match(css, /@media \(max-width: 900px\) \{\s*\.hw-notebook-tree \{ display: none !important; \}/);
assert.match(css, /\.heuresis-desktop\[data-sidebar="rail"\] \.hw-notebook-tree \{ display: none; \}/);
// The compact global navigation rail still expands on hover or keyboard focus.
assert.ok(css.includes(".heuresis-section-sidebar:is(:hover, :has(:focus-visible))"),
  "Hover or keyboard focus opens the compact navigation rail");
assert.ok(notebook.includes("lastRevealedTopicId.current === visibleTopicId"),
  "Only a changed navigation destination reveals the selected topic");
assert.ok(notebook.includes("if (!missing.length) return current;"),
  "Refreshes cannot rebuild the expanded folder list");
console.log("Clean global sidebar, Notebook drawer and move-first tree removal contracts passed.");
