// Why their last move was a slip, and what your best answer would have done
// about it, when nothing simpler explains it (src/whyWorse.ts asks the short
// questions first). Every line is a fact on the board, and has to be the point
// of Stockfish's line too: they answer the threat, or it gets carried out.
// When nothing holds, the coach stays plain. Then what their move left weak:
// a piece that stopped guarding something, or one put where it could be hit.

import { attacks, between } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import type { Color, NormalMove, Role } from "chessops/types";
import { makeSquare, opposite, parseUci } from "chessops/util";

import { afterMove, isCastling } from "./coach";
import { exchangeGain, forkOf, movePhrase } from "./tactics";

const VALUE: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 100 };
const FILES = "abcdefgh";
const SMALL = 20; // the most (in winning chances) a small thing can be the reason for
const fileOf = (square: number) => square & 7;
const rel = (side: Color, square: number) => (side === "white" ? square >> 3 : 7 - (square >> 3));
const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const roleAt = (position: Chess, square: number) => position.board.get(square)?.role;
const same = (a: NormalMove | undefined, b: NormalMove | undefined) => !!a && !!b && a.from === b.from && a.to === b.to;
const isTake = (position: Chess, move: NormalMove) =>
  position.board.get(move.to)?.color === opposite(position.turn) || (roleAt(position, move.from) === "pawn" && fileOf(move.from) !== fileOf(move.to));

/** A fact, and the square of theirs it's about (for what their last move did there). `it`: the same fact, once the piece has been named. */
export interface Chance { text: string; target?: number; it?: string }

/** The moves of a line, as far as they can be played. */
function playable(from: Chess, line: string | undefined, max: number): { moves: NormalMove[]; at: Chess[] } {
  const moves: NormalMove[] = [];
  const at = [from];
  for (const uci of (line ?? "").split(" ").slice(0, max)) {
    const move = parseUci(uci) as NormalMove | undefined;
    const position = at[at.length - 1];
    if (!move || !position.isLegal(move)) break;
    moves.push(move);
    at.push(afterMove(position, move));
  }
  return { moves, at };
}

/** The same position with `side` to move (undefined when that can't be: the other king is in check). */
function toMove(position: Chess, side: Color): Chess | undefined {
  if (position.turn === side) return position;
  if (position.isCheck()) return undefined;
  const passed = position.clone();
  passed.turn = side;
  passed.epSquare = undefined;
  return passed;
}

interface Threat { kind: "mate" | "take" | "fork"; move: NormalMove; target: number; value: number }

/** What `side` would do with a free move: checkmate, win a piece, or fork two. */
function threats(position: Chess, side: Color): Threat[] {
  const free = toMove(position, side);
  if (!free || free.isEnd()) return [];
  const found: Threat[] = [];
  for (const [from, dests] of free.allDests()) {
    for (const to of dests) {
      if (roleAt(free, from) === "pawn" && rel(side, to) === 7) continue; // (promoting: its own story)
      if (isCastling(free, { from, to })) continue;
      const move = { from, to };
      if (afterMove(free, move).isCheckmate()) found.push({ kind: "mate", move, target: to, value: 100 });
      else if (free.board.get(to)) {
        const gain = exchangeGain(free, move);
        // (one just like it is an offer to swap, not a threat)
        if (gain >= 2 && roleAt(free, to) !== "pawn" && roleAt(free, to) !== roleAt(free, from)) found.push({ kind: "take", move, target: to, value: gain });
      } else {
        const fork = forkOf(free, move);
        if (fork) found.push({ kind: "fork", move, target: to, value: Math.min(...fork.hits.map((h) => VALUE[h.role])) });
      }
    }
  }
  return found.sort((a, b) => b.value - a.value);
}

const sameThreat = (a: Threat, b: Threat) => a.kind === b.kind && a.target === b.target;

