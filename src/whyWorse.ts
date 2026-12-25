// Why a slip was one, when nothing is lost that you can count: what the move let
// them do (that the better move doesn't), else what the better move would have
// done. Every line is a fact on the board, checked against both moves; when none
// holds, the coach just says there was a better move. (src/narrate.ts asks here
// after captures, forks, checkmates and the lines a few moves on.)

import { attacks, pawnAttacks } from "chessops/attacks";
import { type Chess, normalizeMove } from "chessops/chess";
import type { Color, NormalMove, Role } from "chessops/types";
import { makeSquare, opposite, parseUci } from "chessops/util";

import { afterMove, isCastling } from "./coach";
import { recaptureReason } from "./reasons";
import { exchangeGain, movePhrase } from "./tactics";

const VALUE: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 100 };
const CENTRE = new Set([27, 28, 35, 36]); // d4 e4 d5 e5
const FILES = "abcdefgh";
const fileOf = (square: number) => square & 7;
/** A rank counted from the side's own end (0 = its back rank). */
const rel = (side: Color, square: number) => (side === "white" ? square >> 3 : 7 - (square >> 3));
const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const roleAt = (position: Chess, square: number) => position.board.get(square)?.role;
const takes = (position: Chess, move: NormalMove) =>
  (!!position.board.get(move.to) && position.board.get(move.to)!.color === opposite(position.turn))
  || (roleAt(position, move.from) === "pawn" && fileOf(move.from) !== fileOf(move.to));

/** The most a small thing (a file, a bit of space, doubled pawns) can be the reason for, in winning chances:
 *  past this, something else is going on, and saying it would mislead. */
const SMALL = 20;
const PAWNS = 12;

/** Pieces (not pawns, not the king) that the pawn on `square` attacks, the biggest first. */
function hitByPawn(position: Chess, square: number, side: Color): number[] {
  return [...pawnAttacks(side, square).intersect(position.board[opposite(side)])]
    .filter((s) => !["pawn", "king"].includes(roleAt(position, s)!)).sort((a, b) => VALUE[roleAt(position, b)!] - VALUE[roleAt(position, a)!]);
}

/** Could a pawn of `side` ever attack this square? */
const chaseable = (position: Chess, side: Color, square: number) =>
  [...position.board.pieces(side, "pawn")].some((p) => Math.abs(fileOf(p) - fileOf(square)) === 1 && rel(side, p) < rel(side, square));
const guardedByPawn = (position: Chess, side: Color, square: number) =>
  pawnAttacks(opposite(side), square).intersect(position.board.pieces(side, "pawn")).nonEmpty();
/** No pawns at all on this file. */
const openFile = (position: Chess, file: number) => [...position.board.pawn].every((p) => fileOf(p) !== file);
/** A pawn with none of theirs in front of it, on its file or beside it. */
const passed = (position: Chess, side: Color, square: number) =>
  ![...position.board.pieces(opposite(side), "pawn")].some((p) => Math.abs(fileOf(p) - fileOf(square)) <= 1 && rel(side, p) > rel(side, square));

/** Is the move there after `best` too, without losing the piece that plays it? */
function stillThere(before: Chess, best: NormalMove, reply: NormalMove): Chess | undefined {
  const instead = afterMove(before, best);
  const same = normalizeMove(instead, reply) as NormalMove;
  if (!instead.isLegal(same) || exchangeLost(instead, same)) return undefined;
  return afterMove(instead, same);
}
/** Would the piece just be taken where it lands? */
function exchangeLost(position: Chess, move: NormalMove): boolean {
  const role = roleAt(position, move.from)!;
  const then = afterMove(position, move);
  const got = position.board.get(move.to) ? VALUE[roleAt(position, move.to)!] : 0;
  return [...then.kingAttackers(move.to, then.turn, then.board.occupied)].some((from) =>
    then.isLegal({ from, to: move.to }) && exchangeGain(then, { from, to: move.to }) > got) && VALUE[role] > got;
}

