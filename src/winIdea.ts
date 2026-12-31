// How a piece gets won: the idea behind it, read off the moves. Each idea has
// to hold on the board at the moment it happens, and has to be how that piece
// goes: the forking piece takes it, the pinned piece is the one taken. When
// none does, it says nothing. Pure.

import { attacks, between, ray } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import type { Color, NormalMove, Role } from "chessops/types";
import { makeSquare, opposite, parseUci } from "chessops/util";

import { afterMove, isCastling } from "./coach";
import { type Taken, type Won, exchangeGain, forkOf } from "./tactics";

export type Idea =
  | { kind: "fork"; by: Role; on: number; hits: Role[] }
  | { kind: "pin"; by: Role } // to the king
  | { kind: "skewer"; by: Role; front: Role }
  | { kind: "uncover"; by: Role; mover: Role }
  | { kind: "check" } // the piece moves, another one checks, and it takes with time to spare
  | { kind: "guard"; guard: Role }
  | { kind: "held"; role: Role } // it can't move, for a pin that was there already
  | { kind: "trap"; role: Role }
  | { kind: "count"; attackers: number; guards: number } // more pieces on it than guard it
  | { kind: "loose" }; // nothing guards it

const VALUE: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 100 };
const SLIDERS: Role[] = ["bishop", "rook", "queen"];

/** A quiet move that goes after a piece worth more, which can't run: it's pinned already, to the king or to something
 *  dearer (a pawn hits the knight in front of the queen). What it goes after, what stands behind, and what pins it. */
export function hitsPinned(at: Chess, move: NormalMove): { square: number; behind: number; pinner: number; gain: number } | undefined {
  if (isCastling(at, move) || at.board.get(move.to)) return undefined;
  const them = at.turn; // (the side going after it)
  const you = opposite(them);
  const now = afterMove(at, move);
  if (now.isCheck()) return undefined;
  const hitter = now.board.get(move.to)!;
  const bestTake = (p: Chess) => Math.max(0, ...[...p.allDests()].flatMap(([from, to]) => [...to.intersect(p.board[opposite(p.turn)])].map((s) => exchangeGain(p, { from, to: s }))));
  const free = turned(now, them);
  for (const square of attacks(hitter, move.to, now.board.occupied).intersect(now.board[you])) {
    const piece = now.board.get(square)!;
    if (piece.role === "king" || VALUE[piece.role] - VALUE[hitter.role] < 1.5) continue;
    const take: NormalMove = { from: move.to, to: square };
    const gain = free.isLegal(take) ? exchangeGain(free, take) : 0;
    if (gain < 1.5) continue;
    for (const pinner of now.board[them]) {
      const slider = now.board.get(pinner)!;
      if (!SLIDERS.includes(slider.role) || pinner === move.to || !attacks(slider, pinner, now.board.occupied).has(square)) continue;
      const behind = [...attacks(slider, pinner, now.board.occupied.without(square)).intersect(now.board[you])].find((s) => between(pinner, s).has(square));
      if (behind === undefined || VALUE[now.board.get(behind)!.role] <= VALUE[piece.role]) continue;
      // you can't take the piece that hits it, or the one that pins it, for as much
      if (bestTake(now) >= gain - 0.5) continue;
      // ...and wherever it goes, as much falls
      const saved = [...now.dests(square)].some((to) => bestTake(afterMove(now, { from: square, to })) - VALUE[now.board.get(to)?.role ?? "king"] % 100 < gain - 0.5);
      if (!saved) return { square, behind, pinner, gain };
    }
  }
  return undefined;
}

/** The positions of a line, as far as it can be played. */
function walk(from: Chess, line: string) {
  const at = [from];
  const moves: NormalMove[] = [];
  for (const uci of line.split(" ")) {
    const move = parseUci(uci) as NormalMove | undefined;
    if (!move || !at[at.length - 1].isLegal(move)) break;
    moves.push(move);
    at.push(afterMove(at[at.length - 1], move));
  }
  return { at, moves };
}

/** Is the check from the piece on this square itself (not one uncovered behind it)? */
export function checksItself(position: Chess, square: number): boolean {
  const piece = position.board.get(square);
  const king = position.board.kingOf(position.turn);
  return !!piece && king !== undefined && attacks(piece, square, position.board.occupied).has(king);
}

/** How many of `side`'s pieces bear on a square, those lined up behind each other too, but not one pinned to its king. */
const bearing = (position: Chess, side: Color, square: number) => bearers(position, side, square).length;
export function bearers(position: Chess, side: Color, square: number): number[] {
  const king = position.board.kingOf(side);
  const blockers = turned(position, side).ctx().blockers;
  let occupied = position.board.occupied;
  const found: number[] = [];
  for (;;) {
    const next = [...position.board[side].intersect(occupied)].filter((s) => s !== square && attacks(position.board.get(s)!, s, occupied).has(square)
      && !(king !== undefined && s !== king && blockers.has(s) && !ray(king, s).has(square)));
    if (!next.length) return found;
    found.push(...next);
    for (const s of next) occupied = occupied.without(s);
  }
}

