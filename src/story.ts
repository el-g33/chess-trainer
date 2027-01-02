// A slip told on the board: the headline over your move, then Stockfish's moves one tap at a time, each with a line
// that says what the move does (attacks, takes, opens) and arrows for it. The story stops when the point has been made:
// the piece is gone, or the tempo is gained. Moves with nothing to say play by themselves on the way to the next. Pure.
import { attacks } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import { makeBoardFen } from "chessops/fen";
import type { Color, NormalMove, Role } from "chessops/types";
import { makeSquare, opposite, parseSquare } from "chessops/util";

import { ideaWords } from "./better";
import { afterMove, isCastling } from "./coach";
import { type Answer, danger, does, walk } from "./coachRead";
import type { Mark } from "./drawings";
import { missedMove } from "./missedMove";
import type { PlayableStep } from "./playable";
import { mainPoint } from "./pointArrows";
import { similar } from "./similar";
import { exchangeGain } from "./tactics";

const POINTS: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 };
const FURTHEST = 9; // moves of the line, the first included: what falls later than that is another story
const BACK = 4; // (won back within this many moves of either side: then it was never won)
const MOST = 5; // taps after the first: more, and nobody follows it on a phone

interface Line { at: Chess[]; moves: NormalMove[] }
interface Beat { ply: number; text: string; marks: Mark[]; takesBack?: boolean; plain?: boolean } // (takesBack: only an answer; plain: true, but nothing anyone has to answer)

const lead = (at: Chess, side: Color) => (Object.keys(POINTS) as Role[]).reduce((sum, role) => sum + POINTS[role] * (at.board.pieces(side, role).size() - at.board.pieces(opposite(side), role).size()), 0);
const taken = (line: Line, i: number): Role | undefined => {
  const [at, m] = [line.at[i], line.moves[i]];
  if (!m || isCastling(at, m)) return undefined;
  return at.board.get(m.to)?.role ?? (at.board.get(m.from)?.role === "pawn" && (m.from & 7) !== (m.to & 7) ? "pawn" : undefined);
};

interface Settled { net: number; ply: number; end: number } // (end: the count, once every swap is over)
/** Where the material settles: how much `side` is up or down by then, and after how many moves that is so. */
function settled(line: Line, side: Color, far = FURTHEST): Settled {
  const most = Math.min(line.moves.length, far);
  const start = lead(line.at[0], side);
  const quiet = (i: number) => taken(line, i) === undefined && !line.at[i].isCheck();
  let end = most;
  // (it stops on a capture: settled when nothing can take back there)
  const stands = () => {
    const [at, to] = [line.at[line.moves.length], line.moves[line.moves.length - 1].to];
    return ![...at.board[at.turn]].some((from) => at.isLegal({ from, to }) && exchangeGain(at, { from, to }) > 0);
  };
  while (end > 1 && !(end < line.moves.length ? quiet(end) : taken(line, end - 1) === undefined || stands())) end--;
  const net = lead(line.at[end], side) - start;
  // (the first moment it's so, give or take a pawn or two when a piece goes, with nothing left to take back on that square)
  const near = (i: number) => {
    const now = lead(line.at[i], side) - start;
    return now === net || (Math.abs(now) >= 3 && Math.abs(now - net) <= Math.min(2, Math.abs(net) - 1) && now > 0 === net > 0);
  };
  const holds = (i: number) => near(i) && !(i < end && taken(line, i) !== undefined && line.moves[i].to === line.moves[i - 1].to);
  let ply = end;
  for (let i = end; i >= 1; i--) {
    if (holds(i)) ply = i;
    else if (i < line.moves.length && quiet(i)) break;
  }
  return { net, ply, end };
}

/** What a headline may say it came to: not what's won back a few moves later (then it's
 *  what the whole line comes to). */
function lasting(line: Line, side: Color, it: Settled): Settled {
  if (line.at.some((at) => at.isCheckmate())) return it;
  const all = settled(line, side, Math.min(line.moves.length, Math.max(FURTHEST, it.ply + BACK)));
  const less = it.net > 0 ? all.net < it.net : all.net > it.net;
  const net = !less ? it.net : it.net > 0 ? Math.max(0, all.net) : Math.min(0, all.net);
  return { net, ply: less ? all.ply : it.ply, end: less ? all.end : it.end };
}

/** "You're a rook down.", "That's a knight for a pawn." What it came to, once the even swaps are crossed off. */
function outcome(line: Line, side: Color, ply: number, pawns = true): string {
  if (line.moves.slice(0, ply).some((m) => m.promotion)) return "";
  const [lost, won]: Role[][] = [[], []];
  for (let i = 0; i < ply; i++) {
    const role = taken(line, i);
    if (role && (pawns || role !== "pawn")) (line.at[i].turn === side ? won : lost).push(role);
  }
  const first = { lost: [...lost], won: [...won] };
  // (a bishop for a bishop first, then a bishop for a knight)
  for (const even of [(a: Role, b: Role) => a === b, (a: Role, b: Role) => POINTS[a] === POINTS[b]])
    for (const role of [...won]) {
      const same = lost.findIndex((r) => even(r, role));
      if (same < 0) continue;
      lost.splice(same, 1);
      won.splice(won.indexOf(role), 1);
    }
  // (one of two small pieces is left: the one that went first is the one it's about)
  for (const [left, gone] of [[lost, first.lost], [won, first.won]]) if (left.length === 1 && POINTS[left[0]] === 3) left[0] = gone.find((role) => POINTS[role] === 3)!;
  const list = (roles: Role[], whose: string) => !roles.length ? undefined : (roles.length === 1 ? (roles[0] === "queen" ? `${whose} queen` : `a ${roles[0]}`) : roles.every((r) => r === "pawn") ? `${["", "", "two", "three"][roles.length] ?? "several"} pawns` : undefined);
  const [a, b] = [list(lost, "your"), list(won, "their")];
  if (lost.length && !won.length) return a ? `You lose ${a}.` : "You lose more than you win.";
  if (won.length && !lost.length) return b ? `You win ${b}.` : "You win more than you lose.";
  if (!a || !b) return "";
  return lead(line.at[ply], side) < lead(line.at[0], side) ? `You lose ${a} for ${b}.` : `You win ${b} for ${a}.`;
}

