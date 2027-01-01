import { listCards, type CardWithStats, type PackWithType } from "./heuresis";
import { packCardProgress, reviewEligible, reviewEligibleForMode, reviewedSuccessfullyToday } from "./cardProgress";
import { packShape } from "./teachingShape";
import { daysUntilDue, recallChance, stageOf } from "./knowledgeCurve";
import { assessState, directionEvidence, type GradeEvent } from "./knowledgeState";
import { defaultDirections, reconcileCardDirections, reconcileGradeEvents } from "./recommend";
import { loadGradeEvents } from "./reviewEvidence";
import { cardHasCompletedSort, SORTED_AT_KEY } from "./sort";
import { inReview, legacyExerciseTimes, readAcquisition } from "./learningStage";
import { loadLearnOverview, stateForCycle, type LearnOverview } from "./learnRounds";
import { isLearnCard, learnStatus } from "./learnSession";
import { loadStudySetup, type StudyTemplate } from "./study";
import { readRedFlag } from "./redFlags";

/**
 * Counts for NEW · LEARN · REVIEW. The three never overlap:
 *   New     unsorted cards
 *   Learn   sorted cards whose phase is Learning (some of them Ready for Review)
 *   Review  sorted cards whose phase is Review
 * Learning exercises are counted on their own and are never added to reviews.
 */
type Counts = {
  /** Review: cards due now. */
  ready: number;
  /** All sorted cards currently in Review, whether ready or not. */
  reviewCards: number;
  strongCards: number;
  /** Review first-try recall groups for the past seven local days. */
  reviewFirstTryLast7: number;
  reviewGradedLast7: number;
  movedToReviewLast7: number;
  returnedToLearnLast7: number;
  /** Learning-entry cohorts 14–42 days ago and those subsequently reaching Review. */
  learnEnteredCohort: number;
  learnSucceededCohort: number;
  /** Learn: every card currently in Learn (including those ready for Review). */
  learnCards: number;
  /** Learn: cards eligible for scored practice today (daily cap and mastery excluded). */
  learnDue: number;
  /** Learn: cards that met the Review criteria and wait to be moved. */
  learnReady: number;
  /** Distinct Learn cards finished for the local day (daily cap or moved to Review). */
  learnDoneToday: number;
  /** Learning exercises answered today / in the last seven local days. */
  learnExercisesToday: number;
  learnExercisesLast7: number;
  /** Of the exercises of the last seven days that were scored, how many were right first time. */
  learnScoredLast7: number;
  learnCorrectLast7: number;
  reviewedToday: number;
  reverseTomorrow: number;
  newReady: number;
  newToday: number;
  /** Newly introduced cards over the past seven local calendar days (including today). */
  newLast7: number;
  /** Distinct card/day review pairs, so repeated attempts do not inflate activity. */
  reviewsLast7: number;
  /** Applied cards in Review, by stage of the knowledge curve (knowledgeCurve.ts). */
  curveRecognise: number;
  curveRecall: number;
  curveExplain: number;
  curveApply: number;
  curveLongTerm: number;
  /** Applied cards due in the next seven days (not today). */
  curveDueWeek: number;
  /** Estimated recall now, summed in percent, and how many cards it covers (for an average). */
  curveRecallPercent: number;
  curveMeasured: number;
};
/** First acquisition not started yet · first acquisition in progress · came back from Review (later cycle). */
export type LearnKind = "first" | "learn" | "relearn";
/** What the Study launcher needs to filter a session without loading cards again. */
export type CardFacet = {
  tags: Array<{ id: string; name: string }>;
  favourite: boolean;
  important: boolean;
  /** Same rule as Review's "Frequently missed": two or more Again grades. */
  missed: boolean;
  learnKind?: LearnKind;
};
export type TopicReviewSummary = Counts & {
  packId: string;
  /** Unsorted cards (New), in topic order. */
  newCardIds: string[];
  /** Cards carrying a red flag, whatever their phase. */
  redFlagCount: number;
  /** Facets for every id listed in newCardIds, learnActionableCardIds and readyCardIds. */
  facets: Record<string, CardFacet>;
  /** Cards to include in an explicitly requested full-topic review. */
  readyCardIds: string[];
  learnActionableCardIds: string[];
  /** Verified Mastered cards available for an explicitly requested session. */
  masteredCardIds: string[];
};
export type ReviewOverview = Counts & {
  topics: Record<string, TopicReviewSummary>;
  /** Do not silently show a complete-looking total if any topic failed to load. */
  incomplete: boolean;
  /** False until the Learning tables exist on the server (see LEARN_MIGRATION). */
  learnAvailable: boolean;
};

