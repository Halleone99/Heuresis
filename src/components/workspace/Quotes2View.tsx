import { useUnsavedGuard } from "../../hooks/useUnsavedGuard";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowUpRight, BookOpen, Brain, Check, ChevronRight, Link2, Pencil, Plus, Quote, Search, X } from "lucide-react";
import { useReadingLibrary, type QuoteDraft } from "../../lib/readingBridge";
import { daysUntilDue } from "../../lib/knowledgeCurve";
import { CANON, FAMILIES, IDEAS, NOTIONS, TRACKS, TRACK_LABEL, associated, canonMeta, canonText, curveFor, due, fromQuote, gradeMeta, initialState, loadQuotesState, norm, storageKey, uniqueIdea, uniqueNotion, wording, type Canon, type Grade, type Meta, type Ref, type State, type Track, type Relation } from "../../lib/quotes2";
import "./quotes2.css";

type Lens = "all" | "family" | "notion" | "idea" | "author" | "work" | "unclassified";
type Mode = "reverse" | "meaning" | "attribution" | "words" | "notion" | "compare" | "debate";
const MODES: {id:Mode;label:string;description:string}[] = [
  {id:"reverse",label:"From an idea",description:"Retrieve a reference without seeing the author."},
  {id:"meaning",label:"Interpret a passage",description:"Explain its idea and context in your own words."},
  {id:"attribution",label:"Attribution",description:"Recall the author and work."},
  {id:"words",label:"By heart",description:"Recover the original wording, not just its meaning."},
  {id:"notion",label:"From a notion",description:"Recall several distinct references before seeing the archive."},
  {id:"compare",label:"Compare",description:"Compare two perspectives linked by an idea or notion."},
  {id:"debate",label:"Debate",description:"Form an argument, use references and consider objections."},
];
type Task={mode:Mode; ids:string[]; prompt:string; track?:Track};
const blankDraft:QuoteDraft={text:"",readingId:null,attribution:"",page:""};
const refName=(r:Ref)=>[r.author,r.work].filter(Boolean).join(" · ")||"Source not recorded";
const familyOf=(r:Ref)=>FAMILIES.find(f=>f.id===r.meta.family);
const shuffle=<T,>(xs:T[])=>xs.map(x=>({x,r:Math.random()})).sort((a,b)=>a.r-b.r).map(x=>x.x);
function trackFor(mode:Mode):Track|undefined {return mode==="words"?"words":mode==="reverse"||mode==="meaning"?"know":undefined;}