/** What the move let them do, that the better move doesn't. `mine`: said to whoever played it. */
export function allowed(before: Chess, played: NormalMove, best: NormalMove, reply: NormalMove | undefined, bestLine: string | undefined,
  replyLine: string | undefined, mine: boolean, cost: number): string | undefined {
  const mover = before.turn;
  const them = opposite(mover);
  const [your, their] = mine ? ["your", "their"] : ["their", "your"];
  const after = afterMove(before, played);
  const role = roleAt(before, played.from);

  // a pawn that was pushing against one of theirs goes past it
  if (role === "pawn" && !takes(before, played) && fileOf(played.from) === fileOf(played.to)) {
    const pressed = (position: Chess, from: number) => [...pawnAttacks(mover, from).intersect(position.board.pieces(them, "pawn"))];
    const let_go = pressed(before, played.from).filter((s) => CENTRE.has(s));
    if (let_go.length && !pressed(after, played.to).length && (best.from !== played.from || takes(before, best))) {
      return `That takes the pressure off ${their} ${makeSquare(let_go[0])} pawn.`;
    }
  }
  if (!reply || after.isEnd() || after.isCheck() || !after.isLegal(reply)) return undefined;
  const answered = afterMove(after, reply);
  const piece = roleAt(after, reply.from)!;
  const to = makeSquare(reply.to);
  const there = stillThere(before, best, reply);

  if (played.to === reply.to && takes(before, played) && takes(after, reply)) {
    // a bishop given up for a knight (and the better move's line doesn't do the same soon after)
    const got = roleAt(before, played.to);
    const soon = (bestLine ?? "").split(" ").slice(0, 5).some((uci) => { const m = parseUci(uci) as NormalMove | undefined; return m?.to === played.to; });
    if (role === "bishop" && got === "knight" && !soon && cost <= SMALL) return `That gives up ${your} bishop for a knight.`;
    // taking back brings their pawn towards the middle
    if (piece === "pawn" && !soon && cost <= SMALL && Math.abs(fileOf(reply.to) - 3.5) < Math.abs(fileOf(reply.from) - 3.5) && [2, 3, 4, 5].includes(fileOf(reply.to))) {
      return `That pulls ${their} ${FILES[fileOf(reply.from)]}-pawn towards the centre.`;
    }
    return undefined;
  }
  if (takes(after, reply)) {
    if (cost > PAWNS) return undefined;
    // they trade a piece off, and only a pawn can take back, onto a file that already has one
    const back = parseUci((replyLine ?? "").split(" ")[1] ?? "") as NormalMove | undefined;
    if (!back || back.to !== reply.to || !answered.isLegal(back) || roleAt(answered, back.from) !== "pawn" || piece === "pawn") return undefined;
    const twice = (position: Chess, file: number) => [...position.board.pieces(mover, "pawn")].filter((p) => fileOf(p) === file).length > 1;
    const file = fileOf(reply.to);
    if (twice(before, file) || !twice(afterMove(answered, back), file)) return undefined;
    // (not when it was coming anyway: the better move's line has the same trade)
    const coming = (bestLine ?? "").split(" ").slice(0, 7).some((uci) => { const m = parseUci(uci) as NormalMove | undefined; return m?.to === reply.to; });
    return coming ? undefined : `That lets ${their} ${piece} double ${your} pawns.`;
  }

  if (piece === "pawn") {
    const hit = hitByPawn(answered, reply.to, them);
    const race = roleAt(before, best.from) === "pawn" && best.to === reply.to && !takes(before, best);
    const first = race ? ` ${cap(your)} own pawn could have gone there first.` : "";
    if (hit.length && (race || !there || !hitByPawn(there, reply.to, them).length)) {
      return `That lets ${their} pawn come to ${to} and hit ${your} ${roleAt(answered, hit[0])}.${first}`;
    }
    if (race) return `That lets ${their} pawn have ${to}.${first}`;
    return undefined;
  }
  // a knight on a square no pawn can chase it from, held up by a pawn of its own
  if (piece === "knight" && rel(them, reply.to) >= 3 && rel(them, reply.to) <= 5 && !chaseable(answered, mover, reply.to) && guardedByPawn(answered, them, reply.to)
    && fileOf(reply.to) >= 2 && fileOf(reply.to) <= 5 && (!there || chaseable(there, mover, reply.to))) {
    return `That lets ${their} knight settle on ${to}, where no pawn can chase it.`;
  }
  // a rook in among the pawns
  if (piece === "rook" && rel(them, reply.to) === 6 && !there
    && [...answered.board.pieces(mover, "pawn")].filter((p) => rel(mover, p) === 1).length >= 2) {
    return `That lets ${their} rook get to ${to}, right among ${your} pawns.`;
  }
  // the open file their rook takes, and yours could have had
  if (piece === "rook" && cost <= SMALL && openFile(answered, fileOf(reply.to)) && fileOf(reply.from) !== fileOf(reply.to)
    && roleAt(before, best.from) === "rook" && fileOf(best.to) === fileOf(reply.to) && fileOf(best.from) !== fileOf(best.to)) {
    return `That gives ${mine ? "them" : "you"} the open ${FILES[fileOf(reply.to)]}-file.`;
  }
  return undefined;
}

