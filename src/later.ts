// "A few moves later": when what the coach says about a slip only happens later on, the moves are played out on the
// board, a tap at a time. One piece to watch, ringed from the first picture until it falls. Each step shows the board
// after a move of the side that wins it (the other side's answer is played by itself on the way there). A step is
// named after an idea ("They get a fork") only when the board shows it; otherwise it just says the move.

import { attacks, between } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import type { NormalMove, Role } from "chessops/types";
import { makeSquare, makeUci, opposite } from "chessops/util";

import { afterMove, isCastling } from "./coach";
import type { Mark, Tone } from "./drawings";
import { type Future, castled, fates, future, lostBy, lostOutright } from "./futures";
import type { Said } from "./phrasebook";
import { forkOf } from "./tactics";
import { type Idea, ideaOf } from "./winIdea";

/** A board of the line: the position, the move that led there, and the position that move was played in. */
export interface Shown { position: Chess; last: NormalMove; from: Chess }
export interface Step {
  title: string;
  board?: Shown; // (none: where it starts, the board you see anyway or had to play)
  via?: Shown[]; // seen first, one after the other: the answer to the last step (or all the moves up to this one)
  marks: Mark[];
}
export interface Later { on: "played" | "before" | "better"; steps: Step[] }

const LAST = { lostSoon: 5, winSoon: 6 }; // it falls by their third move, or by your third after the better one
const FURTHEST = 9; // ...or later still: then the moves in between play by themselves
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
    const it = all.find((t) => makeSquare(t.from) === square || (lost && (isCastling(before, moved) ? t.from === castled(moved)[0] && makeSquare(castled(moved)[1]) === square : t.from === moved.from && makeSquare(moved.to) === square)));
    return it?.role === (named[1] ?? named[4]) ? it : undefined;
  }
  const role = (/^the exchange/.test(what) ? "rook" : /pawn|knight|bishop|rook|queen/.exec(what)?.[0]) as Role | undefined;
  if (/^a (pawn|piece)$/.test(what)) {
    // (the one that's gone once the swaps are crossed off)
    const [gone, more] = lostOutright(f, side);
    if (gone && !more && (what === "a pawn") === (gone.role === "pawn") && !["rook", "queen"].includes(gone.role)) return all.find((t) => t.ply === gone.ply);
  }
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
  if (!prize || prize.ply < 2 || prize.ply > FURTHEST) return undefined;
  // (a pawn isn't worth the longest walk)
  const far = prize.ply > LAST[said.id] - (prize.role === "pawn" && !lost ? 2 : 0);
  const { ply, role } = prize;
  const side = lost ? before.turn : opposite(before.turn);
  // (a pawn pushed to where it's taken: nothing to watch until then)
  if (far && prize.role === "pawn" && f.moves[prize.ply - 1].to === f.moves[prize.ply].to) return undefined;
  // where it stands at each position (anything that loses track of it: no steps)
  const spots: number[] = [];
  let spot = prize.from;
  for (let i = 0; i <= ply; i++) {
    const it = f.at[i].board.get(spot);
    if (it?.role !== role || it.color !== side) return undefined;
    spots.push(spot);
    if (isCastling(f.at[i], f.moves[i]) && castled(f.moves[i])[0] === spot) spot = castled(f.moves[i])[1];
    else if (f.moves[i].from === spot) spot = f.moves[i].to;
  }
  if (f.moves[ply].to !== spots[ply]) return undefined;

  // (a trade says so: "Win a queen for a rook")
  const what = lost ? undefined : /would have won ((?:the|an?) .+) a few moves on\.$/.exec(said.words)?.[1];
  const start = lost ? 1 : 0; // the winning side's first move
  const win = what && `Win ${what}`.length <= LONGEST ? `Win ${what}` : `You could win a ${role}`;
  const steps: Step[] = [{ title: lost ? `Your ${role} falls soon` : win, marks: [{ kind: "ring", at: spots[start], tone: lost ? "bad" : "good" }, goes(f, start, lost ? "bad" : "good")] }];
  steps.push(...walk(f, { ply, role, spots }, start, lost, { far }));
  return { on: lost ? "played" : "before", steps };
}

/** A move of the line as an arrow (castling: the king's). */
function goes(f: Future, i: number, tone: Tone): Mark {
  const { from, to } = f.moves[i];
  return { kind: "arrow", from, to: isCastling(f.at[i], f.moves[i]) ? (from & ~7) + (to > from ? 6 : 2) : to, tone };
}

/** The boards after each move of the winning side (its first at `start`), until the piece falls. `spots`: where it stands at each position.
 *  `far`: only the last two, the moves up to them played by themselves. */
