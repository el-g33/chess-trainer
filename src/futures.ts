// Why one move is better than another, for any move at all. A move is worth
// what it leads to, so this compares the two futures (after yours, after the
// better one) by asking Stockfish the same few questions every time:
//   won or lost   what falls in one future and not in the other
//   threat        what if they did nothing now? (what the better move is about to do)
//   prevents      what if they answered it as they answered yours? (why that no longer works)
//   ledger        nothing falls: which thing on the board differs most, by what Stockfish's scores say it's worth
// Each answer says how much of the slip it explains; the biggest one is the reason. Pure.

import type { Chess } from "chessops/chess";
import type { Color, NormalMove, Role } from "chessops/types";
import { makeSquare, opposite, parseUci } from "chessops/util";

import { type Score, afterMove, isCastling } from "./coach";
import { type Item, type Term, items } from "./ledger";
import { passed, subject } from "./quietMove";
import { type Evaluation, winningChance } from "./review";
import { exchangeGain, forkOf } from "./tactics";
import { checksItself, ideaOf, otherwise, withIdea } from "./winIdea";

export interface Look { score: Score; line?: string }
export interface Looks {
  played?: Look; // after your move
  better?: Look; // after the better one
  threat?: Look; // ...and they pass
  idle?: Look; // after your move, and they pass
  meets?: Look; // after the better move, and their answer to yours
}
export interface Reason { kind: "mate" | "falls" | "wins" | "threat" | "prevents" | "ledger"; words: string; share: number; term?: Term }

const VALUE: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 };
/** Centipawns each thing is worth, learnt from Stockfish's scores of 24,000 quiet positions. */
export const WORTH: Partial<Record<Term, number>> = { bishopPair: 63, castled: 75, shield: 9, kingFile: -29, kingHeat: 5, minorRoom: 10.6, rookRoom: 6.7, atHome: -30, openFile: 30, outpost: 36, farPassed: 25, isolated: -15, doubled: -11, backward: -31, centre: 15, kingActive: 27 };

interface Fall { side: Color; role: Role; square: number; ply: number; still: boolean } // (still: it never moved in the line)
interface Future { moves: NormalMove[]; at: Chess[]; end: number; falls: Fall[] }

/** A line played out to where things have settled: no capture about to happen, none just made. */
export function future(from: Chess, line: string | undefined): Future {
  const moves: NormalMove[] = [];
  const at = [from];
  const takes: (Fall | undefined)[] = [];
  const moved = new Set<number>(); // (squares something has moved to)
  for (const uci of (line ?? "").split(" ")) {
    const move = parseUci(uci) as NormalMove | undefined;
    const now = at[at.length - 1];
    if (!move || !now.isLegal(move)) break;
    const target = isCastling(now, move) ? undefined : now.board.get(move.to);
    const passing = !target && now.board.get(move.from)?.role === "pawn" && (move.from & 7) !== (move.to & 7);
    takes.push(target ? { side: target.color, role: target.role, square: move.to, ply: moves.length, still: !moved.has(move.to) } : passing ? { side: opposite(now.turn), role: "pawn", square: move.to, ply: moves.length, still: false } : undefined);
    moved.add(move.to);
    moves.push(move);
    at.push(afterMove(now, move));
  }
  let end = moves.length;
  while (end > 0 && takes[end - 1]) end--;
  // (all captures to the last move: no telling where it settles)
  const falls = takes.slice(0, end).filter((t): t is Fall => !!t);
  return { moves, at, end, falls };
}

/** What `side` lost for nothing (pieces swapped for the same are crossed out). */
export function lostBy(f: Future, side: Color): Fall[] {
  const mine = f.falls.filter((t) => t.side === side);
  const theirs = f.falls.filter((t) => t.side !== side);
  const kind = (r: Role) => (r === "bishop" ? "knight" : r);
  for (const t of theirs) {
    const i = mine.findIndex((m) => kind(m.role) === kind(t.role));
    if (i >= 0) mine.splice(i, 1);
  }
  return mine;
}
const balance = (f: Future, you: Color) => f.falls.reduce((sum, t) => sum + (t.side === you ? -1 : 1) * VALUE[t.role], 0);
const naming = (f: Fall) => (f.role === "pawn" ? `${makeSquare(f.square)} pawn` : f.role);
/** (only what the count bears out: a rook isn't "won" when you end up a pawn ahead) */
const biggest = (list: Fall[], worth: number) => list.filter((f) => f.ply <= 6 && (f.role !== "pawn" || f.still) && VALUE[f.role] <= worth + 1 && (worth < 3 || VALUE[f.role] >= 3)).sort((a, b) => VALUE[b.role] - VALUE[a.role] || a.ply - b.ply)[0];

