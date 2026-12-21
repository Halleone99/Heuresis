import { useUnsavedGuard } from "../../hooks/useUnsavedGuard";
import { useMemo, useState } from "react";
import { BookOpen, BookPlus, CalendarDays, ChevronRight, Plus, Quote, Search, Users, X } from "lucide-react";
import { ReadingJournal } from "./ReadingJournal";
import { QuotationsView } from "./QuotationsView";
import { ReadingAuthors } from "./ReadingAuthors";
import { completedInYear, completedOn, sortFinished } from "../../lib/readingCompletion";
import {
  bookDomain, bookProgress, bookShelf, notesWithShelf, useReadingLibrary,
  type BookDraft, type ReadingBook, type ReadingStatus,
} from "../../lib/readingBridge";

type ReadingArea = "library" | "authors" | "quotations";
type Tab = "current" | "next" | "catalogue" | "finished";
const TABS: Array<{ id: Tab; title: string }> = [
  { id: "current", title: "Reading now" }, { id: "next", title: "Up next" },
  { id: "catalogue", title: "Library" }, { id: "finished", title: "Finished" },
];
const EMPTY: BookDraft = { title: "", author: "", status: "To read", importance: 2 };
const STATUSES: ReadingStatus[] = ["To read", "Reading", "Read", "Abandoned"];
const statusLabel = (status: ReadingStatus) => status === "Read" ? "Finished" : status === "To read" ? "Want to read" : status;
function BookCover({ book, index }: { book: ReadingBook; index: number }) {
  return <div className="lit-book-cover" data-colour={index % 6} aria-hidden="true">
    <span className="lit-cover-emblem">✦</span>
    <strong>{book.title}</strong>
    <small>{book.author || "Unknown author"}</small>
  </div>;
}