const FILLER = /pieces behind it\.$|more room to work\.$|on a better square\.$/;
/** What another piece goes on doing: said after what the move itself does. */
const OTHERS = /^.* keeps your (\w+) guarding (.+)\.$/;
const VAGUE = /pieces behind it\.$|more room to work\.$|on a better square\.$|stays safe on [a-h][1-8]\.$|^(?:You could win|Win) .*[^.]$|^Your \w+ has to move\.$| but I can't point /;
/** Could they play it all the same: legal, and nothing more of theirs to be won after it than before? */
function costsNothing(at: Chess, role: Role, to: number): boolean {
  const most = (p: Chess) => Math.max(0, ...[...p.allDests()].flatMap(([from, dests]) => [...dests.intersect(p.board[opposite(p.turn)])].map((s) => exchangeGain(p, { from, to: s }))));
  const idle = at.clone();
  idle.turn = opposite(at.turn);
  idle.epSquare = undefined;
  const base = at.isCheck() ? 0 : most(idle);
  return [...at.board.pieces(at.turn, role)].some((from) => at.isLegal({ from, to }) && !(role === "pawn" && (to >> 3 === 0 || to >> 3 === 7)) && most(afterMove(at, { from, to })) <= base);
}
/** A piece of yours they're looking at, that the better move guards and nothing did as well from where it stood. */
function guardsNow(before: Chess, top: Line): Beat | undefined {
  const [you, m, at] = [before.turn, top.moves[0], top.at[1]];
  if (isCastling(before, m) || m.promotion) return undefined;
  const mover = at.board.get(m.to)!;
  const was = attacks(before.board.get(m.from)!, m.from, before.board.occupied);
  const s = [...attacks(mover, m.to, at.board.occupied).intersect(at.board[you])].filter((x) => at.board.get(x)!.role !== "king" && !was.has(x)
    && [...at.board[opposite(you)]].some((e) => attacks(at.board.get(e)!, e, at.board.occupied).has(x))).sort((a, b) => POINTS[at.board.get(b)!.role] - POINTS[at.board.get(a)!.role])[0];
  if (s === undefined) return undefined;
  const role = at.board.get(s)!.role;
  return { ply: 0, text: `${mover.role[0].toUpperCase()}${mover.role.slice(1)} to ${makeSquare(m.to)} guards your ${role === "pawn" ? `${makeSquare(s)} pawn` : `${role} on ${makeSquare(s)}`}.`, marks: [{ kind: "arrow", from: m.to, to: s, tone: "good" }, { kind: "ring", at: s, tone: "good" }] };
}
function pointOf(before: Chess, m: NormalMove, you: Color, line: string): Beat | undefined {
  const point = mainPoint(before, m, you, line);
  return point && { ply: 0, text: point.words, marks: point.arrows.map((a): Mark => ({ kind: "arrow", from: a.from, to: a.to, tone: a.kind === "threat" ? "bad" : "good" })) };
}
/** "Knight to d4", "Castling": the move by name. */
const moveName = (before: Chess, m: NormalMove) => {
  const role = before.board.get(m.from)!.role;
  return isCastling(before, m) ? "Castling" : `${role[0].toUpperCase()}${role.slice(1)} ${before.board.get(m.to) ? "takes on" : "to"} ${makeSquare(m.to)}`;
};
/** What the coach's other checks say of it; or, honestly, nothing. */
function idea(before: Chess, m: NormalMove, you: Color): Beat {
  const name = moveName(before, m);
  const words = ideaWords(before, m, you).replace(/\.$/, "");
  const says = /^(?:Moves|Puts|Gives|Makes room)\b|out of check$/.test(words) ? "is better, but I can't point to one clear reason" : words.replace(/^./, (c) => c.toLowerCase());
  return { ply: 0, text: `${name} ${says}.`, marks: [] };
}

/** The piece your move loses, moved out of danger or guarded by the better one: that's what it's for. */
function saves(before: Chess, yours: Line, top: Line, by: number): Beat | undefined {
  const [you, m] = [before.turn, top.moves[0]];
  if (!by || taken(top, 0) || isCastling(before, m) || top.at[1].isCheck()) return undefined;
  const i = yours.moves.slice(0, by).findIndex((_, j) => yours.at[j].turn !== you && taken(yours, j) !== undefined);
  const at = i < 0 ? undefined : yours.moves[i].to;
  const role = at === undefined ? undefined : before.board.get(at)?.role;
  if (at !== undefined && at === m.from && role && role !== "pawn" && role === taken(yours, i) && before.board.get(at)!.color === you) {
    const from = yours.moves[i].from;
    const taker = before.board.get(from);
    // (attacked where it stood, by the piece that takes it, and safe where it goes)
    if (!taker || taker.color === you || !attacks(taker, from, before.board.occupied).has(at) || danger(top.at[1], you).has(m.to)) return undefined;
    return { ply: 0, text: `${role[0].toUpperCase()}${role.slice(1)} to ${makeSquare(m.to)} gets your ${role} away from their ${taker.role}.`, marks: [{ kind: "square", at: m.to, tone: "good" }] };
  }
  if (at === undefined || !role || at === m.from || at === m.to || before.board.get(at)!.color !== you || role !== taken(yours, i)) return undefined;
  const guards = (p: Chess, s: number) => attacks(p.board.get(s)!, s, p.board.occupied).has(at);
  if (!guards(top.at[1], m.to) || guards(before, m.from) || !danger(yours.at[1], you).has(at) || danger(top.at[1], you).has(at)) return undefined;
  const mover = before.board.get(m.from)!.role;
  return { ply: 0, text: `${mover[0].toUpperCase()}${mover.slice(1)} to ${makeSquare(m.to)} guards your ${role === "pawn" ? `${makeSquare(at)} pawn` : `${role} on ${makeSquare(at)}`}.`, marks: [{ kind: "arrow", from: m.to, to: at, tone: "good" }, { kind: "ring", at, tone: "good" }] };
}

