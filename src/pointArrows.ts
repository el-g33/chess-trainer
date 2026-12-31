// The main point of a good move, in one short sentence, with the arrows that
// show it: the words and the arrows come from the same fact, so they always
// agree. Green = what your piece guards or attacks, red = the threat (theirs),
// yellow = what a move prepares or prevents. Every point is checked on the
// board (who really wins what, with every capture played out); a preparation
// also has to be coming in the best line. Nothing holds: no point, no arrows.

import { attacks, between } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import type { Color, NormalMove, Role } from "chessops/types";
import { makeSquare, opposite, parseUci } from "chessops/util";

import { afterMove, isCastling } from "./coach";
import { pinnedBy, pinnedTo, pawnStopped } from "./narrate";
import { exchangeGain, forkOf } from "./tactics";

export interface PointArrow { from: number; to: number; kind: "point" | "threat" | "idea" }
export interface MainPoint { words: string; arrows: PointArrow[] }

const VALUE: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 100 };
const FILES = "abcdefgh";
const fileOf = (square: number) => square & 7;
const rel = (side: Color, square: number) => (side === "white" ? square >> 3 : 7 - (square >> 3));

/** The same position with `side` to move (as if the other side had passed). */
function toMove(position: Chess, side: Color): Chess {
  if (position.turn === side) return position;
  const passed = position.clone();
  passed.turn = side;
  passed.epSquare = undefined;
  return passed;
}

/** The capture by `side` on `square` that wins the most there (undefined when none wins anything). */
function winningTake(position: Chess, side: Color, square: number): NormalMove | undefined {
  const turned = toMove(position, side);
  let best: { move: NormalMove; gain: number } | undefined;
  for (const from of position.board[side]) {
    const piece = position.board.get(from)!;
    if (!attacks(piece, from, position.board.occupied).has(square)) continue;
    const move = { from, to: square };
    if (!turned.isLegal(move) && !turned.isLegal({ ...move, promotion: "queen" })) continue;
    // (the king takes only what nothing guards)
    const gain = exchangeGain(position, move);
    if (gain > 0 && (!best || gain > best.gain || (gain === best.gain && VALUE[piece.role] < VALUE[position.board.get(best.move.from)!.role]))) best = { move, gain };
  }
  return best?.move;
}