/** This capture wins because more pieces are on the square than guard it: how many of each.
 *  (Not when something cheap takes something dear: that wins however well it's guarded.) */
export function outnumbered(position: Chess, take: NormalMove): { attackers: number; guards: number } | undefined {
  const prize = position.board.get(take.to);
  const taker = position.board.get(take.from);
  if (!prize || !taker || prize.color === taker.color || VALUE[taker.role] < VALUE[prize.role] || exchangeGain(position, take) < 1) return undefined;
  const attackers = bearing(position, taker.color, take.to);
  const guards = bearing(position, prize.color, take.to);
  return guards >= 1 && attackers > guards ? { attackers, guards } : undefined;
}

/** The idea by which the capture at `ply` of the line wins its piece. */
export function ideaOf(from: Chess, line: string, ply: number): Idea | undefined {
  const tactic = tacticOf(from, line, ply);
  if (tactic || ply < 1) return tactic;
  const { at, moves } = walk(from, line);
  const take = moves[ply];
  // (not taking back: that's the end of a swap)
  if (!take || moves[ply - 1].to === take.to) return undefined;
  const count = outnumbered(at[ply], take);
  if (count) return { kind: "count", ...count };
  // left alone: unguarded now, and all the way there
  const prize = at[ply].board.get(take.to);
  const alone = prize && at.slice(1, ply + 1).every((p) => p.board.get(take.to)?.role === prize.role && p.board.get(take.to)?.color === prize.color && !bearing(p, prize.color, take.to));
  return alone ? { kind: "loose" } : undefined;
}

/** Is every square this piece could go to one where it's lost as well? (it's its side's move) */
export function stuck(at: Chess, square: number): boolean {
  return ![...at.dests(square)].some((to) => {
    const away = { from: square, to };
    const next = afterMove(at, away);
    const won = Math.max(0, exchangeGain(at, away));
    return ![...next.board[next.turn]].some((f) => next.isLegal({ from: f, to }) && exchangeGain(next, { from: f, to }) > won);
  });
}

function tacticOf(from: Chess, line: string, ply: number): Idea | undefined {
  const { at, moves } = walk(from, line);
  const take = moves[ply];
  if (!take) return undefined;
  const now = at[ply];
  const winner = now.turn;
  const loser = opposite(winner);
  const prize = now.board.get(take.to);
  const taker = now.board.get(take.from);
  if (!prize || !taker || prize.color !== loser) return undefined;
  // pinned to its king: it couldn't run
  const pinned = now.board.kingOf(loser);
  if (pinned !== undefined && prize.role !== "pawn" && SLIDERS.includes(taker.role)) {
    const rest = now.clone();
    rest.turn = loser;
    if (rest.ctx().blockers.has(take.to) && between(take.from, pinned).has(take.to) && attacks(taker, take.from, now.board.occupied).has(take.to)) return { kind: "pin", by: taker.role };
  }
  // the move that set it up: the winner's one before
  const s = ply - 2;
  if (s < 0 || isCastling(at[s], moves[s])) return undefined;
  const setup = moves[s];
  const [was, then] = [at[s], at[s + 1]];
  const mover = then.board.get(setup.to);
  // (the piece has to have been standing there all along)
  const stood = then.board.get(take.to);
  const still = stood?.color === loser && stood.role === prize.role && moves[s + 1].to !== take.to;
  if (!mover || !still) return undefined;
  if (take.from === setup.to) {
    const fork = forkOf(was, setup);
    if (then.isCheck() && !checksItself(then, setup.to) && attacks(mover, setup.to, then.board.occupied).has(take.to)) return { kind: "check" };
    if (fork && fork.hits.some((h) => h.square === take.to)) {
      const hits: Role[] = [...(fork.check ? ["king" as Role] : []), ...fork.hits.map((h) => h.role)];
      // (the one taken is named, with the best of the others)
      const other = hits.filter((_, i) => i !== hits.indexOf(prize.role)).sort((a, b) => VALUE[b] - VALUE[a])[0];
      return { kind: "fork", by: mover.role, on: setup.to, hits: [other, prize.role] };
    }
    // through the piece in front, which had to move
    const left = moves[s + 1].from;
    const front = then.board.get(left);
    if (prize.role !== "pawn" && SLIDERS.includes(mover.role) && front?.color === loser && between(setup.to, take.to).has(left) && attacks(mover, setup.to, then.board.occupied).has(left)
      && VALUE[front.role] >= VALUE[prize.role] && !(attacks(mover, setup.from, was.board.occupied).has(left))) return { kind: "skewer", by: mover.role, front: front.role };
  } else {
    const behind = was.board.get(take.from);
    if (behind?.color === winner && SLIDERS.includes(behind.role) && between(take.from, take.to).has(setup.from) && !attacks(behind, take.from, was.board.occupied).has(take.to)
      && attacks(behind, take.from, then.board.occupied).has(take.to)) return { kind: "uncover", by: behind.role, mover: mover.role };
    // its guard was taken, and it wasn't to be had before
    const guard = was.board.get(setup.to);
    if (guard?.color === loser && was.isLegal(take) && attacks(guard, setup.to, was.board.occupied).has(take.to) && exchangeGain(was, take) < 1 && exchangeGain(turned(then, winner), take) >= 1) return { kind: "guard", guard: guard.role };
  }
  // pinned when it was attacked (its king may have stepped away since)
  const king = then.board.kingOf(loser);
  if (king !== undefined && prize.role !== "pawn" && take.from === setup.to && SLIDERS.includes(mover.role) && !then.isCheck() && between(setup.to, king).has(take.to)
    && attacks(mover, setup.to, then.board.occupied).has(take.to) && then.ctx().blockers.has(take.to)) return { kind: "pin", by: mover.role };
  // attacked, with nowhere to go
  if (prize.role !== "pawn" && prize.role !== "king" && !then.isCheck() && exchangeGain(turned(then, winner), take) >= 1 && !(was.isLegal(take) && exchangeGain(was, take) >= 1)) {
    const safe = !stuck(then, take.to);
    if (!safe && then.ctx().blockers.has(take.to)) return { kind: "held", role: prize.role };
    if (!safe) return { kind: "trap", role: prize.role };
  }
  return undefined;
}

