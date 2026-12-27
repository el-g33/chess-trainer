// "A few moves later": when what the coach says about a slip only happens later on, the moves are played out on the
// board, a tap at a time. One piece to watch, ringed from the first picture until it falls. Each step shows the board
// after a move of the side that wins it (the other side's answer is played by itself on the way there). A step is
// named after an idea ("They get a fork") only when the board shows it; otherwise it just says the move.

import { attacks, between } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import type { NormalMove, Role } from "chessops/types";
import { makeSquare, makeUci, opposite } from "chessops/util";

import { isCastling } from "./coach";
import type { Mark, Tone } from "./drawings";
import { fates, future } from "./futures";
import type { Said } from "./phrasebook";
import { forkOf } from "./tactics";
import { type Idea, ideaOf } from "./winIdea";

/** A board of the line: the position, the move that led there, and the position that move was played in. */
export interface Shown { position: Chess; last: NormalMove; from: Chess }
export interface Step {
  title: string;
  board?: Shown; // (none: where it starts, the board you see anyway or had to play)
  via?: Shown; // seen first, for a moment: the answer to the last step
  marks: Mark[];
}
export interface Later { on: "played" | "before"; steps: Step[] }

const LAST = { lostSoon: 5, winSoon: 6 }; // it falls by their third move, or by your third after the better one
const LONGEST = 24; // letters in a step's name

/** The piece the sentence is about: the one it names, or the only one of its kind that falls. */
function prizeOf(said: Said, before: Chess, moved: NormalMove, f: ReturnType<typeof future>): { from: number; ply: number; role: Role } | undefined {
  const lost = said.id === "lostSoon";
  const side = lost ? before.turn : opposite(before.turn);
  const what = (lost ? /^That loses (.+) a few moves on/ : /would have won (.+) a few moves on\.$/).exec(said.words)?.[1];
  if (!what) return undefined;
  const all = fates(before, f).filter((t) => t.side === side && t.ply > 1);
  const named = /(pawn|knight|bishop|rook|queen) on ([a-h][1-8])|([a-h][1-8]) (pawn)/.exec(what);
  if (named) {
    const square = named[2] ?? named[3];
    // (a piece you moved is named where it stands now)
    const it = all.find((t) => makeSquare(t.from) === square || (lost && t.from === moved.from && makeSquare(moved.to) === square));
    return it?.role === (named[1] ?? named[4]) ? it : undefined;
  }
  const role = (/^the exchange/.test(what) ? "rook" : /pawn|knight|bishop|rook|queen/.exec(what)?.[0]) as Role | undefined;
  if (!role || /two|three|pawns/.test(what)) return undefined;
  const same = f.falls.filter((t) => t.side === side && t.role === role);
  // (a pawn for a pawn on the way: no telling which one was won)
  if (same.length !== 1 || (role === "pawn" && f.falls.some((t) => t.side !== side && t.role === "pawn"))) return undefined;
  return all.find((t) => t.ply === same[0].ply);
}

/** A move as a step's name. */
function moveName(at: Chess, move: NormalMove, whose: string): string {
  if (isCastling(at, move)) return `${whose} castle`;
  const role = at.board.get(move.from)!.role;
  const cap = role[0].toUpperCase() + role.slice(1);
  if (move.promotion) return `${whose} promote the pawn`;
  const takes = !!at.board.get(move.to) || (role === "pawn" && (move.from & 7) !== (move.to & 7));
  return `${cap} ${takes ? "takes on" : "to"} ${makeSquare(move.to)}`;
}

/** The idea the winning side's last move brought about, as a step's name (undefined: not one the board shows here). */
function ideaName(idea: Idea | undefined, at: Chess, prize: number, lost: boolean, hit: boolean): string | undefined {
  switch (idea?.kind) {
    case "fork": return lost ? "They get a fork" : "Fork";
    case "skewer": return lost ? "They get a skewer" : "Skewer";
    case "uncover": return "Discovered attack";
    case "check": return "Discovered check";
    case "guard": return "Its guard is gone";
    case "trap": return hit ? "Now it's trapped" : undefined;
    case "pin": case "held": return at.ctx().blockers.has(prize) ? "Now it's pinned" : undefined;
    default: return undefined;
  }
}