const bothOf = (roles: string[]) => (roles[0] === roles[1] ? `both ${roles[0]}s` : roles.slice(0, 2).join(" and "));

function name(position: Chess, move: NormalMove, you: Color): string {
  if (isCastling(position, move)) return "castling";
  const role = position.board.get(move.from)!.role;
  const target = position.board.get(move.to);
  if (!target) return `${role} to ${makeSquare(move.to)}`;
  return `${role} takes ${target.color === you ? "your" : "their"} ${target.role === "pawn" ? `${makeSquare(move.to)} pawn` : target.role}`;
}

/** The positions to ask Stockfish about, after the two moves (none for a question that makes no sense here). */
export function questions(before: Chess, played: NormalMove, best: NormalMove, reply: NormalMove | undefined): Partial<Record<keyof Looks, Chess>> {
  const a = afterMove(before, played);
  const b = afterMove(before, best);
  return { played: a, better: b, threat: passed(b), idle: passed(a), ...(reply && b.isLegal(reply) ? { meets: afterMove(b, reply) } : {}) };
}

/** Sentences that give no reason, or one true of many moves: the futures are asked instead. */
const EMPTY = /^The move was |something better to do\.$|a moment to act\.$|asked for more than that\.$|there was a (much )?better move\.$|something stronger\.$|hands over the advantage\.$|was the way to punish it\.$|^There was a better plan\.$|^The trouble is their answer: [^,]*\.$/;
const THIN = /could have gone there first\.$|better (diagonal|square)\.$|comes with check\.$|starts a walk .*\.$|into play\.$/;
/** The things on the board plain enough to be the whole reason, when nothing falls. */
const SURE = new Set<Term>(["kingActive", "openFile", "bishopPair", "outpost"]);
const sentences = (text: string) => text.split(/(?<=\.) (?=[A-Z])/);

/** Do the coach's words on a slip leave out why the better move is better? */
export function lacksReason(text: string): boolean {
  const last = sentences(text).pop()!;
  return EMPTY.test(last) || THIN.test(last);
}

/** The same words, with the reason the two futures give (when they give one). */
export function withFuture(text: string, before: Chess, played: NormalMove, best: NormalMove | undefined, looks: Looks): string {
  if (!best || !lacksReason(text)) return text;
  const said = sentences(text);
  // (what differs on the board, when nothing falls, only fills a gap: it doesn't replace a small reason)
  const top = reasons(before, played, best, looks).find((r) => (r.kind !== "ledger" ? true : EMPTY.test(said[said.length - 1]) && r.share >= 0.5 && SURE.has(r.term!)));
  if (!top) return text;
  const kept = said.filter((s) => !EMPTY.test(s) && !THIN.test(s) && !/^Their last move was a slip/.test(s));
  const words = `${subject(before, best, before.turn)} was better: it ${top.words}.`;
  const all = [...kept, words].join(" ");
  return all.length > 146 ? words : all;
}

/** The looks found so far. */
export function looksAt(before: Chess, played: NormalMove, best: NormalMove, reply: NormalMove | undefined, find: (position: Chess) => Evaluation | undefined): Looks {
  return Object.fromEntries(Object.entries(questions(before, played, best, reply)).map(([k, p]) => [k, p && find(p)])) as Looks;
}

