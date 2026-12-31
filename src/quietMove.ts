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
import type { Score } from "./coach";
import { type PointArrow, mainPoint } from "./pointArrows";
import { wrongOrder } from "./missedChance";
import { type Evaluation, winningChance } from "./review";
import { recaptureReason } from "./reasons";
import { exchangeGain } from "./tactics";
import { quietAim, sidesteps, takeGains } from "./trades";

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
export function aim(position: Chess, move: NormalMove, line: string | undefined, you: Color): string | undefined {
  return aimAt(position, move, line, you) ?? quietAim(position, move, line, you);
}

/** Moves known to be worse than the one a reason is about: these, or (when only one move does) every other one. */
interface Worse { moves: NormalMove[]; all: boolean }

/** What a move does that no worse move does as well. A bishop that lets them castle from c4 lets them castle from e2 too:
 *  when e2 is much worse, castling is true, but it isn't why. `wanted`: where the other side's piece was headed. */
export function onlyAim(position: Chess, move: NormalMove, line: string | undefined, you: Color, worse: Worse, wanted?: NormalMove): string | undefined {
  const jobs = (m: NormalMove, its: string | undefined) => [wanted && coversWanted(position, m, wanted, you), aimAt(position, m, its, you), quietAim(position, m, its, you)].filter((job): job is string => !!job);
  const mine = jobs(move, line);
  if (!mine.length) return undefined;
  const others = worse.all ? [...position.allDests()].flatMap(([from, dests]) => [...dests].map((to) => ({ from, to }))) : worse.moves.filter((m) => position.isLegal(m));
  // (one that loses something more is worse for that, whatever else it does)
  const cost = drops(position, move);
  const theirs = new Set(others.filter((m) => !same(m, move) && drops(position, m) <= cost).flatMap((m) => jobs(m, `${makeSquare(m.from)}${makeSquare(m.to)}`)));
  return mine.find((job) => !theirs.has(job));
}

/** The most the other side can win by taking something straight after a move, beyond what the move took. */
function drops(position: Chess, move: NormalMove): number {
  const after = afterMove(position, move);
  const most = Math.max(0, ...[...after.allDests()].flatMap(([from, dests]) => [...dests.intersect(after.board[position.turn])].map((to) => exchangeGain(after, { from, to }))));
  return most - (isCastling(position, move) ? 0 : Math.max(0, exchangeGain(position, move)));
}

/** Can the piece just be taken where it lands? */
function losesItself(position: Chess, move: NormalMove): boolean {
  if (isCastling(position, move)) return false;
  const after = afterMove(position, move);
  const won = Math.max(0, exchangeGain(position, move));
  return [...after.board[after.turn]].some((from) => after.isLegal({ from, to: move.to }) && exchangeGain(after, { from, to: move.to }) > won);
}

/** It guards the square the other side's piece wanted, and couldn't be lost on before. */
function coversWanted(position: Chess, move: NormalMove, wanted: NormalMove, you: Color): string | undefined {
  const them = opposite(position.turn);
  const piece = position.board.get(wanted.from);
  if (isCastling(position, move) || piece?.color !== them || piece.role === "king" || position.board.get(wanted.to) || move.to === wanted.to) return undefined;
  const now = turned(position, them);
  const then = afterMove(position, move);
  if (now.isCheck() || !now.isLegal(wanted) || then.isCheck() || !then.isLegal(wanted) || losesItself(now, wanted)) return undefined;
  if (!(exchangeGain(afterMove(then, wanted), { from: move.to, to: wanted.to }) > 0) || !attacks(then.board.get(move.to)!, move.to, afterMove(then, wanted).board.occupied).has(wanted.to)) return undefined;
  return `covers ${makeSquare(wanted.to)}, the square ${them === you ? "your" : "their"} ${piece.role} wanted`;
}