/** The main point of `move`. `line`: the best play after it (their answer first). */
export function mainPoint(before: Chess, move: NormalMove, listener: Color | null, line?: string): MainPoint | undefined {
  const piece = before.board.get(move.from);
  if (!piece || move.promotion || isCastling(before, move)) return undefined;
  const side = piece.color;
  const them = opposite(side);
  const mine = listener === null || listener === side;
  const after = afterMove(before, move);
  if (after.isEnd()) return undefined;
  const whose = (colour: Color) => (listener === null ? `${colour === "white" ? "White" : "Black"}'s` : colour === listener ? "your" : "their");
  const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  const role = piece.role;
  const me = `${cap(whose(side))} ${role}`;
  const roleOn = (position: Chess, square: number) => position.board.get(square)!.role;
  // "queen", or "d5 pawn" (there are several pawns)
  const named = (position: Chess, square: number) => (roleOn(position, square) === "pawn" ? `${makeSquare(square)} pawn` : roleOn(position, square));
  const hit: PointArrow["kind"] = mine ? "point" : "threat"; // (their attack is the threat to you)
  const took = !!before.board.get(move.to) || (role === "pawn" && fileOf(move.from) !== fileOf(move.to));
  const reachNow = attacks(piece, move.to, after.board.occupied);
  const reachWas = attacks(piece, move.from, before.board.occupied);
  // Can the piece just be taken where it stands? Then what it attacks isn't the point
  const safe = !winningTake(after, them, move.to);

  if (safe) {
    const fork = forkOf(before, move);
    if (fork && fork.hits.some((h) => !reachWas.has(h.square))) {
      const king = after.board.kingOf(them)!;
      const checks = fork.check && reachNow.has(king);
      const squares = [...(checks ? [king] : []), ...fork.hits.map((h) => h.square)].slice(0, 2);
      const [a, b] = squares.map((s) => named(after, s));
      if (squares.length === 2) return { words: `${me} forks ${whose(them)} ${a} and ${b}.`, arrows: squares.map((to) => ({ from: move.to, to, kind: hit })) };
    }
    const pinned = pinnedBy(after, move.to);
    const toQueen = pinned === undefined ? pinnedTo(after, move.to, "queen") : undefined;
    const pin = pinned ?? toQueen;
    if (pin !== undefined && !(pinned !== undefined ? pinnedBy(before, move.from) === pin : pinnedTo(before, move.from, "queen") === pin)) {
      const behind = pinned !== undefined ? after.board.kingOf(them)! : [...after.board.pieces(them, "queen")].find((q) => between(move.to, q).has(pin));
      if (behind !== undefined) return { words: `${me} pins ${whose(them)} ${roleOn(after, pin)} to the ${pinned !== undefined ? "king" : "queen"}.`, arrows: [{ from: move.to, to: behind, kind: hit }] };
    }
  }

  // What the move deals with: a threat of theirs that was there, and isn't now
  if (mine && !took && !after.isCheck()) {
    if (before.isCheck()) {
      const checkers = [...before.ctx().checkers];
      if (role !== "king" && checkers.length === 1) return { words: `${me} blocks the check from ${whose(them)} ${roleOn(before, checkers[0])}.`, arrows: [{ from: checkers[0], to: move.to, kind: "threat" }] };
      return undefined;
    }
    // (the biggest thing they could have won)
    const threats = [...before.board[side]].filter((s) => roleOn(before, s) !== "king")
      .sort((a, b) => VALUE[roleOn(before, b)] - VALUE[roleOn(before, a)])
      .flatMap((square) => { const take = winningTake(before, them, square); return take ? [{ square, take }] : []; });
    for (const { square, take } of threats) {
      const attacker = roleOn(before, take.from);
      if (square === move.from) {
        if (!safe || role === "king") continue;
        const attack = [...reachNow.intersect(after.board[them])].filter((t) => !reachWas.has(t) && roleOn(after, t) !== "king" && winningTake(after, side, t)?.from === move.to)
          .sort((a, b) => VALUE[roleOn(after, b)] - VALUE[roleOn(after, a)])[0];
        const arrows: PointArrow[] = [{ from: take.from, to: square, kind: "threat" }];
        if (attack !== undefined) return { words: `${me} gets away from ${whose(them)} ${attacker} and hits ${whose(them)} ${named(after, attack)}.`, arrows: [...arrows, { from: move.to, to: attack, kind: "point" }] };
        // (a pawn often stays in reach, guarded now: saved, not gone)
        if (role === "pawn") return { words: `That saves ${whose(side)} ${makeSquare(square)} pawn from ${whose(them)} ${attacker}.`, arrows };
        return { words: `${me} gets away from ${whose(them)} ${attacker}.`, arrows };
      }
      if (winningTake(after, them, square) || !safe) continue;
      if (reachNow.has(square) && !reachWas.has(square)) {
        // (guarded already, only not enough: one more guard)
        const more = [...before.board[side]].some((s) => s !== move.from && s !== square && attacks(before.board.get(s)!, s, before.board.occupied).has(square));
        return { words: more ? `${me} adds another guard to ${whose(side)} ${named(after, square)}.` : `${me} now guards ${whose(side)} ${named(after, square)} from ${whose(them)} ${attacker}.`,
          arrows: [{ from: take.from, to: square, kind: "threat" }, { from: move.to, to: square, kind: "point" }] };
      }
      if (between(take.from, square).has(move.to)) {
        return { words: `${me} blocks ${whose(them)} ${attacker} from ${whose(side)} ${named(after, square)}.`, arrows: [{ from: take.from, to: move.to, kind: "threat" }] };
      }
    }
  }

  // Something of theirs that can be won now, and couldn't before
  if (safe && !after.isCheck()) {
    const targets = [...after.board[them]].filter((s) => roleOn(after, s) !== "king" && !winningTake(before, side, s))
      .sort((a, b) => VALUE[roleOn(after, b)] - VALUE[roleOn(after, a)]);
    for (const square of targets) {
      const take = winningTake(after, side, square);
      if (!take) continue;
      const others = [...after.board[side]].filter((s) => s !== move.to && roleOn(after, s) !== "king" && attacks(after.board.get(s)!, s, after.board.occupied).has(square)
        && attacks(before.board.get(s)!, s, before.board.occupied).has(square));
      if (reachNow.has(square) && !reachWas.has(square)) {
        if (others.length && !took && VALUE[roleOn(after, square)] <= VALUE[role] && after.kingAttackers(square, them, after.board.occupied).nonEmpty()) {
          // (it's guarded, so one attacker isn't enough: the one already there makes two)
          const partner = others.sort((a, b) => VALUE[roleOn(after, a)] - VALUE[roleOn(after, b)])[0];
          const with_ = roleOn(after, partner) === role ? `other ${role}` : roleOn(after, partner);
          return { words: `${me} joins the ${with_} in attacking ${roleOn(after, square) === "pawn" ? makeSquare(square) : `${whose(them)} ${roleOn(after, square)}`}.`,
            arrows: [{ from: partner, to: square, kind: hit }, { from: move.to, to: square, kind: hit }] };
        }
        if (take.from === move.to || exchangeGain(after, { from: move.to, to: square }) > 0) {
          return { words: `${me} now attacks ${whose(them)} ${named(after, square)}.`, arrows: [{ from: move.to, to: square, kind: hit }] };
        }
      } else if (take.from !== move.to && between(take.from, square).has(move.from) && !attacks(before.board.get(take.from)!, take.from, before.board.occupied).has(square)) {
        return { words: `That opens the way for ${whose(side)} ${roleOn(after, take.from)} to attack ${whose(them)} ${named(after, square)}.`, arrows: [{ from: take.from, to: square, kind: hit }] };
      }
    }
  }
  if (took || after.isCheck() || before.isCheck() || !safe || role === "king") return undefined;

  // What it prevents: a pawn coming up to chase a piece, or a piece coming to a square where it would bother them
  const stopped = pawnStopped(before, move);
  if (stopped) {
    return { words: `That stops ${whose(them)} pawn coming to ${makeSquare(stopped.to)} to chase ${whose(side)} ${stopped.hit}.`, arrows: [{ from: stopped.from, to: stopped.to, kind: "idea" }] };
  }
  const theirTurn = toMove(before, them);
  for (const square of reachNow) {
    if (reachWas.has(square) || after.board.get(square) || rel(them, square) < 3) continue;
    for (const from of before.board[them]) {
      const visitor = before.board.get(from)!;
      if (visitor.role === "pawn" || visitor.role === "king" || visitor.role === "rook") continue;
      if (after.board.get(from)?.role !== visitor.role || !theirTurn.isLegal({ from, to: square })) continue;
      const came = afterMove(theirTurn, { from, to: square });
      if (winningTake(came, side, square)) continue; // (it couldn't go there anyway)
      if (!toMove(after, them).isLegal({ from, to: square })) continue;
      const comes = afterMove(toMove(after, them), { from, to: square });
      if (winningTake(comes, side, square)?.from !== move.to) continue; // (and now it can't)
      const pinsKing = pinnedBy(came, square);
      const pinsQueen = pinsKing === undefined ? pinnedTo(came, square, "queen") : undefined;
      const pin = pinsKing ?? pinsQueen;
      const hits = [...attacks(visitor, square, came.board.occupied).intersect(came.board[side])]
        .filter((s) => !["king", "pawn"].includes(roleOn(came, s)) && s !== move.from && winningTake(came, them, s)?.from === square)
        .sort((a, b) => VALUE[roleOn(came, b)] - VALUE[roleOn(came, a)])[0];
      const why = pin !== undefined && pin !== move.from ? `pin ${whose(side)} ${roleOn(came, pin)}` : hits !== undefined ? `hit ${whose(side)} ${roleOn(came, hits)}` : undefined;
      if (why) return { words: `That keeps ${whose(them)} ${visitor.role} out of ${makeSquare(square)}, where it could ${why}.`, arrows: [{ from, to: square, kind: "idea" }] };
    }
  }

  // What it prepares: the way cleared, or a push backed up, for a move that's coming next
  const next: NormalMove[] = (line ?? "").split(" ").filter(Boolean).slice(0, 6).filter((_, i) => i % 2 === 1)
    .map((uci) => parseUci(uci)).filter((m): m is NormalMove => !!m && "from" in m);
  const myNext = toMove(after, side);
  const forward = side === "white" ? 8 : -8;
  // The pawn it stood in front of: the f-pawn's push in a King's Indian, behind a locked centre
  if (role !== "pawn") {
    const pawn = move.from - forward;
    const behind = after.board.get(pawn);
    if (behind?.role === "pawn" && behind.color === side && rel(side, pawn) === 1) {
      const to = move.from + forward;
      const locked = after.board.get(side === "white" ? 28 : 36)?.role === "pawn" && after.board.get(side === "white" ? 28 : 36)?.color === side
        && after.board.get(side === "white" ? 36 : 28)?.role === "pawn" && after.board.get(side === "white" ? 36 : 28)?.color === them;
      const king = after.board.kingOf(side)!;
      const push = { from: pawn, to };
      const planned = next.find((m) => m.from === pawn && (m.to === to || m.to === move.from));
      const run = planned && fileOf(planned.to) === fileOf(pawn) ? { from: pawn, to: planned.to } : fileOf(pawn) === 5 && locked && fileOf(king) >= 6 ? push : undefined;
      if (run && myNext.isLegal(run) && !winningTake(afterMove(myNext, run), them, run.to)) {
        return { words: `${me} makes way for the ${FILES[fileOf(pawn)]}-pawn to push to ${makeSquare(run.to)}.`, arrows: [{ from: pawn, to: run.to, kind: "idea" }] };
      }
    }
  }
  const mineNow = toMove(before, side);
  for (const plan of next) {
    const planned = after.board.get(plan.from);
    if (!planned || planned.color !== side || plan.from === move.to || after.board.get(plan.to) || !myNext.isLegal(plan) || isCastling(after, plan)) continue;
    if (planned.role === "pawn") {
      if (fileOf(plan.from) !== fileOf(plan.to) || !reachNow.has(plan.to) || reachWas.has(plan.to)) continue;
      // (it would have been lost there before, and isn't now)
      if (!mineNow.isLegal(plan) || !winningTake(afterMove(mineNow, plan), them, plan.to) || winningTake(afterMove(myNext, plan), them, plan.to)) continue;
      return { words: `That backs up ${whose(side)} ${FILES[fileOf(plan.from)]}-pawn, ready to push to ${makeSquare(plan.to)}.`, arrows: [{ from: plan.from, to: plan.to, kind: "idea" }] };
    }
    if (role === "pawn" && ["bishop", "queen", "rook"].includes(planned.role) && !mineNow.isLegal(plan) && !winningTake(afterMove(myNext, plan), them, plan.to)) {
      return { words: `That makes room for ${whose(side)} ${planned.role} to come to ${makeSquare(plan.to)}.`, arrows: [{ from: plan.from, to: plan.to, kind: "idea" }] };
    }
  }
  // Castling, now that the last piece is out of the way
  const king = after.board.kingOf(side)!;
  if (rel(side, move.from) === 0 && rel(side, king) === 0 && fileOf(king) === 4) {
    const short = fileOf(move.from) > 4;
    const rook = (king & ~7) + (short ? 7 : 0);
    if (after.board.get(rook)?.role === "rook" && myNext.isLegal({ from: king, to: rook })) {
      return { words: `That clears the way for ${listener === null ? (side === "white" ? "White" : "Black") : mine ? "you" : "them"} to castle.`, arrows: [{ from: king, to: (king & ~7) + (short ? 6 : 2), kind: "idea" }] };
    }
  }
  return undefined;
}

/** For a slip of yours: the reply its explanation is about, when the words are about a take, or name where the reply goes. */
export function slipArrow(after: Chess, reply: NormalMove | undefined, words: string): PointArrow[] {
  if (!reply || !after.isLegal(reply) || isCastling(after, reply)) return [];
  const victim = after.board.get(reply.to);
  const named = victim?.role ?? "";
  const takes = !!victim && (new RegExp(`(left your (\\w\\d )?${named} hanging|drops your ${named}|win your ${named}|loses your ${named})`).test(words)
    || (named === "pawn" && /a free pawn|That drops your \w\d pawn/.test(words)));
  const goes = /^(That lets their|Careful: that lets them)/.test(words) && new RegExp(`\\b${makeSquare(reply.to)}\\b`).test(words);
  return takes || goes ? [{ from: reply.from, to: reply.to, kind: "threat" }] : [];
}