/** Every reason the two futures give, the one that explains most first. */
export function reasons(before: Chess, played: NormalMove, best: NormalMove, looks: Looks): Reason[] {
  const you = before.turn;
  const them = opposite(you);
  const { better, played: mine, threat, idle, meets } = looks;
  if (!better || !mine) return [];
  const chance = (look: Look) => winningChance(look.score, you);
  const loss = chance(better) - chance(mine);
  if (loss < 3) return [];
  const mateFor = (look: Look | undefined) => (look?.score.mate !== undefined && look.score.mate > 0 === (you === "white") ? Math.abs(look.score.mate) : undefined);
  const out: Reason[] = [];
  const give = (kind: Reason["kind"], share: number, words: string, term?: Term) => out.push({ kind, share: Math.min(share, 1.5), words, ...(term ? { term } : {}) });
  if (mateFor(better) && !mateFor(mine)) give("mate", 1.5, mateFor(better)! < 5 ? `forces checkmate in ${["one", "two", "three", "four", "five"][mateFor(better)!]}` : "forces checkmate");
  const a = afterMove(before, played);
  const b = afterMove(before, best);
  const worse = future(before, `${uci(played)} ${mine.line ?? ""}`);
  const good = future(before, `${uci(best)} ${better.line ?? ""}`);
  // what falls in one and not in the other
  const gap = balance(good, you) - balance(worse, you);
  const sign = you === "white" ? 1 : -1;
  // (and the score has to say so too)
  const scored = better.score.cp === undefined || mine.score.cp === undefined || sign * (better.score.cp - mine.score.cp) >= 50;
  if (gap >= 1 && scored && worse.end > 2 && good.end > 2) {
    const kept = biggest(lostBy(worse, you).filter((t) => !lostBy(good, you).some((g) => g.role === t.role)), Math.min(gap, -balance(worse, you)));
    const won = biggest(lostBy(good, them).filter((t) => !lostBy(worse, them).some((g) => g.role === t.role)), Math.min(gap, balance(good, you)));
    const swapped = (f: Future, side: Color) => (gap >= 2 && lostBy(f, side).some((t) => t.role === "rook") ? lostBy(f, opposite(side)).find((t) => VALUE[t.role] === 3) : undefined);
    const [costs, gains] = [swapped(worse, you), swapped(good, them)];
    if (costs) give("falls", 1.2, `keeps your rook, which goes for a ${costs.role} otherwise`);
    else if (gains) give("wins", 1.2, `wins a rook for a ${gains.role}`);
    else if (kept && VALUE[kept.role] >= (won ? VALUE[won.role] : 0)) give("falls", kept.role === "pawn" ? 1 : 1.2, `keeps your ${naming(kept)}, ${otherwise(ideaOf(before, `${uci(played)} ${mine.line}`, kept.ply))}`);
    else if (won) give("wins", won.role === "pawn" ? 1 : 1.2, `wins their ${naming(won)}${withIdea(ideaOf(before, `${uci(best)} ${better.line}`, won.ply))}`);
  }
  // about to do something
  const passes = threat && chance(threat) - chance(better);
  // (when you're well ahead the chances hardly move, so the score itself counts too)
  const up = threat?.score.cp !== undefined && better.score.cp !== undefined ? sign * (threat.score.cp - better.score.cp) : 0;
  if (threat && (passes! >= 8 || (passes! >= 4 && up >= 200))) {
    const start = turned(b, you);
    const f = future(start, threat.line);
    const first = f.moves[0];
    const same = idle?.line?.split(" ")[0] === threat.line?.split(" ")[0];
    // (new: not a capture that was there already, nor just taking back)
    const target = first && start.board.get(first.to);
    const could = first && before.isLegal(first) && (target ? exchangeGain(before, first) >= 1 : forkOf(before, first));
    if (first && !could && !(target && first.to === best.to) && !(same && chance(idle!) >= chance(threat) - 5)) {
      const prize = biggest(lostBy(f, them), balance(f, you));
      const double = forkOf(start, first);
      const fork = double && (!double.check || checksItself(afterMove(start, first), first.to)) ? double : undefined;
      const quick = prize && prize.ply <= 2;
      const what = mateFor(threat) ? "with checkmate to follow" : fork && fork.hits.length ? `${fork.check || fork.hits.length > 1 ? "forking" : "hitting"} ${bothOf([...(fork.check ? ["king"] : []), ...fork.hits.map((h) => h.role)])}` : balance(f, you) >= 1 && quick ? (prize.square === first.to ? "" : target ? undefined : `winning the ${naming(prize)}`) : undefined;
      if (what !== undefined) give("threat", fork && fork.hits.some((h) => VALUE[h.role] >= 5) ? 1.15 : Math.min(1.1, passes! / 20 + 0.3), `threatens ${target ? `to take their ${target.role === "pawn" ? `${makeSquare(first.to)} pawn` : `${target.role} on ${makeSquare(first.to)}`}` : name(start, first, you)}${what && `, ${what}`}`);
    }
  }
  // their answer no longer works
  const reply = parseUci((mine.line ?? "").split(" ")[0]) as NormalMove | undefined;
  // (the same answer: nothing there, or the same piece of yours, whichever move you play)
  const there = (at: Chess) => { const x = reply && at.board.get(reply.to); return x ? `${x.color}${x.role}` : ""; };
  if (reply && a.isLegal(reply) && !isCastling(a, reply) && reply.to !== played.to && there(a) === there(b)) {
    const said = name(a, reply, you);
    if (!b.isLegal(reply)) { if (!b.isCheck() && b.board.get(reply.from)?.color === them) give("prevents", 0.7, `stops ${said}`); }
    // (when doing nothing loses as much, it's the threat, not the answer)
    else if (meets && chance(meets) - chance(better) >= 5 && !(threat && chance(threat) >= chance(meets) - 5 && passes! >= 25)) {
      const f = future(afterMove(b, reply), meets.line);
      const gain = balance(f, you) + (b.board.get(reply.to) ? -VALUE[b.board.get(reply.to)!.role] : 0) + (before.board.get(best.to)?.color === them ? VALUE[before.board.get(best.to)!.role] : 0);
      const prize = biggest(lostBy(f, them), gain);
      if (mateFor(meets)) give("prevents", 1.1, `means ${said} would walk into checkmate`);
      else if (gain >= 1 && prize) give("prevents", 1, `means ${said} would lose ${prize.role === "pawn" ? `the ${naming(prize)}` : `a ${prize.role}`}`);
    }
  }
  // nothing falls: what differs most on the board, at rest
  if (Math.abs(gap) < 1) {
    const diff = compare(good, worse, you);
    const cp = (look: Look) => (look.score.cp ?? 0) * (you === "white" ? 1 : -1);
    const need = Math.max(25, 0.3 * Math.min(300, cp(better) - cp(mine)));
    for (const d of diff) if (d.worth >= need) { const words = say(d); if (words) give("ledger", Math.min(1, d.worth / Math.max(60, cp(better) - cp(mine))), words, d.term); }
  }
  return out.sort((x, y) => y.share - x.share);
}

