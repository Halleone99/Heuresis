// Documents: where a file goes by its name, and which folders there are (src/lib/catalogue/documentKinds.ts).
import assert from "node:assert/strict";
import { loadTs } from "./lib/load-ts.mjs";

const { documentFolders, folderFor, sameFolder, titleFor, endingOf } = loadTs("src/lib/catalogue/documentKinds.ts");
const collection = (title, glyph, accent, sort_order) => ({ title, glyph, accent, sort_order });
const study = [collection("IMPEX & Compliance", "🌐", "indigo", 100), collection("Chinese", "漢", "cinnabar", 0), collection("Russian", "Ж", "indigo", 1),
  collection("German", "ß", "burgundy", 2), collection("Language mix", "Æ", "sage", 4)];
const names = ["Chinese", "Russian", "German", "IMPEX & Compliance", "Philosophy"];

for (const [file, folder] of [
  ["第三课 - 在饭店.pdf", "Chinese"], ["HSK4_vocabulary.pdf", "Chinese"], ["Cours de chinois 3.pdf", "Chinese"],
  ["Глаголы движения.pdf", "Russian"], ["russian-verbs.pdf", "Russian"],
  ["Lektion_12.pdf", "German"], ["Verhandlungen führen.pdf", "German"], ["Verhandlungen fu\u0308hren.pdf", "German"], ["Straße.pdf", "German"], ["Übung 4.pdf", "German"], ["Lingoda B2.pdf", "German"],
  ["Deutsch_Export_Wortschatz.pdf", "German"], ["Incoterms 2020.pdf", "IMPEX & Compliance"], ["EU-dual-use-list.pdf", "IMPEX & Compliance"], ["Export_Bible.pdf", "IMPEX & Compliance"],
  ["Philosophy notes.pdf", "Philosophy"], ["Physical_Notebooks_V1.pdf", ""], ["scan_0412.pdf", ""], ["Important.pdf", ""], ["Germany trip.pdf", ""],
]) assert.equal(folderFor(file, names), folder, `${file} goes to ${folder || "To file"}`);
assert.equal(folderFor("Lektion_12.pdf", ["Chinese"]), "", "a subject without a folder is not guessed");
assert.equal(folderFor("Lektion_12.pdf", ["Allemand"]), "Allemand", "the folder may be named in another language");

const first = documentFolders(study, [], []);
assert.deepEqual(first.map((item) => item.name), ["Chinese", "Russian", "German", "IMPEX & Compliance"], "the collections of Study, in their order, without the mixture");
assert.deepEqual(first.map((item) => item.glyph), ["漢", "Ж", "ß", "🌐"]);
assert.deepEqual(first.map((item) => item.colour), ["cinnabar", "indigo", "burgundy", "blue"], "two folders do not share a colour while another is free");
assert.ok(first.every((item) => item.study));
const more = documentFolders(study, ["Philosophy", "German"], [{ folder: "Language mix" }, { folder: "Work" }, { folder: "" }, {}]);
assert.deepEqual(more.map((item) => item.name), ["Chinese", "Russian", "German", "Language mix", "IMPEX & Compliance", "Philosophy", "Work"], "every folder that holds a document is there, once");
assert.deepEqual(more.filter((item) => !item.study).map((item) => item.glyph), ["P", "W"]);
assert.equal(new Set(more.map((item) => item.colour)).size, more.length);
assert.deepEqual(documentFolders([], [], []), []);

assert.equal(sameFolder("  german ", names), "German");
assert.equal(sameFolder("New  one", names), "New one");
assert.equal(titleFor("Wortschatz_Handel__2.pdf"), "Wortschatz Handel 2");
assert.equal(titleFor("v1.2 notes"), "v1.2 notes");
assert.equal(endingOf("a.PDF"), "PDF");
console.log("Document folders: sorting by name, Study collections, colours and titles passed.");