/** What one move of a line does, in a few words with its arrows (undefined: nothing worth a tap). */
function beat(line: Line, i: number, you: Color): Beat | undefined {
  const [at, m, next] = [line.at[i], line.moves[i], line.at[i + 1]];
  const mine = at.turn === you;
  const [whose, their] = mine ? ["Your", "their"] : ["Their", "your"];
  const named = mine && i === 0 ? at.board.get(line.moves[i].from)!.role.replace(/^./, (c) => c.toUpperCase()) : undefined; // ("Knight to f3": the better move itself)
  const [tone, me] = [mine ? "good" : "bad", mine ? "You" : "They"] as const;
  const role = at.board.get(m.from)!.role;
  const king = next.board.kingOf(next.turn)!;
  const check: Mark[] = next.isCheck() ? [{ kind: "ring", at: king, tone }] : [];
  if (next.isCheckmate()) return { ply: i, text: `${whose} ${role} ${taken(line, i) ? "takes on" : "to"} ${makeSquare(m.to)} is checkmate.`, marks: [{ kind: "arrow", from: m.to, to: king, tone }, ...check] };
  if (isCastling(at, m)) return { ply: i, text: `${me} castle.`, marks: [], plain: true };
  if (m.promotion) return { ply: i, text: `${whose} pawn becomes a ${m.promotion}.`, marks: [{ kind: "square", at: m.to, tone }] };
  const it = does(at, m, you);
  const targets = it.hits.flatMap((h): Mark[] => [{ kind: "arrow", from: h.by, to: h.s, tone }, { kind: "ring", at: h.s, tone }]);
  const role2 = taken(line, i);
  if (role2) {
    const back = i > 0 && line.moves[i - 1].to === m.to && taken(line, i - 1) !== undefined;
    const text = back && i > 1 ? `${me} take back.` : `${named ? `The ${role}` : `${whose} ${role}`} takes ${their} ${role2} on ${makeSquare(m.to)}${it.check ? ", with check" : ""}.`;
    return { ply: i, text, marks: [{ kind: "square", at: m.to, tone }, ...check], ...(back && i > 1 ? { takesBack: true } : {}) };
  }
  if (it.first) return { ply: i, text: `${named ?? `${whose} ${role}`} to ${makeSquare(m.to)} ${it.first}.`, marks: [...targets, ...check] };
  if (role !== "pawn" && danger(at, at.turn).has(m.from)) return { ply: i, text: `${whose} ${role} has to move.`, marks: [], takesBack: true };
  // (a pawn that queens next)
  const last = at.turn === "white" ? 6 : 1;
  if (role === "pawn" && m.to >> 3 === last) return { ply: i, text: `${whose} pawn is one step from queening.`, marks: [{ kind: "square", at: m.to, tone }] };
  if (role === "pawn" && [27, 28, 35, 36].includes(m.to)) return { ply: i, text: `${named ?? `${whose} pawn`} to ${makeSquare(m.to)} takes space in the centre.`, marks: [{ kind: "square", at: m.to, tone }], plain: true };
  return undefined;
}

/** The moves of a line worth a tap each, up to where the point is made. */
function beats(line: Line, from: number, to: number, you: Color): Beat[] {
  const all: Beat[] = [];
  for (let i = from; i < to; i++) {
    const it = beat(line, i, you);
    if (it) all.push(it);
  }
  // (too many: the ones that only answer go by themselves, then the ones in the middle)
  const last = all[all.length - 1];
  let kept = all.length > MOST ? all.filter((b) => !b.takesBack || b === last) : all;
  if (kept.length > MOST) kept = [...kept.slice(0, MOST - 1), last];
  return kept;
}

export interface Told {
  text: string;
  ply: number; // the board after this move of the line (0: the move itself)
  via: number[]; // moves that play by themselves first
  marks: Mark[];
}
export interface Story { why: Told[]; best: Told[]; lines: { why: string; best: string } } // (lines: the ones it was told on)

/** Sentences that say how it came about, when the moves alone don't (a guard that left, a line that opened). */
const SHOWN = new Set(["next", "checkFirst", "later", "walked", "badTake", "loose", "fork", "threats", "push", "realLoss", "mate", "queens", "check", "none", "level", "skewer", "discovery"]);

/** The line that comes to what most of them come to (as many either way: the one that claims less). The first, when it does. */
function typical(lines: Line[], side: Color, less: "gain" | "loss"): Line {
  const nets = lines.map((line) => lasting(line, side, settled(line, side)).net);
  const order = [...nets].sort((a, b) => a - b);
  return lines[nets.indexOf(order[less === "gain" ? (order.length - 1) >> 1 : order.length >> 1])];
}

/** What a line comes to by its very end, with what can still be taken back there. */
export function whole(line: Line, side: Color): number {
  const at = line.at[line.moves.length];
  if (at.isCheckmate()) return at.turn === side ? -100 : 100;
  const net = lead(at, side) - lead(line.at[0], side);
  const last = line.moves.length - 1;
  if (last < 0 || taken(line, last) === undefined) return net;
  const to = line.moves[last].to;
  const back = Math.max(0, ...[...at.board[at.turn]].filter((from) => at.isLegal({ from, to })).map((from) => exchangeGain(at, { from, to })));
  return net + (at.turn === side ? back : -back);
}
const most = (list: number[], so: (n: number) => boolean) => list.filter(so).length * 3 >= list.length * 2;
const COUNT: Record<string, number> = { a: 1, two: 2, 2: 2, three: 3, several: 2 };
/** The last question before "you lose" or "you missed a chance to win" is said: do all the lines bear it out, to their ends, and isn't it so
 *  whichever move you play? */
function agreed(head: string, yours: Line[], better: Line[]): boolean {
  const you = yours[0].at[0].turn;
  const said = /^(You lose|You missed a chance to (?:gain a tempo and )?win) (a|your|their|two|2|three|several) (pawn|knight|bishop|rook|queen)s?(?: for (a|two|three|several) (pawn|knight|bishop|rook)s?)?$/.exec(head);
  // (a fork or a pin that wins nothing isn't what you missed)
  if (/^You missed a chance to .*(fork|pin a|skewer|discovered|two pieces)/.test(head)) {
    const more = better.map((line) => whole(line, you) - whole(yours[0], you));
    return /threaten/.test(head) ? more.every((n) => n >= 1) : most(more, (n) => n >= 1); // (one that's only threatened can be answered: every line has to win something)
  }
  if (!said) return true;
  const due = Math.max(1, 0.6 * (POINTS[said[3] as Role] * (COUNT[said[2]] ?? 1) - (said[4] ? POINTS[said[5] as Role] * COUNT[said[4]] : 0)));
  // (lines that come to the same position are one line, not two that agree)
  const apart = (lines: Line[]) => [...new Map(lines.map((line) => [makeBoardFen(line.at[line.moves.length].board), line])).values()];
  const [mine, top] = [yours, better].map((lines) => apart(lines).map((line) => whole(line, you)));
  if (COUNT[said[2]] > 1 && (said[1] === "You lose" ? mine : top).length < 2) return false; // (two pawns: not on one line's word)
  if (said[1] === "You lose") return most(mine, (n) => n <= -due) && !(top.every((n) => n <= -due) && top[0] <= mine[0]);
  return most(top, (n) => n >= due || n - mine[0] >= due) && !(mine.every((n) => n >= due) && mine[0] >= top[0]);
}

