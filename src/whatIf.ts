// What if they play something else? In an opening lesson you play any move for your
// opponent; this finds your best answer, why (only when the board shows a reason),
// and whether your setup still works there: carry on, answer this first, or change plan.
import { Chess } from "chessops/chess";
import type { NormalMove } from "chessops/types";
import { makeUci, parseUci } from "chessops/util";

import { ideaWords } from "./better";
import { courseBook, ideaOf, positionKey } from "./coursePlay";
import { goodIdea } from "./grades";
import { afterMove as positionAfter, isCastling } from "./coach";
import { type OpeningSystem, adaptationMoves, goalMet, isBreak, setupMoves } from "./openings";
import { type PointArrow, mainPoint } from "./pointArrows";
import { winningChance } from "./review";
import type { Score } from "./coach";
import { type Course, courseStories, storyMove } from "./storyLessons";
import type { CoachEngine } from "./strategy";
import { exchangeGain } from "./tactics";

const FINE = 5; // a setup move costing less than this (winning chance, %) still works
const AS_GOOD = 2; // ...and this little: as good as the best
const SECONDS = 0.5;

export type PlanWord = "on" | "first" | "change";
export const PLAN_WORDS: Record<PlanWord, string> = {
  on: "Carry on with your setup",
  first: "Answer this, then carry on",
  change: "Change plan here",
};

const ROLES = { pawn: "pawn", knight: "knight", bishop: "bishop", rook: "rook", queen: "queen", king: "king" };
const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const square = (at: number) => `${"abcdefgh"[at & 7]}${(at >> 3) + 1}`;

/** "Bishop to e5", "Pawn takes on e5", "Castle kingside" */
export function playedWords(before: Chess, move: NormalMove): string {
  const piece = before.board.get(move.from)!;
  if (isCastling(before, move)) return `Castle ${(move.to & 7) > (move.from & 7) ? "kingside" : "queenside"}`;
  const takes = !!before.board.get(move.to) || (piece.role === "pawn" && (move.from & 7) !== (move.to & 7));
  return `${cap(ROLES[piece.role])} ${takes ? "takes on" : "to"} ${square(move.to)}`;
}

/** Your best answer in words, and the arrows after it. */
export function answerSays(before: Chess, best: NormalMove, rest: string): { words: string; arrows: PointArrow[] } {
  const lead = playedWords(before, best);
  const after = positionAfter(before, best);
  if (after.isCheckmate()) return { words: `${lead} is checkmate!`, arrows: [] };
  const point = mainPoint(before, best, before.turn, rest);
  const victim = before.board.get(best.to);
  if (victim && !isCastling(before, best)) {
    const gain = exchangeGain(before, best);
    const guarded = after.kingAttackers(best.to, after.turn, after.board.occupied).nonEmpty();
    const why = gain > 0 ? (!guarded ? `That ${victim.role} is free.` : gain === 1 ? "That wins a pawn." : "That wins material.")
      : point?.words ?? (gain === 0 ? "An even trade." : goodIdea(ideaWords(before, best, before.turn)));
    return { words: `${lead}. ${why}`, arrows: point?.arrows ?? [] };
  }
  return { words: `${lead}. ${point?.words ?? goodIdea(ideaWords(before, best, before.turn))}`, arrows: point?.arrows ?? [] };
}

/** Your moves in a course's lessons, by position (not what's tried and taken back). */
const taughtBy = new Map<string, Map<string, string>>();
export function courseMoves(course: Course): Map<string, string> {
  const had = taughtBy.get(course.id);
  if (had) return had;
  const moves = new Map<string, string>();
  for (const story of courseStories(course)) {
    let position = Chess.default();
    let kept: Chess | undefined;
    for (const [i, beat] of story.beats.entries()) {
      if ("keep" in beat) kept = position.clone();
      else if ("back" in beat && kept) position = kept.clone();
      else if ("move" in beat) {
        const move = storyMove(position, beat.move)!;
        const triedOut = kept && story.beats.slice(i).some((b) => "back" in b);
        const key = positionKey(position);
        if (position.turn === course.user && !triedOut && !moves.has(key)) moves.set(key, makeUci(move));
        position.play(move);
      }
    }
  }
  for (const [key, ask] of courseBook(course).asks) moves.set(key, ask.best);
  taughtBy.set(course.id, moves);
  return moves;
}