const COUNT_KEYS: Array<keyof Counts> = [
  "ready", "reviewCards", "strongCards", "reviewFirstTryLast7", "reviewGradedLast7",
  "movedToReviewLast7", "returnedToLearnLast7", "learnEnteredCohort", "learnSucceededCohort", "learnCards", "learnDue", "learnReady", "learnExercisesToday", "learnExercisesLast7", "learnScoredLast7", "learnCorrectLast7", "learnDoneToday",
  "reviewedToday", "reverseTomorrow", "newReady", "newToday", "newLast7", "reviewsLast7",
  "curveRecognise", "curveRecall", "curveExplain", "curveApply", "curveLongTerm", "curveDueWeek", "curveRecallPercent", "curveMeasured",
];

function eventsByCard(events: GradeEvent[] | null) {
  const groups = new Map<string, GradeEvent[]>();
  for (const event of events ?? []) {
    const current = groups.get(event.cardId) ?? [];
    current.push(event);
    groups.set(event.cardId, current);
  }
  return groups;
}

function facetOf(card: CardWithStats, learnKind?: LearnKind): CardFacet {
  return {
    tags: card.tags.map((tag) => ({ id: tag.id, name: tag.name })),
    favourite: card.favourite,
    important: card.data["_review_important"] === "true" || card.tags.some((tag) => tag.name.toLowerCase() === "important"),
    missed: (card.stats?.again_count ?? 0) >= 2,
    learnKind,
  };
}

type TopicData = { pack: PackWithType; cards: CardWithStats[]; templates: StudyTemplate[]; defaultTemplateId: string | null; history: GradeEvent[] | null };

/**
 * The homepage and multi-collection launcher use the very same availability
 * rules as Review: learning cards only, sorted, one successful side per day,
 * with the reverse side held for tomorrow.
 */
