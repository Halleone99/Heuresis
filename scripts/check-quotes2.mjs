import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadTs } from './lib/load-ts.mjs';
const canon=JSON.parse(readFileSync('src/lib/quotes2Canon.json','utf8'));
const curve=loadTs('src/lib/knowledgeCurve.ts');
const q=loadTs('src/lib/quotes2.ts',{'./quotes2Canon.json':{default:canon,__esModule:true},'./knowledgeCurve':curve});
const state=q.initialState();
const book={id:'b',title:'On Liberty',author:'John Stuart Mill'};
const r=q.fromQuote({id:'r',text:'A passage',readingId:'b',attribution:'',page:'1'},new Map([['b',book]]),state);
assert.equal(r.author,book.author);assert.equal(r.meta.family,'');assert.deepEqual(r.meta.goals,[]);
assert.equal(q.wording('“Héllo, world!”'),q.wording('héllo world'));assert.notEqual(q.wording('hello world again'),q.wording('hello world'));
const m={...r.meta,goals:['know','words']};const now=new Date(2026,10,28,12).getTime();const next=q.gradeMeta(m,'know','good',now);
assert.equal(next.curves.know.rung,1);assert.equal(next.curves.words,undefined);assert.equal(q.gradeMeta(next,'know','good',now+1000).curves.know.rung,1);assert.equal(q.gradeMeta(next,'know','good',curve.addDays(now,1)+3600000).curves.know.rung,2);
const refs=Array.from({length:500},(_,i)=>({...r,id:String(i),meta:{...m,notions:[i%2?'freedom':'justice'],idea:i%3?'a':'b'}}));assert.ok(q.associated(refs[0],refs).length>300);assert.equal(q.uniqueNotion(' FREEDOM ',q.NOTIONS).id,'freedom');assert.equal(q.CANON.length,68);
for(const c of q.CANON){assert.ok(q.FAMILIES.some(f=>f.id===c.family));assert.ok(q.IDEAS.some(i=>i.id===c.idea));assert.ok(c.notions.every(n=>q.NOTIONS.some(x=>x.id===n)));}
console.log('Quotes 2.0 model checks passed');
