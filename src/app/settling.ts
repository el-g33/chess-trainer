// A review opens at once; everything is done behind it, while you read (the move on
// the screen first):
//   0. a quick look at every move: its grade shows as soon as it's in
//   1. the closer looks at the slips (yours first): until then a move that
//      looks like a slip is only "Checking", so nobody is told off for a move
//      the closer look clears
//   2. the coach's "what if" looks, which only the reasons need (the slip on
//      the screen first)
// Your slips are saved, and the turning points shown, once the labels are final.

import { analyser, currentPly, evalOn } from "../main";
import { type Review, fenOf } from "../review";
import type { Game } from "../game";
import { drawStats, noteAccuracy } from "./coach";
import { PREP_STALL_MS, keepAnalysis, withBook } from "./matches";
import { saveGameMistakes, saveGameSummary } from "./openingDemos";
import { labelsLeft, moveReviews, requestEval, whyLeft, whyPending } from "./ratings";
import { analysis, currentView, deepening, game, menuOpen, mode, preview, quiz, reviewing, set, stepper } from "./state";
import { refresh } from "./draw";

interface Settling {
  of: Game;
  labelled: boolean; // the labels are final
  last: (Review | undefined)[]; // the ratings so far
  sign: string; // what the screen shows, to redraw only when it changes
  left: string; // what's left to look at...
  since: number; // ...and since when: stuck, it's shown as it is
  timer: number;
}
let now: Settling | null = null;

/** Is the review on the board still being gone over? */
const on = () => now !== null && now.of === game && reviewing && !(deepening && !deepening.done);

/** Are its labels still being checked? */
export const labelling = () => on() && !now!.labelled;

/** The review opens (every move has had its quick look): the rest goes on behind it. */
export function beginSettling() {
  if (now) clearInterval(now.timer);
  now = { of: game, labelled: false, last: [], sign: "", left: "", since: performance.now(), timer: window.setInterval(() => (now?.of === game ? refresh() : end()), 10_000) };
}

function end() {
  if (now) clearInterval(now.timer);
  now = null;
}

/** After each redraw: save what's final, once it is. */
export function checkSettling() {
  if (!now) return;
  if (deepening && !deepening.done) return end(); // (looking deeper saves its own)
  if (!on()) return;
  const mine = now;
  if (!mine.labelled) {
    mine.last = withBook(moveReviews()); // (moves still being checked aren't slips yet)
    const left = `${labelsLeft()}/${analyser.progress().done}/${analyser.idle}`;
    if (left !== mine.left) Object.assign(mine, { left, since: performance.now() });
    const slower = (analyser.depth === "deep" ? 4 : 1) * (analyser.wantsFull ? 2 : 1);
    if (labelsLeft() && performance.now() - mine.since < PREP_STALL_MS * slower) return;
    mine.labelled = true;
    const final = withBook(moveReviews());
    keepAnalysis();
    saveGameMistakes(final, currentView !== "stats"); // (reading the moves already: no pop-up over them)
    saveGameSummary(final);
    noteAccuracy(true);
    if (currentView === "stats") drawStats();
  }
  if (labelsLeft() || whyLeft() || !analyser.idle) return;
  keepAnalysis();
  end();
}

/** Another look is in: true when the screen shows nothing new, so it isn't
 *  redrawn (a button redrawn under a finger misses the tap). */
export function nothingNew(): boolean {
  if (!on() || menuOpen || analysis || preview || stepper || quiz) return false;
  const list = moveReviews();
  requestEval();
  const ply = currentPly();
  const stage = now!.labelled ? "labelled" : analyser.scored ? "checking" : "looking";
  const sign = currentView === "stats" ? stage : [stage, currentView, ply, whyPending(ply), evalOn() ? JSON.stringify(analyser.evals.get(fenOf(game.positionAt(ply)))?.score) : "",
    ...(analyser.scored ? list : [list[ply - 1]]).map((review) => review?.rating)].join("|");
  now!.last = withBook(list);
  if (sign !== now!.sign || !labelsLeft() !== now!.labelled || (now!.labelled && !whyLeft())) {
    now!.sign = sign;
    return false;
  }
  const count = document.getElementById("checking-left");
  if (count) count.textContent = checkingWords(labelsLeft());
  const fill = document.querySelector<HTMLElement>(".stats-progress-fill");
  const { done, total } = analyser.progress();
  if (fill && total) fill.style.width = `${Math.round((done / total) * 100)}%`;
  return true;
}

export const checkingWords = (left: number) => (!analyser.scored ? "Checking every move, then the turning points appear here." : left > 1 ? `Double-checking ${left} moves, then the turning points appear here.` : "Double-checking one last move, then the turning points appear here.");

/** Leaving before it's done: the slips already checked are saved, and the looks kept for next time. */
export function leaveSettling() {
  const mine = now;
  if (!mine) return;
  end();
  if (mine.of !== game) return;
  const was = { reviewing, mode };
  set.reviewing(true); // (whose game it was is asked of the review)
  set.mode("practice");
  keepAnalysis();
  if (!mine.labelled && mine.last.length && mine.last.every(Boolean)) {
    saveGameMistakes(mine.last, true);
    saveGameSummary(mine.last);
    noteAccuracy();
  }
  set.reviewing(was.reviewing);
  set.mode(was.mode);
}
