// Ratings and opening information

import { listener } from "./coach";
import { coachFocusBox } from "./dom";
import { watching } from "./matches";
import { Chess } from "chessops/chess";
import type { NormalMove } from "chessops/types";
import { makeUci } from "chessops/util";

import { winPercent } from "../accuracy";
import { brilliantCandidates } from "../brilliant";
import { type Score, afterMove as positionAfter } from "../coach";
import { analyser, currentPly, evalOn, gameMoves, ratingsOn, reviewCache, shown } from "../main";
import type { DeepMove } from "../analyser";
import type { Game } from "../game";
import { questions } from "../futures";
import { slipSays, wantsLooks } from "../phrasebook";
import { playableReply } from "../playable";
import { asksWhy, passed } from "../quietMove";
import { labelling } from "./settling";
import { type OpeningInfo, isStartPosition } from "../openings";
import { type Review, addMisses, fenOf, isDrawnPosition, isSacrifice, reviewMove } from "../review";

import {
  analysis, book, deepMoves, deepNeeded, game, match, mode, openingCache, preview, reviewing, set, showReply, viewPly,
} from "./state";

/** For each move: is it a book move, the opening name so far, and notes. */
export function openingInfo(): OpeningInfo[] {
  if (!book || mode !== "practice" || !isStartPosition(game.positionAt(0))) {
    return game.moves.map(() => ({ book: false, opening: null, notes: [] }));
  }
  // Only worked out again when the moves change
  const key = game.moves.map((m) => makeUci(m.move)).join(" ");
  if (openingCache.key !== key || openingCache.info.length !== game.length) {
    set.openingCache({ key, info: book.gameOpenings(Chess.default(), gameMoves()) });
  }
  return openingCache.info;
}

// Ratings this harsh get a second, longer look by Stockfish before they're final
export const HARSH = new Set(["Inaccuracy", "Mistake", "Blunder", "Miss", "Missed Win"]);

// A drop in the mover's winning chance this big (lichess's measure) also gets the second look
export const BIG_DROP = 8;

// ...and so does a good move this close to being a slip: a quick look puts about one in six
// of them on the wrong side of the line
const NEAR = 3;
const nearTheLine = (review: Review) => review.rating === "Good" && review.chanceBefore - review.chanceAfter >= NEAR;

export function rateMove(before: Chess, move: NormalMove): Review | undefined {
  // (kept for these scores only: a closer look at either position rates the move again)
  const [was, is] = [analyser.evals.get(fenOf(before)), analyser.evals.get(fenOf(positionAfter(before, move)))];
  const key = [fenOf(before), makeUci(move), was?.best && makeUci(was.best), ...[was?.own ?? was?.score, was?.secondScore, is?.score].map((s) => s && (s.mate !== undefined ? `#${s.mate}` : s.cp)), analyser.isPoisoned(before, move)].join(" ");
  let review = reviewCache.get(key);
  if (!review) {
    review = reviewMove(before, move, analyser.evals, analyser.isPoisoned(before, move));
    if (!review) return undefined;
    const after = positionAfter(before, move);
    // (a move that ends the game needs no second look: the analyser skips those)
    const checked = analyser.isJudged(before, move) || after.isEnd() || isDrawnPosition(after);
    // a piece offered up may be a brilliant sacrifice the quick look misjudged
    const offered = isSacrifice(before, move, after);
    const suspicious = HARSH.has(review.rating) || nearTheLine(review) || bigDrop(before, after) || offered !== undefined;
    if (!suspicious || checked) reviewCache.set(key, review);
    else deepMoves.push({ before, move, after, offered });
  }
  return review;
}

/** Did the mover's winning chance drop sharply between these positions? */
export function bigDrop(before: Chess, after: Chess): boolean {
  const score = (position: Chess): Score | undefined => {
    if (position.isCheckmate()) return { mate: position.turn === "black" ? 1 : -1 };
    if (isDrawnPosition(position)) return { cp: 0 };
    return analyser.evals.get(fenOf(position))?.score;
  };
  const a = analyser.from(before)?.score ?? score(before);
  const b = score(after);
  if (!a || !b) return false;
  const sign = before.turn === "white" ? 1 : -1;
  const drop = sign * (winPercent(a) - winPercent(b));
  return drop >= BIG_DROP;
}

/** Your slips the coach's own words give no reason for (worked out once each). */
const unexplained = new Map<string, boolean>();

/** The closer looks being taken together. */
interface Round {
  of: Game;
  depth: string;
  moves: DeepMove[];
  positions: Chess[];
}
let round: Round | null = null;

/** Has every position of the game had its quick look (and those after a move that might be brilliant)? */
function quickDone(): boolean {
  const all = Array.from({ length: game.length + 1 }, (_, i) => game.positionAt(i));
  return [...all, ...brilliantCandidates(all.slice(0, -1), analyser.evals)].every((p) => p.isEnd() || isDrawnPosition(p) || analyser.evals.has(fenOf(p)));
}

