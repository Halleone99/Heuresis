// Daily study preferences are device-local; progress comes from persisted study history.
export const DAILY_STUDY_EVENT = "heuresis:daily-study-changed";
const KEY = "heuresis.dailyStudy.v1";
export const DAILY_STAGES = ["new", "learn", "review"] as const;
export type DailyStage = typeof DAILY_STAGES[number];
export type StageNumbers = Record<DailyStage, number>;
export type DailyStudyLimits = { total: number; shares: StageNumbers };
export const DEFAULT_DAILY_STUDY: DailyStudyLimits = { total: 60, shares: { new: 10, learn: 20, review: 70 } };

function integer(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(Number.isFinite(value) ? value : min)));
}
// Largest remainder preserves the exact total; ties favour Review, then Learn.
export function allocateStudy(total: number, weights: StageNumbers): StageNumbers {
  total = integer(total, 0, 1000);
  const sum = DAILY_STAGES.reduce((n, k) => n + Math.max(0, weights[k]), 0);
  const exact = DAILY_STAGES.map(k => ({ k, n: sum ? total * Math.max(0, weights[k]) / sum : k === "review" ? total : 0 }));
  const result = { new: 0, learn: 0, review: 0 };
  for (const e of exact) result[e.k] = Math.floor(e.n);
  let left = total - DAILY_STAGES.reduce((n, k) => n + result[k], 0);
  exact.sort((a, b) => (b.n % 1) - (a.n % 1) || DAILY_STAGES.indexOf(b.k) - DAILY_STAGES.indexOf(a.k));
  for (const e of exact) if (left-- > 0) result[e.k]++;
  return result;
}
export function normalizeDailyStudy(value: DailyStudyLimits): DailyStudyLimits {
  const shares = Object.fromEntries(DAILY_STAGES.map(k => [k, integer(value.shares?.[k], 0, 100)])) as StageNumbers;
  return { total: integer(value.total, 1, 1000), shares: allocateStudy(100, shares) };
}
export function updateStudyShare(limits: DailyStudyLimits, stage: DailyStage, share: number): DailyStudyLimits {
  share = integer(share, 0, 100);
  const others = { ...limits.shares, [stage]: 0 };
  if (!DAILY_STAGES.some(k => k !== stage && others[k] > 0)) others[stage === "review" ? "learn" : "review"] = 1;
  return { ...limits, shares: { ...allocateStudy(100 - share, others), [stage]: share } };
}
export function dailyStudyTargets(limits: DailyStudyLimits): StageNumbers {
  return allocateStudy(limits.total, limits.shares);
}
export function dailyStudyRemaining(targets: StageNumbers, done: StageNumbers, available: StageNumbers): StageNumbers {
  return Object.fromEntries(DAILY_STAGES.map(k => [k, Math.min(Math.max(0, available[k]), Math.max(0, targets[k] - done[k]))])) as StageNumbers;
}
export function readDailyStudy(): DailyStudyLimits {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as DailyStudyLimits | null;
    if (raw && Number.isFinite(raw.total) && raw.shares && DAILY_STAGES.every(k => Number.isFinite(raw.shares[k]))) return normalizeDailyStudy(raw);
  } catch { /* Device preference only. */ }
  return { total: DEFAULT_DAILY_STUDY.total, shares: { ...DEFAULT_DAILY_STUDY.shares } };
}
export function saveDailyStudy(value: DailyStudyLimits): DailyStudyLimits {
  const next = normalizeDailyStudy(value);
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* Device preference only. */ }
  window.dispatchEvent(new Event(DAILY_STUDY_EVENT));
  return next;
}
