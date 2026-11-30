import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
const source = readFileSync(new URL("../src/lib/dailyStudy.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const { dailyStudyTargets, dailyStudyRemaining, updateStudyShare, DEFAULT_DAILY_STUDY, allocateStudy } = await import("data:text/javascript;base64," + Buffer.from(outputText).toString("base64"));
const target = dailyStudyTargets(DEFAULT_DAILY_STUDY);
assert.deepEqual(target, { new: 6, learn: 12, review: 42 });
assert.deepEqual(dailyStudyRemaining(target, { new: 6, learn: 12, review: 42 }, { new: 442, learn: 39, review: 100 }), { new: 0, learn: 0, review: 0 });
assert.deepEqual(dailyStudyRemaining(target, { new: 5, learn: 9, review: 20 }, { new: 442, learn: 39, review: 24 }), { new: 1, learn: 3, review: 22 });
assert.deepEqual(dailyStudyRemaining(target, { new: 0, learn: 0, review: 0 }, { new: 442, learn: 39, review: 24 }), { new: 6, learn: 12, review: 24 });
for (const stage of ["new", "learn", "review"]) for (let share = 0; share <= 100; share++) {
  const next = updateStudyShare(DEFAULT_DAILY_STUDY, stage, share);
  assert.equal(next.shares[stage], share);
  assert.equal(Object.values(next.shares).reduce((a,b) => a+b, 0), 100);
  assert.equal(Object.values(dailyStudyTargets(next)).reduce((a,b) => a+b, 0), 60);
}
assert.deepEqual(allocateStudy(1, { new: 33, learn: 33, review: 34 }), { new: 0, learn: 0, review: 1 });
console.log("Daily study limits: OK");
