// What a trade did for the side that took back, and what a quieter move is
// for when nothing is attacked: a file opened, a piece brought out, a pawn
// that challenges another. Facts on the board, or moves the best line really
// plays; when none holds, nothing is said. Pure.

import { attacks, between, pawnAttacks } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import type { Color, NormalMove, Role } from "chessops/types";
import { makeSquare, opposite, parseUci } from "chessops/util";

import { afterMove, isCastling } from "./coach";

const FILES = "abcdefgh";
const fileOf = (square: number) => square & 7;
const rel = (side: Color, square: number) => (side === "white" ? square >> 3 : 7 - (square >> 3));
const roleAt = (position: Chess, square: number): Role | undefined => position.board.get(square)?.role;
const WORTH: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 100 };
const minor = (role: Role | undefined) => role === "knight" || role === "bishop";
const ranged = (role: Role | undefined) => role === "bishop" || role === "rook" || role === "queen";

/** The best line's moves from `position`, and the position after each. */
export function walk(position: Chess, line: string | undefined, max: number) {
  const moves: NormalMove[] = [];
  const at = [position];
  for (const uci of (line ?? "").split(" ").slice(0, max)) {
    const move = parseUci(uci) as NormalMove | undefined;
    if (!move || !at[at.length - 1].isLegal(move)) break;
    moves.push(move);
    at.push(afterMove(at[at.length - 1], move));
  }
  return { moves, at };
}

const seenBy = (position: Chess, square: number) => attacks(position.board.get(square)!, square, position.board.occupied);
const reach = (position: Chess, square: number) => seenBy(position, square).diff(position.board[position.board.get(square)!.color]).size();
const pawnsOn = (position: Chess, file: number, side?: Color) => [...(side ? position.board.pieces(side, "pawn") : position.board.pawn)].some((p) => fileOf(p) === file);
const isPassed = (position: Chess, side: Color, square: number) =>
  ![...position.board.pieces(opposite(side), "pawn")].some((q) => Math.abs(fileOf(q) - fileOf(square)) <= 1 && rel(side, q) > rel(side, square));