function walk(f: Future, { ply, role, spots }: { ply: number; role: Role; spots: number[] }, start: number, lost: boolean, { far = false, answered = false } = {}): Step[] {
  const side = f.at[start + 1].turn; // (the side that loses it)
  const steps: Step[] = [];
  const tone: Tone = lost ? "bad" : "good";
  const whose = lost ? "They" : "You";
  const arrow = (from: number, to: number, thin = false): Mark => ({ kind: "arrow", from, to, tone, ...(thin ? { thin } : {}) });
  const ring = (at: number): Mark => ({ kind: "ring", at, tone });
  const shown = (i: number): Shown => ({ position: f.at[i], last: f.moves[i - 1], from: f.at[i - 1] });

  const idea = ideaOf(f.at[0], f.moves.map((m) => makeUci(m)).join(" "), ply);
  for (let i = far ? ply - 2 : start; i <= ply; i += 2) {
    const skipped = far && i < ply ? Array.from({ length: i - start }, (_, n) => shown(start + 1 + n)) : [shown(i)];
    const via = i > start || answered ? { via: skipped } : {};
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
    steps.push({ title: name ?? (far ? "A few moves later" : undefined) ?? moveName(f.at[i], f.moves[i], whose), board: shown(i + 1), ...via, marks });
  }
  return steps;
}

/** "It means their move would lose something": their move tried on the board after the better one, and your answers until
 *  the piece falls (or it's checkmate). `reply`: their move; `line`: what follows it. */
export function failsSteps(said: Said, before: Chess, best: NormalMove, reply: NormalMove | undefined, line: string | undefined): Later | undefined {
  if (said.id !== "stopsIt" || !reply || !line) return undefined;
  const better = afterMove(before, best);
  const what = / would (?:lose (.+)|walk into (checkmate))\.$/.exec(said.words);
  const mover = better.board.get(reply.from);
  if (!what || !mover || !better.isLegal(reply) || isCastling(better, reply)) return undefined;
  const takes = !!better.board.get(reply.to);
  if (!said.words.includes(takes ? "it means taking your " : `it means ${mover.role} to ${makeSquare(reply.to)} would`)) return undefined;
  const f = future(better, `${makeUci(reply)} ${line}`);
  const them = better.turn;
  const title = takes ? `Taking on ${makeSquare(reply.to)} fails now` : `${mover.role[0].toUpperCase()}${mover.role.slice(1)} to ${makeSquare(reply.to)} fails now`;
  const steps: Step[] = [{ title, marks: takes ? [goes(f, 0, "plan")] : [{ ...goes(f, 0, "plan"), dashed: true, bare: true } as Mark, { kind: "stop", at: reply.to }] }];
  const shown = (i: number): Shown => ({ position: f.at[i], last: f.moves[i - 1], from: f.at[i - 1] });
  if (what[2]) {
    const end = f.at.findIndex((p) => p.isCheckmate()); // (positions, so one more than the move)
    if (end < 2 || end > 6) return undefined;
    for (let i = 1; i < end; i += 2) {
      const king = f.at[i + 1].board.kingOf(them)!;
      steps.push({ title: i === end - 1 ? "Checkmate" : moveName(f.at[i], f.moves[i], "You"), board: shown(i + 1), via: [shown(i)], marks: i === end - 1 ? [{ kind: "square", at: king, tone: "good" }] : [{ kind: "ring", at: king, tone: "good" }] });
    }
    return { on: "better", steps };
  }
  const [, role, on] = /^(?:an?|the)(?: ([a-h][1-8]))? (pawn|knight|bishop|rook|queen)$/.exec(what[1])?.map((x, i, all) => (i === 1 ? all[2] : i === 2 ? all[1] : x)) ?? [];
  if (!role) return undefined;
  // (the piece they moved, taken at once: that's the one)
  const fall = f.falls.find((t) => t.ply === 1 && t.side === them && t.square === reply.to && t.role === role && (!on || makeSquare(t.square) === on)) ?? lostBy(f, them).find((t) => t.role === role && (on ? makeSquare(t.square) === on : role !== "pawn" || (t.ply === 1 && t.square === reply.to)));
  if (!fall || fall.ply < 1 || fall.ply > 5) return undefined;
  // back from where it falls to where it stood
  const spots: number[] = [];
  let spot = fall.square;
  for (let i = fall.ply; i >= 0; i--) {
    if (i < fall.ply && f.moves[i].to === spot) spot = f.moves[i].from;
    const it = f.at[i].board.get(spot);
    if (it?.color !== them || (it.role !== fall.role && it.role !== "pawn")) return undefined;
    spots[i] = spot;
  }
  steps.push(...walk(f, { ply: fall.ply, role: fall.role, spots }, 1, false, { answered: true }));
  return { on: "better", steps };
}