const uci = (m: NormalMove) => `${makeSquare(m.from)}${makeSquare(m.to)}${m.promotion ? { knight: "n", bishop: "b", rook: "r", queen: "q", pawn: "", king: "" }[m.promotion] : ""}`;
function turned(position: Chess, side: Color): Chess {
  const copy = position.clone();
  copy.turn = side;
  copy.epSquare = undefined;
  return copy;
}

export interface Difference { term: Term; whose: "you" | "them"; worth: number; good: Item[]; bad: Item[]; at: Chess; otherwise: Chess }

/** What is worth more to you in the good future: each thing averaged over the quiet positions at the end of both lines. */
export function compare(good: Future, worse: Future, you: Color): Difference[] {
  const rest = (f: Future) => [f.end, f.end - 1, f.end - 2].filter((i) => i >= 2 && !f.falls.some((t) => t.ply === i - 1 || t.ply === i) && !f.at[i].isCheck());
  const [g, w] = [rest(good), rest(worse)];
  if (!g.length || !w.length) return [];
  const out: Difference[] = [];
  for (const whose of ["you", "them"] as const) {
    const side = whose === "you" ? you : opposite(you);
    const all = (f: Future, i: number) => items(f.at[i], side);
    const [gs, ws] = [g.map((i) => all(good, i)), w.map((i) => all(worse, i))];
    for (const term of Object.keys(WORTH) as Term[]) {
      const sizes = (list: Item[][]) => list.map((its) => its.filter((x) => x.term === term).reduce((s, x) => s + x.size, 0));
      const [x, y] = [sizes(gs), sizes(ws)];
      const mean = (n: number[]) => n.reduce((s, v) => s + v, 0) / n.length;
      const sign = (whose === "you" ? 1 : -1) * WORTH[term]!;
      const worth = sign * (mean(x) - mean(y));
      // (true all along, not just for a move)
      if (Math.min(...x.map((v) => v * sign)) <= Math.max(...y.map((v) => v * sign))) continue;
      out.push({ term, whose, worth, good: gs[0].filter((i) => i.term === term), bad: ws[0].filter((i) => i.term === term), at: good.at[g[0]], otherwise: worse.at[w[0]] });
    }
  }
  return out.sort((p, q) => q.worth - p.worth);
}

