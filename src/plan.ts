// What went wrong in your games: each slip of yours gets a theme (a piece left
// loose, a fork walked into, a free piece you didn't take...), and the
// positions worth practising are kept with it. Your stats, Today's training
// and My openings all read it.
//
// Pure: it takes positions and Stockfish's evaluations, so the app and the
// batch tools work out exactly the same thing.

import type { Chess } from "chessops/chess";
import type { Color, NormalMove } from "chessops/types";
import { opposite } from "chessops/util";

import { afterMove as positionAfter, type Score } from "./coach";
import { dangerAfter, ignoredThreat, targetsOf } from "./narrate";
import { type Evaluation, type Review, fenOf, winningChance } from "./review";
import { forkOf, freeTake, playLine } from "./tactics";

/** What a slip of yours was about. Losses: what you let happen. Misses: what
 *  your opponent left you and you didn't take. */
export type Theme =
  | "hung" | "fork" | "pawn" | "mated" | "missed-mate" | "lost-other"
  | "missed-free" | "missed-fork" | "missed-tactic" | "missed-other";

export const THEME_WORDS: Record<Theme, string> = {
  hung: "Left a piece where it could be taken",
  fork: "Walked into a fork",
  pawn: "Left a pawn to be taken",
  mated: "Walked into a checkmate",
  "missed-mate": "Missed a checkmate",
  "lost-other": "A quieter slip",
  "missed-free": "Didn't take a piece they left loose",
  "missed-fork": "Missed a fork",
  "missed-tactic": "Missed a tactic that won material",
  "missed-other": "Missed a quieter chance",
};

export const SLIP_RATINGS = new Set(["Mistake", "Blunder", "Miss", "Missed Win"]);

const mateFor = (score: Score | undefined, side: Color) =>
  score?.mate !== undefined && (side === "white" ? score.mate > 0 : score.mate < 0);

/** The theme of one slip: the position before it, the move played, and
 *  Stockfish's view of the positions before and after. */
export function slipTheme(before: Chess, played: NormalMove, review: Review,
  beforeEval: Evaluation | undefined, afterEval: Evaluation | undefined): Theme {
  const mover = before.turn;
  const after = positionAfter(before, played);
  if (review.rating === "Miss" || review.rating === "Missed Win") {
    // what was there to take: a mate, a loose piece, a fork, or a line that wins material
    const best = beforeEval?.best;
    if (mateFor(beforeEval?.score, mover)) return "missed-mate";
    if (!best || !before.isLegal(best)) return "missed-other";
    const take = freeTake(before, best);
    if (take && take.free && take.victim !== "pawn") return "missed-free";
    if (forkOf(before, best)) return "missed-fork";
    const line = playLine(before, beforeEval?.line, mover, 8);
    if (line && (line.mate || line.net >= 2 || promotes(line, mover))) return take ? "missed-free" : "missed-tactic";
    return "missed-other";
  }
  if (mateFor(beforeEval?.score, mover) && !mateFor(afterEval?.score, mover)) return "missed-mate";
  if (mateFor(afterEval?.score, opposite(mover))) return "mated";
  const reply = afterEval?.best;
  if (reply && after.isLegal(reply) && targetsOf(positionAfter(after, reply), reply.to).length >= 2) return "fork";
  if (ignoredThreat(before, after, reply)) return "hung";
  const danger = dangerAfter(review, before, after, beforeEval, afterEval, false, mover);
  if (danger && /queen|piece|can be taken/.test(danger.text)) return "hung";
  if (danger && /pawn/.test(danger.text)) return "pawn";
  // nothing left loose: was there a winning tactic you didn't play (a check
  // or capture that wins material, or a pawn through to promote)?
  const best = beforeEval?.best;
  if (best && before.isLegal(best) && (best.from !== played.from || best.to !== played.to)) {
    const line = playLine(before, beforeEval?.line, mover, 8);
    if (line?.mate) return "missed-mate";
    if (line && (line.net >= 2 || promotes(line, mover))) return "missed-tactic";
  }
  return "lost-other";
}

const promotes = (line: { promoted: { side: Color }[] }, side: Color) => line.promoted.some((p) => p.side === side);

// -- A game and its slips ------------------------------------------------------

export type Phase = "opening" | "middlegame" | "endgame";