/** The answer to show: the course's own move here, else the engine's first choice when it's an idea of the course or
 *  part of the setup, else a setup move that's just as good (`yours`), else that first choice. */
export async function pickAnswer(
  engine: CoachEngine, course: Course, before: Chess, position: Chess, system: OpeningSystem, top: NormalMove, score: Score,
): Promise<{ move: NormalMove; yours: boolean }> {
  const taught = courseMoves(course).get(positionKey(position));
  const known = taught ? storyMove(position, taught) : undefined;
  if (known) return { move: known, yours: true };
  const you = position.turn;
  const moves = setupMoves(position, system.setup.filter((goal) => !isBreak(goal) && !goalMet(before, you, goal)));
  // (an idea belongs to the setup once the setup is under way: d5 on move one isn't the Lion's)
  const underWay = system.setup.filter((goal) => !isBreak(goal) && goalMet(before, you, goal)).length >= 2;
  if ((underWay && ideaOf(course, position, top)) || moves.some((m) => makeUci(m) === makeUci(top))) return { move: top, yours: true };
  if (score.mate === undefined && engine.moveScore) {
    const chance = winningChance(score, you);
    for (const move of moves.slice(0, 3)) {
      if (chance - winningChance(await engine.moveScore(position, move, SECONDS), you) < AS_GOOD) return { move, yours: true };
    }
  }
  return { move: top, yours: false };
}

/** Does your setup still work? `before`: the board before their move (what was in place then isn't still to do).
 *  Undefined when there's nothing left of the setup to play, or it can't be said. */
export async function planAfter(
  engine: CoachEngine, before: Chess, position: Chess, system: OpeningSystem, best: NormalMove, line: string,
  score: Score,
): Promise<PlanWord | undefined> {
  if (!engine.moveScore) return undefined;
  const you = position.turn;
  const left = system.setup.filter((goal) => !isBreak(goal) && !goalMet(before, you, goal));
  if (!left.length) return undefined;
  // Is one of the setup's moves about as good as the best there? (undefined: none can be played)
  const works = async (at: Chess, top: NormalMove, chance: number): Promise<boolean | undefined> => {
    const moves = [...setupMoves(at, left), ...adaptationMoves(at, system).map((a) => a.move)];
    if (!moves.length) return undefined;
    if (moves.some((m) => makeUci(m) === makeUci(top))) return true;
    for (const move of moves.slice(0, 4)) {
      if (chance - winningChance(await engine.moveScore!(at, move, SECONDS), you) < FINE) return true;
    }
    return false;
  };
  const now = await works(position, best, winningChance(score, you));
  if (now) return "on";
  // ...or once their move is dealt with (one of your moves, or two)
  let at = position;
  let moves = [best, ...line.split(" ").slice(1, 2).map((uci) => parseUci(uci))];
  let never = now === false;
  for (let step = 0; step < 2; step++) {
    for (const move of moves) {
      if (!move || !("from" in move) || !at.isLegal(move)) return undefined;
      at = positionAfter(at, move);
    }
    if (moves.length < 2 || at.isEnd()) return undefined;
    const [top] = await engine.analyse(at, SECONDS);
    if (!top?.pv.length) return undefined;
    const later = await works(at, top.pv[0], winningChance(top.score, you));
    if (later) return "first";
    never &&= later === false;
    moves = top.pv.slice(0, 2);
  }
  return never ? "change" : undefined;
}