export function Quotes2View({userId,sourceBookId,embedded=false}:{userId:string;sourceBookId:string|null;onOpenReading:()=>void;embedded?:boolean}) {
  const api=useReadingLibrary(userId);
  const [state,setState]=useState<State>(()=>{try{return loadQuotesState(userId);}catch{return initialState();}});
  const [storageError,setStorageError]=useState(()=>{try{loadQuotesState(userId);return "";}catch(e){return String(e);}});
  const [error,setError]=useState("");
  const [tab,setTab]=useState<"archive"|"repertoire"|"discover"|"notebook">("archive");
  const [lens,setLens]=useState<Lens>("work");
  const [filter,setFilter]=useState(sourceBookId?`book:${sourceBookId}`:"");
  const [query,setQuery]=useState("");
  const [selected,setSelected]=useState<string|null>(null);
  const [draft,setDraft]=useState<QuoteDraft|null>(null);
  const [editId,setEditId]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const guard=useUnsavedGuard(()=>setDraft(null),{disabled:busy});
  const [metaEdit,setMetaEdit]=useState<Meta|null>(null);
  const [notionInput,setNotionInput]=useState("");
  const [ideaInput,setIdeaInput]=useState("");
  const [standalone,setStandalone]=useState("");
  const [relIdea,setRelIdea]=useState("");
  const [relType,setRelType]=useState<Relation["type"]>("supports");
  const [limit,setLimit]=useState(8);
  const [onlyDue,setOnlyDue]=useState(false);
  const [mode,setMode]=useState<Mode>("words");
  const [practiceFamily,setPracticeFamily]=useState("");
  const [practiceNotion,setPracticeNotion]=useState("");
  const [tasks,setTasks]=useState<Task[]>([]);
  const [position,setPosition]=useState(0);
  const [answer,setAnswer]=useState("");
  const [revealed,setRevealed]=useState(false);
  const [hint,setHint]=useState(false);
  const [ratings,setRatings]=useState<Record<string,Grade>>({});
  const [discoverQuery,setDiscoverQuery]=useState("");
  const [notice,setNotice]=useState("");
  const books=useMemo(()=>new Map(api.books.map(b=>[b.id,b])),[api.books]);
  const refs=useMemo(()=>[...api.quotes.map(q=>fromQuote(q,books,state)),...state.local.map(r=>({...r,meta:state.meta[r.id]||r.meta}))],[api.quotes,books,state]);
  const notions=useMemo(()=>[...NOTIONS,...state.notions],[state.notions]);
  const ideas=useMemo(()=>[...IDEAS,...state.ideas],[state.ideas]);
  const notionName=(id:string)=>notions.find(n=>n.id===id)?.name||id;
  const ideaText=(id:string)=>ideas.find(i=>i.id===id)?.text||"";
  const selectedRef=refs.find(r=>r.id===selected);
  const current=tasks[position];
  const taskRefs=current?.ids.map(id=>refs.find(r=>r.id===id)).filter((r):r is Ref=>!!r)||[];
  useEffect(()=>{setLens("work");setFilter(sourceBookId?`book:${sourceBookId}`:"");setSelected(null);},[sourceBookId]);
  function change(next:State) {
    if(storageError){setError("Local progress is unavailable; do not overwrite it. Export or recover the existing local data first.");return false;}
    try {localStorage.setItem(storageKey(userId),JSON.stringify(next));setState(next);return true;}
    catch(e){setError("Could not save Quotes 2.0 data: "+String(e));return false;}
  }
  const workKey=(r:Ref)=>r.bookId?`book:${r.bookId}`:`work:${r.author}|${r.work}`;
  const matches=(r:Ref)=>!query.trim()||norm([r.text,r.author,r.work,r.locus,r.meta.context,ideaText(r.meta.idea),...r.meta.notions.map(notionName)].join(" ")).includes(norm(query));
  const filtered=refs.filter(r=>matches(r)&&(!filter||lens==="family"&&r.meta.family===filter||lens==="notion"&&r.meta.notions.includes(filter)||lens==="idea"&&(r.meta.idea===filter||r.meta.relations.some(l=>l.idea===filter))||lens==="author"&&r.author===filter||lens==="work"&&workKey(r)===filter)&& (lens!=="unclassified"||!r.meta.family));
  const groups=useMemo(()=>{
    if(lens==="family")return FAMILIES.map(f=>({id:f.id,label:f.name,count:refs.filter(r=>r.meta.family===f.id).length,color:f.color}));
    if(lens==="notion")return notions.map(n=>({id:n.id,label:n.name,count:refs.filter(r=>r.meta.notions.includes(n.id)).length})).filter(n=>n.count);
    if(lens==="idea")return ideas.map(i=>({id:i.id,label:i.text,count:refs.filter(r=>r.meta.idea===i.id||r.meta.relations.some(l=>l.idea===i.id)).length})).filter(i=>i.count||state.ideas.some(x=>x.id===i.id));
    if(lens==="author"||lens==="work") {const map=new Map<string,{id:string;label:string;count:number}>();for(const r of refs){const id=lens==="author"?r.author:workKey(r);if(!id)continue;const prev=map.get(id);map.set(id,{id,label:lens==="author"?r.author:r.work||r.author||"Other source",count:(prev?.count||0)+1});}return [...map.values()].sort((a,b)=>a.label.localeCompare(b.label));}
    return [];
  },[lens,refs,notions,ideas,state.ideas]);
  function browse(next:Lens,id=""){setTab("archive");setLens(next);setFilter(id);setSelected(null);setQuery("");setMetaEdit(null);}
  function selectRef(id:string){setSelected(id);setMetaEdit(null);setTab("archive");setError("");}
  function updateMeta(id:string,m:Meta){return change({...state,meta:{...state.meta,[id]:m}});}
  function newQuote(){setDraft({...blankDraft,readingId:sourceBookId||null});setEditId(null);setError("");}
  function editQuote(r:Ref){setDraft({text:r.text,readingId:r.bookId,attribution:r.rawAttribution,page:r.locus});setEditId(r.id);setError("");}
  async function saveQuote(){if(!draft||busy||!draft.text.trim())return;setBusy(true);setError("");try{const previous=editId?refs.find(r=>r.id===editId):undefined;const q=editId?await api.updateQuote(editId,draft):await api.addQuote(draft);if(previous&&wording(previous.text)!==wording(q.text)&&previous.meta.curves.words&&!storageError){const {words:_,...curves}=previous.meta.curves;updateMeta(q.id,{...previous.meta,curves});}setDraft(null);setEditId(null);selectRef(q.id);setNotice("Quotation saved in your shared Reading collection.");}catch(e){setError(String((e as Error)?.message||e));}finally{setBusy(false);}}
  async function importCanon(c:Canon){if(busy||refs.some(r=>r.id===state.imported[c.id])||storageError)return;setBusy(true);setError("");try{
    const m=canonMeta(c),text=canonText(c);let id:string;let local=state.local;
    if(c.kind==="quote") {const existing=refs.find(r=>r.kind==="quote"&&wording(r.text)===wording(text)&&norm(r.author)===norm(c.author));const book=api.books.find(b=>norm(b.title)===norm(c.work)&&norm(b.author)===norm(c.author));const q=existing||await api.addQuote({text,readingId:book?.id||null,attribution:[c.author,c.work].filter(Boolean).join(", "),page:c.locus||""});id=q.id;}
    else {id=`local:${crypto.randomUUID()}`;local=[...local,{id,kind:c.kind,text,title:c.title,author:c.author,work:c.work,locus:c.locus||"",bookId:null,rawAttribution:"",meta:m,local:true,canonId:c.id}];}
    const previous=state.meta[id];if(change({...state,local,imported:{...state.imported,[c.id]:id},meta:{...state.meta,[id]:previous?.family?previous:m}})){selectRef(id);setNotice(c.kind==="quote"?"Added to your shared Reading quotations.":"Reference added on this device.");}
  }catch(e){setError(String((e as Error)?.message||e));}finally{setBusy(false);}}
  function addNotion(){if(!metaEdit||!notionInput.trim())return;const existing=uniqueNotion(notionInput,notions);const n=existing||{id:`n:${crypto.randomUUID()}`,name:notionInput.trim(),gloss:""};if(!existing&&!change({...state,notions:[...state.notions,n]}))return;setMetaEdit({...metaEdit,notions:[...new Set([...metaEdit.notions,n.id])]});setNotionInput("");}
  function addIdea(text:string,attach:boolean){if(!text.trim())return;const existing=uniqueIdea(text,ideas);const i=existing||{id:`i:${crypto.randomUUID()}`,text:text.trim(),notions:attach?metaEdit?.notions||[]:[]};if(!existing&&!change({...state,ideas:[...state.ideas,i]}))return;if(attach&&metaEdit){setMetaEdit({...metaEdit,idea:i.id});setIdeaInput("");}else{setStandalone("");browse("idea",i.id);}}
  function beginEdit(r:Ref){setMetaEdit({...r.meta,notions:[...r.meta.notions],goals:[...r.meta.goals],relations:[...r.meta.relations]});setNotionInput("");setIdeaInput("");setRelIdea("");}
  function toggleGoal(r:Ref,t:Track){if(!r.meta.goals.includes(t)&&((t==="use"&&!r.meta.idea)||(t==="know"&&!r.meta.idea&&!r.meta.context))){beginEdit(r);setError("Add an idea first, then choose this learning goal.");return;}updateMeta(r.id,{...r.meta,goals:r.meta.goals.includes(t)?r.meta.goals.filter(x=>x!==t):[...r.meta.goals,t]});}
  function exportLocal(){const blob=new Blob([JSON.stringify(state,null,2)],{type:"application/json"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="heuresis-quotes-2-local-backup.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  function getPool(){return refs.filter(r=>(!practiceFamily||r.meta.family===practiceFamily)&&(!practiceNotion||r.meta.notions.includes(practiceNotion)));}
  function taskFor(r:Ref,m:Mode):Task|null {
    if(m==="reverse"&&!r.meta.idea)return null;
    if(m==="meaning"&&!r.meta.idea&&!r.meta.context)return null;
    if(m==="attribution"&&!r.author)return null;
    if(m==="words"&&r.kind!=="quote")return null;
    const prompt=m==="reverse"?ideaText(r.meta.idea):m==="meaning"?r.text:m==="attribution"?r.text:r.text.split(/\s+/).slice(0,Math.min(4,Math.max(1,r.text.split(/\s+/).length-1))).join(" ")+" …";
    return {mode:m,ids:[r.id],prompt,track:trackFor(m)};
  }
  function start(items:Task[]){if(!items.length){setError("No eligible references for this session. Classify a passage, enable its learning goal, or turn off Due only.");return;}setTasks(items);setPosition(0);setAnswer("");setRevealed(false);setHint(false);setRatings({});setTab("repertoire");setError("");}
  function buildSession(daily=false, chosenMode:Mode=mode, dueOnly=onlyDue, allReferences=false){const mode=chosenMode, onlyDue=dueOnly;const pool=allReferences?refs:getPool();const items:Task[]=[];
    if(daily){for(const r of pool)for(const t of TRACKS){if(!due(r,t))continue;if(t==="use"){const linked=associated(r,pool).slice(0,2);const i=ideaText(r.meta.idea);if(i)items.push({mode:"debate",ids:[r.id,...linked.map(x=>x.id)],prompt:`Consider this proposition: ${i} Construct an argument, then challenge it.`,track:"use"});}else {const task=taskFor(r,t==="words"?"words":r.meta.idea?"reverse":"meaning");if(task)items.push(task);}}items.sort((a,b)=>(curveFor(refs.find(r=>r.id===a.ids[0])!,a.track!).dueAt||0)-(curveFor(refs.find(r=>r.id===b.ids[0])!,b.track!).dueAt||0));start(items.slice(0,limit));return;}
    if(mode==="notion"){const candidates=notions.map(n=>({n,rs:pool.filter(r=>r.meta.notions.includes(n.id))})).filter(x=>x.rs.length>=2&&(!practiceNotion||x.n.id===practiceNotion));for(const {n,rs} of shuffle(candidates).slice(0,limit))items.push({mode,ids:rs.map(r=>r.id),prompt:`What references can you recall about ${n.name.toLowerCase()}? Name the author and the distinct passage, work or argument.`});}
    else if(mode==="compare"||mode==="debate"){const eligible=pool.filter(r=>r.meta.idea&&(mode!=="debate"||!onlyDue||due(r,"use")));const seen=new Set<string>();for(const r of shuffle(eligible)){const other=associated(r,pool).find(x=>x.meta.idea&&x.id!==r.id&&!seen.has([r.id,x.id].sort().join("|")));if(!other)continue;seen.add([r.id,other.id].sort().join("|"));items.push({mode,ids:[r.id,other.id],prompt:mode==="compare"?`Compare ${refName(r)} and ${refName(other)} on ${r.meta.notions.filter(n=>other.meta.notions.includes(n)).map(notionName).join(", ")||"their connected ideas"}. Where do they agree or disagree?`:`Consider this proposition: ${ideaText(r.meta.idea)} Argue for or against it using references, then consider a counterargument.`,track:mode==="debate"?"use":undefined});if(items.length>=limit)break;}}
    else {const track=trackFor(mode);for(const r of shuffle(pool.filter(r=>!onlyDue||!track||due(r,track)))){const task=taskFor(r,mode);if(task)items.push(task);if(items.length>=limit)break;}}
    start(items);
  }
  function nextTask(grade?:Grade){if(!current)return;let next=state;const changes:Record<string,Meta>={};if(grade&&current.track&&taskRefs[0]&&taskRefs[0].meta.goals.includes(current.track)&&current.mode!=="debate"){const r=taskRefs[0];const safe=current.mode==="words"&&wording(answer)!==wording(r.text)&&grade==="good"?"hard":hint&&grade==="good"?"hard":grade;changes[r.id]=gradeMeta(r.meta,current.track,safe);}
    if(current.mode==="debate"||current.mode==="notion"){const track:Track=current.mode==="debate"?"use":"know";for(const r of taskRefs){const g=ratings[r.id];if(g&&answer.trim()&&r.meta.goals.includes(track))changes[r.id]=gradeMeta(r.meta,track,g);}}
    if(Object.keys(changes).length)next={...next,meta:{...next.meta,...changes}};
    if(revealed&&answer.trim()&&(current.mode==="debate"||current.mode==="compare")){next={...next,notebook:[{id:crypto.randomUUID(),prompt:current.prompt,response:answer,date:Date.now(),refs:current.ids},...next.notebook]};}
    if(next!==state&&!change(next))return;setPosition(position+1);setAnswer("");setRevealed(false);setHint(false);setRatings({});}
  const countDue=refs.reduce((n,r)=>n+TRACKS.filter(t=>due(r,t)).length,0);
  
  const learningCount=refs.filter(r=>r.meta.goals.length).length;
  const editingNotions=metaEdit?notions.filter(n=>metaEdit.notions.includes(n.id)||(notionInput.trim()&&norm(n.name).includes(norm(notionInput)))):[];
  const selectedIdea=metaEdit?ideas.find(i=>i.id===metaEdit.idea):undefined;
  const ideaSuggestions=ideaInput.trim()?ideas.filter(i=>i.id!==metaEdit?.idea&&norm(i.text).includes(norm(ideaInput))).slice(0,6):[];
  function quickPractice(){
    if(countDue){buildSession(true,mode,false,true);return;}
    const items=shuffle(refs).map(r=>taskFor(r,r.meta.idea?"reverse":r.kind==="quote"?"words":"attribution")).filter((t):t is Task=>!!t);
    start(items.slice(0,5));
  }
  const available=(m:Mode)=>m==="debate"||m==="compare"?refs.some(r=>r.meta.idea&&associated(r,refs).some(x=>x.meta.idea&&x.id!==r.id)):m==="notion"?notions.some(n=>refs.filter(r=>r.meta.notions.includes(n.id)).length>=2):refs.some(r=>!!taskFor(r,m));
  const row=(r:Ref,index:number)=><article key={r.id} className="lit-quote-reading-entry q2-literary-entry">
    <div className="lit-quote-entry-number">{String(index+1).padStart(2,"0")}</div>
    <div className="lit-quote-entry-body">
      <Quote size={20} strokeWidth={1.4} className="lit-quote-entry-mark" aria-hidden="true"/>
      {r.kind==="quote"?<blockquote>{r.text}</blockquote>:<><h3 className="q2-reference-title">{r.title}</h3><p className="q2-context">{r.text}</p></>}
      <footer><div className="lit-quote-citation"><strong>{r.author||"Unknown author"}</strong><span>{[r.work,r.locus].filter(Boolean).join(" · ")}</span>{!r.local&&r.rawAttribution.split(/\s+[—–]\s+/).slice(1).join(" — ").trim()&&<p>{r.rawAttribution.split(/\s+[—–]\s+/).slice(1).join(" — ").trim()}</p>}</div>
        <div className="lit-quote-actions"><button type="button" className="q2-quiet q2-ideas-link" onClick={()=>selectRef(r.id)} title="Open ideas and notes"><Link2 size={15}/> <span>Ideas</span></button>{!r.local&&<button className="q2-quiet q2-edit-link" title="Edit quotation" aria-label="Edit quotation" onClick={()=>editQuote(r)}><Pencil size={15}/></button>}</div>
      </footer>
      {r.meta.notions.length>0&&<div className="q2-literary-notions">{r.meta.notions.map(n=><button className="q2-quiet" key={n} onClick={()=>browse("notion",n)}>{notionName(n)}</button>)}</div>}
    </div>
  </article>;
  const related=selectedRef?associated(selectedRef,refs).slice(0,12):[];
  return <section className="q2 q2-literary" aria-label="Quotes 2.0">
    {!embedded&&<header className="q2-literary-heading"><h1>Quotations</h1></header>}
    {tab!=="archive"&&<div className="q2-literary-back"><button className="q2-quiet" onClick={()=>{setTab("archive");setSelected(null);setMetaEdit(null);setError("");}}><ArrowLeft size={15}/> Back to quotations</button></div>}
    {storageError&&<div className="q2-error" role="alert">{storageError} Local editing is disabled.</div>}{error&&<div className="q2-error" role="alert">{error}<button onClick={()=>setError("")} aria-label="Dismiss error"><X size={14}/></button></div>}{notice&&<div className="q2-notice" role="status">{notice}<button onClick={()=>setNotice("")} aria-label="Dismiss notice"><X size={14}/></button></div>}
    {api.loading?<p>Opening your shared quotations…</p>:api.error?<div className="q2-error">{api.error}<button onClick={()=>void api.reload().catch(e=>setError(String(e)))}>Retry</button></div>:<>
    {tab==="archive"&&!selectedRef&&<>
      <div className="q2-library-controls">
        <label className="q2-search"><Search size={16}/><input aria-label="Search archive" placeholder="Search passages, books or authors…" value={query} onChange={e=>setQuery(e.target.value)}/></label>
        <div className="q2-library-grouping" role="group" aria-label="Group quotations by">
          <button aria-pressed={lens==="work"} onClick={()=>browse("work")}>Source</button>
          <button aria-pressed={lens==="author"} onClick={()=>browse("author")}>Author</button>
          <button aria-pressed={lens==="notion"} onClick={()=>browse("notion")}>Notion</button>
        </div>
        <button className="q2-primary" onClick={newQuote}><Plus size={16}/> Add quotation</button>
      </div>
      <div className="q2-library-subline"><span>{refs.length} {refs.length===1?"passage":"passages"}</span><div className="q2-library-links"><button className="q2-quiet" onClick={()=>setTab("discover")}>Discover</button><button className="q2-quiet" onClick={()=>{setTab("repertoire");setError("");}}>Recall{countDue>0?" · "+countDue:""}</button><details className="q2-browse-more"><summary>More</summary><div>{([['all','All passages'],['family','Families'],['idea','Ideas'],['unclassified','Unclassified']] as const).map(([id,label])=><button key={id} aria-pressed={lens===id} onClick={e=>{browse(id);e.currentTarget.closest("details")?.removeAttribute("open");}}>{label}</button>)}</div></details></div></div>
      {lens==="idea"&&!filter&&<form className="q2-inline" onSubmit={e=>{e.preventDefault();addIdea(standalone,false);}}><input placeholder="Preserve an independent idea…" value={standalone} onChange={e=>setStandalone(e.target.value)}/><button type="submit">Preserve idea</button></form>}
      {filter&&<div className="q2-section-title"><button className="q2-quiet" onClick={()=>browse(lens)}><ArrowLeft size={15}/> {lens==="work"?"All sources":lens==="author"?"All authors":lens==="notion"?"All notions":lens==="family"?"All families":"All ideas"}</button><h2>{groups.find(g=>g.id===filter)?.label||books.get(sourceBookId||"")?.title||"Selected collection"}</h2></div>}
      {!filter&&!query&&groups.length>0?<div className="q2-literary-collections"><h2>{lens==="work"?"Sources":lens==="author"?"Authors":lens==="notion"?"Notions":lens==="family"?"Families":"Ideas"}</h2><div className="lit-quote-collections-grid">{groups.map(g=><button key={g.id} className="lit-quote-collection-card" onClick={()=>browse(lens,g.id)}><span className="lit-quote-collection-title">{g.label}</span>{lens==="work"&&<span className="lit-quote-collection-author">{refs.find(r=>workKey(r)===g.id)?.author}</span>}<span className="lit-quote-collection-foot"><span>{g.count} {g.count===1?"passage":"passages"}</span><ArrowUpRight size={16} strokeWidth={1.6}/></span></button>)}</div></div>:<><div className="q2-section-title"><h2>{lens==="unclassified"?"Unclassified passages":lens==="notion"&&filter?"Perspectives":"Passages"}</h2><small>{filtered.length} references</small></div>
      {lens==="notion"&&filter&&<div className="q2-perspectives">{[...new Set(filtered.map(r=>r.meta.idea).filter(Boolean))].map(i=><div key={i}><button onClick={()=>browse("idea",i)}>{ideaText(i)}</button><small>{[...new Set(filtered.filter(r=>r.meta.idea===i).map(r=>r.author))].filter(Boolean).join(" · ")}</small></div>)}</div>}
      <div className="lit-quote-reading-list">{filtered.map(row)}</div>{!filtered.length&&<div className="q2-empty"><BookOpen size={28}/><h3>No references here yet</h3><p>Capture a passage or explore the classical discovery collection.</p><button onClick={()=>setTab("discover")}>Discover references</button></div>}</>}
    </>}
    {tab==="archive"&&selectedRef&&<><button className="q2-quiet" onClick={()=>{setSelected(null);setMetaEdit(null);}}><ArrowLeft size={15}/> Back to quotations</button><article className="q2-literary-passage"><Quote size={23} strokeWidth={1.4} className="lit-quote-entry-mark" aria-hidden="true"/><blockquote>{selectedRef.kind==="quote"?selectedRef.text:selectedRef.title}</blockquote>{selectedRef.kind!=="quote"&&<p className="q2-context">{selectedRef.text}</p>}<div className="lit-quote-citation"><strong>{selectedRef.author||"Unknown author"}</strong><span>{[selectedRef.work,selectedRef.locus].filter(Boolean).join(" · ")}</span></div><div className="q2-literary-notions">{selectedRef.meta.notions.map(n=><button className="q2-quiet" key={n} onClick={()=>browse("notion",n)}>{notionName(n)}</button>)}</div><div className="q2-literary-actions"><button className="q2-quiet" onClick={()=>beginEdit(selectedRef)}><Link2 size={15}/> {selectedRef.meta.family||selectedRef.meta.idea||selectedRef.meta.notions.length?"Edit ideas & notions":"Add ideas & notions"}</button>{!selectedRef.local&&<button className="q2-quiet" onClick={()=>editQuote(selectedRef)}><Pencil size={15}/> Edit source</button>}<button className="q2-quiet" onClick={()=>{const task=taskFor(selectedRef,selectedRef.meta.idea?"reverse":selectedRef.kind==="quote"?"words":"attribution");if(task)start([task]);else beginEdit(selectedRef);}}>Recall this passage</button></div></article>
      {metaEdit?<div className="q2-panel q2-form"><h2>Ideas & notions</h2><label>Family<select value={metaEdit.family} onChange={e=>setMetaEdit({...metaEdit,family:e.target.value})}><option value="">Not classified</option>{FAMILIES.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label><label>Notions</label><div className="q2-inline"><input aria-label="Find or create a notion" value={notionInput} onChange={e=>setNotionInput(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();addNotion();}}} placeholder="Search or add a notion…"/><button disabled={!notionInput.trim()} onClick={addNotion}>Add</button></div>{editingNotions.length>0&&<div className="q2-chips">{editingNotions.map(n=><button key={n.id} aria-pressed={metaEdit.notions.includes(n.id)} onClick={()=>{setMetaEdit({...metaEdit,notions:metaEdit.notions.includes(n.id)?metaEdit.notions.filter(x=>x!==n.id):[...metaEdit.notions,n.id]});setNotionInput("");}}>{n.name}{metaEdit.notions.includes(n.id)&&<X size={11}/>}</button>)}</div>}
      <label>Central idea</label>{selectedIdea&&<div className="q2-current-idea"><span>{selectedIdea.text}</span><button aria-label="Detach idea" onClick={()=>setMetaEdit({...metaEdit,idea:""})}><X size={14}/></button></div>}<div className="q2-inline"><input aria-label="Find or write an idea" value={ideaInput} onChange={e=>setIdeaInput(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();addIdea(ideaInput,true);}}} placeholder="Find an idea or write your own…"/><button disabled={!ideaInput.trim()} onClick={()=>addIdea(ideaInput,true)}>Attach</button></div>{ideaSuggestions.length>0&&<div className="q2-suggestions">{ideaSuggestions.map(i=><button key={i.id} onClick={()=>{setMetaEdit({...metaEdit,idea:i.id});setIdeaInput("");}}>{i.text}</button>)}</div>}
      <details className="q2-more"><summary>Context, translation & connections</summary><div className="q2-more-body"><label>Context<textarea value={metaEdit.context} onChange={e=>setMetaEdit({...metaEdit,context:e.target.value})}/></label><label>Personal reflection<textarea value={metaEdit.reflection} onChange={e=>setMetaEdit({...metaEdit,reflection:e.target.value})}/></label><label>Original language<input value={metaEdit.lang} onChange={e=>setMetaEdit({...metaEdit,lang:e.target.value})} placeholder="e.g. French"/></label><label>Translation<textarea value={metaEdit.translation} onChange={e=>setMetaEdit({...metaEdit,translation:e.target.value})}/></label><h3>Explicit intellectual connections</h3>{metaEdit.relations.map(l=><div key={l.idea+l.type} className="q2-inline"><span>{l.type} · {ideaText(l.idea)}</span><button onClick={()=>setMetaEdit({...metaEdit,relations:metaEdit.relations.filter(x=>x!==l)})}>Remove</button></div>)}<div className="q2-inline"><select value={relType} onChange={e=>setRelType(e.target.value as Relation["type"])}>{["supports","contradicts","complements","illustrates","develops"].map(t=><option key={t}>{t}</option>)}</select><select value={relIdea} onChange={e=>setRelIdea(e.target.value)}><option value="">Choose another idea</option>{ideas.filter(i=>i.id!==metaEdit.idea).map(i=><option key={i.id} value={i.id}>{i.text}</option>)}</select><button disabled={!relIdea} onClick={()=>{if(!metaEdit.relations.some(l=>l.idea===relIdea&&l.type===relType))setMetaEdit({...metaEdit,relations:[...metaEdit.relations,{idea:relIdea,type:relType}]});setRelIdea("");}}>Link</button></div></div></details><div className="q2-actions"><button className="q2-primary" onClick={()=>{if(updateMeta(selectedRef.id,metaEdit))setMetaEdit(null);}}>Save</button><button onClick={()=>setMetaEdit(null)}>Cancel</button></div></div>:<>
      {(selectedRef.meta.idea||selectedRef.meta.context||selectedRef.meta.reflection||selectedRef.meta.translation||selectedRef.meta.relations.length>0)&&<div className="q2-literary-notes">
        {selectedRef.meta.idea&&<><h2>Idea</h2><button className="q2-quiet q2-idea-text" onClick={()=>browse("idea",selectedRef.meta.idea)}>{ideaText(selectedRef.meta.idea)}</button></>}
        {selectedRef.meta.translation&&<><h3>Translation</h3><p className="q2-context">{selectedRef.meta.translation}</p></>}{selectedRef.meta.context&&<><h3>Context</h3><p className="q2-context">{selectedRef.meta.context}</p></>}{selectedRef.meta.reflection&&<><h3>Reflection</h3><p className="q2-context">{selectedRef.meta.reflection}</p></>}
        {selectedRef.meta.relations.map(l=><button className="q2-quiet q2-idea-text" key={l.idea+l.type} onClick={()=>browse("idea",l.idea)}><Link2 size={14}/> {l.type} · {ideaText(l.idea)}</button>)}
      </div>}
      <details className="q2-more q2-literary-learning"><summary>Keep in memory{selectedRef.meta.goals.length?" · "+selectedRef.meta.goals.length+" selected":""}</summary><div className="q2-more-body"><div className="q2-chips">{TRACKS.filter(t=>t!=="words"||selectedRef.kind==="quote").map(t=><button key={t} aria-pressed={selectedRef.meta.goals.includes(t)} title={TRACK_LABEL[t]} onClick={()=>toggleGoal(selectedRef,t)}>{selectedRef.meta.goals.includes(t)&&<Check size={13}/>} {t==="know"?"Recall the idea":t==="words"?"Learn by heart":"Use in debate"}</button>)}</div>{selectedRef.meta.goals.map(t=><div key={t} className="q2-goal"><span>{TRACK_LABEL[t]}</span><small>Level {curveFor(selectedRef,t).rung}/6 · {daysUntilDue(curveFor(selectedRef,t))?"due in "+daysUntilDue(curveFor(selectedRef,t))+"d":"due now"}</small></div>)}</div></details>
      {related.length>0&&<details className="q2-more q2-literary-learning"><summary>Related passages · {related.length}</summary><div className="lit-quote-reading-list">{related.map(row)}</div></details>}
      </>}
    </>}
    {tab==="discover"&&<><div className="q2-section-title"><h2>Classical discovery</h2><small>Optional reference collection · review sources before importing</small></div><label className="q2-search"><Search size={16}/><input value={discoverQuery} onChange={e=>setDiscoverQuery(e.target.value)} placeholder="Search the canon…"/></label><div className="q2-discovery-list">{CANON.filter(c=>!refs.some(r=>r.id===state.imported[c.id])&&norm([c.author,c.title,c.work,canonText(c),...c.notions.map(notionName)].join(" ")).includes(norm(discoverQuery))).map(c=><article className="q2-discovery" key={c.id}><span className="q2-kicker" style={{color:FAMILIES.find(f=>f.id===c.family)?.color}}>{FAMILIES.find(f=>f.id===c.family)?.name} · {c.kind}</span><h3>{c.title}</h3><p className="q2-passage">{canonText(c)}</p><p className="q2-source">{c.author} · {c.work} {c.locus&&` · ${c.locus}`}</p><details className="q2-more"><summary>Idea & context</summary><p>{ideaText(c.idea)}</p>{c.context&&<p>{c.context}</p>}</details><button className="q2-quiet" disabled={busy||!!storageError} onClick={()=>void importCanon(c)}><Plus size={14}/> Save passage</button></article>)}</div></>}
    {tab==="repertoire"&&!current&&<>
      {tasks.length>0&&<div className="q2-notice">Session complete · {tasks.length} exercises. <button onClick={()=>{setTasks([]);setPosition(0);}}>Dismiss</button></div>}
      <div className="q2-practice-intro"><div><h2>A few minutes of recall</h2><p>{countDue?countDue+" reviews ready · "+learningCount+" references in learning":"Start with a few passages from your archive."}</p></div><button className="q2-primary" disabled={!refs.length} onClick={quickPractice}><Brain size={16}/> {countDue?"Review now":"Start practice"}</button></div>
      <div className="q2-modes q2-main-modes">{([{id:"words",title:"By heart",detail:"Remember the words."},{id:"reverse",title:"Recall an idea",detail:"Find the author and reference."},{id:"debate",title:"Use a reference",detail:"Make an argument from memory."}] as const).map(m=><button key={m.id} disabled={!available(m.id)} onClick={()=>buildSession(false,m.id,false,true)}><strong>{m.title}</strong><span>{m.detail}</span><ChevronRight size={15}/></button>)}</div>
      {!refs.some(r=>r.meta.idea)&&refs.length>0&&<p className="q2-practice-hint">Add ideas to your passages to unlock recall and debate.</p>}
      <details className="q2-more q2-practice-options"><summary>Custom practice & progress</summary><div className="q2-more-body"><label className="q2-limit">Session length <strong>{limit}</strong><input aria-label="Number of exercises" type="range" min={1} max={Math.max(10,Math.min(100,refs.length*3))} value={Math.min(limit,Math.max(10,Math.min(100,refs.length*3)))} onChange={e=>setLimit(Number(e.target.value))}/></label><div className="q2-inline"><select aria-label="Exercise type" value={mode} onChange={e=>setMode(e.target.value as Mode)}>{MODES.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}</select><select aria-label="Practice family" value={practiceFamily} onChange={e=>setPracticeFamily(e.target.value)}><option value="">All families</option>{FAMILIES.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select><select aria-label="Practice notion" value={practiceNotion} onChange={e=>setPracticeNotion(e.target.value)}><option value="">All notions</option>{notions.map(n=><option key={n.id} value={n.id}>{n.name}</option>)}</select></div><div className="q2-actions"><label className="q2-check"><input type="checkbox" checked={onlyDue} onChange={e=>setOnlyDue(e.target.checked)}/> Due goals only</label><button className="q2-primary" onClick={()=>buildSession()}>Start custom practice</button></div><div className="q2-summary">{TRACKS.map(t=><div key={t}><strong>{refs.filter(r=>r.meta.goals.includes(t)&&curveFor(r,t).rung>=3).length}</strong><span>{TRACK_LABEL[t]} · level 3+</span></div>)}</div></div></details>
      <button className="q2-quiet q2-notebook-link" onClick={()=>setTab("notebook")}>Past debates & reflections <ChevronRight size={14}/></button>
    </>}
    {tab==="repertoire"&&current&&<div className="q2-study"><div className="q2-study-top"><span>{position+1} / {tasks.length} · {MODES.find(m=>m.id===current.mode)?.label}</span><button onClick={()=>{setTasks([]);setPosition(0);}}>End session</button></div><div className="q2-progress"><i style={{width:`${position/tasks.length*100}%`}}/></div><h2>{current.prompt}</h2><p>{current.mode==="words"?"Write the complete passage, including the opening words.":current.mode==="debate"?"Give your position, relevant references, why they apply, and a serious counterargument before revealing.":"Try to recall before revealing the references."}</p><textarea aria-label="Your response" placeholder="Your answer…" value={answer} readOnly={revealed} onChange={e=>setAnswer(e.target.value)} rows={5}/>{!revealed?<div className="q2-actions"><button className="q2-primary" onClick={()=>setRevealed(true)}>Reveal references</button>{current.mode==="reverse"&&<button onClick={()=>setHint(true)}>Hint</button>}<button onClick={()=>nextTask()}>Skip</button>{hint&&<span>{taskRefs[0]?.author}</span>}</div>:<><div className="q2-reveal"><h3>{current.mode==="notion"||current.mode==="debate"?"Possible references":"Reference"}</h3>{current.mode==="words"&&<p>{wording(answer)===wording(taskRefs[0]?.text||"")?"Wording matches (ignoring punctuation and case).":"Wording differs — compare your response carefully."}</p>}{taskRefs.map(r=><div className="q2-answer-ref" key={r.id}><strong>{refName(r)}</strong><p>{r.text}</p>{r.meta.idea&&<p>{ideaText(r.meta.idea)}</p>}{r.meta.context&&<small>{r.meta.context}</small>}{(current.mode==="notion"||current.mode==="debate")&&r.meta.goals.includes(current.mode==="debate"?"use":"know")&&answer.trim()&&<div className="q2-rating"><small>Self-assess this specific reference: {current.mode==="debate"?"accurately used and explained before reveal?":"recalled passage or argument before reveal?"}</small>{([['again','Missed'],['hard','Partial'],['good','Recalled']] as const).map(([g,label])=><button key={g} aria-pressed={ratings[r.id]===g} onClick={()=>setRatings({...ratings,[r.id]:g})}>{label}</button>)}</div>}</div>)}</div>{current.track&&current.mode!=="debate"?<div className="q2-rating">{([['again','Missed'],['hard','Partial'],['good','Knew it']] as const).map(([g,label])=><button key={g} disabled={g==="good"&&(!answer.trim()||hint||current.mode==="words"&&wording(answer)!==wording(taskRefs[0]?.text||""))} onClick={()=>nextTask(g)}>{label}</button>)}</div>:<><p>Recognition after reveal does not establish recall. Only rate references you actually produced, and explain their relevance in debates.</p><button className="q2-primary" onClick={()=>nextTask()}>{current.mode==="compare"||current.mode==="debate"?"Keep response & continue":"Continue"}</button></>}</> }</div>}
    {tab==="notebook"&&<><button className="q2-quiet" onClick={()=>setTab("repertoire")}><ArrowLeft size={15}/> Back to practice</button><div className="q2-section-title"><h2>Past debates & reflections</h2><small>Comparisons and debates written during practice · stored on this device</small></div>{state.notebook.map(n=><article key={n.id} className="q2-panel"><span className="q2-kicker">{new Date(n.date).toLocaleDateString()}</span><h3>{n.prompt}</h3><p className="q2-context">{n.response}</p></article>)}{!state.notebook.length&&<div className="q2-empty"><p>Your debate and comparison responses will appear here.</p></div>}</>}
    </>}
    <footer className="q2-footer"><details className="q2-data"><summary>About your data</summary><p>Quotations are shared with Reading. Classifications, other references, responses and progress stay on this device.</p><button onClick={exportLocal} disabled={!!storageError}>Export local data</button></details></footer>
    {draft&&<div className="q2-overlay" ref={guard.ref} onMouseDown={guard.onBackdropMouseDown}>{guard.element}<form role="dialog" aria-modal="true" aria-label="Quotation editor" className="q2-dialog q2-form" onSubmit={e=>{e.preventDefault();void saveQuote();}}><header><h2>{editId?"Edit quotation":"Capture quotation"}</h2><button type="button" disabled={busy} onClick={guard.requestClose} aria-label="Close"><X size={18}/></button></header>{error&&<p className="q2-error">{error}</p>}<label>Quotation<textarea required rows={5} value={draft.text} onChange={e=>setDraft({...draft,text:e.target.value})}/></label><label>Linked book<select value={draft.readingId||""} onChange={e=>setDraft({...draft,readingId:e.target.value||null})}><option value="">No linked book</option>{api.books.map(b=><option key={b.id} value={b.id}>{b.title} · {b.author}</option>)}</select></label><label>Attribution<input value={draft.attribution} onChange={e=>setDraft({...draft,attribution:e.target.value})} placeholder="Author, work"/></label><label>Page or location<input value={draft.page} onChange={e=>setDraft({...draft,page:e.target.value})}/></label><button type="submit" className="q2-primary" disabled={busy||!draft.text.trim()}><Check size={15}/> {busy?"Saving…":"Save to Reading"}</button></form></div>}
  </section>;
}