export interface PlanSlip {
  ply: number;
  rating: string;
  theme: Theme;
  phase: Phase;
  drop: number; // winning chance lost (0-100), or for a miss, the chance not taken
  winning: boolean; // you were clearly winning just before it
  clock?: number; // the share of your starting time left (0-1), when known
}

export interface PlanGame {
  id: string;
  colour: Color;
  result: "win" | "draw" | "loss";
  opening: string; // "White: 1.d4 d5", "Black: 1.e4 d6"
  openingChance?: number; // your winning chance after move 10 (0-100)
  peak: number; // your best winning chance during the game, after the opening's first moves
  timeout: boolean; // decided on time
  timeTrouble: boolean; // a slip with under a tenth of your time left
  slips: PlanSlip[];
}

export const CLEARLY_WINNING = 85; // a winning chance that should be a win

/** Your winning chance from a score, for the figures. */
export const chanceOf = (score: Score | undefined, colour: Color) => (score ? winningChance(score, colour) : undefined);

// -- From a reviewed game -------------------------------------------------------------

/** A position from your games to practise: the move to find, and its theme. */
export interface PlanPosition {
  fen: string;
  best: string; // UCI
  theme: Theme;
  phase: Phase;
  game: string; // the game's id
  ply: number;
}

type Rated = Pick<Review, "rating" | "chanceBefore" | "chanceAfter"> | undefined;

/** One of your games with its slips, and the positions from it to
 *  practise. `positions` are the game's positions (0 = the start), `moves`
 *  the moves played, `ratings` each move's review, `clocks` the time left
 *  after each move (seconds) when known, `base` the starting time. */
export function planGameOf(id: string, user: Color, result: PlanGame["result"], positions: Chess[], moves: NormalMove[], sans: string[],
  evals: Map<string, Evaluation>, ratings: Rated[], phaseOf: (ply: number) => Phase, timeout = false,
  clocks: (number | undefined)[] = [], base?: number): { game: PlanGame; positions: PlanPosition[] } {
  const chanceAt = (ply: number) => chanceOf(evals.get(fenOf(positions[ply]))?.score, user);
  const slips: PlanSlip[] = [];
  const practise: PlanPosition[] = [];
  ratings.forEach((rated, i) => {
    const before = positions[i];
    const played = moves[i];
    if (!rated || !before || !played || before.turn !== user || !SLIP_RATINGS.has(rated.rating)) return;
    const beforeEval = evals.get(fenOf(before));
    const afterEval = evals.get(fenOf(positions[i + 1]));
    const theme = slipTheme(before, played, rated as Review, beforeEval, afterEval);
    const clock = clocks[i];
    const slip: PlanSlip = {
      ply: i + 1, rating: rated.rating, theme, phase: phaseOf(i),
      drop: Math.max(0, rated.chanceBefore - rated.chanceAfter), winning: rated.chanceBefore >= CLEARLY_WINNING,
      ...(clock !== undefined && base ? { clock: clock / base } : {}),
    };
    slips.push(slip);
    // worth practising: a slip with a clear reason (not a quiet engine preference)
    const best = beforeEval?.best;
    if (best && theme !== "lost-other" && theme !== "missed-other" && slip.drop >= 10) {
      practise.push({ fen: fenOf(before), best: uciOf(best), theme, phase: slip.phase, game: id, ply: i + 1 });
    }
  });
  const chances = positions.slice(8).map((_, k) => chanceAt(k + 8)).filter((c): c is number => c !== undefined);
  const first = sans[0] ?? "";
  const second = sans[1] ?? "";
  return {
    game: {
      id, colour: user, result,
      opening: `${user === "white" ? "White" : "Black"}: 1.${first} ${second}`.trim(),
      openingChance: positions.length > 20 ? chanceAt(20) : undefined,
      peak: chances.length ? Math.max(...chances) : 50,
      timeout,
      timeTrouble: slips.some((s) => s.clock !== undefined && s.clock < 0.1 && s.drop >= 10),
      slips,
    },
    positions: practise,
  };
}

const uciOf = (move: NormalMove) => `${"abcdefgh"[move.from & 7]}${(move.from >> 3) + 1}${"abcdefgh"[move.to & 7]}${(move.to >> 3) + 1}${move.promotion ? (move.promotion === "knight" ? "n" : move.promotion[0]) : ""}`;