/** The difference in words: what the better move gets you, or keeps from them. */
function say(d: Difference): string | undefined {
  const mine = d.whose === "you";
  const [my] = mine ? ["your"] : ["their"];
  const where = (list: Item[], other: Item[]) => list.find((i) => i.square !== undefined && !other.some((o) => o.square === i.square))?.square;
  const plus = where(d.good, d.bad);
  const minus = where(d.bad, d.good);
  const role = (at: Chess, s: number | undefined) => (s === undefined ? undefined : at.board.get(s)?.role);
  const file = (s: number) => "abcdefgh"[s & 7];
  switch (d.term) {
    case "castled": return mine ? "gets your king safe in time" : "keeps their king in the middle";
    case "shield": return mine ? "keeps the pawns in front of your king" : "leaves their king with fewer pawns in front";
    case "kingFile": return mine ? "keeps the files by your king closed" : "opens a file towards their king";
    case "kingHeat": return mine ? "brings more pieces at their king" : "keeps their pieces away from your king";
    case "bishopPair": return mine ? "keeps your two bishops" : "takes away their two bishops";
    case "atHome": return mine ? (minus !== undefined ? `gets your ${role(d.otherwise, minus)} off the back row` : undefined) : (plus !== undefined ? `keeps their ${role(d.at, plus)} at home` : undefined);
    case "openFile": return mine ? (plus !== undefined ? `gets your rook the ${file(plus)}-file` : undefined) : (minus !== undefined ? `keeps their rook off the ${file(minus)}-file` : undefined);
    case "outpost": return mine ? (plus !== undefined ? `gets your ${role(d.at, plus)} to ${makeSquare(plus)}, where no pawn can chase it` : undefined) : (minus !== undefined ? `keeps their ${role(d.otherwise, minus)} out of ${makeSquare(minus)}` : undefined);
    case "farPassed": return mine ? "lets your passed pawn run" : "holds up their passed pawn";
    case "isolated": case "backward": return mine ? (minus !== undefined ? `spares you a weak pawn on ${makeSquare(minus)}` : undefined) : (plus !== undefined ? `leaves them a weak pawn on ${makeSquare(plus)}` : undefined);
    case "doubled": return mine ? "spares you doubled pawns" : "leaves them with doubled pawns";
    case "centre": return mine ? "keeps your pawns in the centre" : "stops them building a pawn centre";
    case "kingActive": return mine ? "brings your king into the game" : "keeps their king out of the game";
    case "minorRoom": case "rookRoom": {
      // the one piece it's about
      const each = (list: Item[], at: Chess) => { const m = new Map<string, number>(); for (const i of list) { const r = role(at, i.square); const key = r === "bishop" ? `bishop${((i.square! & 7) + (i.square! >> 3)) % 2}` : `${r}`; m.set(key, (m.get(key) ?? 0) + i.size); } return m; };
      const [g, b] = [each(d.good, d.at), each(d.bad, d.otherwise)];
      const top = [...g.keys()].filter((k) => b.has(k)).map((k) => ({ k, by: (g.get(k)! - b.get(k)!) * (mine ? 1 : -1) })).sort((x, y) => y.by - x.by)[0];
      if (!top || top.by < 3) return undefined;
      const which = top.k.replace(/\d/, "");
      return mine ? `gives your ${which}${which === "knight" || which === "rook" ? "s" : ""} more room` : `keeps ${my} ${which}${which === "knight" || which === "rook" ? "s" : ""} short of squares`;
    }
    default: return undefined;
  }
}