/** What taking back does for the side that takes: "opens the c-file for their rook". `line`: the best play, this move first. */
export function takeGains(position: Chess, move: NormalMove, line: string | undefined, you: Color): string | undefined {
  const side = position.turn;
  const them = opposite(side);
  const [mine, theirs] = side === you ? ["your", "their"] : ["their", "your"];
  const role = roleAt(position, move.from)!;
  const after = afterMove(position, move);
  if (after.isEnd()) return undefined;
  const { moves } = walk(position, line, 7);
  const later = moves.slice(2).filter((_, i) => i % 2 === 0); // (their own next moves)
  const file = fileOf(move.from);
  if (role === "pawn") {
    // now it hits a piece
    const hit = [...pawnAttacks(side, move.to).intersect(after.board[them])].map((s) => roleAt(after, s)!).filter((r) => r !== "pawn" && r !== "king").sort((a, b) => WORTH[b] - WORTH[a])[0];
    if (hit) return `leaves a pawn hitting ${theirs} ${hit}`;
    if (isPassed(after, side, move.to) && !isPassed(position, side, move.from) && rel(side, move.to) >= 3) return `gives ${side === you ? "you" : "them"} a passed pawn`;
    // a square it takes from a knight that's still at home, or that wants to go there
    for (const s of pawnAttacks(side, move.to)) {
      if (![18, 21, 42, 45].includes(s) || rel(them, s) !== 2) continue;
      const home = s + (them === "white" ? -16 : 16) + (fileOf(s) === 2 ? -1 : 1);
      if (after.board.get(home)?.role === "knight" && after.board.get(home)?.color === them) return `leaves a pawn that keeps ${theirs} knight out of ${makeSquare(s)}`;
    }
    if (!pawnsOn(after, file, side) && [...after.board.pieces(side, "rook")].some((r) => fileOf(r) === file && between(r, move.from).intersect(after.board.occupied).isEmpty())) {
      return `opens the ${FILES[file]}-file for ${mine} rook`;
    }
    for (const s of after.board[side]) {
      if (s === move.to || !ranged(roleAt(after, s)) || reach(after, s) < reach(position, s) + 3) continue;
      if (later.some((m) => m.from === s) || rel(side, s) === 0) return `opens the way for ${mine} ${roleAt(after, s)}`;
    }
    // its next step hits a piece
    const step = moves[2];
    const at3 = walk(position, line, 3).at[3];
    if (step && at3 && step.from === move.to && fileOf(step.to) === fileOf(move.to)) {
      const chased = [...pawnAttacks(side, step.to).intersect(at3.board[them])].find((s) => minor(roleAt(at3, s)) || roleAt(at3, s) === "rook" || roleAt(at3, s) === "queen");
      if (chased !== undefined) return `gets a pawn ready to chase ${theirs} ${roleAt(at3, chased)} from ${makeSquare(step.to)}`;
    }
    if ([3, 4].includes(fileOf(move.to)) && [3, 4].includes(rel(side, move.to)) && ![3, 4].includes(file)) return `puts a pawn in the centre`;
    return undefined;
  }
  if ((role === "rook" || role === "queen") && !pawnsOn(after, fileOf(move.to)) && after.board.rooksAndQueens().intersect(after.board[side]).size() > 0
    && ![...after.board.rooksAndQueens().intersect(after.board[them])].some((s) => fileOf(s) === fileOf(move.to))) return `gives ${side === you ? "you" : "them"} the open ${FILES[fileOf(move.to)]}-file`;
  // it was standing in front of a pawn that goes next
  const pawn = move.from + (side === "white" ? -8 : 8);
  const push = later.find((m) => m.from === pawn && fileOf(m.to) === fileOf(pawn));
  if (push && roleAt(position, pawn) === "pawn" && position.board.get(pawn)?.color === side) return `lets ${mine} ${FILES[fileOf(pawn)]}-pawn go to ${makeSquare(push.to)}`;
  if (minor(role) && rel(side, move.from) === 0 && position.fullmoves <= 20) return `brings ${mine} ${role} into play`;
  if (role === "queen" || role === "rook" || minor(role)) {
    const was = seenBy(position, move.from);
    // something it goes at from there, and takes in the line or could at once
    const hit = [...seenBy(after, move.to).intersect(after.board[them])].filter((s) => !was.has(s) && roleAt(after, s) !== "king"
      && (later.some((m) => m.to === s && m.from === move.to) || after.kingAttackers(s, them, after.board.occupied).isEmpty() || WORTH[roleAt(after, s)!] > WORTH[role]))
      .sort((a, b) => WORTH[roleAt(after, b)!] - WORTH[roleAt(after, a)!])[0];
    if (hit !== undefined) return `brings ${mine} ${role} to ${makeSquare(move.to)}, where it goes after ${theirs} ${roleAt(after, hit) === "pawn" ? `${makeSquare(hit)} pawn` : roleAt(after, hit)}`;
    const next = later[0];
    if (minor(role) && next?.from === move.to && rel(side, next.to) >= 4 && !position.board.get(next.to)) return `brings ${mine} ${role} closer, on its way to ${makeSquare(next.to)}`;
  }
  return undefined;
}