function turned(position: Chess, side: Chess["turn"]): Chess {
  const copy = position.clone();
  copy.turn = side;
  copy.epSquare = undefined;
  return copy;
}

const TIMES = ["", "once", "twice", "three times", "four times", "five times"];
/** "attacked twice and guarded only once" */
export const countWords = ({ attackers, guards }: { attackers: number; guards: number }) => `attacked ${TIMES[attackers] ?? `${attackers} times`} and guarded only ${TIMES[guards] ?? `${guards} times`}`;

const both = ([a, b]: Role[]) => (a === b ? `two ${a}s` : `${a} and ${b}`);

/** The capture a line is about: the piece won, a rook given up for less, or the one pawn. */
export function keyTake(taken: Taken[], back: Taken[], won: Won): Taken | undefined {
  const role = won.role ?? (won.exchange ? "rook" : won.pawns === 1 ? "pawn" : undefined);
  // (not one straight away taken back by the same kind)
  const list = taken.filter((t) => t.role === role && (won.square === undefined || t.square === won.square) && !back.some((b) => b.square === t.square && Math.abs(b.ply - t.ply) === 1 && b.role === t.role));
  // (one pawn won out of several taken: no telling which)
  return won.pawns === 1 && list.length > 1 ? undefined : list[0];
}

/** The same as a thing that happens to a piece: "a fork of king and bishop on g4". */
export function asEvent(idea: Idea, whose: string): string {
  switch (idea.kind) {
    case "fork": return `a fork of ${both(idea.hits)} on ${makeSquare(idea.on)}`;
    case "pin": return `it's pinned to ${whose} king`;
    case "skewer": return `a skewer through the ${idea.front}`;
    case "uncover": return `a discovered attack from ${whose === "your" ? "their" : "your"} ${idea.by}`;
    case "check": return "a discovered check";
    case "guard": return `the ${idea.guard} that guards it gets taken`;
    case "held": return `it's pinned to ${whose} king`;
    case "trap": return "it has nowhere to go";
    case "count": return `it ends up ${countWords(idea)}`;
    case "loose": return "nothing guards it";
  }
}

/** ...and as what happens otherwise: "which falls to a fork otherwise". */
export function otherwise(idea: Idea | undefined): string {
  switch (idea?.kind) {
    case "fork": return "which falls to a fork otherwise";
    case "pin": return "which gets pinned and lost otherwise";
    case "skewer": return "which falls to a skewer otherwise";
    case "uncover": return "which falls to a discovered attack otherwise";
    case "check": return "which falls to a discovered check otherwise";
    case "guard": return "which loses its guard otherwise";
    case "held": return "which is pinned and falls otherwise";
    case "trap": return "which gets trapped otherwise";
    case "count": return `which ends up ${countWords(idea)} otherwise`;
    default: return "which falls otherwise";
  }
}

/** The idea, to follow "wins their rook": "with a fork of king and rook on c7". */
export function withIdea(idea: Idea | undefined): string {
  switch (idea?.kind) {
    case "fork": return ` with a fork of ${both(idea.hits)} on ${makeSquare(idea.on)}`;
    case "pin": return " by pinning it to the king";
    case "skewer": return ` with a skewer through the ${idea.front}`;
    case "uncover": return ` with a discovered attack from the ${idea.by}`;
    case "check": return " with a discovered check";
    case "guard": return ` by taking the ${idea.guard} that guards it`;
    case "held": return ", which is pinned to the king";
    case "trap": return ", which has nowhere to go";
    case "count": return `, which ends up ${countWords(idea)}`;
    case "loose": return ", which nothing guards";
    default: return "";
  }
}
