// Accuracy, one way everywhere (Home, a time control, a phase, a review):
//
//   - what each of your moves gave away, in winning chance (0-100);
//   - the average of that over your moves, turned into a score out of 100.
//     A blunder counts for what it cost, once: it doesn't sink a long game;
//   - the game is divided into opening, middlegame and endgame by how many
//     pieces are left and how developed they are (lichess's way: scalachess's
//     Divider.scala, ported).
import type { Chess } from "chessops/chess";
import type { Color } from "chessops/types";

import type { Score } from "./coach";

// --- Winning chances (lichess caps scores at +/-10 pawns; a mate counts as that) ---

const CEILING = 1000;

/** White's winning chance (0-100) for a score from White's point of view. */
export function winPercent(score: Score): number {
  const cp = score.mate !== undefined ? (score.mate > 0 ? CEILING : -CEILING) : Math.max(-CEILING, Math.min(CEILING, score.cp));
  const chances = 2 / (1 + Math.exp(-0.00368208 * cp)) - 1;
  return 50 + 50 * Math.max(-1, Math.min(1, chances));
}

const [LOWEST, HIGHEST] = [winPercent({ mate: -1 }), winPercent({ mate: 1 })];
const within = (chance: number) => Math.max(LOWEST, Math.min(HIGHEST, chance));

/** What a move gave away, from the mover's winning chance before and after it. */
export const gaveAway = (before: number, after: number) => Math.max(0, within(before) - within(after));

/** Accuracy (0-100) over some moves, from what each gave away. The curve was fitted on 192 real scores (31 December 2026):
 *  1 point a move is 88, 3 is 77, 5 is 68, 10 is 52. */
