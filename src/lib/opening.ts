/* The opening ("The Discovery", Dec 2026).
   index.html paints the veil and starts the figure before any script runs. This module only decides when
   it leaves: never before the figure has formed, never while a BootScreen still says Heuresis is waiting,
   and never later than SAFETY_MS. It then lifts away over the screen that is already there. */

const FORMED_MS = 1300;   // the four parts have joined, the bordeaux has spread, the name is up
const REST_MS = 120;
const WARM_MS = 240;      // a reopening in the same session: the formed mark, briefly
const SAFETY_MS = 10000;
const SESSION_KEY = "heuresis.opening.v1";
const EASE = "cubic-bezier(.4, 0, .2, 1)";

const root = document.documentElement;
const veil = document.getElementById("heuresis-opening");
const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

let holds = 0;
let state: "showing" | "leaving" | "gone" = veil && root.dataset.opening !== "off" ? "showing" : "gone";
if (state === "gone") veil?.remove();
else window.setTimeout(() => leave(), SAFETY_MS);

/** True while the opening is on screen and has not begun to leave. */
export function openingShowing() {
  return state === "showing";
}

/** Keeps the opening up; call the returned function when the wait is over. */
export function holdOpening() {
  holds += 1;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    holds -= 1;
    // A wait often hands straight over to another (AuthGate → App) within one commit:
    // look again once the new screen has painted before letting go.
    if (holds === 0) requestAnimationFrame(() => requestAnimationFrame(() => { if (holds === 0) leave(); }));
  };
}

function leave() {
  if (state !== "showing" || !veil) return;
  const started = Number(root.dataset.openingStart) || 0;
  const minimum = reducedMotion() ? 0 : root.dataset.opening === "warm" ? WARM_MS : FORMED_MS + REST_MS;
  const wait = Math.max(0, started + minimum - performance.now());
  state = "leaving";
  window.setTimeout(() => void handOver(veil), wait);
}

async function handOver(element: HTMLElement) {
  element.classList.add("is-leaving");
  try { sessionStorage.setItem(SESSION_KEY, "1"); } catch { /* the next opening simply plays in full */ }
  const finished: Promise<unknown>[] = [];
  if (reducedMotion() || typeof element.animate !== "function") {
    finished.push(fade(element, 0, 240));
  } else {
    const stage = element.querySelector<HTMLElement>(".ho-stage");
    const bg = element.querySelector<HTMLElement>(".ho-bg");
    if (stage) finished.push(stage.animate(
      [{ opacity: 1, transform: "translateY(-3vh)" }, { opacity: 0, transform: "translateY(calc(-3vh - 10px)) scale(.985)" }],
      { duration: 300, easing: EASE, fill: "forwards" }).finished);
    if (bg) finished.push(fade(bg, 150, 400));
    settle();
  }
  await Promise.all(finished.map((promise) => promise.catch(() => undefined)));
  element.remove();
  state = "gone";
}

function fade(element: HTMLElement, delay: number, duration: number) {
  if (typeof element.animate !== "function") return Promise.resolve();
  return element.animate([{ opacity: 1 }, { opacity: 0 }], { duration, delay, easing: EASE, fill: "forwards" }).finished;
}

/* The page's blocks settle into place as the veil opens, echoing the parts that just joined. */
function settle() {
  const main = document.querySelector<HTMLElement>("#root main.desktop-content") ?? document.querySelector<HTMLElement>("#root main");
  if (!main) return;
  let level: Element = main;
  for (let depth = 0; depth < 4; depth += 1) {
    const children = blocks(level);
    if (children.length !== 1) break;
    level = children[0];
  }
  const targets = blocks(level).flatMap((block) => {
    const inner = blocks(block);
    return inner.length >= 2 && inner.length <= 4 && block.getBoundingClientRect().height > window.innerHeight * .35 ? inner : [block];
  }).filter((block) => block.getBoundingClientRect().top < window.innerHeight).slice(0, 6);
  targets.forEach((block, index) => {
    block.animate([{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "none" }],
      { duration: 700, delay: 170 + index * 55, easing: "cubic-bezier(.16, 1, .3, 1)", fill: "backwards" });
  });
}

function blocks(parent: Element) {
  return [...parent.children].filter((child): child is HTMLElement => {
    if (!(child instanceof HTMLElement)) return false;
    const rect = child.getBoundingClientRect();
    return rect.height > 0 && rect.width > 0 && getComputedStyle(child).position !== "fixed";
  });
}