/** A move that looks like a slip, while the review is open and it hasn't had its closer look. */
export const CHECKING = "Checking";

let labels = 0; // moves whose label is still being checked
let urgent: Chess[] = []; // the looks the move on the screen waits for
let reasons = new Map<number, Chess[]>(); // "what if" positions each slip's reason waits for (by move)

/** How many labels are still being checked, and how many slips the coach is still finding the reason for. */
export const labelsLeft = () => labels;
export const whyLeft = () => reasons.size;
/** Is the coach still finding the reason for this move? */
export const whyPending = (ply: number) => reasons.has(ply - 1);

/** A rating for every move of the game (undefined while Stockfish hasn't
 *  finished, and when ratings are off). */
export function moveReviews(): (Review | undefined)[] {
  set.deepNeeded([]);
  set.deepMoves([]);
  labels = 0;
  reasons = new Map();
  urgent = [];
  if (!ratingsOn()) return game.moves.map(() => undefined);
  const checking = new Set<number>(); // the moves whose label isn't final yet
  const rated = game.moves.map((played, i) => rateMove(game.positionAt(i), played.move));
  const asked = new Set(deepMoves.map((m) => `${fenOf(m.before)} ${makeUci(m.move)}`));
  const unsure = (i: number) => asked.has(`${fenOf(game.positionAt(i))} ${makeUci(game.moves[i].move)}`);
  // A slip gets a deeper look at the move before it too: if that was really a
  // mistake, the slip is a Miss (the quick look can take a mistake for a small slip)
  // (the slip's own second look covers the position after that move)
  const follow: Chess[] = [];
  rated.forEach((review, i) => {
    if (i === 0 || !review || !HARSH.has(review.rating)) return;
    const before = game.positionAt(i - 1);
    if (analyser.isDeep(before)) return;
    checking.add(i);
    if (unsure(i)) return; // (its own closer look first: it may not be a slip at all)
    if (!follow.some((p) => fenOf(p) === fenOf(before))) follow.push(before);
  });
  const reviews = addMisses(rated);
  // A Miss is decided after the ratings, so make sure its positions get the second look too
  reviews.forEach((review, i) => {
    if (review?.rating === "Miss" && !(analyser.isDeep(game.positionAt(i)) && analyser.isDeep(game.positionAt(i + 1)))) {
      if (!unsure(i)) deepNeeded.push(...[game.positionAt(i), game.positionAt(i + 1)].filter((p) => !analyser.isDeep(p)));
      checking.add(i);
    }
  });
  reviews.forEach((review, i) => {
    if (review && (HARSH.has(review.rating) || nearTheLine(review)) && unsure(i)) checking.add(i);
  });
  // In rounds, so the labels don't depend on which look finishes first: everything the last
  // round asked for is in before the next is chosen
  const ready = !reviewing || quickDone();
  if (reviewing) {
    const left = (r: Round) => ({ ...r, moves: r.moves.filter((m) => !analyser.isJudged(m.before, m.move)), positions: r.positions.filter((p) => !analyser.isDeep(p)) });
    if (round && round.of === game && round.depth === analyser.depth) round = left(round);
    else round = null;
    // (a slip that's certain brings the position before it into the round it was found in)
    if (ready && !round?.moves.length && !round?.positions.length && !follow.length) round = { of: game, depth: analyser.depth, moves: [...deepMoves], positions: [...deepNeeded] };
    set.deepMoves(ready ? [...(round?.moves ?? [])] : []);
    set.deepNeeded(ready ? [...(round?.positions ?? []), ...follow] : []);
  } else deepNeeded.push(...follow);
  labels = Math.max(checking.size, deepMoves.length, deepNeeded.length || !ready ? 1 : 0);
  // Your own slips (a game between two others: both sides'): when nothing simply falls, what if you'd passed, and what if they had? (It tells the coach why the move was marked down.)
  const you = watching() ? undefined : listener();
  // (the move on the screen first, the rest in the game's order: two slips in a row share a position, so the order counts)
  const here = currentPly() - 1;
  const shownFirst = (m: { before: Chess }) => (here >= 0 && fenOf(m.before) === fenOf(game.positionAt(here)) ? 0 : 1);
  deepMoves.sort((a, b) => shownFirst(a) - shownFirst(b));
  const wonder = (i: number, positions: Chess[]) => reasons.set(i, [...(reasons.get(i) ?? []), ...positions]);
  // (theirs too, but only as you come to them: a review isn't kept waiting for them)
  const near = (i: number) => reviewing && i >= here && i <= here + 3;
  reviews.forEach((review, i) => {
    if (!review || !HARSH.has(review.rating) || (!watching() && game.positionAt(i).turn !== you && !near(i))) return;
    const other = asksWhy(review.rating) ? passed(game.positionAt(i)) : undefined;
    if (other && !analyser.isDeep(other)) return void wonder(i, [other]);
    const [before, after] = [game.positionAt(i), game.positionAt(i + 1)];
    const move = game.moves[i].move as NormalMove;
    const [was, is] = [analyser.from(before), analyser.evals.get(fenOf(after))];
    if (!was?.best || !analyser.isDeep(before) || !(analyser.isDeep(after) || analyser.isJudged(before, move))) return;
    const key = `${fenOf(before)} ${makeUci(move)} ${makeUci(was.best)} ${review.rating}`;
    let ask = unexplained.get(key);
    if (ask === undefined) {
      // (from the two looks alone, so the answer can't change once the others are in)
      const known = [before, after].map(fenOf);
      const said = slipSays(review.rating, before, move, was, (p) => (known.includes(fenOf(p)) ? analyser.evals.get(fenOf(p)) : undefined), "");
      ask = !!said && wantsLooks(said);
      unexplained.set(key, ask);
    }
    const better = positionAfter(before, was.best);
    const looks = questions(before, move, was.best, is?.best, analyser.isDeep(better) ? analyser.evals.get(fenOf(better))?.best : undefined);
    // (your best defences to their answer, for every slip: is what falls really lost? and how you go on after the better move: is it really won?)
    for (const position of ask ? Object.values(looks) : [looks.better, looks.defend, looks.win]) if (position && !analyser.isDeep(position)) wonder(i, [position]);
  });
  // The slip on the screen, whoever's it is: the look at the better move too, so its reason is final before it's said
  const slip = reviewing && here >= 0 && here < game.length ? reviews[here] : undefined;
  if (slip && HARSH.has(slip.rating) && !checking.has(here)) {
    const before = game.positionAt(here);
    const best = analyser.from(before)?.best;
    const missing = [before, ...(best && analyser.isDeep(before) ? [positionAfter(before, best)] : [])].filter((p) => !analyser.isDeep(p) && !reasons.get(here)?.some((q) => fenOf(q) === fenOf(p)));
    if (missing.length) wonder(here, missing);
  }
  urgent = [...(here > 0 && checking.has(here) ? deepNeeded.filter((p) => [here - 1, here, here + 1].some((i) => i <= game.length && fenOf(p) === fenOf(game.positionAt(i)))) : []), ...(reasons.get(here) ?? [])];
  // (the reasons come after the labels, starting with the slip on the screen: only that one doesn't wait for them)
  if (!reviewing || !labels) deepNeeded.push(...[...reasons].sort(([a], [b]) => Number(b === here) - Number(a === here)).flatMap(([, positions]) => positions));
  // ...and those only a hard-to-find reply makes slips are Playable (unless you're coached on the top move)
  const labelled = labelling() ? reviews.map((review, i) => (review && checking.has(i) && (HARSH.has(review.rating) || nearTheLine(review)) ? { ...review, rating: CHECKING, symbol: "" } : review)) : reviews;
  if (coachFocusBox.value === "everything") return labelled;
  return labelled.map((review, i) => {
    const before = game.positionAt(i);
    if (review?.rating !== "Inaccuracy" || before.turn !== you) return review;
    const after = game.positionAt(i + 1);
    if (!analyser.isDeep(before) || !(analyser.isDeep(after) || analyser.isJudged(before, game.moves[i].move as NormalMove))) return review;
    const does = playableReply(before, game.moves[i].move as NormalMove, analyser.from(before), analyser.evals.get(fenOf(after)));
    return does ? { ...review, rating: "Playable", symbol: "" } : review;
  });
}