export function ReadingView({ userId, initialArea = "library" }: { userId: string; initialArea?: ReadingArea }) {
  const api = useReadingLibrary(userId);
  const [area, setArea] = useState<ReadingArea>(initialArea);
  const [quoteSourceBookId, setQuoteSourceBookId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("current");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState<BookDraft | null>(null);
  const formGuard = useUnsavedGuard(() => setForm(null));
  const bookGuard = useUnsavedGuard(() => setSelectedId(null));
  const [editId, setEditId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [pageValue, setPageValue] = useState("");
  const selected = api.books.find((book) => book.id === selectedId) ?? null;

  const counts: Record<Tab, number> = {
    current: api.books.filter((book) => book.status === "Reading").length,
    next: api.books.filter((book) => book.status === "To read" && bookShelf(book) === "next").length,
    catalogue: api.books.filter((book) => book.status !== "Read").length,
    finished: api.books.filter((book) => book.status === "Read").length,
  };
  const currentYear = new Date().getFullYear();
  const finishedBooks = api.books.filter((book) => book.status === "Read");
  const finishedThisYear = finishedBooks.filter((book) => completedInYear(book, currentYear)).length;
  function selectArea(next: ReadingArea) {
    setArea(next); setSelectedId(null); setForm(null); setProblem("");
    if (next === "quotations") setQuoteSourceBookId(null);
  }
  function openQuotations(bookId: string) {
    setQuoteSourceBookId(bookId); setSelectedId(null); setArea("quotations");
  }
  const filtered = useMemo(() => api.books.filter((book) => {
    if (tab === "current" && book.status !== "Reading") return false;
    if (tab === "next" && !(book.status === "To read" && bookShelf(book) === "next")) return false;
    if (tab === "catalogue" && book.status === "Read") return false;
    if (tab === "finished" && book.status !== "Read") return false;
    return [book.title, book.author, bookDomain(book)].join(" ").toLowerCase().includes(query.trim().toLowerCase());
  }).sort((a, b) => tab === "finished" ? sortFinished(a, b) || a.title.localeCompare(b.title) : a.title.localeCompare(b.title)), [api.books, tab, query]);

  async function execute(operation: () => Promise<unknown>, after?: () => void) {
    if (busy) return;
    setProblem(""); setBusy(true);
    try { await operation(); after?.(); }
    catch (error) { setProblem(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  }
  function openBook(book: ReadingBook) {
    setSelectedId(book.id); setProblem("");
    const progress = bookProgress(book);
    setPageValue(progress ? `${progress.page}/${progress.pages}` : "");
  }
  function saveBook() {
    if (!form) return;
    const draft = form;
    void execute(async () => {
      if (editId) await api.updateBook(editId, draft);
      else await api.addBook(draft);
    }, () => { setForm(null); setEditId(null); });
  }
  function updateStatus(book: ReadingBook, status: ReadingStatus) {
    void execute(() => api.updateBook(book.id, {
      status,
      ...(!book.startDate && status === "Reading" ? { startDate: [new Date().getFullYear(), String(new Date().getMonth() + 1).padStart(2, "0"), String(new Date().getDate()).padStart(2, "0")].join("-") } : {}),
    }));
  }

  return <div className="lit-page lit-reading-page">
    <header className="lit-reading-topbar">
      <h1>{area === "quotations" ? "Quotations" : "Reading"}</h1>
      <nav className="lit-reading-sections" aria-label="Reading sections">
        {([
          { id: "library", label: "Library", Icon: BookOpen },
          { id: "authors", label: "Authors", Icon: Users },
          { id: "quotations", label: "Quotations", Icon: Quote },
        ] as const).map(({ id, label, Icon }) =>
          <button type="button" key={id} className={area === id ? "is-active" : ""}
            aria-current={area === id ? "page" : undefined} onClick={() => selectArea(id)}>
            <Icon size={16} strokeWidth={1.7} aria-hidden="true"/>
            <span>{label}</span>
          </button>)}
      </nav>
    </header>
    {area === "library" ? <>
    <div className="lit-reading-overview">
      <div className="lit-reading-stats" role="group" aria-label="Reading statistics">
        <span><BookOpen size={15} aria-hidden="true"/><strong>{finishedBooks.length}</strong> total read</span>
        <span><CalendarDays size={15} aria-hidden="true"/><strong>{finishedThisYear}</strong> read in {currentYear}</span>
      </div>
      <button className="lit-button is-primary" onClick={() => { setForm({ ...EMPTY, status: tab === "finished" ? "Read" : "To read" }); setEditId(null); setProblem(""); }}><BookPlus size={16}/> {tab === "finished" ? "Add finished book" : "Add book"}</button>
    </div>
    <div className="lit-toolbar">
      <div className="lit-tabs" role="tablist" aria-label="Reading shelves">
        {TABS.map((item) => <button role="tab" aria-selected={tab === item.id} key={item.id}
          className={tab === item.id ? "is-active" : ""} onClick={() => { setTab(item.id); setSelectedId(null); }}>
          {item.title}<span>{counts[item.id]}</span></button>)}
      </div>
      <label className="lit-search"><Search size={15}/><input placeholder="Find a book or author…" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Find a book or author"/></label>
    </div>
    {api.loading ? <p className="lit-feedback" role="status">Opening your reading collection…</p>
      : api.error ? <div className="lit-feedback is-error" role="alert">{api.error} <button type="button" onClick={() => void api.retry()}>Retry</button></div>
      : filtered.length === 0 ? <div className="lit-empty"><BookOpen size={30}/><h2>{query ? "No matching books" : tab === "current" ? "No books in progress" : "This shelf is empty"}</h2>
          <p>{query ? "Try a different title or author." : tab === "finished" ? "Add a completed book to preserve its essential notes and quotations." : "Choose Library to see your books, or add a new one."}</p></div>
      : tab === "finished" ? <div className="lit-finished-list" role="list" aria-label="Finished books">
        {filtered.map((book) => {
          const count = api.quotes.filter((quote) => quote.readingId === book.id).length;
          return <div className="lit-finished-row" role="listitem" key={book.id}>
            <button type="button" className="lit-finished-book" onClick={() => openBook(book)} aria-label={"Open " + book.title + " notes"}>
              <strong>{book.title}</strong><small>{book.author || "Author not recorded"}</small>
            </button>
            <span className="lit-finished-date" title="Completion date">{completedOn(book) || "Date unknown"}</span>
            <button type="button" className="lit-finished-action" onClick={() => openBook(book)}>Notes</button>
            <button type="button" className="lit-finished-action" onClick={() => openQuotations(book.id)}>
              <Quote size={14} aria-hidden="true"/>{count} {count === 1 ? "quote" : "quotes"}
            </button>
          </div>;
        })}
      </div> : <div className="lit-book-grid">
        {filtered.map((book, index) => {
          const progress = bookProgress(book);
          return <button key={book.id} className="lit-book-card" onClick={() => openBook(book)}>
            <BookCover book={book} index={index}/>
            <div className="lit-book-description"><span className="lit-mini-label">{bookDomain(book) || book.status}</span>
              <h2>{book.title}</h2><p>{book.author || "Author not recorded"}</p>
              <div className="lit-card-bottom"><span>Open book</span><ChevronRight size={16}/></div>
              {progress ? <div className="lit-progress-bar" title={`Page ${progress.page} of ${progress.pages}`}><i style={{ width: `${progress.page / progress.pages * 100}%` }}/></div> : null}
            </div>
          </button>;
        })}
      </div>}
    </> : area === "authors" ? <ReadingAuthors userId={userId} books={api.books} quotes={api.quotes}
      onOpenBook={openBook} onAddBook={(author) => { setEditId(null); setProblem(""); setForm({ ...EMPTY, author }); }}
      onLinkBook={async (bookId, author) => { await api.updateBook(bookId, { author }); }}/>
    : <div className="lit-reading-quotes">
      <QuotationsView userId={userId} sourceBookId={quoteSourceBookId} onOpenReading={() => selectArea("library")} embedded/>
    </div>}
    {problem && !selected && !form ? <p className="lit-feedback is-error" role="alert">{problem}</p> : null}
    {selected ? <div className="lit-dialog-backdrop" ref={bookGuard.ref} onMouseDown={bookGuard.onBackdropMouseDown}>{bookGuard.element}
      <section className="lit-dialog lit-book-dialog" role="dialog" aria-modal="true" aria-label={selected.title} onKeyDown={(event) => { if (event.key === "Escape") bookGuard.requestClose(); }}>
        <header><span className="lit-eyebrow">BOOK DETAILS</span><button className="lit-icon" onClick={bookGuard.requestClose} aria-label="Close book details"><X size={18}/></button></header>
        <div className="lit-detail-intro"><BookCover book={selected} index={api.books.indexOf(selected)}/>
          <div><h2>{selected.title}</h2><p>{selected.author || "Author not recorded"}</p>
          <span className="lit-mini-label">{bookDomain(selected) || "Personal collection"} · Priority {selected.importance}</span></div></div>
        <label className="lit-field">Shelf status
          <select value={selected.status} disabled={busy} onChange={(event) => updateStatus(selected, event.target.value as ReadingStatus)}>
            {STATUSES.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}
          </select>
        </label>
        {selected.status === "Read" ? <p className="lit-finished-detail">Finished: {completedOn(selected) || "Date unknown"} · Use Edit book to correct the completion year or date.</p> : null}
        {selected.status === "To read" ? <button className="lit-button" disabled={busy}
          onClick={() => void execute(() => api.updateBook(selected.id, { notes: notesWithShelf(selected, bookShelf(selected) === "next" ? "library" : "next") }))}>
          {bookShelf(selected) === "next" ? "Remove from Next" : "Add to Next"}
        </button> : null}
        <ReadingJournal key={selected.id} book={selected} api={api}/>
        <div className="lit-form-row"><label className="lit-field">Page progress (e.g. 45/250)
            <input value={pageValue} placeholder="Page / total pages" onChange={(event) => setPageValue(event.target.value)}/></label>
          <button className="lit-button" disabled={busy} onClick={() => {
            const match = pageValue.match(/^\s*(\d+)\s*\/\s*(\d+)\s*$/);
            if (!match) { setProblem("Use page/total, for example 45/250."); return; }
            void execute(() => api.setProgress(selected, Number(match[1]), Number(match[2])), bookGuard.settle);
          }}>Save progress</button></div>
        <div className="lit-form-actions">
          <button className="lit-button" onClick={() => { setForm({ title: selected.title, author: selected.author, status: selected.status, importance: selected.importance, finishDate: completedOn(selected) }); setEditId(selected.id); setSelectedId(null); }}>Edit book</button>
          <button className="lit-button" onClick={() => openQuotations(selected.id)}><Quote size={14}/> Open all quotations</button>
        </div>
        {problem ? <p className="lit-feedback is-error" role="alert">{problem}</p> : null}
      </section></div> : null}
    {form ? <div className="lit-dialog-backdrop" ref={formGuard.ref} onMouseDown={formGuard.onBackdropMouseDown}>{formGuard.element}
      <form className="lit-dialog" role="dialog" aria-modal="true" aria-label={editId ? "Edit book" : "Add book"} onSubmit={(event) => { event.preventDefault(); saveBook(); }}>
        <header><h2>{editId ? "Edit book" : "Add to your collection"}</h2><button type="button" className="lit-icon" onClick={formGuard.requestClose} aria-label="Close"><X size={18}/></button></header>
        <label className="lit-field">Title<input required autoFocus value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })}/></label>
        <label className="lit-field">Author<input value={form.author} onChange={(event) => setForm({ ...form, author: event.target.value })}/></label>
        <div className="lit-form-row">
          <label className="lit-field">Status<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as ReadingStatus })}>
            {STATUSES.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}</select></label>
          <label className="lit-field">Priority<select value={form.importance} onChange={(event) => setForm({ ...form, importance: Number(event.target.value) })}>
            {[1, 2, 3, 4].map((importance) => <option key={importance} value={importance}>P{importance}</option>)}</select></label>
        </div>
        {form.status === "Read" ? <label className="lit-field">Date finished (optional)
          <input value={form.finishDate ?? ""} maxLength={10} inputMode="numeric" placeholder="YYYY or YYYY-MM-DD"
            onChange={(event) => setForm({ ...form, finishDate: event.target.value })}/>
          <small>Enter a year, an exact date, or leave blank if unknown. Historical books will not be counted as finished this year without a matching year.</small>
        </label> : null}
        {problem ? <p className="lit-feedback is-error" role="alert">{problem}</p> : null}
        <div className="lit-form-actions"><button type="button" className="lit-button" onClick={() => setForm(null)}>Cancel</button>
          <button disabled={busy || !form.title.trim()} className="lit-button is-primary" type="submit"><Plus size={15}/>{busy ? "Saving…" : editId ? "Save changes" : "Add book"}</button></div>
      </form></div> : null}
  </div>;
}