/** What the better move would have done that yours doesn't: "Pawn to g4 would have hit their bishop."
 *  (Said to whoever played it, and short: the bubble shows about 45 letters at a time.) */
export function wouldHave(before: Chess, played: NormalMove, best: NormalMove, bestLine: string | undefined, cost: number): string | undefined {
  const mover = before.turn;
  const them = opposite(mover);
  if (best.from === played.from && best.to === played.to) return undefined;
  const better = afterMove(before, best);
  const after = afterMove(before, played);
  const role = roleAt(before, best.from)!;
  const sameAs = roleAt(before, played.from);
  const phrase = cap(movePhrase(before, best, "").trim());
  const how = `${phrase} would have`;
  const to = best.to;
  const answer = parseUci((bestLine ?? "").split(" ")[1] ?? "") as NormalMove | undefined;
  const answerable = answer && better.isLegal(answer) ? answer : undefined;

  if (isCastling(before, best)) return isCastling(before, played) ? undefined : "Castling would have got your king safe.";
  // a check that makes their king move, so they can't castle any more
  if (better.isCheck() && answerable && roleAt(better, answerable.from) === "king" && !isCastling(better, answerable)
    && before.castles.castlingRights.intersect(before.board[them]).nonEmpty()) return `${how} stopped them castling.`;
  if (takes(before, best)) {
    // both take back: what the better choice gains
    const choice = recaptureReason(before, played, best);
    if (choice?.frees && choice.frees.role !== role) return `The ${role} could have taken, freeing your ${choice.frees.role}.`;
    if (choice?.develops) return `Taking with the ${role} would have brought out a new piece.`;
    // a knight for a bishop
    if (role === "knight" && cost <= SMALL && roleAt(before, to) === "bishop" && answerable?.to === to && !takes(before, played)) return `Your knight could have had their bishop on ${makeSquare(to)}.`;
    // ahead, and a plain trade was there
    const lead = [...before.board.occupied].reduce((n, s) => n + (roleAt(before, s) === "king" ? 0 : VALUE[roleAt(before, s)!] * (before.board.get(s)!.color === mover ? 1 : -1)), 0);
    const got = roleAt(before, to);
    if (lead >= 3 && got && got === role && got !== "pawn" && !takes(before, played)
      && better.kingAttackers(to, them, better.board.occupied).nonEmpty()) return `You're ahead: ${movePhrase(before, best, "").trim()} was a simple trade.`;
    return undefined;
  }
  if (role === "pawn") {
    const hit = hitByPawn(better, to, mover);
    if (hit.length && !(sameAs === "pawn" && hitByPawn(after, played.to, mover).length)) return `${how} hit their ${roleAt(better, hit[0])}.`;
    if (passed(better, mover, to) && rel(mover, to) >= 4 && !(sameAs === "pawn" && passed(after, mover, played.to))) {
      const pawn = `Your ${FILES[fileOf(to)]}-pawn could have`;
      return passed(before, mover, best.from) && !takes(before, best) ? `${pawn} run on to ${makeSquare(to)}.` : `${pawn} become a passed pawn on ${makeSquare(to)}.`;
    }
    // it takes on one of their pawns that wasn't being hit
    const pressed = [...pawnAttacks(mover, to).intersect(better.board.pieces(them, "pawn"))].filter((s) => fileOf(s) >= 2 && fileOf(s) <= 5);
    if (cost <= SMALL && pressed.length && !takes(before, played) && !(sameAs === "pawn" && pawnAttacks(mover, played.to).intersect(after.board.pieces(them, "pawn")).nonEmpty())) {
      return `${how} challenged their ${makeSquare(pressed[0])} pawn.`;
    }
    if (cost <= SMALL && CENTRE.has(to) && !(sameAs === "pawn" && CENTRE.has(played.to)) && before.fullmoves <= 20) return `${how} taken space in the centre.`;
  } else if (role !== "king") {
    // (a bigger piece, or one nothing guards)
    // (castling lands on neither of its squares: nothing there to look from)
    const hits = (position: Chess, square: number) => !position.board.get(square) ? [] : [...attacks(position.board.get(square)!, square, position.board.occupied).intersect(position.board[them])].filter((s) => {
      const r = roleAt(position, s)!;
      // (one just like it is an offer to trade, not an attack)
      return r !== "king" && r !== "pawn" && r !== roleAt(position, square) && (VALUE[r] > VALUE[roleAt(position, square)!] || position.kingAttackers(s, them, position.board.occupied).isEmpty());
    }).sort((a, b) => VALUE[roleAt(position, b)!] - VALUE[roleAt(position, a)!]);
    const fresh = hits(better, to).filter((s) => !hits(before, best.from).includes(s));
    if (fresh.length && !takes(before, played) && !hits(after, played.to).length) {
      // (which one, when they have two)
      const target = roleAt(better, fresh[0])!;
      return `${how} hit their ${target}${better.board.pieces(them, target).size() > 1 ? ` on ${makeSquare(fresh[0])}` : ""}.`;
    }
    if (role === "knight" && rel(mover, to) >= 4 && rel(mover, to) <= 5 && fileOf(to) >= 2 && fileOf(to) <= 5 && !chaseable(better, them, to) && guardedByPawn(better, mover, to)) {
      return `${how} had a home there: no pawn can chase it away.`;
    }
    if (role === "rook" && cost <= SMALL && openFile(better, fileOf(to)) && !openFile(before, fileOf(best.from)) && fileOf(to) !== fileOf(best.from) && !(sameAs === "rook" && openFile(after, fileOf(played.to)))) {
      return `${how} taken the open ${FILES[fileOf(to)]}-file.`;
    }
    const minor = (r: Role | undefined, from: number) => (r === "knight" || r === "bishop") && rel(mover, from) === 0;
    if (cost <= SMALL && before.fullmoves <= 12 && minor(role, best.from) && !minor(sameAs, played.from) && !takes(before, played) && !isCastling(before, played)) return `${how} brought out a new piece.`;
  } else {
    const queens = before.board.queen.size();
    const middle = (s: number) => Math.max(Math.abs(fileOf(s) - 3.5), Math.abs((s >> 3) - 3.5));
    if (!queens && !before.isCheck() && before.fullmoves > 25 && middle(to) < middle(best.from) && sameAs !== "king") return `${how} brought your king into the game.`;
  }
  return undefined;
}