/** A move's use when it attacks nothing outright: "challenges their g5 pawn", "backs up your c-pawn's push to c4". */
export function quietAim(position: Chess, move: NormalMove, line: string | undefined, you: Color): string | undefined {
  if (isCastling(position, move)) return undefined;
  const side = position.turn;
  const them = opposite(side);
  const [mine, theirs] = side === you ? ["your", "their"] : ["their", "your"];
  const role = roleAt(position, move.from)!;
  const to = move.to;
  const after = afterMove(position, move);
  if (after.isEnd()) return undefined;
  const took = !!position.board.get(to) || (role === "pawn" && fileOf(move.from) !== fileOf(to));
  const { moves, at } = walk(position, line, 7);
  const own = moves[0]?.from === move.from && moves[0]?.to === to;
  const later = own ? moves.slice(2).filter((_, i) => i % 2 === 0) : [];
  if (took) {
    // the c or f-pawn for the d or e-pawn
    if (role === "pawn" && roleAt(position, to) === "pawn" && [2, 5].includes(fileOf(move.from)) && [3, 4].includes(fileOf(to))) return "swaps a side pawn for a middle pawn";
    return takeGains(position, move, line, you);
  }
  if (after.isCheck()) return "comes with check";
  const seen = seenBy(after, to);
  const was = seenBy(position, move.from);
  const fresh = seen.diff(was);
  if (own && moves[1]?.to === to) return undefined; // (taken where it lands)
  if (role === "pawn") {
    const met = [...pawnAttacks(side, to).intersect(after.board.pieces(them, "pawn"))][0];
    if (met !== undefined) return `challenges ${theirs} ${makeSquare(met)} pawn`;
    const held = [...pawnAttacks(side, to).intersect(after.board[side])].find((s) => minor(roleAt(after, s)) && rel(side, s) >= 3);
    if (held !== undefined) return `backs up ${mine} ${roleAt(after, held)} on ${makeSquare(held)}`;
    for (const s of after.board[side]) {
      if (ranged(roleAt(after, s)) && rel(side, s) === 0 && reach(position, s) <= 1 && reach(after, s) >= 3) return `opens the way for ${mine} ${roleAt(after, s)}`;
    }
    const again = later.find((m) => m.from === to && fileOf(m.to) === fileOf(to));
    if (again) {
      const target = [...pawnAttacks(side, again.to).intersect(after.board.pieces(them, "pawn"))][0];
      if (target !== undefined) return `gets ready to hit ${theirs} ${makeSquare(target)} pawn`;
      if (fileOf(to) <= 2 || fileOf(to) >= 5) return `takes space on the ${fileOf(to) <= 2 ? "queenside" : "kingside"}`;
    }
    return undefined;
  }
  if (role === "king") {
    if (rel(side, to) === 0 && rel(side, move.from) > 0 && [2, 3, 4, 5].includes(fileOf(move.from)) && [0, 1, 2, 6, 7].includes(fileOf(to)) && position.board.queen.size() === 2) return `takes ${mine} king back to safety`;
    const steps = later.filter((m, i) => m.from === (i ? later[i - 1].to : to) && rel(side, m.to) > rel(side, move.from));
    return own && rel(side, to) > rel(side, move.from) && rel(side, move.from) >= 2 && steps.length ? `starts a walk into ${side === you ? "their" : "your"} side of the board` : undefined;
  }
  // a minor piece of theirs that has to move or be swapped
  if (minor(role)) {
    const other = [...fresh.intersect(after.board[them])].find((s) => minor(roleAt(after, s)));
    if (other !== undefined) return `goes after ${theirs} ${roleAt(after, other)}`;
  }
  // it guards something the other side was looking at
  const needy = [...fresh.intersect(after.board[side])].find((s) => roleAt(after, s) !== "king" && position.kingAttackers(s, them, position.board.occupied).size() > position.kingAttackers(s, side, position.board.occupied).without(move.from).size());
  if (needy !== undefined) return `guards ${mine} ${roleAt(after, needy) === "pawn" ? `${makeSquare(needy)} pawn` : roleAt(after, needy)}`;
  // it stands behind a pawn that goes in the line
  if (role === "rook" || role === "queen") {
    const push = later.find((m, i) => roleAt(at[2 * (i + 1)], m.from) === "pawn" && fileOf(m.from) === fileOf(m.to) && fileOf(m.from) === fileOf(to) && rel(side, to) < rel(side, m.from));
    if (push) return `gets behind ${mine} ${FILES[fileOf(to)]}-pawn, ready to push it to ${makeSquare(push.to)}`;
  }
  // it goes at a piece with one guard, and that guard is tied to it
  for (const s of fresh.intersect(after.board[them])) {
    const guards = after.kingAttackers(s, them, after.board.occupied);
    const guard = guards.first();
    if (["pawn", "king"].includes(roleAt(after, s)!) || guards.size() !== 1 || guard === undefined || ["pawn", "king"].includes(roleAt(after, guard)!)) continue;
    return `ties ${theirs} ${roleAt(after, guard)} to guarding the ${roleAt(after, s)} on ${makeSquare(s)}`;
  }
  // a check next, from a better square
  if (own && moves[2]?.from === to && at[3]?.isCheck() && !position.board.get(moves[2].to)) return `gets ready to check on ${makeSquare(moves[2].to)}`;
  if (role === "knight" && [0, 7].includes(fileOf(move.from)) && fileOf(to) >= 2 && fileOf(to) <= 5 && reach(after, to) >= reach(position, move.from) + 3) return `brings ${mine} knight in from the edge`;
  // round their king: two of the squares next to it, with another piece already looking there
  const king = after.board.kingOf(them)!;
  const ring = attacks({ role: "king", color: them }, king, after.board.occupied);
  const helper = [...after.board[side]].some((s) => s !== to && !["pawn", "king"].includes(roleAt(after, s)!) && seenBy(after, s).intersect(ring).nonEmpty());
  if (helper && seen.intersect(ring).size() >= 2 && was.intersect(ring).size() < 2) return `joins in against ${theirs} king`;
  return undefined;
}