/** `others`: Stockfish's other lines as good as these (src/otherLines.ts). `head`: the headline; `speaks`: it comes from the reading (`it`); `better`: what else can be said of the better move. */
export function storyOf(before: Chess, it: Answer, head: string, speaks: boolean, played: string, best: string, better: { text: string; marks: Mark[] }, loss = 0, others: { yours: string[]; better: string[] } = { yours: [], better: [] }): Story {
  const you = before.turn;
  const all = [[played, ...others.yours], [best, ...others.better]].map((list) => list.map((line) => walk(before, line) as Line));
  // (a checkmate is told as it comes)
  const [yours, top] = all.map((lines, i) => (lines[0].at.some((at) => at.isCheckmate()) ? lines[0] : typical(lines, you, i ? "gain" : "loss")));
  const lines = { why: [played, ...others.yours][all[0].indexOf(yours)], best: [best, ...others.better][all[1].indexOf(top)] };
  const [bad, good] = [settled(yours, you), settled(top, you)];
  // (told on another line than the one that was read: a tactic seen in that one may not be in this)
  const other = { yours: yours !== all[0][0], top: top !== all[1][0] };
  if (/fork|skewer|\bpin|discovered|two things|two pieces/.test(head) && (/^You missed/.test(head) ? other.top : other.yours)) head = NO_REASON;
  const [lost, gained] = [lasting(yours, you, bad), lasting(top, you, good)];
  const stays = lost.net <= -1 && lost.net <= gained.net - 1 && lost.net <= bad.net * 0.6; // (what falls stays lost)
  if (it.kind !== "level") head = sharpen(head, it, before, yours, top, lost, gained, loss);
  const allowed = !/^You missed/.test(head);

  // -- your move
  // (what falls: played out when it does because of this move)
  const falls = bad.net <= -1 && bad.net <= good.net - 1 && bad.ply > 1 && (allowed || bad.ply <= 3) && it.kind !== "level" && lost.net <= bad.net * 0.6;
  let end = falls ? bad.ply : 1;
  if (!falls && yours.moves.length > 1 && it.kind !== "level") {
    const reply = beat(yours, 1, you);
    // (their best answer to the better move too: then it says nothing about this one)
    const [r, also] = [yours.moves[1], top.moves[1]];
    const either = !!also && r.from === also.from && r.to === also.to;
    if (reply && !reply.takesBack && !reply.plain && !(either && (!allowed || !reply.marks.length || taken(yours, 1) === undefined))) end = 2;
    // (what they allowed themselves: your answer, and the next move that does something)
    const then = end === 2 && allowed && yours.moves.length > 3 ? beat(yours, 3, you) : undefined;
    if (then && !then.takesBack && !then.plain) end = 4;
  }
  const mate = yours.at.findIndex((at) => at.isCheckmate());
  if (mate > 0 && mate <= FURTHEST) end = mate;
  const why = tell(yours, beats(yours, 1, end, you));
  const fell = falls ? outcome(yours, you, bad.ply) : "";
  // (the headline names what the board is about to show)
  if (stays && /^You lose (your|a|two|2|several|material)\b/.test(head) && /^You lose /.test(fell)) head = fell.slice(0, -1);
  // (a pawn pushed too far to hold; and "you've allowed" is only for a move the better one prevents)
  const pushed = !!fell && bad.net > -3 && taken(top, 0) === undefined && overextended(before, yours, bad.ply);
  if (/^You've allowed .+ to [a-h][1-8]$/.test(head) && yours.moves.length > 1 && top.at[1].isLegal(yours.moves[1]) && !/\bstops\b|no longer works/.test(better.text)) head = pushed ? head : (stays && /^You lose /.test(fell) ? fell.slice(0, -1) : target(yours, you)) ?? head;
  const vague = /^(There was a better move|A little more accurate)$/.test(head);
  if (vague && stays && /^You lose /.test(fell)) head = fell.slice(0, -1);
  if (pushed && (/^You've allowed .+ to [a-h][1-8]$/.test(head) || head === "You lose a pawn")) head = "You've overextended your pawn";
  // (your extra pawn, left where they just take it: that's so whatever comes later)
  const gave = head === "You lose a pawn" && bad.ply === 2 && pawnsUp(before, you) === 1 && taken(yours, 1) === "pawn" && lost.net === -1;
  if (gave) head = "You gave back your extra pawn";
  if (!agreed(head, all[0], all[1])) {
    // (how much falls depends on how they go on, but something does in every line: that much is so)
    const [mine, theirs] = all.map((lines) => lines.map((line) => whole(line, you)));
    head = /^You lose /.test(head) && mine.length > 1 && mine.every((n) => n <= -2) && Math.min(...theirs) >= Math.max(...mine) + 2 ? "You lose material" : NO_REASON;
  }
  if (/^You missed a chance to (gain a tempo and )?win a pawn$/.test(head) && pawnsUp(before, you) === -1 && gained.net === 1) head = head.replace("win a pawn", "win a pawn back");
  // (nothing lost or missed to name: the two moves side by side)
  const beside = head === NO_REASON || head === "The check leads nowhere" || (/^You missed a chance to win/.test(head) && sameJob(before, yours, top)) ? similar(before, it, all[0], all[1]) ?? (head === NO_REASON ? missedMove(before, all[0], all[1], loss, better.text, whole as Parameters<typeof missedMove>[5]) : undefined) : undefined;
  if (beside) {
    head = beside.head;
    // (nothing it left behind to show: what their reply does, when there's something to see)
    if (beside.steps.length) why.splice(0, why.length, ...beside.steps.map((step, k): Told => {
      const from = k ? beside.steps[k - 1].ply + 1 : 1;
      return { ...step, via: Array.from({ length: Math.max(0, step.ply - from) }, (_, i) => from + i) };
    }));
  }
  // (what it came to, unless the last picture shows another piece going)
  const last = taken(yours, end - 1);
  if (fell && !gave && why.length && `${head}.` !== fell && last && (fell.includes(last) || /take back\.$/.test(why[why.length - 1].text))) why[why.length - 1].text += ` ${fell}`;
  const first: Told = { text: `${head}.`, ply: 0, via: [], marks: /overextended/.test(head) ? [{ kind: "square", at: yours.moves[0].to, tone: "bad" }] : why.length && allowed ? opening(before, yours, end, you) : watch(before, top, you) };
  if (!first.marks.length) first.marks = named(it.say, yours.at[1], you);
  // (nothing to point at yet: the piece that had something better to do)
  const [from, moved] = [top.moves[0].from, yours.moves[0]];
  if (!first.marks.length && it.kind !== "level") first.marks = [{ kind: "ring", at: from !== moved.from ? from : isCastling(before, moved) ? yours.at[1].board.kingOf(you)! : moved.to, tone: "good" }];
  if (beside) first.marks = [{ kind: "square", at: moved.to, tone: "bad" }];
  const hole = /^You gave up the ([a-h][1-8]) square$/.exec(head)?.[1];
  if (hole) {
    const [to, moved, reply] = [parseSquare(hole)!, yours.moves[0], yours.moves[1]];
    first.marks = [{ kind: "square", at: to, tone: "bad" }];
    const [who, hit] = [yours.at[1].board.get(reply.from)!.role, beat(yours, 1, you)];
    const lands = `Their ${who} lands on ${hole}`;
    const goes = hit && !hit.plain && !hit.takesBack ? hit.text.replace(/^.*? to [a-h][1-8] /, `${lands} and `) : "";
    why.splice(0, why.length,
      { ...first, text: `Your pawn on ${makeSquare(moved.from)} was guarding ${hole}.` },
      { text: goes.startsWith(lands) ? goes : `${lands}, and no pawn can chase it away.`, ply: 1, via: [], marks: [{ kind: "square", at: to, tone: "bad" }, ...(hit?.marks ?? [])] });
  }
  const how = !hole && speaks && it.show === "played" && !SHOWN.has(it.mech) ? adds(it.say, head) : "";

  // -- the better one
  const wins = good.net >= 1 && good.net >= bad.net + 1 && gained.net >= good.net * 0.6;
  let until = wins ? good.ply : 1;
  if (!wins && top.moves.length > 2) {
    const next = beat(top, 2, you);
    if (next && !next.takesBack) until = 3; // (what the time is used for: a castled king, a pawn in the centre)
  }
  const done = top.at.findIndex((at) => at.isCheckmate());
  if (done > 0 && done <= FURTHEST) until = done;
  const start = saves(before, yours, top, falls ? bad.ply : 0) ?? beat(top, 0, you);
  const rest = tell(top, beats(top, 1, until, you));
  // (a sentence about your own move isn't one about the better one)
  const said = speaks && !other.top && it.show === "best" && !/^(?:You (?:give|let|lose|allow)|Your move|They get)\b/.test(it.say) ? it.kind === "level" ? undefined : it.say.replace(/ After your move, .*$/, "").replace(/^The check (?:doesn't lead anywhere|is too early: [^.]*)\. (?=.)/, "") : undefined;
  const tells = !said && (!start || start.takesBack || /^You castle/.test(start.text)); // (nothing it attacks or takes: what the phrasebook says of it, with its picture)
  const lead_: Told = { text: said ?? (!tells ? start!.text : better.text.replace(/^Covers/, `${before.board.get(from)!.role.replace(/^./, (c) => c.toUpperCase())} to ${makeSquare(top.moves[0].to)} covers`)), ply: 0, via: [], marks: tells && better.marks.length ? better.marks : start?.marks.length ? start.marks : [{ kind: "square", at: top.moves[0] && !isCastling(before, top.moves[0]) ? top.moves[0].to : before.board.kingOf(you)!, tone: "good" }] };
  // ("Knight to a5 fails now": say whose; the board shows after which move)
  const fails = /^(.+) fails now\.?$/.exec(lead_.text)?.[1];
  if (fails) lead_.text = `Their ${fails[0].toLowerCase()}${fails.slice(1)} no longer works.`;
  // (their move "no longer works" only when it would lose them something now; and words that would do for many moves give
  // way to what this one does)
  // (a plan that fewer than half of Stockfish's lines carry out)
  const idle = (text: string) => {
    const to = /(?:gets ready for|makes way for) (?:your )?\w+ (?:to|takes on|taking on) ([a-h][1-8])/.exec(text)?.[1];
    return !!to && all[1].filter((line) => line.moves.some((m, i) => i > 0 && line.at[i].turn === you && m.to === parseSquare(to))).length * 2 < all[1].length;
  };
  // (a guard for something nobody is about to take: it falls in none of the lines after your move, and it isn't in danger
  // there; or one that's no use, for it falls after the better move as well)
  const takenThere = (line: Line, square: number, by = Infinity) => line.moves.some((m, i) => i > 0 && i <= by && m.to === square && taken(line, i) !== undefined && line.at[i].turn !== you);
  const spare = (at: string) => {
    const [square, after] = [parseSquare(at)!, yours.at[1]];
    if (after.board.get(square)?.color !== you) return false;
    return (!danger(after, you).has(square) && !all[0].some((line) => takenThere(line, square))) || all[1].every((line) => takenThere(line, square, 3));
  };
  const GUARD = /(?:now |still )?\b(?:guards|adds another guard to|keeps guarding) your (?:\w+ on )?([a-h][1-8])(?: pawn)?(?: from their \w+)?\.$/;
  const MIDDLE = /^(\w+ (?:to|takes on) [a-h][1-8] )guards your (?:\w+ on )?([a-h][1-8])(?: pawn)? and (?=\w+s )/;
  const needless = (text: string) => {
    const at = (GUARD.exec(text)?.[1]) ?? MIDDLE.exec(text)?.[2];
    // (with check, the check is what it does; and what's "still" guarded has to last)
    return !!at && (spare(at) || top.at[1].isCheck() || (/\bstill guards\b/.test(text) && all[1].some((line) => takenThere(line, parseSquare(at)!))));
  };
  // (a square they never go to, after your move, isn't one they had to be kept out of)
  const barred = (text: string) => {
    const at = /\bout of ([a-h][1-8])(?:,.*)?\.$/.exec(text)?.[1];
    return !!at && !all[0].some((line) => line.moves.some((m, i) => i > 0 && line.at[i].turn !== you && m.to === parseSquare(at)));
  };
  // ("a key square": which one, and only when their piece goes there after your move and not whatever you play)
  const KEY = /^(?:\w+ (?:to|takes on) [a-h][1-8] )?(?:takes|covers) a key square\b/i;
  const keySquare = (): Beat | undefined => {
    const [m, at] = [top.moves[0], top.at[1]];
    if (isCastling(before, m) || m.promotion) return undefined;
    const [was, now] = [attacks(before.board.get(m.from)!, m.from, before.board.occupied), attacks(at.board.get(m.to)!, m.to, at.board.occupied)];
    const goes = (line: Line, square: number) => line.moves.findIndex((x, i) => i > 0 && i <= 5 && line.at[i].turn !== you && x.to === square && taken(line, i) === undefined && !["pawn", "king"].includes(line.at[i].board.get(x.from)!.role));
    for (const line of all[0]) for (const square of now) {
      const rank = you === "white" ? square >> 3 : 7 - (square >> 3);
      if (rank < 1 || rank > 4) continue; // (a square on their own side is theirs to use)
      const i = goes(line, square);
      if (i < 0 || was.has(square) || at.board.get(square) || all[1].every((other) => goes(other, square) >= 0)) continue;
      if (line.moves[i + 1]?.to === square) continue; // (taken there at once: they were welcome)
      const who = line.at[i].board.get(line.moves[i].from)!.role;
      return { ply: 0, text: `${moveName(before, m)} guards ${makeSquare(square)}, where their ${who} wants to go.`, marks: [{ kind: "arrow", from: m.to, to: square, tone: "good" }, { kind: "square", at: square, tone: "bad" }] };
    }
    return undefined;
  };
  /** The sentence, without a guard nobody needed; undefined when nothing is left of it. */
  const worth = (it: Beat | undefined): Beat | undefined => {
    if (!it || barred(it.text) || idle(it.text)) return undefined;
    if (KEY.test(it.text)) return keySquare();
    if (!needless(it.text)) return it;
    const rest = / and (?=(?:now |still )?(?:guards|adds another guard to|keeps guarding) your [^.]*\.$)/.exec(it.text);
    if (!rest && MIDDLE.test(it.text)) return { ...it, text: it.text.replace(MIDDLE, "$1"), marks: [] };
    return rest ? { ...it, text: `${it.text.slice(0, rest.index)}.`, marks: [] } : undefined;
  };
  const over = /\b(king|queen|rook|bishop|knight|pawn) (?:to|takes on) ([a-h][1-8]) (?:check )?no longer works\.$/i.exec(lead_.text);
  // ("wins" when the line comes to that much)
  const claim = /\b(?:won|wins) (?:(?:their|a|two|2) )?(?:[a-h][1-8] )?(pawn|knight|bishop|rook|queen)|, and it falls\./.exec(lead_.text);
  const empty = !!claim && gained.net < Math.max(1, claim[1] ? POINTS[claim[1] as Role] * 0.6 : 1) && done < 0;
  const hollow = empty || !!over && costsNothing(top.at[1], over[1].toLowerCase() as Role, parseSquare(over[2])!);
  if (hollow && !empty && /, so /.test(lead_.text)) lead_.text = lead_.text.replace(/, so .*$/, ".");
  else if (hollow || VAGUE.test(lead_.text) || OTHERS.test(lead_.text) || idle(lead_.text) || needless(lead_.text) || barred(lead_.text) || KEY.test(lead_.text)) {
    const still = OTHERS.exec(lead_.text);
    const plain = worth(guardsNow(before, top)) ?? (KEY.test(lead_.text) ? keySquare() : undefined) ?? worth(start && !start.takesBack ? start : undefined) ?? worth(pointOf(before, top.moves[0], you, best)) ?? worth(idea(before, top.moves[0], you))
      ?? { ply: 0, text: `${moveName(before, top.moves[0])} is better, but I can't point to one clear reason.`, marks: [] };
    // (nothing to say of the move itself, but it wins something a few moves on)
    const later = wins ? /^You win (?!more)(.+)\.$/.exec(outcome(top, you, good.ply))?.[1] : undefined;
    if (later && / but I can't point /.test(plain.text)) plain.text = plain.text.replace(/ is better, but I can't point .*$/, ` wins ${later} a few moves on.`);
    // (nothing better to say of it: the words stand, when they're a sentence and true)
    const nothing = / but I can't point /.test(plain.text);
    if (still && !nothing && !plain.text.includes(still[2]) && !needless(`${still[1]} still guards ${still[2]}.`)) plain.text += ` Your ${still[1]} still guards ${still[2]}.`;
    if (!(nothing && !hollow && !needless(lead_.text) && !barred(lead_.text) && !KEY.test(lead_.text) && !OTHERS.test(lead_.text) && !FILLER.test(lead_.text) && /\.$/.test(lead_.text))) [lead_.text, lead_.marks] = [plain.text, plain.marks.length ? plain.marks : [{ kind: "square", at: top.moves[0].to, tone: "good" }]];
  }
  // ("first" is for when your own move comes after it)
  if (/ attacks their [^.]* first\.$/.test(lead_.text) && all[1].filter((line) => line.moves.some((m, i) => i > 0 && line.at[i].turn === you && m.from === moved.from && m.to === moved.to)).length * 2 < all[1].length) lead_.text = lead_.text.replace(/ first\.$/, ".");
  // (true of your move as well: you moved that piece away too; or a way out of check, as every move there is)
  const [b, castled] = [top.moves[0], isCastling(before, moved) || isCastling(before, top.moves[0])];
  const sides = () => [moved.to, b.to].map(makeSquare);
  if (!castled && b.from === moved.from && / gets away from their \w+\.$| gets your \w+ away (?:from their \w+|in time)\.$/.test(lead_.text) && !all[0].some((line) => takenThere(line, moved.to, 1))) {
    lead_.text = `Both moves get your ${before.board.get(b.from)!.role} away, but ${sides()[1]} is a better square than ${sides()[0]}.`;
    lead_.marks = [{ kind: "square", at: b.to, tone: "good" }];
  } else if (/^Gets the king out of check\.$/.test(lead_.text)) lead_.text = castled || b.from !== moved.from ? `${moveName(before, b)} is the better way out of check.` : `You have to get out of check, and ${sides()[1]} is a better square for your king than ${sides()[0]}.`;
  lead_.text = lead_.text.replace(/ You keep the \w+\.$/, ""); // (another tap, for what the picture shows)
  const won = wins ? outcome(top, you, good.ply) : "";
  if (won && rest.length) rest[rest.length - 1].text += ` ${won}`;
  // (no reason you could point at: say so, ring the piece that had something better to do, and leave it to Show best)
  if (head === NO_REASON) {
    const square = from !== moved.from ? from : isCastling(before, moved) ? yours.at[1].board.kingOf(you)! : moved.to;
    return { why: [{ ...first, marks: [{ kind: "ring", at: square, tone: "good" }] }], best: [lead_, ...rest], lines };
  }
  return { why: [first, ...(how ? [{ ...first, text: how }] : []), ...why], best: [lead_, ...rest], lines };
}

/** How many pawns `side` is ahead, with the same pieces on both sides (a bishop is as good as a knight); undefined when the pieces differ. */
const pawnsUp = (at: Chess, side: Color) => {
  const count = (who: Color, ...roles: Role[]) => roles.reduce((n, role) => n + at.board.pieces(who, role).size(), 0);
  const even = ([["queen"], ["rook"], ["knight", "bishop"]] as Role[][]).every((roles) => count("white", ...roles) === count("black", ...roles));
  return even ? count(side, "pawn") - count(opposite(side), "pawn") : undefined;
};

/** The other rook (or knight) to the same square. */
const sameJob = (before: Chess, yours: Line, top: Line) => {
  const [m, b] = [yours.moves[0], top.moves[0]];
  return m.to === b.to && m.from !== b.from && !isCastling(before, b) && before.board.get(m.from)!.role !== "pawn" && before.board.get(m.from)!.role === before.board.get(b.from)?.role;
};

export const NO_REASON = "There was a better move";
/** Reasons you can point at: something won or lost, two things attacked at once, a pin, a checkmate, a new queen. */
export const CLEAR = /^You lose (?!a tempo|the right)|\bwin |fork|skewer|\bpin|discovered attack|two things|two pieces|checkmate|new queen|to queen|save the game|passed pawn|with the wrong piece/;
const BIG = 20; // points of winning chance: a tempo or a better square doesn't cost that much
/** A softer reason gives way to what the two lines show: a piece won or lost, or two pieces attacked at once. One that's
 *  too small for what the move cost isn't said at all. */
function sharpen(head: string, it: Answer, before: Chess, yours: Line, top: Line, bad: Settled, good: Settled, loss: number): string {
  const you = before.turn;
  // ("win" and "lose" are for a real gain or loss: not for a piece that's taken straight back)
  const goes = (line: Line, role: string, mine: boolean) => line.moves.slice(0, FURTHEST).some((_, i) => (line.at[i].turn === you) === mine && taken(line, i) === role);
  let said = /^You lose (?:your|a) (pawn|knight|bishop|rook|queen)$/.exec(head);
  if (said && bad.net >= 0 && goes(yours, said[1], false)) head = NO_REASON;
  // (a piece that isn't lost in most of Stockfish's lines, or is lost after the better move too)
  const loses = /^You lose (?:your|a|two|2|three|several) (pawn|knight|bishop|rook|queen)s?\b/.exec(head);
  if (loses && (bad.net > -1 || bad.net > good.net - 1)) head = NO_REASON;
  else if (loses && -bad.net < POINTS[loses[1] as Role] * 0.6) {
    // (a knight for two pawns: said so; a knight that's won back but for a pawn isn't lost)
    const cost = /^You lose (?!more)(.+)\.$/.exec(outcome(yours, you, bad.end))?.[1];
    head = cost && new RegExp(`\\b${loses[1]} for\\b`).test(cost) ? `You lose ${cost}` : NO_REASON;
  }
  // ("win a knight" when it's a swap that wins a pawn)
  const wins = /^(You missed a chance to )(gain a tempo and )?win (?:their|a|two|2|three|several) (pawn|knight|bishop|rook|queen)s?$/.exec(head);
  const gains = good.net >= 1 && good.net - bad.net >= 1; // (more than your own move brings in)
  if (wins && gains && good.net < POINTS[wins[3] as Role] * 0.6) {
    const won = /^You win (?!more)(.+)\.$/.exec(outcome(top, you, good.end));
    // (a pawn that falls on the way is left out: their queen for a rook)
    const swap = won ? undefined : new RegExp(`^You win ((?:their|a) ${wins[3]} for .+)\\.$`).exec(outcome(top, you, good.end, false));
    head = won || swap ? `${wins[1]}${wins[2] ?? ""}win ${(won ?? swap)![1]}` : NO_REASON;
  } else if (wins && !gains) head = wins[2] ? `${wins[1]}gain a tempo` : taken(top, 0) === wins[3] ? `${wins[1]}take their ${wins[3]}` : NO_REASON;
  said = /^(You missed a chance to )(gain a tempo and )?win (?:their|a) (pawn|knight|bishop|rook|queen)$/.exec(head);
  if (said && good.net <= 0 && goes(top, said[3], true)) head = said[2] ? `${said[1]}gain a tempo` : taken(top, 0) === said[3] ? `${said[1]}take their ${said[3]}` : NO_REASON;
  if (said && good.net > 0 && !goes(top, said[3], true) && taken(top, 0) !== said[3]) head = "You missed a chance to win material";
  if (/^You lose material$/.test(head) && bad.net >= 0) head = NO_REASON;
  // (a pawn of theirs that really gets that far, in the line)
  const far = you === "white" ? (s: number) => s >> 3 <= 2 : (s: number) => s >> 3 >= 5;
  if (/pawn get close to queening$/.test(head) && !yours.moves.some((m, i) => yours.at[i].turn !== you && yours.at[i].board.get(m.from)?.role === "pawn" && far(m.to))) head = NO_REASON;
  if (CLEAR.test(head) || / take their /.test(head)) return head;
  const gap = good.net - bad.net;
  if (gap >= (loss > BIG && good.net < 2 ? 2 : 1)) {
    const lost = bad.net <= -1 && bad.ply > 1 ? /^You lose (?!more)(.+)\.$/.exec(outcome(yours, you, bad.ply)) : null;
    const won = good.net >= 1 ? /^You win (?!more)(.+)\.$/.exec(outcome(top, you, good.ply)) : null;
    if (won && !(lost && -bad.net >= good.net)) return `You missed a chance to win ${won[1]}`;
    if (lost) return `You lose ${lost[1]}`;
  }
  const m = top.moves[0];
  if (m && !isCastling(before, m) && top.moves[1]?.to !== m.to) {
    const now = does(before, m, you);
    const hit = now.all.filter((h) => h.by === m.to && h.g >= 2);
    if (hit.length + (now.check ? 1 : 0) >= 2 && hit.length) return "You missed a chance to play a fork";
  }
  const hole = loss <= BIG ? gaveUp(before, yours, top) : undefined;
  if (hole !== undefined) return `You gave up the ${makeSquare(hole)} square`;
  return loss <= BIG && shows(head, before, yours, top, it) ? head : NO_REASON;
}
/** The softer reasons worth saying: only when the board shows them. The rest ("the initiative", "a better square") were
 *  right too seldom, and what the better move does is said on its own board anyway. */
function shows(head: string, before: Chess, yours: Line, top: Line, it: Answer): boolean {
  const you = before.turn;
  const piece = (line: Line, i: number) => !!line.moves[i] && !isCastling(line.at[i], line.moves[i]) && does(line.at[i], line.moves[i], you).all.some((h) => h.role !== "pawn" && h.g >= 1);
  if (/^(Hardly anything|You've overextended)|becomes a target$/.test(head)) return true;
  // (a piece of theirs that has to move)
  if (/(gain a|develop with|space with) tempo$/.test(head) && /^You missed/.test(head)) return piece(top, 0);
  if (/^You've allowed .+ (tempo|to [a-h][1-8])$/.test(head)) return piece(yours, 1);
  if (head === "You lose a tempo") return /chased|out and comes back/.test(it.say);
  if (head === "The check leads nowhere") return piece(yours, 1);
  if (head === "Your pawns get weak") return /breaks up/.test(it.say);
  if (/strong square$|was shielding$/.test(head)) return it.show === "played" && !!yours.moves[1] && piece(yours, 1);
  if (/chance to castle$/.test(head)) return isCastling(before, top.moves[0]);
  if (head === "You lose the right to castle") return !!yours.at[2]?.isCheck();
  return false;
}

/** The square your pawn guarded until it moved, when their knight or bishop goes straight there and no pawn of yours can ever
 *  chase it away (the better move keeps it guarded). */
function gaveUp(before: Chess, yours: Line, top: Line): number | undefined {
  const [you, m, reply, answer] = [before.turn, yours.moves[0], yours.moves[1], yours.moves[2]];
  if (!reply || before.board.get(m.from)?.role !== "pawn" || isCastling(yours.at[1], reply) || taken(yours, 1) !== undefined) return undefined;
  const [to, mover] = [reply.to, yours.at[1].board.get(reply.from)!];
  const up = you === "white" ? 1 : -1;
  const [file, rank] = [to & 7, to >> 3];
  if (!["knight", "bishop"].includes(mover.role) || (you === "white" ? rank : 7 - rank) > 4 || answer?.to === to) return undefined;
  // (a pawn on a file beside it that hits it now, or, `ever`, could still come forward to)
  const pawns = (at: Chess, ever: boolean) => [...at.board.pieces(you, "pawn")].some((s) => Math.abs((s & 7) - file) === 1 && (ever ? (rank - (s >> 3)) * up >= 1 : s >> 3 === rank - up));
  if (!pawns(before, false) || pawns(yours.at[1], true) || !pawns(top.at[1], false)) return undefined;
  return danger(yours.at[2], mover.color).has(to) ? undefined : to;
}

/** Your pawn, just pushed past the middle with no pawn beside it to guard it, attacked there and gone a few moves on. */
function overextended(before: Chess, line: Line, by: number): boolean {
  const [m, you] = [line.moves[0], before.turn];
  if (before.board.get(m.from)?.role !== "pawn" || (you === "white" ? m.to >> 3 : 7 - (m.to >> 3)) < 4 || taken(line, 0)) return false;
  const behind = m.to + (you === "white" ? -8 : 8);
  if ([-1, 1].some((d) => (m.to & 7) + d >= 0 && (m.to & 7) + d <= 7 && before.board.pieces(you, "pawn").has(behind + d))) return false;
  const gone = line.moves.findIndex((move, i) => i > 0 && (move.to === m.to || move.from === m.to));
  return gone > 1 && gone < by && line.at[gone].turn !== you && line.moves[gone].to === m.to && !line.moves.slice(0, gone).some((_, i) => taken(line, i)); // (gone at once: just left hanging; after a swap: its guard was the trouble)
}
/** What their answer goes after: "Your rook becomes a target". */
function target(line: Line, you: Color): string | undefined {
  const hit = does(line.at[1], line.moves[1], you).hits[0];
  const piece = hit && line.at[2].board.get(hit.s);
  return !piece || piece.color !== you || piece.role === "king" ? undefined : `Your ${piece.role === "pawn" ? `${makeSquare(hit.s)} pawn` : piece.role} becomes a target`;
}

/** The pieces a sentence names, ringed where they stand. */
function named(says: string, at: Chess, you: Color): Mark[] {
  const squares = [...says.matchAll(/\b([a-h])([1-8])\b/g)].map(([, file, rank]) => "abcdefgh".indexOf(file) + 8 * (Number(rank) - 1));
  const marks = [...new Set(squares)].flatMap((square): Mark[] => {
    const it = at.board.get(square);
    return it ? [{ kind: "ring", at: square, tone: it.color === you ? "bad" : "good" }] : [];
  });
  return marks.slice(0, 2);
}
/** A sentence, without what the headline has said already ("" when that's all of it). */
function adds(says: string, head: string): string {
  const [first, ...more] = says.split(": ");
  if (more.length && first === head) return more.join(": ").replace(/^./, (c) => c.toUpperCase());
  const known = new Set(head.toLowerCase().match(/[a-z]+/g));
  const words = says.toLowerCase().match(/[a-z]{3,}/g) ?? [];
  return words.filter((w) => known.has(w)).length >= 0.7 * words.length ? "" : says;
}

/** Each beat's board, with the moves before it that play by themselves. */
function tell(line: Line, kept: Beat[]): Told[] {
  let from = 1;
  return kept.map((b) => {
    const via = Array.from({ length: b.ply - from }, (_, k) => from + k);
    from = b.ply + 1;
    return { text: b.text, ply: b.ply, via, marks: line.at[b.ply + 1] ? b.marks : [] };
  });
}

/** Over your own move: the piece it's all about, where it stands now. */
function opening(before: Chess, line: Line, end: number, you: Color): Mark[] {
  for (let i = end - 1; i >= 1; i--) {
    const role = taken(line, i);
    if (line.at[i].turn === you || !role) continue;
    let at = line.moves[i].to;
    for (let j = i - 1; j >= 1; j--) if (line.moves[j].to === at) at = line.moves[j].from;
    if (line.at[1].board.get(at)?.color === you) return [{ kind: "square", at, tone: "bad" }];
  }
  const hit = line.moves[1] && does(line.at[1], line.moves[1], you).hits[0];
  if (hit && line.at[1].board.get(hit.s)) return [{ kind: "square", at: hit.s, tone: "bad" }];
  return watch(before, line, you);
}
/** The pieces the better move goes after: what there was to see. */
function watch(before: Chess, line: Line, you: Color): Mark[] {
  const m = line.moves[0];
  if (!m || isCastling(before, m)) return [];
  const it = does(before, m, you);
  if (taken(line, 0)) return [{ kind: "ring", at: m.to, tone: "good" }];
  return it.hits.map((h): Mark => ({ kind: "ring", at: h.s, tone: "good" }));
}

/** The story as the screen goes through it. */
export function steps(before: Chess, line: string, told: Told[], own: boolean, tag: string): PlayableStep[] {
  const { at, moves } = walk(before, line) as Line;
  const board = (i: number) => ({ position: at[i + 1], last: moves[i], from: at[i], worth: at[1] });
  return told.map((t, i) => ({
    text: t.text,
    arrows: [],
    // (your own move is on the board already)
    ...(own && t.ply === 0 ? {} : { board: board(t.ply) }),
    ...(t.via.length ? { via: t.via.map(board) } : {}),
    drawing: { marks: t.marks, tag, ...(told.length > 1 ? { at: [i, told.length] as [number, number] } : {}) },
  }));
}
export const asLine = (move: string, rest: string | undefined) => `${move} ${rest ?? ""}`.trim();