/** The right moves in the wrong order: the best line plays your move next, or once the piece that went first has been swapped off. */
export function wrongOrder(before: Chess, played: NormalMove, best: NormalMove, bestLine: string | undefined): string | undefined {
  const { moves, at } = playable(before, bestLine, 7);
  if (!same(moves[0], best) || isCastling(before, best)) return undefined;
  const swapped = moves.length > 4 && isTake(at[2], moves[2]) && moves[3].to === moves[2].to;
  // (castling is written as the king taking its rook, or going two squares)
  const yours = (i: number) => same(moves[i], played) || (isCastling(before, played) && moves[i]?.from === played.from && isCastling(at[i], moves[i]) && (moves[i].to > moves[i].from) === (played.to > played.from));
  const later = yours(2) ? 2 : swapped && yours(4) ? 4 : 0;
  if (!later || roleAt(at[later], played.from) !== roleAt(before, played.from) || (!isCastling(before, played) && before.board.get(played.to)?.role !== at[later].board.get(played.to)?.role)) return undefined;
  const phrase = cap(movePhrase(before, best, "").trim());
  const first = at[1].isCheck() ? `The check on ${makeSquare(best.to)} first` : `${phrase} first`;
  return `Right idea, wrong order: ${first.charAt(0).toLowerCase()}${first.slice(1)}, then ${isCastling(before, played) ? "castle" : "your move"}.`;
}

