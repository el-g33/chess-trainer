// Practice that plays on. After you play the better move in a practised
// position, you spar from there in two rounds:
//  1. Their replies: up to three lines, each starting with a different reply -
//     the ones your opponents played there in your games first, then replies
//     players at their level often choose - ordered from the one that suits
//     you most to the strongest. Each line runs for 5 of your moves.
//  2. A stronger opponent: the same position, against good, sound moves (one
//     of the best few each time), so you train above your opponents' level.
// Every move gets its reason: a good move what it does, a slip what it allows.
// A move that costs you pauses the game: Show me why plays out what it
// allows, then Take it back lets you correct it (or Carry on).

import { makeFen } from "chessops/fen";
import { makeSan, parseSan } from "chessops/san";
import { type Chess, normalizeMove } from "chessops/chess";
import type { Color, NormalMove } from "chessops/types";
import { makeUci, opposite, parseUci } from "chessops/util";

import { bestMoveWords, ideaWords, takesBack, whyLess } from "../better";
import { afterMove as positionAfter } from "../coach";
import { type Band, likelyMoves } from "../explore";
import { coachAnalysis } from "../main";
import { recordAttempt } from "../mistakes";
import { narrateMove, verdict } from "../narrate";
import { moveWords } from "../openingSummary";
import { type Evaluation, type Review, fenOf, reviewMove, winningChance } from "../review";
import { play } from "../sounds";

import { type CoachButton, WORTH_SHOWING, closeStepper, labelledButton, moveShapes, slipStory } from "./coach";
import { $, levelBox } from "./dom";
import { refresh } from "./draw";
import type { Practice } from "./openingDemos";
import { moveSound } from "./startMenu";
import { game, practice, set, stepper } from "./state";

export const PLAY_OUT_MOVES = 5; // your moves in each line
const THINK = 0.6; // seconds Stockfish takes on each move
const REPLY_PAUSE = 500; // ms before their reply, so it can be followed
// After a good move, its reason stays up this long before their reply comes
// (time to read it: a little per letter, within limits)
const readTime = (text: string) => Math.min(5000, Math.max(1800, 900 + text.length * 45));
const SLIP = 4; // a move this much worse (winning chances, 0-100) than the best is "a little less accurate"
const COSTLY = 10; // ...and this much worse costs you (the game pauses)
const KEPT = 5; // finishing within this of where you started counts as keeping it
const LINES = 3; // lines in the first round
const STRONG_RANGE = 4; // the stronger opponent plays one of the moves within this of its best

export interface PlayOutSetup {
  replies?: Record<string, Record<string, number>>; // position key → their moves (SAN) → games
}

export interface PlayOutMove {
  san: string;
  words: string; // "Knight to f3"
  kind: "good" | "slip" | "costly";
  why: string; // the reason, as the coach said it
  better?: string; // "knight to f3"
  reply?: string; // what their reply did, in words
}

/** A move that cost you, waiting for you: see why, take it back or carry on. */
interface Pending {
  kind: "slip" | "costly";
  before: Chess;
  move: NormalMove;
  review: Review;
  beforeEval: Evaluation;
  afterEval?: Evaluation;
  edge: number | null; // your edge before it
}

export interface PlayOut {
  user: Color;
  from: number; // the game's length when it started (to play it again)
  start: number | null; // your winning chance then, 0-100
  edge: number | null; // and now
  moves: PlayOutMove[];
  waiting: boolean;
  said?: string; // the word on your last move, kept while they reply
  kept?: boolean;
  first?: NormalMove; // their first reply in this line
  strong?: boolean; // round 2: the stronger opponent
  pending?: Pending;
  fixes: number; // costly moves taken back
  fixedSlips?: number; // less accurate ones taken back
}

/** One line of round 1: their reply, and how it went. */
export interface SparLine {
  move: NormalMove;
  words: string; // "pawn to d5"
  games: number; // how often your opponents played it (0: a common reply at their level)
  kept?: boolean;
  slips?: number;
  fixes?: number;
}

/** Both rounds from a practised position. */
export interface Spar {
  from: number; // the game's length after your move (their turn)
  start: number; // your winning chance there
  lines: SparLine[];
  line: number; // the line being played (round 1)
  round: 1 | 2;
  strong?: { kept?: boolean; slips?: number; fixes?: number };
  recorded?: boolean;
}

