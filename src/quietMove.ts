// Why a quiet move loses ground when nothing hangs: Stockfish gives only a
// score, so we ask it two more questions. What if you'd passed? (As good: your
// move changed nothing that mattered. The same answer from them: they had a
// plan, and your move didn't stop it.) And what if their best reply weren't
// there? (Much better for you: that reply is the whole reason.) Then what the
// moves do, as facts on the board. Pure; when no fact holds, it says nothing.

import { attacks, between, pawnAttacks } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import type { Color, NormalMove, Role } from "chessops/types";
import { makeSquare, opposite, parseUci } from "chessops/util";

import { afterMove, isCastling } from "./coach";
import { mainPoint } from "./pointArrows";
import { exchangeGain } from "./tactics";

const VALUE: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 100 };
const FILES = "abcdefgh";
const fileOf = (square: number) => square & 7;
const rel = (side: Color, square: number) => (side === "white" ? square >> 3 : 7 - (square >> 3));
const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const roleAt = (position: Chess, square: number) => position.board.get(square)?.role;
const same = (a: NormalMove | undefined, b: NormalMove | undefined) => !!a && !!b && a.from === b.from && a.to === b.to;
const takes = (position: Chess, move: NormalMove) =>
  position.board.get(move.to)?.color === opposite(position.turn) || (roleAt(position, move.from) === "pawn" && fileOf(move.from) !== fileOf(move.to));

/** Winning chances (0-100, the mover's) behind the two questions. */
export interface Asked {
  best: number; // after the better move
  played: number; // after yours
  without?: number; // after yours, if their best reply weren't there
  passed?: number; // if you'd passed
}
export type Cause = "plan" | "allows" | "wasted" | "harm";

/** What made it a slip. `reply`: their best answer to it; `wanted`: what they'd have played had you passed. */
export function causeOf(asked: Asked, reply: NormalMove | undefined, wanted: NormalMove | undefined): Cause | undefined {
  const loss = asked.best - asked.played;
  if (loss < 4) return undefined;
  const { passed, without } = asked;
  if (passed !== undefined && passed - asked.played >= 0.6 * loss) return without !== undefined && without - asked.played >= 0.6 * loss ? "allows" : "harm";
  if (passed !== undefined && same(reply, wanted) && passed - asked.played <= 0.4 * loss) return "plan";
  if (without !== undefined && without - asked.played >= 0.6 * loss) return "allows";
  if (passed !== undefined && passed - asked.played <= 0.4 * loss) return "wasted";
  return undefined;
}

function playable(from: Chess, line: string | undefined, max: number) {
  const moves: NormalMove[] = [];
  const at = [from];
  for (const uci of (line ?? "").split(" ").slice(0, max)) {
    const move = parseUci(uci) as NormalMove | undefined;
    if (!move || !at[at.length - 1].isLegal(move)) break;
    moves.push(move);
    at.push(afterMove(at[at.length - 1], move));
  }
  return { moves, at };
}

const guardable = (position: Chess, side: Color, square: number) =>
  [...position.board.pieces(side, "pawn")].some((p) => Math.abs(fileOf(p) - fileOf(square)) === 1 && rel(side, p) < rel(side, square));
const openFile = (position: Chess, side: Color, file: number) => {
  const pawns = [...position.board.pawn].filter((p) => fileOf(p) === file);
  return pawns.length === 0 ? "open" : pawns.every((p) => position.board.get(p)!.color !== side) ? "half-open" : undefined;
};
const reach = (position: Chess, square: number) => {
  const piece = position.board.get(square)!;
  return attacks(piece, square, position.board.occupied).diff(position.board[piece.color]).size();
};

/** A move as the coach says it: "knight to e5", "bishop takes your f7 pawn", "castling". */
export function named(position: Chess, move: NormalMove, you: Color): string {
  if (isCastling(position, move)) return "castling";
  const role = roleAt(position, move.from);
  const target = roleAt(position, move.to);
  if (!takes(position, move)) return `${role} to ${makeSquare(move.to)}`;
  const whose = position.turn === you ? "their" : "your";
  return `${role} takes ${target === "pawn" || !target ? `${whose} ${target ? `${makeSquare(move.to)} ` : ""}pawn` : `${whose} ${target}`}`;
}

