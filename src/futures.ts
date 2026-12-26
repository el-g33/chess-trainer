// Why one move is better than another, for any move at all. A move is worth
// what it leads to, so this compares the two futures (after yours, after the
// better one) by asking Stockfish the same few questions every time:
//   won or lost   what falls in one future and not in the other
//   threat        what if they did nothing now? (what the better move is about to do)
//   prevents      what if they answered it as they answered yours? (why that no longer works)
//   plan          what if you did nothing after their answer? (what they're about to do, and whether the better move is ready for it)
//   prepares      which move of yours does the better one make possible? (it was unsafe, or blocked)
//   chases        which piece of theirs does it go after?
//   next          what is the step after it, that it needs to come first? (and what a gained move buys)
//   ledger        nothing falls: which thing on the board differs most, by what Stockfish's scores say it's worth
// Each answer says how much of the slip it explains; the biggest one is the reason. Pure.

import { attacks } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import type { Color, NormalMove, Role } from "chessops/types";
import { makeSquare, opposite, parseUci } from "chessops/util";

import { type Score, afterMove, isCastling } from "./coach";
import { type Item, type Term, items } from "./ledger";
import { passed, subject } from "./quietMove";
import { type Evaluation, winningChance } from "./review";
import { exchangeGain, forkOf, replyWins } from "./tactics";
import { checksItself, ideaOf, otherwise, withIdea } from "./winIdea";