/** What the better move would have done that yours doesn't. `reply`: their best answer to the move you played. */
export function missedChance(before: Chess, played: NormalMove, best: NormalMove, bestLine: string | undefined,
  reply: NormalMove | undefined, cost: number): Chance | undefined {
  if (same(played, best) || isCastling(before, best)) return undefined;
  const me = before.turn;
  const them = opposite(me);
  const { moves, at } = playable(before, bestLine, 7);
  if (!same(moves[0], best) || moves.length < 3) return undefined;
  const better = at[1];
  const after = afterMove(before, played);
  const role = roleAt(before, best.from)!;
  const phrase = cap(movePhrase(before, best, "").trim());
  const how = `${phrase} would have`;

  // the piece that takes back can be chased
  if (isTake(before, best) && moves[1].to === best.to && !["pawn", "king"].includes(roleAt(better, moves[1].from)!)) {
    const back = roleAt(better, moves[1].from)!;
    const chaser = at[3].board.get(moves[2].to);
    if (chaser && VALUE[chaser.role] < VALUE[back] && !isTake(at[2], moves[2]) && attacks(chaser, moves[2].to, at[3].board.occupied).has(best.to)) {
      return { text: `${how} drawn their ${back} to ${makeSquare(best.to)}, for your ${chaser.role} to chase.` };
    }
  }
  // a swap that spoils their pawns
  if (isTake(before, best) && role !== "pawn" && roleAt(before, best.to) === role && moves[1].to === best.to && roleAt(better, moves[1].from) === "pawn" && cost <= SMALL) {
    const pawns = (position: Chess) => [...position.board.pieces(them, "pawn")].filter((p) => fileOf(p) === fileOf(best.to)).length;
    if (pawns(before) === 1 && pawns(at[2]) === 2) return { text: `${how} swapped ${role}s and doubled their pawns.` };
  }

  const order = wrongOrder(before, played, best, bestLine);
  if (order) return { text: order };

  // a threat: they'd have had to deal with it, or it gets carried out
  if (!better.isCheck()) {
    const had = threats(before, me);
    const now = threats(after, me);
    const fresh = threats(better, me).filter((t) => !had.some((x) => sameThreat(x, t)) && !now.some((x) => sameThreat(x, t) || x.value >= t.value));
    const real = fresh.find((t) => {
      if (moves.slice(2).some((m, i) => i % 2 === 0 && m.to === t.target && (t.kind !== "fork" || same(m, t.move)))) return true;
      if (t.kind === "fork") return false; // (they'd have a dozen ways round it: only when it's really played)
      return !threats(at[2], me).some((x) => sameThreat(x, t)) && !(isTake(better, moves[1]) && moves[1].to === best.to);
    });
    if (real?.kind === "mate") return { text: `${how} threatened checkmate on ${makeSquare(real.target)}.`, target: real.target };
    if (real?.kind === "take") {
      const what = roleAt(better, real.target)!;
      return what === "queen" ? { text: `${how} hit their queen.`, target: real.target, it: `${phrase.charAt(0).toLowerCase()}${phrase.slice(1)} would have hit her` }
        : { text: `${how} threatened to win their ${what} on ${makeSquare(real.target)}.`, target: real.target, it: `${phrase.charAt(0).toLowerCase()}${phrase.slice(1)} would have threatened to win it` };
    }
    if (real?.kind === "fork") return { text: `${how} threatened a fork on ${makeSquare(real.target)}.`, target: real.target };
  }

  // a piece it goes after, with yours hitting something else: only when the line takes it
  if (role !== "pawn" && role !== "king" && !isTake(before, best)) {
    const target = moves.slice(2).filter((_, i) => i % 2 === 0).find((m) => m.from === best.to && better.board.get(m.to)?.color === them
      && attacks(better.board.get(best.to)!, best.to, better.board.occupied).has(m.to)
      && !attacks(before.board.get(best.from)!, best.from, before.board.occupied).has(m.to))?.to;
    if (target !== undefined && at[at.length - 1].board[me].size() - at[at.length - 1].board[them].size() >= after.board[me].size() - after.board[them].size()) {
      const what = roleAt(better, target)!;
      return { text: `${how} gone after their ${what === "pawn" ? `${makeSquare(target)} pawn` : `${what} on ${makeSquare(target)}`}.`, target, it: `${phrase.charAt(0).toLowerCase()}${phrase.slice(1)} would have gone after it` };
    }
  }

  if (isTake(before, best)) {
    // it hits a bigger piece as it takes
    if (role === "pawn") {
      const hit = [...attacks(better.board.get(best.to)!, best.to, better.board.occupied).intersect(better.board[them])]
        .filter((s) => !["pawn", "king"].includes(roleAt(better, s)!)).sort((a, b) => VALUE[roleAt(better, b)!] - VALUE[roleAt(better, a)!])[0];
      if (hit !== undefined && !(moves[1].to === best.to)) return { text: `${how} hit their ${roleAt(better, hit)} at the same time.`, target: hit };
    }
    // a file for the rook behind the pawn
    if (role === "pawn" && cost <= SMALL) {
      const file = fileOf(best.from);
      const mine = (position: Chess) => [...position.board.pieces(me, "pawn")].some((p) => fileOf(p) === file);
      const rook = [...before.board.pieces(me, "rook")].find((s) => fileOf(s) === file);
      if (rook !== undefined && !mine(better) && !(roleAt(before, played.from) === "pawn" && fileOf(played.from) === file)) {
        return { text: `${how} opened the ${FILES[file]}-file for your rook.` };
      }
    }
  }

  // they were about to swap queens
  if (role === "queen" && !isTake(before, best) && reply && after.isLegal(reply) && roleAt(after, reply.to) === "queen" && roleAt(after, reply.from) === "queen"
    && !moves.some((m, i) => i > 0 && roleAt(at[i], m.to) === "queen") && cost <= SMALL) return { text: `${how} kept the queens on.` };

  if (role === "pawn" && !isTake(before, best)) {
    // it carries on, and chases a piece
    const next = moves[2];
    if (next.from === best.to && !isTake(at[2], next)) {
      const hit = [...attacks(at[3].board.get(next.to)!, next.to, at[3].board.occupied).intersect(at[3].board[them])]
        .find((s) => !["pawn", "king"].includes(roleAt(at[3], s)!) && better.board.get(s)?.role === roleAt(at[3], s));
      if (hit !== undefined) return { text: `Pawn to ${makeSquare(best.to)}, then to ${makeSquare(next.to)}, would have chased their ${roleAt(at[3], hit)}.`, target: hit };
    }
    // it takes on one of theirs, and opens the file for a rook
    const later = moves.slice(2).find((m, i) => i % 2 === 0 && m.from === best.to && fileOf(m.to) !== fileOf(m.from));
    if (later && better.board.get(later.to)?.color === them && roleAt(better, later.to) === "pawn" && cost <= SMALL) {
      return { text: `${how} challenged their ${makeSquare(later.to)} pawn.`, target: later.to };
    }
  }

  // a rook behind a passed pawn that then runs
  if (role === "rook" && !isTake(before, best)) {
    const runner = moves.slice(2).find((m, i) => i % 2 === 0 && roleAt(at[i + 2], m.from) === "pawn" && fileOf(m.from) === fileOf(best.to) && fileOf(m.to) === fileOf(m.from) && rel(me, m.from) > rel(me, best.to));
    if (runner && ![...better.board.pieces(them, "pawn")].some((p) => Math.abs(fileOf(p) - fileOf(runner.from)) <= 1 && rel(me, p) > rel(me, runner.from))
      && between(best.to, runner.from).intersect(better.board.occupied).isEmpty()) {
      return { text: `${how} got behind your ${FILES[fileOf(runner.from)]}-pawn, to help it run.` };
    }
  }

  // their best answer to your move: taken away
  if (reply && after.isLegal(reply) && !isTake(after, reply) && cost <= SMALL) {
    const piece = roleAt(after, reply.from)!;
    const guards = better.board.get(best.to) ? attacks(better.board.get(best.to)!, best.to, better.board.occupied).has(reply.to) : false;
    const guarded = attacks(before.board.get(best.from)!, best.from, before.board.occupied).has(reply.to);
    if (piece !== "pawn" && piece !== "king" && guards && !guarded && VALUE[role] < VALUE[piece] && !moves.some((m, i) => i % 2 === 1 && same(m, reply))) {
      return { text: `${how} kept their ${piece} out of ${makeSquare(reply.to)}.` };
    }
  }
  return undefined;
}