/** What a move does, as a phrase: "hits your bishop". `line`: the best play from `position`, this move first. */
export function aim(position: Chess, move: NormalMove, line: string | undefined, you: Color, deep = true): string | undefined {
  const side = position.turn;
  const them = opposite(side);
  const [mine, theirs] = side === you ? ["your", "their"] : ["their", "your"];
  if (isCastling(position, move)) return `gets ${mine} king safe`;
  const piece = position.board.get(move.from)!;
  const role = piece.role;
  const after = afterMove(position, move);
  if (after.isEnd()) return undefined;
  const { moves, at } = playable(position, line, 7);
  const own = same(moves[0], move);
  const to = move.to;
  const target = position.board.get(to);
  if (takes(position, move)) {
    const back = own && moves[1]?.to === to;
    if (!target) return undefined;
    if (back && role === "knight" && target.role === "bishop") return `swaps a knight for ${theirs} bishop`;
    if (back && role === target.role && role !== "pawn") {
      const doubled = roleAt(after, moves[1].from) === "pawn" && [...at[2].board.pieces(them, "pawn")].filter((p) => fileOf(p) === fileOf(to)).length > 1;
      return doubled ? `swaps ${role}s and doubles ${theirs} pawns` : `swaps ${role}s`;
    }
    if (role === "pawn" && target.role === "pawn") {
      const file = openFile(after, side, fileOf(move.from));
      const rook = [...after.board.pieces(side, "rook")].some((r) => fileOf(r) === fileOf(move.from) && between(r, move.from).intersect(after.board.occupied).isEmpty());
      if (file && rook) return `opens the ${FILES[fileOf(move.from)]}-file for ${mine} rook`;
    }
    return undefined;
  }
  const seen = attacks(piece, to, after.board.occupied);
  const was = attacks(piece, move.from, position.board.occupied);
  // a pawn that makes a piece move
  if (role === "pawn") {
    const hit = [...pawnAttacks(side, to).intersect(after.board[them])].filter((s) => !["pawn", "king"].includes(roleAt(after, s)!)).sort((a, b) => VALUE[roleAt(after, b)!] - VALUE[roleAt(after, a)!])[0];
    if (hit !== undefined && exchangeGain(turned(after, side), { from: to, to: hit }) > 0) return `chases ${theirs} ${roleAt(after, hit)} away`;
  }
  // the same piece of theirs in its sights, and guarded: an offer to swap
  const twin = role === "pawn" || role === "king" ? undefined : [...seen.diff(was)].find((s) => after.board.get(s)?.color === them && roleAt(after, s) === role);
  if (twin !== undefined && exchangeGain(turned(after, side), { from: to, to: twin }) <= 0) return `offers to swap ${role}s`;
  const point = mainPoint(position, move, side, line?.split(" ").slice(1).join(" "));
  const shown = point?.arrows.find((a) => a.from === to && a.kind === "point" && after.board.get(a.to)?.color === them);
  if (/forks|pins/.test(point?.words ?? "") && point) {
    // (said of the mover's own pieces: turned round for the listener)
    const words = point.words.replace(/^Your \w+ /, "").replace(/\.$/, "");
    const said = words.replace(/^forks (\w+) (\w\d pawn) and (\w\d pawn)$/, "hits $1 $2 and $3 at once");
    return side === you ? said : said.replace(/\btheir\b/g, "your");
  }
  if (shown && roleAt(after, shown.to) !== "king") {
    const what = roleAt(after, shown.to)!;
    return `goes after ${theirs} ${what === "pawn" ? `${makeSquare(shown.to)} pawn` : what}`;
  }
  // a queen swap offered, and taken in the line
  if (role === "queen" && own && [...seen].some((s) => after.board.get(s)?.color === them && roleAt(after, s) === "queen") && at[3] && at[3].board.queen.isEmpty()) return "swaps the queens off";
  if ((role === "knight" || role === "bishop") && rel(side, to) >= 3 && rel(side, to) <= 5 && !guardable(position, them, to)
    && pawnAttacks(them, to).intersect(after.board.pieces(side, "pawn")).nonEmpty() && fileOf(to) >= 1 && fileOf(to) <= 6) return `sits where no pawn of ${side === you ? "theirs" : "yours"} can ever chase it`;
  if (role === "rook" || role === "queen") {
    const file = role === "rook" && fileOf(to) !== fileOf(move.from) ? openFile(after, side, fileOf(to)) : undefined;
    if (file === "open") return `takes the open ${FILES[fileOf(to)]}-file`;
    if (role === "rook" && rel(side, to) === 6 && rel(side, move.from) !== 6) return `gets in behind ${theirs} pawns`;
    if (file === "half-open") {
      const pawn = [...after.board.pieces(them, "pawn")].filter((p) => fileOf(p) === fileOf(to)).sort((a, b) => rel(side, a) - rel(side, b))[0];
      if (seen.has(pawn)) return `leans on ${theirs} ${makeSquare(pawn)} pawn`;
    }
  }
  if (role === "pawn") {
    const passed = (p: number) => ![...after.board.pieces(them, "pawn")].some((q) => Math.abs(fileOf(q) - fileOf(p)) <= 1 && rel(side, q) > rel(side, p));
    if (passed(to) && rel(side, to) >= 4) return `runs ${mine} passed pawn`;
    // a break: the pawns meet, and the line really takes
    const met = [...pawnAttacks(side, to).intersect(after.board.pieces(them, "pawn"))];
    const met2 = met.find((s) => moves.slice(1).some((m, i) => (m.to === s && m.from === to) || (m.to === to && m.from === s && i % 2 === 0)));
    if (own && met2 !== undefined) return `breaks against ${theirs} ${makeSquare(met2)} pawn`;
    const next = moves[2];
    if (own && next?.from === to && !takes(at[2], next)) {
      const chased = [...pawnAttacks(side, next.to).intersect(at[3].board[them])].find((s) => !["pawn", "king"].includes(roleAt(at[3], s)!) && after.board.get(s)?.role === roleAt(at[3], s));
      if (chased !== undefined) return `gets ready to chase ${theirs} ${roleAt(at[3], chased)} with ${makeSquare(next.to)} next`;
    }
    // (made room for a piece: the line uses it)
    const uses = own ? moves.slice(2).find((m, i) => i % 2 === 0 && m.from !== to && roleAt(at[i + 2], m.from) !== "pawn" && between(m.from, m.to).has(move.from)) : undefined;
    if (uses) return `opens the way for ${mine} ${roleAt(at[2], uses.from) ?? roleAt(position, uses.from)}`;
    if (rel(side, to) >= 4 && fileOf(to) >= 2 && fileOf(to) <= 5) return "takes space in the centre";
  }
  // on its way somewhere better
  if (deep && own && role !== "pawn" && role !== "king" && moves[2]?.from === to && at[2] && !takes(at[2], moves[2])) {
    const then = aim(at[2], moves[2], line?.split(" ").slice(2).join(" "), you, false);
    if (then) return `heads for ${makeSquare(moves[2].to)}, where it ${then}`;
  }
  if (role === "king" && position.board.queen.isEmpty() && centre(to) < centre(move.from)) return `brings ${mine} king into the game`;
  if (["bishop", "rook", "knight", "queen"].includes(role)) {
    const [before, now] = [reach(position, move.from), reach(after, to)];
    if (now >= before + 4 && now >= before * 1.6) return `gives ${mine} ${role} more to do`;
    if ((role === "bishop" || role === "knight") && rel(side, move.from) === 0 && position.fullmoves <= 20 && now >= before + 2) return `brings ${mine} ${role} into play`;
  }
  return undefined;
}