export interface Look { score: Score; line?: string }
export interface Looks {
  played?: Look; // after your move
  better?: Look; // after the better one
  threat?: Look; // ...and they pass
  idle?: Look; // after your move, and they pass
  meets?: Look; // after the better move, and their answer to yours
  plan?: Look; // after your move and their answer, and you pass
}
export interface Reason { kind: "mate" | "falls" | "wins" | "threat" | "prevents" | "plan" | "prepares" | "chases" | "next" | "ledger"; words: string; share: number; term?: Term }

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
/** A run of captures on one square: what `side` came out ahead, the piece it was about, and what it paid. */
interface Haul { net: number; fall: Fall; paid?: Role }
function hauls(f: Future, side: Color, until: number): Haul[] {
  const out: Haul[] = [];
  const list = f.falls.filter((t) => t.ply < until);
  // (another capture can come in between, so a run needn't be move after move)
  const runs: Fall[][] = [];
  for (const t of list) {
    const open = runs.find((r) => r[0].square === t.square && t.ply - r[r.length - 1].ply <= 4);
    if (open) open.push(t); else runs.push([t]);
  }
  for (const run of runs) {
    const net = run.reduce((sum, t) => sum + (t.side === side ? -1 : 1) * VALUE[t.role], 0);
    const got = run.filter((t) => t.side !== side).sort((a, b) => VALUE[b.role] - VALUE[a.role])[0];
    const gave = run.filter((t) => t.side === side).sort((a, b) => VALUE[b.role] - VALUE[a.role])[0];
    // (one piece for another: only a clear one can be put in a few words)
    if (got && net >= 1 && (!gave || net >= 2)) {
      if (!gave) out.push({ net, fall: got });
      else if (Math.abs(net - (VALUE[got.role] - VALUE[gave.role])) <= 1) out.push({ net, fall: got, paid: gave.role });
    }
  }
  return out.sort((a, b) => b.net - a.net || a.fall.ply - b.fall.ply);
}
/** What `you` are up in material after so many moves. */
const worth = (f: Future, you: Color, ply: number) => f.falls.reduce((sum, t) => sum + (t.ply < ply ? (t.side === you ? -1 : 1) * VALUE[t.role] : 0), 0);
/** The first moment the better future is ahead in material, with nothing being taken, and stays ahead for a while. */
function settles(good: Future, worse: Future, you: Color): { ply: number; gap: number } | undefined {
  const quiet = (f: Future, i: number) => i <= f.end && i < f.moves.length && !f.falls.some((t) => t.ply === i);
  const gapAt = (i: number) => (quiet(good, i) && quiet(worse, i) ? worth(good, you, i) - worth(worse, you, i) : undefined);
  for (let i = 1; i <= 8; i++) {
    const gap = gapAt(i);
    if (gap === undefined || gap < 1) continue;
    const after = [1, 2, 3, 4].map((n) => gapAt(i + n)).filter((g): g is number => g !== undefined);
    if (after.length && after.every((g) => g >= 1)) return { ply: i, gap };
  }
  return undefined;
}
/** Where a future ends up in material: the last count that held for a while, with nothing being taken. */
function steady(f: Future, you: Color): number | undefined {
  const quiet: number[] = [];
  for (let i = 2; i <= f.end && i < f.moves.length; i++) if (!f.falls.some((t) => t.ply === i || t.ply === i - 1)) quiet.push(i);
  const last = quiet[quiet.length - 1];
  if (last === undefined) return undefined;
  const count = worth(f, you, last);
  const since = quiet.find((i) => quiet.filter((q) => q >= i).every((q) => worth(f, you, q) === count))!;
  return quiet.filter((q) => q >= since).length >= 2 ? last : undefined;
}
/** The difference in material between two futures as a player would say it: "a pawn", "the exchange", "a piece" (none when it isn't that plain). */
function amount(good: Future, i: number, worse: Future, j: number, you: Color): string | undefined {
  const count = (f: Future, ply: number, roles: Role[]) => f.falls.reduce((n, t) => n + (t.ply < ply && roles.includes(t.role) ? (t.side === you ? -1 : 1) : 0), 0);
  const by = (roles: Role[]) => count(good, i, roles) - count(worse, j, roles);
  const [pawns, minors, rooks, queens] = [by(["pawn"]), by(["knight", "bishop"]), by(["rook"]), by(["queen"])];
  if (queens) return undefined;
  if (!minors && !rooks) return pawns > 0 ? (pawns === 1 ? "a pawn" : pawns === 2 ? "two pawns" : pawns === 3 ? "three pawns" : undefined) : undefined;
  if (Math.abs(pawns) > 1) return undefined;
  const plus = pawns === 1 ? " and a pawn" : pawns === -1 ? " for a pawn" : "";
  return rooks === 1 && minors === -1 ? `the exchange${plus}` : rooks === 1 && !minors ? `a rook${plus}` : !rooks && minors === 1 ? `a piece${plus}` : undefined;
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
  return { played: a, better: b, threat: passed(b), idle: passed(a), ...(reply && b.isLegal(reply) ? { meets: afterMove(b, reply) } : {}), ...(reply && a.isLegal(reply) ? { plan: passed(afterMove(a, reply)) } : {}) };
}