function aimAt(position: Chess, move: NormalMove, line: string | undefined, you: Color, deep = true): string | undefined {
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
  // (taken where it lands: it's not about the square)
  if (role !== "pawn" && own && moves[1]?.to === to) return undefined;
  // the same piece of theirs in its sights: an offer to swap
  const twin = role === "pawn" || role === "king" ? undefined : [...seen.diff(was)].find((s) => after.board.get(s)?.color === them && roleAt(after, s) === role);
  if (twin !== undefined) return `offers to swap ${role}s`;
  const point = mainPoint(position, move, you, line?.split(" ").slice(1).join(" "));
  const shown = point?.arrows.find((a) => a.from === to && a.kind !== "idea" && after.board.get(a.to)?.color === them);
  if (/forks|pins/.test(point?.words ?? "") && point) {
    return point.words.replace(/^(Your|Their) \w+ /, "").replace(/\.$/, "").replace(/^forks (\w+) (\w\d pawn) and (\w\d pawn)$/, "hits $1 $2 and $3 at once");
  }
  if (shown && roleAt(after, shown.to) !== "king" && !/guard|blocks|joins/.test(point!.words)) {
    const what = roleAt(after, shown.to)!;
    // (a pawn it only looks at is no reason: it has to be there for the taking, or taken in the line)
    if (what !== "pawn" || exchangeGain(turned(after, side), { from: to, to: shown.to }) > 0 || (own && moves.some((m, i) => i > 0 && i % 2 === 0 && m.to === shown.to))) return `goes after ${theirs} ${what === "pawn" ? `${makeSquare(shown.to)} pawn` : what}`;
  }
  // what else it's for: guarding, blocking, keeping a piece out, making way
  const also = point && /^(?:That|(?:Your|Their) \w+)(?: now)? ((?:guards|adds another guard to|blocks|joins|saves|stops|keeps|backs up|makes way|makes room|clears|opens the way|gets away) .+)\.$/.exec(point.words)?.[1];
  if (also) return also;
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
    const later = own ? moves.slice(2).findIndex((m, i) => i % 2 === 0 && m.from !== to && ["bishop", "rook", "queen"].includes(roleAt(at[i + 2], m.from) ?? "") && between(m.from, m.to).has(move.from)) : -1;
    if (later >= 0) return `opens the way for ${mine} ${roleAt(at[later + 2], moves[later + 2].from)}`;
    if (rel(side, to) >= 4 && fileOf(to) >= 2 && fileOf(to) <= 5) return "takes space in the centre";
  }
  // on its way somewhere better
  if (deep && own && role !== "pawn" && role !== "king" && moves[2]?.from === to && at[2] && !takes(at[2], moves[2])) {
    const then = aimAt(at[2], moves[2], line?.split(" ").slice(2).join(" "), you, false);
    if (then) return `heads for ${makeSquare(moves[2].to)}, where it ${then.replace(/, where .*/, "")}`;
  }
  // it opens a line for another piece, or shuts one of the other side's in (by two squares more than a step)
  for (const s of after.board[side]) {
    if (s === to || !["bishop", "rook", "queen"].includes(roleAt(after, s)!) || !position.board.get(s)) continue;
    if (reach(after, s) >= reach(position, s) + 4 && own && moves.some((m, i) => i > 0 && i % 2 === 0 && m.from === s)) return `opens a line for ${mine} ${roleAt(after, s)}`;
  }
  for (const s of after.board[them]) {
    if (!["bishop", "rook", "queen"].includes(roleAt(after, s)!)) continue;
    if (reach(position, s) >= 5 && reach(after, s) <= 2) return `shuts ${theirs} ${roleAt(after, s)} in`;
  }
  if (role === "king" && position.board.queen.isEmpty() && centre(to) < centre(move.from)) return `brings ${mine} king into the game`;
  if (["bishop", "rook", "knight", "queen"].includes(role)) {
    const [before, now] = [reach(position, move.from), reach(after, to)];
    if (now >= before + 4 && now >= before * 1.6) return role === "bishop" ? `puts ${mine} bishop on a better diagonal` : `puts ${mine} ${role} on a better square`;
    if ((role === "bishop" || role === "knight") && rel(side, move.from) === 0 && position.fullmoves <= 20 && now >= before + 2) return `develops ${mine} ${role}`;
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

export interface Quiet { cause: Cause; words: string; arrows: PointArrow[] }

/** The same position with the other side to move: what if you'd passed? (Not in check, and not one that can't be.) */
export function passed(before: Chess): Chess | undefined {
  if (before.isCheck() || before.isEnd()) return undefined;
  const other = turned(before, opposite(before.turn));
  return other.isCheck() || other.isEnd() || [...other.board.pieces(before.turn, "king")].some((k) => other.kingAttackers(k, other.turn, other.board.occupied).nonEmpty()) ? undefined : other;
}

/** Could they have played this already, before your move? If not, your own move made it possible (a line opened, a piece put
 *  where it's taken), and a better move doesn't "stop" it. */
export function wasComing(before: Chess, reply: NormalMove): boolean {
  return before.isCheck() || turned(before, opposite(before.turn)).isLegal(reply);
}

/** The slips worth asking about. */
export const asksWhy = (rating: string) => ["Inaccuracy", "Mistake", "Miss"].includes(rating);

const IDLE = ["That gains you nothing, and this was a moment to act.", "That gets you no further, and there was something better to do.", "The position asked for more than that."];

/** "swaps queens and doubles your pawns" as something to do. */
const plain = (words: string) => words.replace(/\bswaps\b/, "swap").replace(/\bdoubles\b/, "double");

/** The coach's words for whoever played it, and an arrow for what they get to do. `instead`: what the better move
 *  would have done, when the coach already has that in words. */
export function quietWords(before: Chess, played: NormalMove, was: Evaluation | undefined, is: Evaluation | undefined, pass: Evaluation | undefined,
  instead?: string): Quiet | undefined {
  const found = asked(before, played, was, is, pass, instead) ?? tradeFacts(before, played, was, is, instead);
  // (no longer than the coach's bubble: the reason matters more than the better move, which is on the board)
  return found && found.words.length > 146 ? { ...found, words: `${found.words.split(". ")[0]}.` } : found;
}

/** The last thing to say, when nothing else holds: what the better move is for. */
export function betterPlan(before: Chess, played: NormalMove, was: Evaluation | undefined, pass?: Evaluation): string | undefined {
  const best = was?.best;
  const why = best && !same(best, played) ? onlyAim(before, best, was!.line, before.turn, worseThanBest(played, was!, before.turn)) ?? sidesteps(before, played, best, was.line, pass?.best) : undefined;
  if (!best || !why) return undefined;
  const lead = takes(before, played) ? "That trade could wait." : "There was a better plan.";
  return `${lead} ${why.startsWith("swaps") ? `It was time to ${plain(why)}.` : `${subject(before, best, before.turn)} ${why}.`}`;
}

/** The moves known to be worse than the best one: yours, the second best when it's clearly behind, and then all the others. */
export function worseThanBest(played: NormalMove, was: Evaluation, you: Color): Worse {
  const gap = was.secondScore ? winningChance(was.score, you) - winningChance(was.secondScore, you) : 0;
  return { moves: [played], all: gap >= 4 };
}

/** A move as the start of a sentence: "Pawn taking on d4", "Rook to e1". */
export const subject = (position: Chess, move: NormalMove, you: Color) =>
  cap(takes(position, move) ? `${roleAt(position, move.from)} taking on ${makeSquare(move.to)}` : named(position, move, you));

/** When the two questions don't settle it, and you took something: what the trade did for them, or which piece to take with. */
function tradeFacts(before: Chess, played: NormalMove, was: Evaluation | undefined, is: Evaluation | undefined, instead?: string): Quiet | undefined {
  const you = before.turn;
  const best = was?.best;
  if (!best || !is || same(best, played) || winningChance(was.score, you) - winningChance(is.score, you) < 4) return undefined;
  const quiet = (words: string): Quiet => ({ cause: "harm", words, arrows: [] });
  const why = instead ? undefined : onlyAim(before, best, was.line, you, worseThanBest(played, was, you));
  const better = instead ?? (why?.startsWith("swaps") ? `It was time to ${plain(why)}.` : why ? `${subject(before, best, you)} ${why}.` : undefined);
  if (!takes(before, played)) return undefined;
  if (best.to === played.to) {
    const choice = recaptureReason(before, played, best);
    const gain = choice?.develops ? `develops your ${choice.role}` : takeGains(before, best, was.line, you) ?? (choice?.frees ? `gives your ${choice.frees.role} more room` : choice?.queenHome ? "keeps your queen out of reach" : undefined);
    return gain ? quiet(`Better to take with the ${roleAt(before, best.from)}: it ${gain}.`) : undefined;
  }
  const after = afterMove(before, played);
  const back = is.best;
  if (!back || back.to !== played.to || !after.isLegal(back)) return undefined;
  const gain = takeGains(after, back, is.line, you);
  return gain ? quiet(`That trade helps them: it ${gain}.${better ? ` ${better}` : ""}`) : undefined;
}

function asked(before: Chess, played: NormalMove, was: Evaluation | undefined, is: Evaluation | undefined, pass: Evaluation | undefined,
  instead?: string): Quiet | undefined {
  const you = before.turn;
  const best = was?.best;
  if (!best || !is || same(best, played)) return undefined;
  const chance = (score: Score) => winningChance(score, you);
  const cause = causeOf({ best: chance(was.score), played: chance(is.score), ...(is.secondScore ? { without: chance(is.secondScore) } : {}), ...(pass ? { passed: chance(pass.score) } : {}) }, is.best, pass?.best);
  if (!cause || cause === "harm") return undefined;
  // (it says it all already)
  const order = instead?.startsWith("Right idea");
  if (order && cause === "wasted") return { cause, words: instead!, arrows: [] };
  const after = afterMove(before, played);
  const why = instead ? undefined : onlyAim(before, best, was.line, you, worseThanBest(played, was, you)) ?? sidesteps(before, played, best, was.line, pass?.best);
  const better = instead ?? (why?.startsWith("swaps") ? `It was time to ${plain(why)}.` : why ? `${subject(before, best, you)} ${why}.` : undefined);
  const reply = is.best;
  if (cause !== "wasted") {
    // (only taking back: the trade is the story, not their answer)
    if (!reply || !after.isLegal(reply) || reply.to === played.to) return undefined;
    const [a, b] = [chance(is.score), is.secondScore ? chance(is.secondScore) : chance(is.score)];
    const theirs = onlyAim(after, reply, is.line, you, { moves: [], all: b - a >= 0.6 * (chance(was.score) - a) }, best);
    if (order && !theirs) return undefined;
    const swap = theirs?.startsWith("swaps") ? plain(theirs) : undefined;
    // (both sides wanted the square)
    const first = theirs?.startsWith("covers") ? wrongOrder(before, played, best, was.line) ?? `${subject(before, best, you)} had to come first.`
      : best.to === reply.to && !takes(before, best) && !takes(after, reply) ? `Your own ${roleAt(before, best.from)} could have gone there first.`
      : swap && why?.includes("being swapped") ? `${subject(before, best, you)} would have avoided it.` : better;
    const what = `${named(after, reply, you)}${theirs ? `, which ${theirs}` : ""}`;
    const arrows: PointArrow[] = isCastling(after, reply) ? [] : [{ from: reply.from, to: reply.to, kind: "threat" }];
    if (cause === "plan" && (theirs || takes(after, reply))) return { cause, arrows, words: `This doesn't stop their plan${swap ? ` to ${swap}` : `: ${what}`}.${first ? ` ${first}` : ""}` };
    if (cause === "allows") return { cause, arrows, words: `${swap ? `This lets them ${swap}` : theirs ? `This lets ${takes(after, reply) ? `their ${what.replace(" takes ", " take ")}` : `them ${isCastling(after, reply) ? what.replace(/^castling/, "castle") : `play ${what}`}`}` : `The trouble is their answer: ${what}`}.${first ? ` ${first}` : ""}` };
  }
  if (takes(before, played)) return undefined;
  return { cause, arrows: [], words: `${IDLE[before.fullmoves % IDLE.length]} ${better ?? `The move was ${named(before, best, you)}.`}` };
}