// The review's general words for a slip, which say nothing about the move itself
const GENERAL = /^(Not bad, but there was something stronger|Playable, but there was a better move|Hmm, that hands over the advantage|That's a mistake: there was a much better move|Ouch, that's a big mistake|That one really hurts, I'm afraid|Interesting choice)\.?$/;

const positionKey = (fen: string) => fen.split(" ").slice(0, 4).join(" ");
const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** How you stand, in words: "level", "a little better"... */
export function edgeWords(chance: number): string {
  if (chance >= 80) return "winning";
  if (chance >= 62) return "clearly better";
  if (chance >= 54) return "a little better";
  if (chance > 46) return "level";
  if (chance > 38) return "a little worse";
  if (chance > 20) return "clearly worse";
  return "losing";
}

/** The level you play the coach at, as an opponent band. */
function yourBand(): Band {
  const level = levelBox.selectedIndex;
  return level <= 1 ? "beginner" : level <= 3 ? "club" : level === 4 ? "advanced" : level === 5 ? "expert" : "master";
}

/** Stockfish's look at a position, as a review keeps it (scores from White's side). */
export async function evaluate(position: Chess, lines = 2, seconds = THINK): Promise<Evaluation | undefined> {
  if (position.isEnd()) return undefined;
  const found = await coachAnalysis.analyse(position.clone(), seconds, lines);
  const [first, second] = found;
  if (!first?.pv.length) return undefined;
  return {
    score: first.score, best: first.pv[0], line: first.pv.map(makeUci).join(" "),
    ...(second?.pv.length ? { second: second.pv[0], secondScore: second.score } : {}),
  };
}

/** A move rated as a review rates it, from looks at the positions either side. */
export function rateMove(before: Chess, move: NormalMove, beforeEval: Evaluation, afterEval: Evaluation | undefined): Review | undefined {
  const evals = new Map<string, Evaluation>([[fenOf(before), beforeEval]]);
  if (afterEval) evals.set(fenOf(positionAfter(before, move)), afterEval);
  return reviewMove(before, move, evals);
}

// -- Starting the rounds -------------------------------------------------------------

/** You've played the better move: pick their replies and start round 1. */
export function startPlayOut(p: Practice, said: string) {
  const user = opposite(game.position.turn);
  const from = game.length;
  p.state = "playing";
  p.note = `${said} Now we spar on from here. Picking their replies…`;
  p.mood = "happy";
  p.out = { user, from, start: null, edge: null, moves: [], waiting: true, fixes: 0 };
  p.spar = undefined;
  refresh();
  const index = p.index;
  void (async () => {
    const position = game.position.clone();
    const [best] = await coachAnalysis.analyse(position.clone(), THINK, 1);
    const start = best ? winningChance(best.score, user) : 50;
    const lines = await pickLines(p, position, user);
    if (practice !== p || p.index !== index || game.length !== from) return;
    p.spar = { from, start, lines, line: 0, round: 1 };
    if (!lines.length) return startStrong(p);
    startLine(p, 0);
  })();
}

/** Round 1's lines: the replies your opponents played here first, then common
 *  ones at their level, up to three, from the one that suits you most to the strongest. */
async function pickLines(p: Practice, position: Chess, user: Color): Promise<SparLine[]> {
  const found = new Map<string, SparLine>();
  const known = p.playOut?.replies?.[positionKey(makeFen(position.toSetup()))] ?? {};
  for (const [san, games] of Object.entries(known).sort((a, b) => b[1] - a[1])) {
    const move = parseSan(position, san) as NormalMove | undefined;
    if (move && position.isLegal(move) && found.size < LINES) found.set(makeUci(move), { move, words: moveWords(position, move), games });
  }
  if (found.size < LINES) {
    for (const likely of await likelyMoves(coachAnalysis, position, yourBand())) {
      if (found.size >= LINES) break;
      const key = makeUci(likely.move);
      if (!found.has(key)) found.set(key, { move: likely.move, words: moveWords(position, likely.move), games: 0 });
    }
  }
  // (each reply scored the same way: how you stand after it)
  const scored: [SparLine, number][] = [];
  for (const line of found.values()) {
    const score = await coachAnalysis.moveScore!(position.clone(), line.move, THINK);
    scored.push([line, winningChance(score, user)]);
  }
  return scored.sort((a, b) => b[1] - a[1]).map(([line]) => line);
}

function startLine(p: Practice, index: number, said = "") {
  const spar = p.spar!;
  if (stepper) closeStepper();
  while (game.length > spar.from) game.undo();
  spar.round = 1;
  spar.line = index;
  const user = opposite(game.position.turn);
  const line = spar.lines[index];
  p.out = { user, from: spar.from, start: spar.start, edge: spar.start, moves: [], waiting: true, first: line.move, fixes: 0 };
  p.state = "playing";
  const from = line.games ? `as your opponents played in ${line.games} of your games` : "a common reply at their level";
  p.note = `${said ? `${said} ` : ""}Line ${index + 1} of ${spar.lines.length}: ${line.words}, ${from}.`;
  p.mood = "talk";
  refresh();
  void theirMove(p, p.out);
}

/** Round 2: the same position against a stronger opponent. */
export function startStrong(p: Practice) {
  const spar = p.spar;
  if (!spar) return;
  if (stepper) closeStepper();
  while (game.length > spar.from) game.undo();
  spar.round = 2;
  const user = opposite(game.position.turn);
  p.out = { user, from: spar.from, start: spar.start, edge: spar.start, moves: [], waiting: true, strong: true, fixes: 0 };
  p.state = "playing";
  p.note = "Now a stronger opponent: same position, but I play good moves, not just the ones your opponents choose.";
  p.mood = "talk";
  refresh();
  void theirMove(p, p.out);
}

/** Play this line (or the stronger round) again. */
export function replayPlayOut(p: Practice) {
  const spar = p.spar;
  if (!spar) return;
  if (spar.round === 2) startStrong(p);
  else startLine(p, spar.line, "Again.");
}

/** Their next move: the line's first reply, then the stronger opponent's
 *  choice, or your opponents' replies in your games, or a move at their level. */
async function theirMove(p: Practice, out: PlayOut) {
  if (game.position.isEnd()) return finish(p, out);
  const position = game.position.clone();
  const started = performance.now();
  let move: NormalMove | undefined = out.first && game.length === out.from ? out.first : undefined;
  if (!move && out.strong) move = await strongMove(position);
  if (!move) {
    const known = p.playOut?.replies?.[positionKey(makeFen(position.toSetup()))];
    if (known) {
      const total = Object.values(known).reduce((a, b) => a + b, 0);
      let roll = Math.random() * total;
      for (const [san, games] of Object.entries(known)) {
        roll -= games;
        if (roll <= 0) {
          move = parseSan(position, san) as NormalMove | undefined;
          break;
        }
      }
    }
  }
  if (!move) {
    const likely = await likelyMoves(coachAnalysis, position, yourBand());
    let roll = Math.random();
    move = likely.find((m) => (roll -= m.weight) <= 0)?.move ?? likely[0]?.move;
  }
  if (practice !== p || p.out !== out) return;
  if (!move || !position.isLegal(move)) return finish(p, out);
  const wait = REPLY_PAUSE - (performance.now() - started);
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  if (practice !== p || p.out !== out) return;
  const played = game.play(move);
  moveSound(played.san, position.turn);
  if (game.position.isEnd()) return finish(p, out);
  out.waiting = false;
  // What their move does, after your last move's reason (or the line's start)
  const lead = out.moves.length ? out.said ?? "" : p.note;
  const words = narrateMove(position, move, out.user);
  const last = out.moves[out.moves.length - 1];
  if (last) last.reply = words;
  p.note = `${lead} ${words}`.trim();
  p.mood = "talk";
  refresh();
}

/** The stronger opponent: one of its best few moves, never one much worse than its best. */
async function strongMove(position: Chess): Promise<NormalMove | undefined> {
  const lines = (await coachAnalysis.analyse(position.clone(), THINK * 1.5, 3)).filter((line) => line.pv.length);
  if (!lines.length) return undefined;
  const side = position.turn;
  const top = winningChance(lines[0].score, side);
  const good = lines.filter((line) => winningChance(line.score, side) >= top - STRONG_RANGE);
  return good[Math.floor(Math.random() * good.length)].pv[0];
}

// -- Your moves ----------------------------------------------------------------------

/** Your move while sparring: rated, with its reason. A costly one pauses the game. */
export async function playOutMove(p: Practice, move: NormalMove) {
  const out = p.out;
  if (!out || out.waiting || out.pending || game.position.turn !== out.user) return;
  const before = game.position.clone();
  const played = game.play(move);
  moveSound(played.san, before.turn);
  out.waiting = true;
  refresh();
  const after = game.position.clone();
  const beforeEval = await evaluate(before);
  const score = await coachAnalysis.moveScore!(before, move, THINK);
  if (practice !== p || p.out !== out || !beforeEval) return;
  const mine = winningChance(score, out.user);
  const top = winningChance(beforeEval.score, out.user);
  const loss = top - mine;
  const best = beforeEval.best;
  const better = best && makeUci(best) !== makeUci(move) ? moveWords(before, best) : undefined;
  const kind: PlayOutMove["kind"] = !better || loss < SLIP ? "good" : loss < COSTLY ? "slip" : "costly";
  let why: string;
  let review: Review | undefined;
  let afterEval: Evaluation | undefined;
  if (kind === "good") {
    const back = best && makeUci(best) === makeUci(move) ? takesBack(before, move, beforeEval.line, out.user) : undefined;
    why = `Good: ${back ? `${back.replace(/^it /, "")}.` : lower(ideaWords(before, move, out.user))}`;
  } else {
    afterEval = await evaluate(after, 1);
    if (practice !== p || p.out !== out) return;
    review = rateMove(before, move, beforeEval, afterEval);
    // the review's words for a slip (what it allows), then the better move and why
    let said = review && WORTH_SHOWING.has(review.rating) ? verdict(review, before, after, afterEval, out.user, out.moves.length, false, beforeEval) : "";
    // (not the review's general words: "Not bad, but..." says nothing about this move)
    if (GENERAL.test(said)) said = "";
    // what was wrong with yours, when there's a plain reason for it
    const less = best ? whyLess(before, move, best, out.user) : "";
    // (a line that already names the better move, "...starting with your bishop to g7", needs no more)
    const instead = best && !/starting with|would have|could have/.test(said) ? bestMoveWords(before, move, best, beforeEval, out.user) : "";
    why = kind === "slip" ? `A little less accurate. ${said || less} ${instead}` : `That costs you. ${said || less} ${instead}`;
    why = why.replace(/\s+/g, " ").trim();
  }
  const edgeBefore = out.edge;
  out.moves.push({ san: played.san, words: cap(moveWords(before, move)), kind, why, better });
  out.edge = mine;
  p.mood = kind === "good" ? "happy" : "worried";
  if (kind !== "good") void play("illegal");
  if (kind !== "good" && review) {
    // the game waits: see why, take it back, or carry on
    out.pending = { kind, before, move, review, beforeEval, afterEval, edge: edgeBefore };
    out.waiting = false;
    // (the bubble only has room for a line: the whole reason stays in your moves list, for as long as you need)
    p.note = pausedNote(kind);
    out.said = why;
    refresh();
    return;
  }
  const left = PLAY_OUT_MOVES - out.moves.length;
  p.note = left === 1 && kind === "good" ? `${why} One more.` : why;
  out.said = p.note;
  if (!left || game.position.isEnd()) return finish(p, out);
  refresh();
  // (time to read it before their reply)
  await new Promise((resolve) => setTimeout(resolve, readTime(p.note)));
  if (practice !== p || p.out !== out) return;
  await theirMove(p, out);
}

/** Show me why: what the costly move allows, played out, then the better move. */
export async function showWhy(p: Practice) {
  const out = p.out;
  const pending = out?.pending;
  if (!out || !pending) return;
  const said = out.said ?? "";
  p.note = "Let me show you…";
  p.mood = "think";
  refresh();
  const after = positionAfter(pending.before, pending.move);
  const story = await slipStory({
    before: pending.before, after, played: pending.move, review: pending.review, beforeEval: pending.beforeEval, afterEval: pending.afterEval,
    viewer: out.user, listen: out.user, book: false, said, stale: () => p.out !== out || out.pending !== pending,
  });
  if (p.out !== out || out.pending !== pending) return;
  p.note = pausedNote(pending.kind);
  p.mood = "worried";
  const extra: CoachButton[] = [
    { ico: "undo", label: "Take it back", kind: "accent", labelled: true, run: () => takeBack(p) },
    { ico: "skipNext", label: pending.kind === "slip" ? "Their move" : "Carry on", kind: "soft", labelled: true, run: () => carryOn(p) },
  ];
  set.stepper({ positions: [], moves: [], texts: story.texts, step: 1, mood: "worried", frames: story.frames, extra,
    chapters: story.chapters.length > 1 ? story.chapters : [], chapterOf: story.chapterOf });
  refresh();
}

/** Take back the costly move: your turn again, in the same position. */
export function takeBack(p: Practice) {
  const out = p.out;
  if (!out?.pending) return;
  if (stepper) closeStepper();
  game.undo();
  out.moves.pop();
  out.edge = out.pending.edge;
  if (out.pending.kind === "costly") out.fixes++;
  else out.fixedSlips = (out.fixedSlips ?? 0) + 1;
  out.pending = undefined;
  p.note = "Your move again: find something better.";
  p.mood = "talk";
  refresh();
}

/** Carry on after a costly move: their reply comes. */
export function carryOn(p: Practice) {
  const out = p.out;
  if (!out?.pending) return;
  if (stepper) closeStepper();
  out.pending = undefined;
  out.waiting = true;
  out.said = ""; // (you've read it: their reply in the bubble on its own)
  refresh();
  const left = PLAY_OUT_MOVES - out.moves.length;
  if (!left || game.position.isEnd()) return finish(p, out);
  void theirMove(p, out);
}

/** The bubble's line while the game waits after a move that wasn't the best. */
function pausedNote(kind: Pending["kind"]): string {
  return kind === "slip" ? "A little less accurate. Read why in your moves list, then choose." : "That costs you. Read why in your moves list, then choose.";
}

// -- The end of a line ---------------------------------------------------------------

/** The end of a line (or of the stronger round): did you keep the edge you had? */
export function finish(p: Practice, out: PlayOut) {
  if (p.out !== out || p.state === "played") return;
  if (stepper) closeStepper();
  const start = out.start ?? 50;
  const end = game.position.isCheckmate() ? (game.position.turn === out.user ? 0 : 100) : out.edge ?? start;
  out.kept = end >= start - KEPT;
  out.waiting = false;
  out.pending = undefined;
  p.state = "played";
  const slips = out.moves.filter((m) => m.kind !== "good").length;
  const spar = p.spar;
  if (spar) {
    const result = { kept: out.kept, slips, fixes: out.fixes };
    if (out.strong) spar.strong = result;
    else Object.assign(spar.lines[spar.line], result);
  }
  const n = out.moves.length;
  const from = edgeWords(start);
  const to = edgeWords(end);
  const moves = `${n} move${n === 1 ? "" : "s"}`;
  let words = !out.kept ? `It slipped: from ${from} to ${to} in ${moves}.`
    : end >= start + KEPT && from !== to ? `You made it better: from ${from} to ${to} in ${moves}.`
      : from === to ? `You kept it: ${from} at the start, still ${to} ${moves} on.`
        : `You kept it: from ${from} to ${to} in ${moves}.`;
  if (out.fixes) words += out.fixes === 1 ? " You corrected one costly move." : ` You corrected ${out.fixes} costly moves.`;
  else if (out.kept && slips) words += slips === 1 ? " One move was a little less accurate." : ` ${slips} moves were less accurate.`;
  // The position is done after the stronger round: it comes back on your
  // mistakes' schedule, sooner if anything slipped or needed correcting
  if (spar && out.strong && !spar.recorded) {
    spar.recorded = true;
    const clean = spar.lines.every((l) => l.kept && !l.fixes) && !!spar.strong?.kept && !spar.strong.fixes;
    recordAttempt(p.list[p.index].id, clean && !p.shownWhy);
    words += !clean ? " One move needed correcting along the way, so this one comes back tomorrow."
      : p.shownWhy ? " Every line held. I showed you the better move first, so it comes back tomorrow for you to find on your own."
      : " Every line held.";
  }
  p.note = words;
  p.mood = out.kept ? "wow" : "worried";
  void play(out.kept ? "right" : "illegal");
  refresh();
}

/** The buttons after a line: the next line, the stronger round, or the next position. */
export function afterLineButtons(p: Practice, next: () => void, last: boolean): CoachButton[] {
  const spar = p.spar;
  const again: CoachButton = { ico: "replay", label: spar?.round === 2 ? "Spar the stronger round again" : "Play this line again", kind: "soft", run: () => replayPlayOut(p) };
  if (spar?.round === 1 && spar.line + 1 < spar.lines.length) {
    return [{ ico: "skipNext", label: `Next line · ${spar.line + 2} of ${spar.lines.length}`, kind: "accent", run: () => startLine(p, spar.line + 1) }, again];
  }
  if (spar?.round === 1) return [{ ico: "skipNext", label: "A stronger opponent", kind: "accent", run: () => startStrong(p) }, again];
  return [{ ico: "skipNext", label: last ? "Finish" : "Next position", kind: "accent", run: next }, again];
}

/** While a costly move waits: Show me why, Take it back, Carry on. */
function pendingButtons(p: Practice): CoachButton[] {
  // A little less accurate: their move when you've read it (or take it back, or see why)
  if (p.out?.pending?.kind === "slip") return [
    { ico: "skipNext", label: "Their move", kind: "accent", labelled: true, run: () => carryOn(p) },
    { ico: "undo", label: "Take it back", kind: "soft", run: () => takeBack(p) },
    { ico: "eye", label: "Show me why", kind: "soft", run: () => void showWhy(p) },
  ];
  return [
    { ico: "eye", label: "Show me why", kind: "accent", labelled: true, run: () => void showWhy(p) },
    { ico: "undo", label: "Take it back", kind: "soft", run: () => takeBack(p) },
    { ico: "skipNext", label: "Carry on", kind: "soft", run: () => carryOn(p) },
  ];
}

// -- Your game's move: why it hurt, and the better move --------------------------------

/** In your game you played this: its story (why it hurt, the better move), as card pages. */
export async function gameMoveStory(p: Practice, before: Chess, played: NormalMove, best: NormalMove, lastMove: NormalMove | undefined,
  stale: () => boolean) {
  const user = before.turn;
  const after = positionAfter(before, played);
  const beforeEval = await evaluate(before);
  const afterEval = await evaluate(after, 1, THINK * 2);
  if (stale() || !beforeEval) return undefined;
  // (the better move is the one you'll play: the one saved with the position)
  const known: Evaluation = { ...beforeEval, best };
  const rated = rateMove(before, played, known, afterEval);
  const review: Review = { ...(rated ?? { rating: "Mistake", symbol: "?", text: "", loss: 0, chanceBefore: 50, chanceAfter: 50 }),
    bestSan: makeSan(before, best) };
  if (!WORTH_SHOWING.has(review.rating)) review.rating = "Inaccuracy";
  const story = await slipStory({
    before, after, played, review, beforeEval: known, afterEval, viewer: user, listen: user, book: false, lastMove,
    said: verdict(review, before, after, afterEval, user, p.index, false, known), stale,
  });
  if (stale()) return undefined;
  const line = uciLine(after, afterEval?.line);
  const push = chasedBy(after, played, line);
  // First: your move from the game, and what it exposes you to, in principle
  const piece = NAME_OF[before.board.get(played.from)?.role ?? "pawn"];
  const exposed = push
    ? ` On ${sq(played.to)} your ${piece} can be chased: their pawn can come to ${sq(push.move.to)} and hit it, and you'd lose time moving it again.`
    : "";
  const frames = [{ position: after, shapes: moveShapes(before, played, user), from: before }, ...story.frames];
  const texts = [`In your game you played ${moveWords(before, played)}.${exposed} Here's their best answer, if they make the most of it.`, ...story.texts];
  // (the line shown is their best answer, not your game: its pages say so)
  const chapters = ["What you played", ...story.chapters.map((c) => (c === "Why" ? "Their best answer" : c))];
  const chapterOf = [0, ...story.chapterOf.map((c) => c + 1)];
  // Then what really happened in your game, after their best answer
  const then = p.list[p.index].then;
  const real = then?.length ? await inYourGame(after, then, line, push, user, afterEval) : undefined;
  if (stale()) return undefined;
  if (real) {
    const answer = chapters.indexOf("Their best answer");
    let at = chapterOf.length;
    if (answer >= 0) at = chapterOf.lastIndexOf(answer) + 1;
    frames.splice(at, 0, real.frame);
    texts.splice(at, 0, real.text);
    chapters.splice(answer >= 0 ? answer + 1 : chapters.length, 0, "In your game");
    const index = answer >= 0 ? answer + 1 : chapters.length - 1;
    chapterOf.splice(at, 0, index);
    for (let i = at + 1; i < chapterOf.length; i++) if (chapterOf[i] >= index) chapterOf[i]++;
  }
  return { frames, texts, chapters, chapterOf };
}

const NAME_OF: Record<string, string> = { pawn: "pawn", knight: "knight", bishop: "bishop", rook: "rook", queen: "queen", king: "king" };
const sq = (square: number) => "abcdefgh"[square & 7] + ((square >> 3) + 1);

/** An engine line (UCI) as moves, as far as they're legal. */
function uciLine(start: Chess, line: string | undefined): NormalMove[] {
  const moves: NormalMove[] = [];
  let position = start;
  for (const uci of (line ?? "").split(" ").filter(Boolean)) {
    const move = parseUci(uci) as NormalMove | undefined;
    if (!move || !("from" in move)) break;
    const legal = normalizeMove(position, move) as NormalMove;
    if (!position.isLegal(legal)) break;
    moves.push(legal);
    position = positionAfter(position, legal);
  }
  return moves;
}

/** Their pawn push in the line (their moves only, the first few) that hits the
 *  piece you moved, still standing where you put it. */
function chasedBy(after: Chess, played: NormalMove, line: NormalMove[]): { move: NormalMove; index: number } | undefined {
  const piece = after.board.get(played.to);
  if (!piece || piece.role === "pawn" || piece.role === "king") return undefined;
  let position = after;
  for (let i = 0; i < Math.min(line.length, 6); i++) {
    const move = line[i];
    const mover = position.board.get(move.from);
    position = positionAfter(position, move);
    if (position.board.get(played.to)?.role !== piece.role || position.board.get(played.to)?.color !== piece.color) return undefined;
    if (i % 2 === 0 && mover?.role === "pawn" && pawnHits(move.to, mover.color).includes(played.to)) return { move, index: i / 2 };
  }
  return undefined;
}

const pawnHits = (square: number, colour: Color) => {
  const ahead = colour === "white" ? 8 : -8;
  return [square + ahead - 1, square + ahead + 1].filter((s) => s >= 0 && s < 64 && Math.abs((s & 7) - (square & 7)) === 1);
};

/** What happened in your game after your move: did they find their best answer? */
async function inYourGame(after: Chess, then: string[], line: NormalMove[], push: { move: NormalMove; index: number } | undefined,
  user: Color, afterEval: Evaluation | undefined): Promise<{ frame: { position: Chess; shapes: ReturnType<typeof moveShapes>; from: Chess }; text: string } | undefined> {
  const game = uciLine(after, then.join(" "));
  if (!game.length || !line.length) return undefined;
  const positions = [after];
  for (const move of game) positions.push(positionAfter(positions[positions.length - 1], move));
  const words = (i: number) => moveWords(positions[i], game[i]);
  const frameAt = (i: number) => ({ position: positions[i + 1], shapes: moveShapes(positions[i], game[i], user), from: positions[i] });
  const same = (a: NormalMove, b: NormalMove) => makeUci(a) === makeUci(b);
  // the key move: their pawn chasing your piece, or else their best reply
  const key = push?.move ?? line[0];
  const keyWords = moveWords(push ? line.slice(0, push.index * 2).reduce((pos, m) => positionAfter(pos, m), after) : after, key);
  const found = game.findIndex((move, i) => i % 2 === 0 && same(move, key));
  if (same(game[0], line[0])) {
    if (push && found > 0) return { frame: frameAt(found), text: `In your game they found it: ${words(0)}, and then ${keyWords} came, just like this.` };
    return { frame: frameAt(0), text: `In your game they found it: they played ${words(0)}, just like this.` };
  }
  if (found > 0) {
    const later = found / 2;
    return { frame: frameAt(found), text: `In your game they played ${words(0)} first, so it didn't come straight away, but ${keyWords} came ${later === 1 ? "a move" : `${later} moves`} later.` };
  }
  // a different reply: as good (they just chose another way), or a miss
  const theirs = winningChance((await coachAnalysis.moveScore!(after.clone(), game[0], THINK)), opposite(user));
  const top = afterEval ? winningChance(afterEval.score, opposite(user)) : theirs;
  if (top - theirs < SLIP) return { frame: frameAt(0), text: `In your game they played ${words(0)} instead, which works about as well for them.` };
  return { frame: frameAt(0), text: `In your game they played ${words(0)} and missed it. A stronger player won't, so it's worth fixing.` };
}

// -- Under the board -----------------------------------------------------------------

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/** Under the board while sparring: the round, how you stand, your moves with
 *  their reasons and, after a line, how each line went. */
export function drawPlayOut() {
  const panel = $("playout-panel");
  const out = practice?.out;
  panel.hidden = !out;
  if (!out || !practice) return;
  const spar = practice.spar;
  const pips = el("div", "po-pips");
  pips.setAttribute("aria-label", `Move ${Math.min(out.moves.length + 1, PLAY_OUT_MOVES)} of ${PLAY_OUT_MOVES}`);
  for (let i = 0; i < PLAY_OUT_MOVES; i++) {
    const move = out.moves[i];
    pips.append(el("span", move ? `po-pip ${move.kind}` : i === out.moves.length && practice.state === "playing" ? "po-pip now" : "po-pip"));
  }
  const edge = el("div", "po-edge");
  edge.append(el("span", "", practice.state === "played" ? (out.kept ? "Kept it" : "It slipped") : "Your edge"),
    el("b", "", out.edge === null ? "…" : cap(edgeWords(out.edge))));
  const head = el("div", "po-head");
  head.append(edge, pips);
  const parts: HTMLElement[] = [];
  if (spar) parts.push(el("div", "po-round", spar.round === 2 ? "A stronger opponent" : `Their replies · line ${spar.line + 1} of ${spar.lines.length}`));
  parts.push(head);
  // Your moves so far, each with its reason
  if (out.moves.length) {
    const list = el("ol", "po-moves");
    for (const move of out.moves) {
      const item = el("li", move === out.moves[out.moves.length - 1] && out.pending ? `${move.kind} now` : move.kind);
      const mark = el("span", "po-mark", move.kind === "good" ? "✓" : "!");
      mark.setAttribute("aria-hidden", "true");
      const text = el("span");
      text.append(el("b", "", move.words), el("small", "", move.why));
      if (move.reply) text.append(el("small", "po-reply", `Then: ${lower(move.reply)}`));
      // (waiting on you: the choices sit with the reason, where there's room for them)
      if (item.classList.contains("now")) {
        const actions = el("div", "po-actions");
        actions.append(...pendingButtons(practice).map((b) => labelledButton({ ...b, labelled: true })));
        text.append(actions);
      }
      item.append(mark, text);
      list.append(item);
    }
    parts.push(list);
  }
  // After a line: each line's result, then the stronger opponent
  if (spar && practice.state === "played") {
    const rounds = el("div", "po-rounds");
    const row = (label: string, result: { kept?: boolean; fixes?: number } | undefined, note: string) => {
      const known = result?.kept !== undefined;
      const line = el("div", `po-line ${!known ? "todo" : result!.kept ? "kept" : "slipped"}`);
      line.append(el("span", "po-mark", !known ? "·" : result!.kept ? "✓" : "!"));
      const text = el("span");
      text.append(el("b", "", label), el("small", "", !known ? note
        : `${result!.kept ? "Kept it" : "It slipped"}${result!.fixes ? `, ${result!.fixes} corrected` : ""}`));
      line.append(text);
      rounds.append(line);
    };
    for (const line of spar.lines) row(cap(line.words), line, line.games ? "From your games" : "Common at their level");
    row("A stronger opponent", spar.strong, "Round 2");
    parts.push(rounds);
  }
  panel.replaceChildren(...parts);
  // (a move waiting on you: its reason and choices brought into view, once)
  const now = panel.querySelector(".po-moves li.now");
  if (now && out.pending && !shown.has(out.pending)) {
    shown.add(out.pending);
    requestAnimationFrame(() => now.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  }
}
const shown = new WeakSet<object>();