export async function loadReviewOverview(packs: PackWithType[], now = Date.now()): Promise<ReviewOverview> {
  const sevenDayStart = new Date(now);
  sevenDayStart.setHours(0, 0, 0, 0);
  sevenDayStart.setDate(sevenDayStart.getDate() - 6);
  const today = new Date(now).toDateString();

  const loaded = await Promise.allSettled(packs.filter((pack) => pack.card_count > 0).map(async (pack): Promise<TopicData> => {
    const [cards, setup, history] = await Promise.all([
      listCards(pack.id), loadStudySetup(pack.id, pack.card_type_id), loadGradeEvents(pack.id),
    ]);
    // Duplicate directions are read as one, as in the launcher and the Review window.
    return { pack, cards: reconcileCardDirections(cards, setup.templates, setup.defaultTemplateId), templates: setup.templates,
      defaultTemplateId: setup.defaultTemplateId, history: reconcileGradeEvents(history, setup.templates, setup.defaultTemplateId) };
  }));
  const data = loaded.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
  let incomplete = loaded.some((result) => result.status === "rejected");

  // One request for every card in Learn and for Learning activity in every topic.
  let learn: LearnOverview = { available: false, cards: new Map(), packs: new Map() };
  try { learn = await loadLearnOverview(data.flatMap((topic) => topic.cards.filter(isLearnCard).map((card) => card.id)), now); }
  catch { incomplete = true; }

  const topics: Record<string, TopicReviewSummary> = {};
  for (const { pack, cards, templates, defaultTemplateId, history } of data) {
    const directions = defaultDirections(templates, defaultTemplateId).map((item) => item.id);
    const pair = directions.length === 2 ? directions : [];
    const groups = eventsByCard(history);
    const activity = learn.packs.get(pack.id);
    const summary: TopicReviewSummary = {
      packId: pack.id, ready: 0, reviewCards: 0, strongCards: 0,
      reviewFirstTryLast7: 0, reviewGradedLast7: 0, movedToReviewLast7: 0,
      returnedToLearnLast7: 0, learnEnteredCohort: 0, learnSucceededCohort: 0,
      learnCards: 0, learnDue: 0, learnReady: 0, learnDoneToday: 0,
      learnExercisesToday: activity?.attemptsToday ?? 0, learnExercisesLast7: activity?.attemptsWeek ?? 0,
      learnScoredLast7: activity?.attemptsWeek ?? 0, learnCorrectLast7: activity?.correctWeek ?? 0,
      reviewedToday: 0, reverseTomorrow: 0, newReady: 0, newToday: 0, newLast7: 0, reviewsLast7: 0, readyCardIds: [], masteredCardIds: [], learnActionableCardIds: [],
      newCardIds: [], redFlagCount: 0, facets: {},
      curveRecognise: 0, curveRecall: 0, curveExplain: 0, curveApply: 0, curveLongTerm: 0, curveDueWeek: 0, curveRecallPercent: 0, curveMeasured: 0,
    };

    for (const card of cards) {
      if (readRedFlag(card)) summary.redFlagCount += 1;
      const acquisition = readAcquisition(card.data);
      const transitions = acquisition.history;
      for (const event of transitions) {
        const at = Date.parse(event.at);
        if (!Number.isFinite(at) || at > now) continue;
        if (at >= sevenDayStart.getTime()) {
          if (event.kind === "enter_review" && event.reason === "ready") summary.movedToReviewLast7 += 1;
          if (event.kind === "enter_learning" &&
            (event.reason === "relearn" || event.reason === "repeated-mistakes")) summary.returnedToLearnLast7 += 1;
        }
        // A matured cohort counts entries, rather than distinct card identities.
        const cohortEnd = new Date(now);
        cohortEnd.setHours(0, 0, 0, 0);
        cohortEnd.setDate(cohortEnd.getDate() - 13);
        const cohortStart = new Date(now);
        cohortStart.setHours(0, 0, 0, 0);
        cohortStart.setDate(cohortStart.getDate() - 42);
        if (event.kind === "enter_learning" && at >= cohortStart.getTime() && at < cohortEnd.getTime()) {
          summary.learnEnteredCohort += 1;
          if (transitions.some((later) => later.kind === "enter_review" && later.reason === "ready" &&
              later.cycle === event.cycle && Date.parse(later.at) > at && Date.parse(later.at) <= now)) {
            summary.learnSucceededCohort += 1;
          }
        }
      }
      // Exercises recorded by the earlier Learning remain visible as activity (they carried no right/wrong).
      for (const at of legacyExerciseTimes(acquisition)) {
        if (at > now) continue;
        if (at >= sevenDayStart.getTime()) summary.learnExercisesLast7 += 1;
        if (new Date(at).toDateString() === today) summary.learnExercisesToday += 1;
      }
      if (!cardHasCompletedSort(card)) {
        summary.newReady += 1;
        summary.newCardIds.push(card.id);
        summary.facets[card.id] = facetOf(card);
        continue;
      }
      // Count newly classified cards independently from their current study phase.
      const sortedAt = card.data[SORTED_AT_KEY];
      if (typeof sortedAt === "string" && sortedAt && Number.isFinite(Date.parse(sortedAt))) {
        const sortedTime = Date.parse(sortedAt);
        if (new Date(sortedTime).toDateString() === today) summary.newToday += 1;
        if (sortedTime >= sevenDayStart.getTime() && sortedTime <= now) summary.newLast7 += 1;
      }
      const grades = history ? groups.get(card.id) ?? [] : null;
      if (grades) {
        const recent = grades.filter((grade) => grade.at >= sevenDayStart.getTime() && grade.at <= now);
        const distinctDays = new Set(recent.map((grade) => new Date(grade.at).toDateString()));
        summary.reviewsLast7 += distinctDays.size;
        // First graded attempt per card, direction and local day.
        const firstBySideAndDay = new Map<string, GradeEvent>();
        for (const grade of recent) {
          const key = (grade.templateId ?? "") + "|" + new Date(grade.at).toDateString();
          const first = firstBySideAndDay.get(key);
          if (!first || grade.at < first.at) firstBySideAndDay.set(key, grade);
        }
        summary.reviewGradedLast7 += firstBySideAndDay.size;
        for (const first of firstBySideAndDay.values()) {
          if (first.grade === "good" || first.grade === "easy") summary.reviewFirstTryLast7 += 1;
        }
        if (reviewedSuccessfullyToday(grades, now)) summary.reviewedToday += 1;
      }
      const movedToday = transitions.some(event => event.kind === "enter_review" && event.reason === "ready" && new Date(event.at).toDateString() === today && Date.parse(event.at) <= now);
      if (movedToday) summary.learnDoneToday += 1;
      if (isLearnCard(card)) {
        summary.learnCards += 1;
        const learningState = stateForCycle(learn.cards.get(card.id), acquisition.cycle);
        const status = learnStatus(card, learningState);
        if (status === "ready") summary.learnReady += 1;
        else if (learn.available && !learningState?.blockedToday) summary.learnDue += 1;
        else if (learningState?.blockedToday && !movedToday) summary.learnDoneToday += 1;
        if (learn.available && (status === "ready" || !learningState?.blockedToday)) {
          if (status === "started") summary.learnActionableCardIds.unshift(card.id);
          else summary.learnActionableCardIds.push(card.id);
          summary.facets[card.id] = facetOf(card, acquisition.cycle > 1 ? "relearn" : status === "fresh" ? "first" : "learn");
        }
        continue;
      }
      if (!inReview(card)) continue;
      summary.reviewCards += 1;
      if (!directions.length) continue;
      const oldState = assessState(directionEvidence(card, null, grades)).state;
      // Applied cards follow the knowledge curve: due on their day, never retired.
      const spaced = packShape(pack) === "rule";
      const progress = packCardProgress(spaced, card, grades, oldState, pair, now);
      if (spaced ? (progress.curve?.rung ?? 0) >= 5 : oldState === "strong" || progress.mastered) summary.strongCards += 1;
      if (spaced && progress.curve) {
        const stage = stageOf(progress.curve.rung);
        if (stage === "recognise") summary.curveRecognise += 1;
        else if (stage === "recall") summary.curveRecall += 1;
        else if (stage === "explain") summary.curveExplain += 1;
        else if (stage === "apply") summary.curveApply += 1;
        else summary.curveLongTerm += 1;
        const days = daysUntilDue(progress.curve, now);
        if (days > 0 && days <= 7) summary.curveDueWeek += 1;
        const chance = recallChance(progress.curve, now);
        if (chance !== null) { summary.curveRecallPercent += Math.round(chance * 100); summary.curveMeasured += 1; }
      }
      if (reviewEligible(progress, grades, card.stats.last_encountered_at, false, now, directions)) {
        summary.readyCardIds.push(card.id);
        summary.facets[card.id] = facetOf(card);
      }
      if (reviewEligibleForMode(progress, grades, card.stats.last_encountered_at, true, now, directions)) summary.masteredCardIds.push(card.id);
      if (grades && reviewedSuccessfullyToday(grades, now) && pair.length && progress.pendingDirections?.length === 1) {
        summary.reverseTomorrow += 1;
      }
    }
    summary.ready = summary.readyCardIds.length;
    topics[pack.id] = summary;
  }

  const values = Object.values(topics);
  const totals = Object.fromEntries(COUNT_KEYS.map((key) => [key, values.reduce((sum, topic) => sum + topic[key], 0)])) as Counts;
  return { ...totals, topics, incomplete, learnAvailable: learn.available };
}