/** Sentences that give no reason, or one true of many moves: the futures are asked instead. */
const EMPTY = /^The move was |something better to do\.$|a moment to act\.$|asked for more than that\.$|there was a (much )?better move\.$|something stronger\.$|hands over the advantage\.$|was the way to punish it\.$|^There was a better plan\.$|^The trouble is their answer: [^,]*\.$/;
const THIN = /better (diagonal|square)\.$|comes with check\.$|starts a walk .*\.$|into play\.$/;
/** A true but soft reason: said unless the futures give one that wins or saves something. */
const SOFT = /could have gone there first|would have (hit|challenged|taken the open|taken space|gone after|brought|had a home|kept|got) |(offers to swap|goes after|first, then|opens the way for|takes the open|makes room for|backs up|in from the edge|offered to swap) ?/;
const strong = (r: Reason) => (r.kind === "next" || r.kind === "prepares") ? r.share >= 0.7 : r.share >= 0.8 && (r.kind === "threat" ? /, (forking|winning|with checkmate)/.test(r.words) : ["mate", "falls", "wins", "prevents", "plan"].includes(r.kind) && !/^(stops|doesn't) /.test(r.words));
/** The things on the board plain enough to be the whole reason, when nothing falls. */
const SURE = new Set<Term>(["kingActive", "openFile", "bishopPair", "outpost"]);
const sentences = (text: string) => text.split(/(?<=\.) (?=[A-Z])/);

/** Do the coach's words on a slip leave out why the better move is better? */
export function lacksReason(text: string): boolean {
  const last = sentences(text).pop()!;
  return EMPTY.test(last) || THIN.test(last) || SOFT.test(last);
}

/** The same words, with the reason the two futures give (when they give one). */
export function withFuture(text: string, before: Chess, played: NormalMove, best: NormalMove | undefined, looks: Looks): string {
  if (!best || !lacksReason(text)) return text;
  const said = sentences(text);
  // (what differs on the board, when nothing falls, only fills a gap: it doesn't replace a small reason)
  const soft = !EMPTY.test(said[said.length - 1]) && !THIN.test(said[said.length - 1]);
  const top = reasons(before, played, best, looks).find((r) => soft ? strong(r) : (r.kind !== "ledger" ? true : EMPTY.test(said[said.length - 1]) && r.share >= 0.5 && SURE.has(r.term!)));
  if (!top) return text;
  const kept = said.filter((s, i) => !(soft && i === said.length - 1) && !EMPTY.test(s) && !THIN.test(s) && !/^Their last move was a slip/.test(s));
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
  const { better, played: mine, threat, idle, meets, plan } = looks;
  if (!better && afterMove(before, best).isCheckmate()) return [{ kind: "mate", share: 1.5, words: "is checkmate" }];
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
  // what falls in one and not in the other, at the first moment both have settled and it stays that way
  const gap = balance(good, you) - balance(worse, you);
  const sign = you === "white" ? 1 : -1;
  const down = better.score.cp === undefined || mine.score.cp === undefined ? undefined : sign * (better.score.cp - mine.score.cp);
  const when = settles(good, worse, you);
  // (a pawn isn't why a move is worth ten)
  if (when && (down === undefined || (down >= Math.max(50, 30 * when.gap) && down <= 500 * when.gap))) {
    const [up, lost] = [worth(good, you, when.ply), -worth(worse, you, when.ply)];
    // (how much of the slip that much material is worth)
    const share = Math.max(0.4, Math.min(1.2, down === undefined ? 1.2 : (100 * when.gap) / down));
    const keeps = lost >= 1 ? hauls(worse, them, when.ply).find((h) => Math.abs(h.net - lost) <= 1) : undefined;
    const wins = up >= 1 ? hauls(good, you, when.ply).find((h) => Math.abs(h.net - up) <= 1) : undefined;
    // (what the move itself takes comes first)
    const first = keeps && !(wins?.fall.ply === 0 && !wins.paid) && (!wins || keeps.net >= wins.net) ? keeps : undefined;
    if (first) {
      const { fall, paid } = first;
      const what = fall.role === "pawn" && !fall.still ? "a pawn" : `your ${naming(fall)}`;
      if (paid) give("falls", share, `keeps your ${fall.role}, which goes for a ${paid} otherwise`);
      else give("falls", share, what === "a pawn" ? "doesn't cost you a pawn" : `keeps ${what}, ${otherwise(ideaOf(before, `${uci(played)} ${mine.line}`, fall.ply))}`);
    } else if (wins) {
      const { fall, paid } = wins;
      if (paid) give("wins", share, `wins a ${fall.role} for a ${paid}`);
      else give("wins", share, fall.role === "pawn" && !fall.still ? "wins a pawn" : `wins their ${naming(fall)}${withIdea(ideaOf(before, `${uci(best)} ${better.line}`, fall.ply))}`);
    }
  }
  // ...or the count each one ends on, when they trade at different moments
  const [i, j] = [steady(good, you), steady(worse, you)];
  if (!out.some((r) => r.kind === "falls" || r.kind === "wins") && i !== undefined && j !== undefined) {
    const [mineThen, otherThen] = [worth(good, you, i), worth(worse, you, j)];
    const by = mineThen - otherThen;
    const words = by >= 1 && (down === undefined || down >= Math.max(50, 30 * by)) ? amount(good, i, worse, j, you) : undefined;
    // (and enough of the slip: a pawn isn't why a move is worth four)
    const share = down === undefined ? 1.1 : Math.min(1.1, (100 * by) / down);
    if (words && share >= 0.3) {
      // (which pawn, when only one that never moved falls in the one and not in the other)
      const only = (f: Future, ply: number, other: Future, side: Color) => {
        const list = words === "a pawn" ? f.falls.filter((t) => t.ply < ply && t.side === side && t.role === "pawn" && t.still && !other.falls.some((o) => o.square === t.square && o.side === side)) : [];
        return list.length === 1 && list[0].ply <= 6 ? `${makeSquare(list[0].square)} pawn` : undefined;
      };
      const [kept, won] = [only(worse, j, good, you), only(good, i, worse, them)];
      if (otherThen <= -by) give("falls", share, kept ? `keeps your ${kept}, which falls a few moves on otherwise` : `doesn't cost you ${words}`);
      else if (mineThen >= by) give("wins", share, won ? `wins their ${won} a few moves on` : `wins ${words} a few moves on`);
      else if (!words.includes(" for ")) give("wins", share, `leaves you ${words} better off`);
    }
  }
  // ...or what the captures on one square say, when the lines are too tangled to tell
  if (!out.some((r) => r.kind === "falls" || r.kind === "wins") && (down === undefined || down >= 50)) {
    const said = (role: Role, square: number) => (role === "pawn" ? `${makeSquare(square)} pawn` : role);
    const prize = isCastling(before, best) ? undefined : before.board.get(best.to);
    const answer = parseUci((mine.line ?? "").split(" ")[0]) as NormalMove | undefined;
    const hit = answer && a.isLegal(answer) && !isCastling(a, answer) ? a.board.get(answer.to) : undefined;
    const net = prize?.color === them ? exchangeGain(before, best) : 0;
    const cost = hit?.color === you ? replyWins(before, played, a, answer!) : 0;
    const part = (n: number) => Math.max(0.4, Math.min(1.2, down === undefined ? 1.2 : (100 * n) / down));
    // (all of it, not something for something)
    const small = (n: number) => down !== undefined && down > 500 * n;
    if (prize && !small(net) && best.to !== played.to && net >= VALUE[prize.role] && net >= cost) give("wins", part(net), `wins their ${said(prize.role, best.to)}`);
    else if (hit && !small(cost) && cost >= VALUE[hit.role] && !(b.isLegal(answer!) && exchangeGain(b, answer!) >= 1)) give("falls", part(cost), `keeps your ${said(hit.role, answer!.to)}, which falls otherwise`);
  }
  // about to do something
  const passes = threat && chance(threat) - chance(better);
  // (when you're well ahead the chances hardly move, so the score itself counts too)
  const up = threat?.score.cp !== undefined && better.score.cp !== undefined ? sign * (threat.score.cp - better.score.cp) : 0;
  if (threat && (passes! >= 8 || (passes! >= 4 && up >= 150))) {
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
      const what = mateFor(threat) ? "with checkmate to follow" : fork && fork.hits.length ? `${fork.check || fork.hits.length > 1 ? "forking" : "hitting"} ${bothOf([...(fork.check ? ["king"] : []), ...fork.hits.map((h) => h.role)])}` : balance(f, you) >= 1 && quick ? (target ? (prize.square === first.to ? "" : undefined) : prize.square === first.to ? undefined : `winning the ${naming(prize)}`) : undefined;
      if (what !== undefined) give("threat", fork && fork.hits.some((h) => VALUE[h.role] >= 5) ? 1.15 : fork && fork.hits.filter((h) => h.role !== "pawn").length > 1 ? 1.05 : Math.min(1.1, passes! / 20 + 0.3), `threatens ${target ? `to take their ${target.role === "pawn" ? `${makeSquare(first.to)} pawn` : `${target.role} on ${makeSquare(first.to)}`}` : name(start, first, you)}${what && `, ${what}`}`);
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
      const same = f.falls[0]?.ply === 0 && f.falls[0].side === them && f.falls[0].square === reply.to && VALUE[f.falls[0].role] <= gain + 1 ? f.falls[0] : undefined;
      const prize = same ?? biggest(lostBy(f, them), gain);
      if (mateFor(meets)) give("prevents", 1.1, `means ${said} would walk into checkmate`);
      else if (gain >= 1 && prize) give("prevents", 1, `means ${said} would lose ${prize.role === "pawn" ? `the ${naming(prize)}` : `${prize.role === "queen" ? "the" : "a"} ${prize.role}`}`);
    }
  }
  // what they're about to do after their answer, when the better move is ready for it
  if (reply && plan && reply.to !== best.to && a.isLegal(reply) && !isCastling(a, reply) && !a.board.get(reply.to) && chance(mine) - chance(plan) >= 8 && !(meets && chance(better) - chance(meets) > 5)) {
    const next = afterMove(a, reply);
    const theirs = turned(next, them);
    const hit = parseUci((plan.line ?? "").split(" ")[0]) as NormalMove | undefined;
    const target = hit && theirs.isLegal(hit) ? theirs.board.get(hit.to) : undefined;
    // (new since their answer, and it wins something)
    const goes = hit && target && attacks(next.board.get(reply.to)!, reply.to, next.board.occupied).has(hit.to) && !attacks(a.board.get(reply.from)!, reply.from, a.board.occupied).has(hit.to);
    if (hit && goes && target?.color === you && exchangeGain(theirs, hit) >= 1 && !(a.isLegal(hit) && exchangeGain(a, hit) >= 1)) {
      const ready = b.isLegal(reply) ? turned(afterMove(b, reply), them) : undefined;
      const stands = b.board.get(hit.to);
      const said = name(a, reply, you);
      const what = target.role === "pawn" ? `${makeSquare(hit.to)} pawn` : target.role;
      if (ready && stands?.color === you && stands.role === target.role && (!ready.isLegal(hit) || exchangeGain(ready, hit) < 1)) {
        const mover = b.board.get(best.to);
        const guards = mover && attacks(mover, best.to, b.board.occupied).has(hit.to) && !attacks(before.board.get(best.from)!, best.from, before.board.occupied).has(hit.to);
        give("plan", Math.min(1, (chance(mine) - chance(plan)) / 20 + 0.2), guards ? `guards your ${what}, which ${said} goes after` : `is ready for ${said}, which goes after your ${what}`);
      }
    }
  }
  // what it makes possible: a move that was blocked or unsafe before, and is the next one
  const lines = [threat?.line?.split(" ")[0], better.line?.split(" ")[1]].filter((x, i, l): x is string => !!x && l.indexOf(x) === i);
  for (const text of lines) {
    const next = parseUci(text) as NormalMove;
    const start = turned(b, you);
    const piece = start.board.get(next.from);
    if (!piece || b.isCheck() || !start.isLegal(next) || isCastling(start, next) || next.from === best.to || start.board.get(next.to) || before.board.get(next.from)?.role !== piece.role) continue;
    const blocked = !before.isLegal(next);
    if (blocked ? !before.isCheck() : losesPiece(before, next) && !losesPiece(start, next)) { const why = purpose(start, next); give("prepares", why ? 0.7 : 0.6, `${blocked ? "makes way for" : "prepares"} ${name(start, next, you)}${why ? `, ${why}` : ""}`); break; }
  }
  // the piece it goes after
  if (threat && passes! >= 5 && !b.isCheck() && before.board.get(best.to)?.color !== them) {
    const start = turned(b, you);
    const next = parseUci((threat.line ?? "").split(" ")[0]) as NormalMove | undefined;
    const target = next && start.isLegal(next) ? start.board.get(next.to) : undefined;
    const mover = next && start.board.get(next.from);
    if (next && mover && target?.color === them && target.role !== "pawn" && next.from === best.to && exchangeGain(start, next) >= 0 && next.to !== best.to && !before.isLegal({ from: best.from, to: next.to })) give("chases", 0.65, target.role === mover.role ? `offers to swap ${mover.role}s` : `goes after their ${target.role} on ${makeSquare(next.to)}`);
    else if (next && mover && !target && !isCastling(start, next)) {
      const then = afterMove(start, next);
      const big = [...attacks(mover, next.to, then.board.occupied).intersect(then.board[them])].map((s) => ({ s, role: then.board.get(s)!.role })).filter((x) => x.role !== "king" && VALUE[x.role] > VALUE[mover.role] && VALUE[x.role] >= 5 && !attacks(mover, next.from, start.board.occupied).has(x.s))[0];
      if (big && !before.isLegal(next)) give("chases", 0.65, `threatens ${name(start, next, you)}, hitting their ${big.role}`);
    }
  }
  // the same piece's next step, which it couldn't take in one go
  const onward = parseUci((threat?.line ?? "").split(" ")[0]) as NormalMove | undefined;
  if (onward && threat && !b.isCheck() && onward.from === best.to && passes! >= 2 && idle?.line?.split(" ")[0] !== uci(onward)) {
    const start = turned(b, you);
    const why = start.isLegal(onward) && !before.isLegal({ from: best.from, to: onward.to }) && !losesPiece(start, onward) ? purpose(start, onward) : undefined;
    if (why) give("next", 0.75, `gets ready for ${name(start, onward, you)}, ${why}`);
  }
  // it hits something, and the move that gains is worth having
  const [away, after] = (better.line ?? "").split(" ").map((x) => parseUci(x) as NormalMove | undefined);
  const chased = away && b.isLegal(away) && !b.isCheck() && !b.board.get(away.to) ? b.board.get(away.from) : undefined;
  if (chased && after && chased.role !== "pawn" && chased.role !== "king") {
    const mover = b.board.get(best.to);
    const hits = mover && attacks(mover, best.to, b.board.occupied).has(away!.from) && !attacks(before.board.get(best.from)!, best.from, before.board.occupied).has(away!.from) && exchangeGain(turned(b, you), { from: best.to, to: away!.from }) >= 1;
    const start = afterMove(b, away!);
    const why = hits && start.isLegal(after) && !losesPiece(start, after) ? (isCastling(start, after) || takes(start, after) ? "" : purpose(start, after)) : undefined;
    const again = why && attacks(start.board.get(after.from)!, after.to, afterMove(start, after).board.occupied).has(away!.to) && why.endsWith(chased.role);
    if (why !== undefined) give("next", 0.85, start.board.get(after.to) && !isCastling(start, after) ? `hits their ${chased.role}, then ${after.from === best.to ? "" : `your ${start.board.get(after.from)!.role} `}${name(start, after, you).replace(/^\w+ /, "")}` : `hits their ${chased.role}, and ${name(start, after, you)} comes next${why && `, ${again ? "hitting it again" : why}`}`);
  }
  // nothing falls: what differs most on the board, at rest
  if (Math.abs(gap) < 1) {
    const diff = compare(good, worse, you);
    const cp = (look: Look) => (look.score.cp ?? 0) * (you === "white" ? 1 : -1);
    const need = Math.max(25, 0.3 * Math.min(300, cp(better) - cp(mine)));
    for (const d of diff) if (d.worth >= need) { const words = say(d); if (words) give("ledger", Math.min(1, d.worth / Math.max(60, cp(better) - cp(mine))), words, d.term); }
  }
  // (on a tie, what's won or lost says it best)
  const first = (r: Reason) => (r.kind === "mate" ? 2 : r.kind === "wins" || r.kind === "falls" ? 1 : 0);
  return out.sort((x, y) => y.share - x.share || first(y) - first(x));
}

const uci = (m: NormalMove) => `${makeSquare(m.from)}${makeSquare(m.to)}${m.promotion ? { knight: "n", bishop: "b", rook: "r", queen: "q", pawn: "", king: "" }[m.promotion] : ""}`;
function turned(position: Chess, side: Color): Chess {
  const copy = position.clone();
  copy.turn = side;
  copy.epSquare = undefined;
  return copy;
}

/** Does it take something worth taking: a pawn or a piece for nothing, or a fair swap for a piece (not back on a square they just took on)? */
function takes(from: Chess, move: NormalMove): boolean {
  const target = from.board.get(move.to);
  return !!target && target.color !== from.turn && exchangeGain(from, move) >= (target.role === "pawn" ? 1 : 0);
}
/** Could they simply take the piece that moved? */
function losesPiece(from: Chess, move: NormalMove): boolean {
  const then = afterMove(from, move);
  return [...then.board[then.turn]].map((f) => ({ from: f, to: move.to })).some((m) => then.isLegal(m) && exchangeGain(then, m) >= 1);
}
/** What a quiet move does that anyone can point at on the board, as the end of a sentence (none when there's nothing plain). */
export function purpose(from: Chess, move: NormalMove): string | undefined {
  if (from.board.get(move.to) || isCastling(from, move)) return undefined;
  const piece = from.board.get(move.from)!;
  const you = piece.color;
  const them = opposite(you);
  const then = afterMove(from, move);
  if (then.isCheck()) return undefined;
  const now = attacks(piece, move.to, then.board.occupied);
  const was = attacks(piece, move.from, from.board.occupied);
  const fresh = [...now.intersect(then.board[them])].filter((s) => !was.has(s)).map((s) => ({ s, role: then.board.get(s)!.role })).filter((x) => x.role !== "king").sort((x, y) => VALUE[y.role] - VALUE[x.role]);
  // (a piece that has to move: worth more, or left with nothing guarding it)
  const hit = fresh.find((x) => x.role !== "pawn" && (VALUE[x.role] > VALUE[piece.role] + (piece.role === "knight" || piece.role === "bishop" ? 1 : 0) || exchangeGain(turned(then, you), { from: move.to, to: x.s }) >= 1));
  if (hit) return piece.role === "pawn" ? `chasing their ${hit.role}` : `hitting their ${hit.role}`;
  const file = move.to & 7;
  const theirPawns = [...then.board.pieces(them, "pawn")];
  const rank = (s: number) => (you === "white" ? s >> 3 : 7 - (s >> 3));
  if (piece.role === "pawn") {
    if (!theirPawns.some((q) => Math.abs((q & 7) - file) <= 1 && rank(q) > rank(move.to)) && rank(move.to) >= 4) return "pushing your passed pawn";
    if (fresh.length) return `breaking against their ${makeSquare(fresh[0].s)} pawn`;
  }
  if (piece.role === "rook" && file !== (move.from & 7) && ![...then.board.pawn].some((q) => (q & 7) === file)) return `taking the open ${"abcdefgh"[file]}-file`;
  if (piece.role === "knight" && items(then, you).some((i) => i.term === "outpost" && i.square === move.to)) return "where no pawn can chase it";
  const loose = fresh.find((x) => x.role === "pawn" && exchangeGain(turned(then, you), { from: move.to, to: x.s }) >= 1);
  return loose ? `going after their ${makeSquare(loose.s)} pawn` : undefined;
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