const centre = (square: number) => Math.max(Math.abs(fileOf(square) - 3.5), Math.abs((square >> 3) - 3.5));
function turned(position: Chess, side: Color): Chess {
  if (position.turn === side) return position;
  const copy = position.clone();
  copy.turn = side;
  copy.epSquare = undefined;
  return copy;
}

export interface Quiet { cause: Cause; words: string; reply?: NormalMove }

/** The coach's two sentences, said to whoever played it. Lines start with the move they're about. */
export function quietWords(before: Chess, played: NormalMove, best: NormalMove, asked: Asked,
  lines: { best?: string; after?: string; passed?: string }): Quiet | undefined {
  const you = before.turn;
  const after = afterMove(before, played);
  const reply = parseUci((lines.after ?? "").split(" ")[0]) as NormalMove | undefined;
  const wanted = parseUci((lines.passed ?? "").split(" ")[0]) as NormalMove | undefined;
  const cause = causeOf(asked, reply, wanted);
  if (!cause) return undefined;
  const why = aim(before, best, lines.best, you);
  const name = cap(named(before, best, you));
  const instead = why ? `${name} ${why}` : undefined;
  if ((cause === "plan" || cause === "allows") && reply && after.isLegal(reply)) {
    // (only taking back: the trade is the story, not their answer)
    if (reply.to === played.to) return undefined;
    const theirs = aim(after, reply, lines.after, you);
    const gain = !theirs && takes(after, reply) && exchangeGain(after, reply) >= 1;
    if (theirs || gain) {
      const what = `${named(after, reply, you)}${theirs ? `, which ${theirs}` : ""}`;
      return { cause, reply, words: `${cause === "plan" ? `They wanted ${what}. Your move doesn't stop it.` : `This lets them play ${what}.`}${instead ? ` ${instead}.` : ""}` };
    }
    if (cause === "allows") return undefined;
  }
  if (!instead) return undefined;
  return { cause, words: cause === "harm" ? `You stood better before this move. ${instead}.` : `That changes little, and this was a moment to act. ${instead}.` };
}