/** What their last move did for you: stopped guarding `target` (a piece of theirs that nothing guards now), put
 *  the piece there, or moved out of the way of your move. `prior`: the position before their last move. */
export interface Left { how: "guard" | "put" | "way"; role: Role; what: string }

export function leftWeak(prior: Chess, before: Chess, best: NormalMove, target: number | undefined): Left | undefined {
  const them = prior.turn;
  if (them === before.turn) return undefined;
  const moved = [...prior.board[them]].filter((s) => before.board.get(s)?.color !== them);
  const came = [...before.board[them]].filter((s) => prior.board.get(s)?.color !== them);
  if (moved.length !== 1 || came.length !== 1) return undefined; // (castling)
  const [from] = moved;
  const [to] = came;
  const role = roleAt(prior, from)!;
  const theirs = target !== undefined && before.board.get(target)?.color === them ? target : undefined;
  const what = theirs === undefined ? "" : roleAt(before, theirs) === "pawn" ? `${makeSquare(theirs)} pawn` : `${roleAt(before, theirs)} on ${makeSquare(theirs)}`;
  if (theirs !== undefined && to === theirs) return { how: "put", role, what };
  if (theirs !== undefined && before.kingAttackers(theirs, them, before.board.occupied).isEmpty()
    && prior.kingAttackers(theirs, them, prior.board.occupied).has(from)) return { how: "guard", role, what };
  // (your move couldn't have been played, or your piece couldn't have seen the target, with theirs in between)
  if (between(best.from, best.to).has(from)) return { how: "way", role, what };
  return undefined;
}

/** The whole line: "Their knight wasn't safe on e4. Bishop to f5 would have gone after it." */
export function withWeak(text: string, left: Left | undefined, it?: string): string {
  if (!left) return text;
  if (it && left.how === "put") return `Their ${left.role} wasn't safe on ${left.what.split(" on ")[1] ?? left.what}. ${cap(it)}.`;
  if (it && left.how === "guard") return `Their ${left.role} stopped guarding the ${left.what}. ${cap(it)}.`;
  if (left.how === "guard") return `${text} Their ${left.role} had just stopped guarding the ${left.what}.`;
  if (left.how === "way") return `${text} Their ${left.role} had just moved out of the way.`;
  return left.role === "king" ? text : `${text} It had only just gone there.`;
}
