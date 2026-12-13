import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

function load(path) {
  const source = readFileSync(path, "utf8");
  const js = ts.transpileModule(source, {compilerOptions:{
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  }}).outputText;
  const module = { exports: {} };
  new Function("module", "exports", js)(module, module.exports);
  return module.exports;
}
const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.has(key) ? storage.get(key) : null,
  setItem: (key, value) => storage.set(key,String(value)),
  removeItem: (key) => storage.delete(key),
};
const mem = load("src/lib/workspaceMemory.ts");
const makeDraft = (text) => ({
  mode:"note", text, category:"note",categoryTouched:false, attempt:"",
  correction:"",explanation:"",lessonTitle:"", updatedAt:"2026-10-14T15:30:00Z",
});
mem.writeCaptureDraft("user",makeDraft("German inline"));
mem.writeCaptureDraft("user",makeDraft("Chinese floating"),"floating");
assert.equal(mem.readCaptureDraft("user").text,"German inline");
assert.equal(mem.readCaptureDraft("user","floating").text,"Chinese floating");
mem.writeCaptureDraft("user",null,"floating");
assert.equal(mem.readCaptureDraft("user","floating"),null);
assert.equal(mem.readCaptureDraft("user").text,"German inline", "Closing floating cannot discard inline draft");
assert.equal(mem.readMemory("user").capture.subjectId,null);
mem.writeMemory("user", { ...mem.readMemory("user"), capture: { ...mem.readMemory("user").capture, subjectId:"de", topicId:"de-inbox" }});
assert.equal(mem.readMemory("user").capture.subjectId,"de");

const quick = readFileSync("src/components/workspace/QQuickCapture.tsx","utf8");
const floating = readFileSync("src/components/workspace/FloatingQuickCapture.tsx","utf8");
// The main panel and the floating window keep separate drafts; a capture never picks a subject at random.
assert.match(quick, /heuresis\.q\.captureDraft\.v1:\$\{userId\}:\$\{floating \? "floating" : "main"\}/);
assert.match(quick, /workspace\.addSubject\("Unsorted"\)/);
assert.doesNotMatch(quick, /snapshot\.subjects\[0\]/, "Never arbitrarily default to first subject");
assert.match(floating, /<QQuickCapture/, "The native window uses the same capture panel");
console.log("Capture draft isolation and subject defaults passed.");
