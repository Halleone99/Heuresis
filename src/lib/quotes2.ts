import canon from "./quotes2Canon.json";
import { NEW_CURVE, stepCurve, type Curve } from "./knowledgeCurve";
import type { SavedQuote, ReadingBook } from "./readingBridge";
export const FAMILIES = canon.families;
export const NOTIONS = canon.notions;
export const IDEAS = canon.ideas;
export type Track = "know" | "words" | "use";
export const TRACKS: Track[] = ["know", "words", "use"];
export const TRACK_LABEL = { know: "Understanding & recall", words: "Exact wording", use: "Intellectual use" };
export type Grade = "again" | "hard" | "good";
export type Idea = { id: string; text: string; notions: string[] };
export type Notion = { id: string; name: string; gloss: string };
export type Relation = { idea: string; type: "supports" | "contradicts" | "complements" | "illustrates" | "develops" };
export type Meta = { family: string; notions: string[]; idea: string; context: string; reflection: string; lang: string; translation: string; goals: Track[]; relations: Relation[]; curves: Partial<Record<Track, Curve>> };
export const emptyMeta = (): Meta => ({ family: "", notions: [], idea: "", context: "", reflection: "", lang: "", translation: "", goals: [], relations: [], curves: {} });
export type Ref = { id: string; kind: string; text: string; title: string; author: string; work: string; locus: string; bookId: string | null; rawAttribution: string; meta: Meta; local?: boolean; canonId?: string };
export type Canon = { id: string; kind: string; family: string; notions: string[]; idea: string; title: string; text?: string; lang?: string; tr?: string; author: string; work: string; locus?: string; date?: string; context?: string; beware?: string; describe?: string; setup?: string; punch?: string; essentials?: string[]; beats?: string[]; talk?: {say:string;use:string}; also?: string[][]; rel?: string[][] };
export const CANON = canon.references as Canon[];
export type Entry = { id: string; prompt: string; response: string; date: number; refs: string[] };
export type State = { version: 1; meta: Record<string, Meta>; notions: Notion[]; ideas: Idea[]; local: Ref[]; imported: Record<string,string>; notebook: Entry[] };
export const initialState = (): State => ({version:1,meta:{},notions:[],ideas:[],local:[],imported:{},notebook:[]});
export const storageKey = (userId:string) => `heuresis.quotes2.v1.${userId}`;
export const norm = (text: string) => text.normalize("NFKC").toLocaleLowerCase().trim().replace(/\s+/g," ");
export const wording = (text:string) => norm(text).replace(/[\p{P}\p{S}]/gu," ").replace(/\s+/g," ").trim();
export function loadQuotesState(userId:string): State {
  const raw = localStorage.getItem(storageKey(userId));
  if (!raw) return initialState();
  const data = JSON.parse(raw) as State;
  if (data.version !== 1 || !data.meta || !Array.isArray(data.notions) || !Array.isArray(data.ideas) || !Array.isArray(data.local) || !data.imported || !Array.isArray(data.notebook)) throw new Error("Quotes 2.0 local data could not be read. It has not been overwritten.");
  return data;
}
export function fromQuote(q:SavedQuote, books:Map<string,ReadingBook>, state:State):Ref {
  const book=q.readingId?books.get(q.readingId):undefined;
  const source=q.attribution.split(/\s+[—–]\s+/)[0].trim(), comma=source.indexOf(", ");
  return {id:q.id,kind:"quote",text:q.text,title:q.text,author:book?.author || (comma>0?source.slice(0,comma):source) || "",work:book?.title || (comma>0?source.slice(comma+2):""),locus:q.page,bookId:q.readingId,rawAttribution:q.attribution,meta:state.meta[q.id]||emptyMeta()};
}
export function canonText(c:Canon) {return c.text || [c.describe,c.setup,c.punch,c.essentials?.join(" "),c.beats?.join(" ")].filter(Boolean).join("\n\n") || c.context || c.title;}
export function canonMeta(c:Canon):Meta {return {...emptyMeta(),family:c.family,notions:c.notions,idea:c.idea,context:[c.context,c.beware?`Caution: ${c.beware}`:""].filter(Boolean).join("\n\n"),lang:c.lang||"",translation:c.tr||"",relations:(c.also||[]).map(([idea,type])=>({idea,type:type==="contests"?"contradicts":"complements"}))};}
export const curveFor=(ref:Ref,t:Track)=>ref.meta.curves[t]||NEW_CURVE;
export const due=(ref:Ref,t:Track,now=Date.now())=>ref.meta.goals.includes(t)&&(curveFor(ref,t).dueAt===null||curveFor(ref,t).dueAt!<=now);
export function gradeMeta(meta:Meta,track:Track,grade:Grade,now=Date.now()):Meta {return {...meta,curves:{...meta.curves,[track]:stepCurve(meta.curves[track]||NEW_CURVE,grade,now)}};}
export function associated(ref:Ref, all:Ref[]) {return all.filter(r=>r.id!==ref.id).map(r=>({ref:r,score:(ref.meta.idea&&ref.meta.idea===r.meta.idea?4:0)+ref.meta.notions.filter(n=>r.meta.notions.includes(n)).length+(ref.meta.relations.some(l=>l.idea===r.meta.idea)||r.meta.relations.some(l=>l.idea===ref.meta.idea)?4:0)})).filter(r=>r.score>0).sort((a,b)=>b.score-a.score).map(r=>r.ref);}
export function uniqueIdea(text:string,ideas:Idea[]) {return ideas.find(i=>norm(i.text)===norm(text));}
export function uniqueNotion(text:string,notions:Notion[]) {return notions.find(n=>norm(n.name)===norm(text));}
