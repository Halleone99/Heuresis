import { ChevronDown, Flag } from "lucide-react";
import { useEffect, useState, type ComponentProps } from "react";
import { getCard, isDiscarded, listCards, listRedFlaggedCards, type CardWithStats, type Collection, type PackWithType } from "../lib/heuresis";
import { buildRound, learnable, packLanguage, toLearnCard } from "../lib/learnExercises";
import { flagRecallExercise, readRedFlag, recordFlagSession, redFlagStage } from "../lib/redFlags";
import LearningSession from "./LearningSession";
import ReviewCardEditor from "./ReviewCardEditor";
import "./red-flags.css";

type Props = { packs: PackWithType[]; collections: Collection[]; revision: number };
type Target = { card: CardWithStats; pack: PackWithType };
type Session = Pick<ComponentProps<typeof LearningSession>, "topics" | "title" | "flagSession">;

export default function RedFlagsPanel({ packs, collections, revision }: Props) {
  const [open, setOpen] = useState(false);
  const [cards, setCards] = useState<CardWithStats[] | null>(null);
  const [edit, setEdit] = useState<Target | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const byPack = new Map(packs.map((pack) => [pack.id, pack]));
  const targets = (cards ?? []).flatMap((card) => {
    const pack = byPack.get(card.pack_id);
    const flag = readRedFlag(card);
    return pack && flag ? [{ card, pack, flag }] : [];
  }).sort((a, b) => b.flag.flaggedAt.localeCompare(a.flag.flaggedAt));

  useEffect(() => {
    if (!open) return;
    let active = true;
    void listRedFlaggedCards().then((items) => {
      if (active) setCards(items);
    }).catch((failure) => {
      if (active) setError(failure instanceof Error ? failure.message : "Could not load red flags.");
    });
    return () => { active = false; };
  }, [open, revision, reload]);

  function refresh() { setReload((value) => value + 1); }

  async function begin({ card, pack }: Target, kind: "practice" | "recall") {
    if (opening) return;
    setOpening(true); setError("");
    try {
      const current = await getCard(card.id);
      const flag = current && readRedFlag(current);
      if (!current || !flag || current.retention !== "learning" || isDiscarded(current)) {
        refresh();
        throw new Error("This card is no longer flagged for practice.");
      }
      if (kind === "recall" && redFlagStage(current, flag) !== "recall") {
        refresh();
        throw new Error("Complete the exercises and wait until the following day before checking recall.");
      }
      const language = packLanguage(pack, collections.find((item) => item.id === pack.collection_id)?.title);
      const view = toLearnCard(current, pack, language);
      if (!learnable(view)) throw new Error("Add a prompt and an answer before starting the exercises.");
      const neighbours = await listCards(pack.id);
      const topic = { pack, language, cards: [current, ...neighbours.filter((item) => item.id !== current.id)] };
      const inputs = { card: view, pool: topic.cards.map((item) => toLearnCard(item, pack, language)).filter(learnable), round: 1, seed: crypto.randomUUID() };
      const plan = kind === "practice" ? buildRound(inputs) : [await flagRecallExercise(current, flag, topic, inputs)];
      setSession({ topics: [topic], title: kind === "practice" ? "Recovery exercises" : "Recall check",
        flagSession: { cardId: current.id, kind, plan, onComplete: (correct) => recordFlagSession(current, flag, kind, correct) } });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not open this card.");
    } finally { setOpening(false); }
  }

  return <section className="red-flags" aria-label="Red flags">
    <button className="red-flags-toggle" type="button" aria-expanded={open} aria-controls="red-flags-list"
      onClick={() => { setOpen(!open); setError(""); }}>
      <Flag size={16} aria-hidden="true" /> <strong>Red flags</strong>
      {open && targets.length > 0 ? <span>{targets.length}</span> : null}
      <ChevronDown size={16} aria-hidden="true" />
    </button>
    {open ? <div id="red-flags-list" className="red-flags-content">
      {error ? <p role="alert">{error} <button type="button" onClick={() => { setError(""); refresh(); }}>Refresh</button></p> : null}
      {opening ? <p role="status">Preparing exercises…</p> : null}
      {!cards && !error ? <p role="status">Loading red flags…</p> : null}
      {cards && !targets.length ? <p>Flag a card in Review to add it here.</p> : null}
      {targets.length ? <ul>{targets.map(({ card, pack, flag }) => {
        const view = toLearnCard(card, pack, packLanguage(pack, collections.find((item) => item.id === pack.collection_id)?.title));
        const stage = redFlagStage(card, flag);
        return <li key={card.id}>
          <div className="red-flags-card"><strong>{view.term || "Untitled card"}</strong><small>{pack.title}</small></div>
          <span className="red-flags-stage" data-stage={stage}>{stage === "recall" ? "Ready for recall" : stage === "waiting" ? "Recall tomorrow" : "Needs practice"}</span>
          <div className="red-flags-actions">
            <button type="button" disabled={opening} onClick={() => { setError(""); setEdit({ card, pack }); }}>Edit card</button>
            <button type="button" disabled={opening} className="red-flags-primary"
              onClick={() => void begin({ card, pack }, stage === "recall" ? "recall" : "practice")}>
              {stage === "recall" ? "Check recall" : stage === "waiting" ? "Practise again" : "Start exercises"}
            </button>
          </div>
        </li>;
      })}</ul> : null}
    </div> : null}
    {edit ? <ReviewCardEditor key={edit.card.id} card={edit.card} pack={edit.pack} saveLabel="Save and start exercises"
      onClose={() => setEdit(null)} onSaved={(card) => {
        setEdit(null);
        setCards((items) => items?.map((item) => item.id === card.id ? card : item) ?? null);
        void begin({ card, pack: edit.pack }, "practice");
      }} /> : null}
    {session ? <LearningSession {...session} onClose={() => { setSession(null); refresh(); }} onChanged={refresh} /> : null}
  </section>;
}