/** What the better move does about `wanted`, their move had you passed: gets out of its way, or stops it (your own move, `played`, didn't). */
export function sidesteps(before: Chess, played: NormalMove, best: NormalMove, line: string | undefined, wanted: NormalMove | undefined): string | undefined {
  if (!wanted) return undefined;
  const them = opposite(before.turn);
  const theirs = roleAt(before, wanted.from);
  const mover = roleAt(before, best.from)!;
  if (before.board.get(wanted.from)?.color !== them || !theirs) return undefined;
  const quiet = !before.board.get(best.to) && !(mover === "pawn" && fileOf(best.from) !== fileOf(best.to));
  if (quiet && wanted.to === best.from) {
    if (!minor(mover) || !minor(theirs) || afterMove(before, best).kingAttackers(best.to, them, before.board.occupied.without(best.from).with(best.to)).has(wanted.from)) return undefined;
    return `keeps your ${mover} from being swapped for their ${theirs}`;
  }
  if (before.board.get(wanted.to)) return undefined;
  if (quiet && theirs === "pawn" && mover !== "pawn" && mover !== "king" && pawnAttacks(them, wanted.to).has(best.from) && !pawnAttacks(them, wanted.to).has(best.to)) {
    return `moves out of the way before their ${FILES[fileOf(wanted.from)]}-pawn can chase it`;
  }
  // stopped: they can't go there any more (after a trade, once they've taken back)
  const { moves, at } = walk(before, line, 2);
  if (moves[0]?.from !== best.from || moves[0].to !== best.to) return undefined;
  const could = (position: Chess) => {
    const copy = position.clone();
    copy.turn = them;
    copy.epSquare = undefined;
    return copy.board.get(wanted.from)?.role === theirs && copy.board.get(wanted.from)?.color === them && copy.isLegal(wanted);
  };
  const then = quiet ? at[1] : moves[1]?.to === best.to ? at[2] : undefined;
  if (!then || theirs !== "pawn" || at[1].isCheck() || could(then) || !could(afterMove(before, played))) return undefined;
  return best.to === wanted.to ? `gets there before their ${FILES[fileOf(wanted.from)]}-pawn can` : `stops their pawn coming to ${makeSquare(wanted.to)}`;
}
