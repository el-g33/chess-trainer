// Lesson plan stress test: each reviewed game of a player (batch/<name>-review*.json,
// with Stockfish's evaluations kept in batch/evals/) turned into what the
// plan sees (src/plan.ts planGameOf, as the app does it), so the diagnosis
// can be checked on real games.

import { parsePgn, startingPosition } from "chessops/pgn";
import { parseSan } from "chessops/san";
import type { Color, NormalMove } from "chessops/types";
import type { Chess } from "chessops/chess";

import { divide } from "../src/accuracy";
import { afterMove } from "../src/coach";
import { ignoredThreat } from "../src/narrate";
import { type PlanGame, planGameOf } from "../src/plan";
import { type Evaluation, type Review, fenOf } from "../src/review";

interface RawGame { url: string; pgn: string; time_control: string; time_class: string }
interface Moment { ply: number; mover: Color; rating: string; chanceBefore: number; chanceAfter: number }
interface Reviewed { id: string; user: Color; result: string; moments: Moment[] }
type SavedEvals = { evals: [string, Evaluation][] };

export interface Sample { id: string; ply: number; fen: string; played: string; best?: string; line?: string; theme: string; rating: string; drop: number; winning: boolean; phase: string; clock?: number; how?: string }

const clockOf = (comment: string | undefined) => {
  const m = comment?.match(/%clk (\d+):(\d+):(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : undefined;
};

export function planGame(raw: RawGame, reviewed: Reviewed, saved: SavedEvals, samples: Sample[]): PlanGame | null {
  const evals = new Map(saved.evals);
  const [parsed] = parsePgn(raw.pgn);
  if (!parsed) return null;
  const start = startingPosition(parsed.headers);
  if (start.isErr) return null;
  let position: Chess = start.value as Chess;
  const positions: Chess[] = [position];
  const moves: NormalMove[] = [];
  const sans: string[] = [];
  const clocks: (number | undefined)[] = [];
  for (const node of parsed.moves.mainline()) {
    const move = parseSan(position, node.san) as NormalMove | undefined;
    if (!move) break;
    sans.push(node.san);
    clocks.push(clockOf(node.comments?.join(" ")));
    moves.push(move);
    position = afterMove(position, move);
    positions.push(position);
  }
  const user = reviewed.user;
  const headers = Object.fromEntries(parsed.headers);
  const result = reviewed.result === "1/2-1/2" ? "draw" : (reviewed.result === "1-0") === (user === "white") ? "win" : "loss";
  const base = /^\d+/.test(raw.time_control) && !raw.time_control.includes("/") ? Number(raw.time_control.split("+")[0]) : undefined;
  const division = divide(positions);
  const phaseOf = (ply: number) => (division.middle === undefined || ply < division.middle ? "opening"
    : division.end !== undefined && division.end <= ply ? "endgame" : "middlegame") as "opening" | "middlegame" | "endgame";
  const ratings: (Pick<Review, "rating" | "chanceBefore" | "chanceAfter"> | undefined)[] = [];
  for (const m of reviewed.moments) ratings[m.ply - 1] = { rating: m.rating, chanceBefore: m.chanceBefore, chanceAfter: m.chanceAfter };
  const { game } = planGameOf(reviewed.id, user, result, positions, moves, sans, evals, ratings, phaseOf,
    /on time/i.test(headers.Termination ?? ""), clocks, base);
  for (const slip of game.slips) {
    const i = slip.ply - 1;
    const beforeEval = evals.get(fenOf(positions[i]));
    const best = beforeEval?.best;
    samples.push({
      id: reviewed.id, ply: slip.ply, fen: fenOf(positions[i]), played: sans[i], theme: slip.theme, rating: slip.rating, drop: slip.drop,
      winning: slip.winning, phase: slip.phase, clock: slip.clock, line: beforeEval?.line,
      best: best ? `${"abcdefgh"[best.from & 7]}${(best.from >> 3) + 1}${"abcdefgh"[best.to & 7]}${(best.to >> 3) + 1}` : undefined,
      how: slip.theme === "hung" ? hangHow(positions[i], positions[i + 1], moves[i], evals.get(fenOf(positions[i + 1]))?.best, moves[i - 1]) : undefined,
    });
  }
  return game;
}

/** A piece left to be taken: a threat already there that the move ignored,
 *  the piece just moved onto a square where it's taken, or something the move
 *  uncovered (a guard moved away, a line opened). */
function hangHow(before: Chess, after: Chess, played: NormalMove, reply: NormalMove | undefined, last: NormalMove | undefined): string {
  if (!reply) return "?";
  const ignored = ignoredThreat(before, after, reply, last);
  if (ignored) return ignored.fresh ? "ignored their new threat" : "ignored an old threat";
  if (reply.to === played.to) return "moved onto an attacked square";
  return "uncovered something";
}