export function accuracyOf(given: number[]): number | undefined {
  return given.length ? Math.max(0, 100 - 12 * mean(given) ** 0.6) : undefined;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Accuracy of each side over a run of positions: `scores[i]` is the score
 *  of position i (White's view; undefined if unknown), `startColor` the side
 *  to move in position 0. */
export function gameAccuracy(startColor: Color, scores: (Score | undefined)[]): Partial<Record<Color, number>> {
  const given: Record<Color, number[]> = { white: [], black: [] };
  for (let i = 0; i + 1 < scores.length; i++) {
    const [before, after] = [scores[i], scores[i + 1]];
    if (!before || !after) continue;
    const white = (i % 2 === 0) === (startColor === "white");
    const [was, is] = [winPercent(before), winPercent(after)];
    given[white ? "white" : "black"].push(white ? gaveAway(was, is) : gaveAway(100 - was, 100 - is));
  }
  const result: Partial<Record<Color, number>> = {};
  for (const colour of ["white", "black"] as Color[]) {
    const accuracy = accuracyOf(given[colour]);
    if (accuracy !== undefined) result[colour] = accuracy;
  }
  return result;
}

// --- Dividing a game into opening, middlegame and endgame (scalachess Divider) ---

export interface Division {
  middle?: number; // the position (ply) where the middlegame starts
  end?: number; // ... and the endgame
}

const count = (position: Chess, test: (square: number) => boolean, colour?: Color) =>
  [...(colour ? position.board[colour] : position.board.occupied)].filter(test).length;

function majorsAndMinors(position: Chess): number {
  const b = position.board;
  return b.occupied.diff(b.king).diff(b.pawn).size();
}

/** Few pieces left on a back rank means they've been developed. */
function backrankSparse(position: Chess): boolean {
  return count(position, (s) => s < 8, "white") < 4 || count(position, (s) => s >= 56, "black") < 4;
}

function regionScore(y: number, white: number, black: number): number {
  switch (white) {
    case 0:
      switch (black) {
        case 1: return 1 + y;
        case 2: return y < 6 ? 2 + (6 - y) : 0;
        case 3: return y < 7 ? 3 + (7 - y) : 0;
        case 4: return y < 7 ? 3 + (7 - y) : 0;
        default: return 0;
      }
    case 1:
      switch (black) {
        case 0: return 1 + (8 - y);
        case 1: return 5 + Math.abs(4 - y);
        case 2: return 4 + (7 - y);
        case 3: return 5 + (7 - y);
        default: return 0;
      }
    case 2:
      switch (black) {
        case 0: return y > 2 ? 2 + (y - 2) : 0;
        case 1: return 4 + (y - 1);
        case 2: return 7;
        default: return 0;
      }
    case 3:
      switch (black) {
        case 0: return y > 1 ? 3 + (y - 1) : 0;
        case 1: return 5 + (y - 1);
        default: return 0;
      }
    case 4:
      return black === 0 && y > 1 ? 3 + (y - 1) : 0; // a group of 4 on the home row = 0
    default:
      return 0;
  }
}

/** How mixed together the two sides' pieces are, over 2x2 regions of the board. */
function mixedness(position: Chess): number {
  let total = 0;
  for (let y = 0; y <= 6; y++) {
    for (let x = 0; x <= 6; x++) {
      const region = [8 * y + x, 8 * y + x + 1, 8 * (y + 1) + x, 8 * (y + 1) + x + 1];
      const white = region.filter((s) => position.board.white.has(s)).length;
      const black = region.filter((s) => position.board.black.has(s)).length;
      total += regionScore(y + 1, white, black);
    }
  }
  return total;
}

export function divide(positions: Chess[]): Division {
  const middle = positions.findIndex((p) => majorsAndMinors(p) <= 10 || backrankSparse(p) || mixedness(p) > 150);
  if (middle < 0) return {};
  const end = positions.findIndex((p) => majorsAndMinors(p) <= 6);
  return {
    middle: end < 0 || middle < end ? middle : undefined,
    end: end < 0 ? undefined : end,
  };
}

export type Phase = "opening" | "middlegame" | "endgame";

export const MIN_PHASE_MOVES = 3; // moves a player needs in a phase for it to be scored

/** Accuracy for each phase and side: each phase's
 *  positions (plus the one before, so its first move counts) on their own. */
export function phaseAccuracy(
  startColor: Color, positions: Chess[], scores: (Score | undefined)[],
): Record<Phase, Partial<Record<Color, number>>> {
  const division = divide(positions);
  const phaseOf = (ply: number): Phase =>
    division.middle === undefined || ply < division.middle
      ? "opening"
      : division.end !== undefined && division.end <= ply
        ? "endgame"
        : "middlegame";
  const result = { opening: {}, middlegame: {}, endgame: {} } as Record<Phase, Partial<Record<Color, number>>>;
  if (division.middle === undefined) return result; // lichess only splits once a middlegame is reached
  for (const phase of ["opening", "middlegame", "endgame"] as Phase[]) {
    const plies = scores.map((_, ply) => ply).filter((ply) => phaseOf(ply) === phase || phaseOf(ply + 1) === phase);
    if (!plies.length) continue;
    const first = plies[0];
    const turn: Color = first % 2 === 0 ? startColor : startColor === "white" ? "black" : "white";
    result[phase] = gameAccuracy(turn, plies.map((ply) => scores[ply]));
    // A phase only gets a score when the player made a few moves in it:
    // one good move in a phase reached at the very end isn't "100%"
    for (const colour of ["white", "black"] as Color[]) {
      const moves = plies.filter((ply) => ply < scores.length - 1 && phaseOf(ply) === phase &&
        ((ply % 2 === 0) === (colour === startColor))).length;
      if (moves < MIN_PHASE_MOVES) delete result[phase][colour];
    }
  }
  return result;
}

/** The colour for an accuracy: green when you played well, plain for an ordinary game (most are 60 to 80),
 *  yellow and orange only below that. Never the blunders' red: a score isn't a slip. */
export function accuracyRating(accuracy: number): string {
  if (accuracy >= 80) return "Best";
  if (accuracy >= 60) return "Good";
  if (accuracy >= 45) return "Inaccuracy";
  return "Mistake";
}

// --- How well each side played, in words, from how much they gave away ---

const LOSS_CAP = 1000; // one blunder shouldn't count for more than this (centipawns)

// The app's own scale: the most a side may give away on average per move
// (centipawns) and still be called this
export const PLAYED_LIKE: [maxLoss: number, level: string][] = [
  [15, "Expert"],
  [30, "Strong club"],
  [55, "Club player"],
  [100, "Improver"],
  [Infinity, "Beginner"],
];

/** How well each side played, as a level in words, from the average amount
 *  each move gave away. Needs a few moves each. */
export function playedLike(startColor: Color, scores: (Score | undefined)[]): Partial<Record<Color, string>> {
  const cp = (score: Score) =>
    score.mate !== undefined ? (score.mate > 0 ? LOSS_CAP : -LOSS_CAP) : Math.max(-LOSS_CAP, Math.min(LOSS_CAP, score.cp));
  const losses: Record<Color, number[]> = { white: [], black: [] };
  for (let i = 0; i + 1 < scores.length; i++) {
    const before = scores[i];
    const after = scores[i + 1];
    if (!before || !after) continue;
    const colour: Color = (i % 2 === 0) === (startColor === "white") ? "white" : "black";
    const sign = colour === "white" ? 1 : -1;
    losses[colour].push(Math.max(0, Math.min(LOSS_CAP, sign * (cp(before) - cp(after)))));
  }
  const result: Partial<Record<Color, string>> = {};
  for (const colour of ["white", "black"] as const) {
    if (losses[colour].length < 5) continue;
    const average = mean(losses[colour]);
    result[colour] = PLAYED_LIKE.find(([most]) => average <= most)![1];
  }
  return result;
}