/** The rating of the last analysis move (undefined until Stockfish has looked). */
export function analysisReview(): Review | undefined {
  if (!analysis || !analysis.line.length) return undefined;
  const line = analysis.line;
  return rateMove(line.positionAt(line.length - 1), line.moves[line.length - 1].move);
}

/** Which move the review (and the rating icon) is about: normally the move on
 *  screen. In a match, while you're looking at the live game, it stays on YOUR
 *  last move until you click "See Stockfish's reply". */
export function reviewPly(): number {
  const current = currentPly();
  if (match && viewPly === null && !preview && !showReply) {
    for (let ply = current; ply > 0; ply--) if (game.moverOf(ply) === match.user) return ply;
  }
  return current;
}

/** Ask the background scorer for the positions that still need a score: the
 *  position on screen first (for the eval bar), then the analysis line, then
 *  every position of the game (so each move can be rated). */
export function requestEval() {
  const wanted: Chess[] = [];
  if (evalOn()) wanted.push(shown());
  if (ratingsOn()) {
    if (analysis) wanted.push(...Array.from({ length: analysis.line.length + 1 }, (_, i) => analysis!.line.positionAt(i)));
    const ply = reviewPly();
    if (ply > 0) wanted.push(game.positionAt(ply - 1), game.positionAt(ply));
    const all = Array.from({ length: game.length + 1 }, (_, i) => game.positionAt(i));
    wanted.push(...all);
    wanted.push(...brilliantCandidates(all.slice(0, -1), analyser.evals));
    analyser.requestDeep(deepNeeded, urgent);
    analyser.requestDeepMoves(deepMoves);
  }
  analyser.request(wanted);
}