/** The steps to what the coach says is lost, or could have been won, later on. `line`: the moves after the first
 *  one (yours when it loses something, the better one when it would have won something). */
export function laterSteps(said: Said, before: Chess, played: NormalMove, best: NormalMove, line: string | undefined): Later | undefined {
  if (said.id !== "lostSoon" && said.id !== "winSoon") return undefined;
  const lost = said.id === "lostSoon";
  const first = lost ? played : best;
  const moves = `${makeUci(first)} ${line ?? ""}`;
  const f = future(before, moves);
  const prize = prizeOf(said, before, first, f);
  // (a pawn isn't worth the longest walk)
  if (!prize || prize.ply < 2 || prize.ply > LAST[said.id] - (prize.role === "pawn" && !lost ? 2 : 0)) return undefined;
  const { ply, role } = prize;
  const side = lost ? before.turn : opposite(before.turn);
  // where it stands at each position (castling, or anything else that loses track of it: no steps)
  const spots: number[] = [];
  let spot = prize.from;
  for (let i = 0; i <= ply; i++) {
    const it = f.at[i].board.get(spot);
    if (it?.role !== role || it.color !== side) return undefined;
    spots.push(spot);
    if (f.moves[i].from === spot) spot = f.moves[i].to;
  }
  if (f.moves[ply].to !== spots[ply]) return undefined;

  const tone: Tone = lost ? "bad" : "good";
  const whose = lost ? "They" : "You";
  const arrow = (from: number, to: number, thin = false): Mark => ({ kind: "arrow", from, to, tone, ...(thin ? { thin } : {}) });
  const ring = (at: number): Mark => ({ kind: "ring", at, tone });
  const go = (i: number): Mark => {
    const { from, to } = f.moves[i];
    return arrow(from, isCastling(f.at[i], f.moves[i]) ? (from & ~7) + (to > from ? 6 : 2) : to);
  };
  const shown = (i: number): Shown => ({ position: f.at[i], last: f.moves[i - 1], from: f.at[i - 1] });

  // (a trade says so: "Win a queen for a rook")
  const what = lost ? undefined : /would have won ((?:the|an?) .+) a few moves on\.$/.exec(said.words)?.[1];
  const start = lost ? 1 : 0; // the winning side's first move
  const win = what && `Win ${what}`.length <= LONGEST ? `Win ${what}` : `You could win a ${role}`;
  const steps: Step[] = [{ title: lost ? `Your ${role} falls soon` : win, marks: [ring(spots[start]), go(start)] }];
  const idea = ideaOf(before, moves, ply);
  for (let i = start; i <= ply; i += 2) {
    const via = i > start ? { via: shown(i) } : {};
    const at = f.at[i + 1];
    if (i === ply) {
      steps.push({ title: `The ${role} falls`, board: shown(i + 1), ...via, marks: [{ kind: "square", at: spots[ply], tone }] });
      break;
    }
    const target = spots[i + 1];
    const setup = i === ply - 2;
    // the piece that will take it, when it's already looking at it
    const taker = f.moves[ply].from;
    const it = at.board.get(taker);
    const hit = setup && it !== undefined && it.color !== side && target === spots[ply] && attacks(it, taker, at.board.occupied).has(target);
    const name = setup ? ideaName(idea, at, target, lost, hit) : undefined;
    const marks: Mark[] = [ring(target)];
    const landed = f.moves[i].to;
    const fork = name && idea?.kind === "fork" ? forkOf(f.at[i], f.moves[i]) : undefined;
    if (name && idea?.kind === "skewer") {
      const front = [...between(landed, target).intersect(at.board.occupied)][0];
      marks.push(arrow(landed, front), { ...arrow(front, target), dashed: true, bare: true } as Mark);
    } else if (fork && idea?.kind === "fork") {
      const king = fork.check ? at.board.kingOf(side) : undefined;
      const others = fork.hits.map((h) => h.square).filter((s) => s !== target && at.board.get(s)?.role === idea.hits[0]).slice(0, 1);
      for (const s of [target, ...(king !== undefined ? [king] : others)]) marks.push(arrow(landed, s, true));
    } else if (hit) marks.push(arrow(taker, target, true));
    steps.push({ title: name ?? moveName(f.at[i], f.moves[i], whose), board: shown(i + 1), ...via, marks });
  }
  return { on: lost ? "played" : "before", steps };
}
