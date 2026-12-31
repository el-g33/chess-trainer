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
//   taken         why can't they just take it? (what you play if they do)
//   room          what it leaves free, gets away, or keeps them out of
//   gain          what hitting, swapping or bringing out a piece gets you (time won, a piece sent home, a square denied)
//   ledger        nothing falls: which thing on the board differs most, by what Stockfish's scores say it's worth
// Each answer says how much of the slip it explains; the biggest one is the reason. Pure.

import { attacks } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import type { Color, NormalMove, Role } from "chessops/types";
import { makeSquare, opposite, parseUci, parseSquare } from "chessops/util";

import { type Score, afterMove, isCastling } from "./coach";
import { type Item, type Term, items } from "./ledger";
import { passed, subject, wasComing } from "./quietMove";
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
  defend?: Look; // after your move and their answer: your best defences (src/otherLines.ts)
  win?: Look; // after the better move and their answer: how you go on
}
export interface Reason { kind: "mate" | "falls" | "wins" | "threat" | "prevents" | "plan" | "prepares" | "chases" | "next" | "taken" | "room" | "gain" | "ledger"; words: string; share: number; term?: Term }

const VALUE: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 };
/** Centipawns each thing is worth, learnt from Stockfish's scores of 24,000 quiet positions. */
export const WORTH: Partial<Record<Term, number>> = { bishopPair: 63, castled: 75, shield: 9, kingFile: -29, kingHeat: 5, minorRoom: 10.6, rookRoom: 6.7, atHome: -30, openFile: 30, outpost: 36, farPassed: 25, isolated: -15, doubled: -11, backward: -31, centre: 15, kingActive: 27 };

export interface Fall { side: Color; role: Role; square: number; ply: number; still: boolean } // (still: it never moved in the line)
export interface Future { moves: NormalMove[]; at: Chess[]; end: number; falls: Fall[] }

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
export interface Haul { net: number; fall: Fall; paid?: Role }
export function hauls(f: Future, side: Color, until: number): Haul[] {
  const out: Haul[] = [];
  // (taken back the very next move: that's part of it)
  const list = f.falls.filter((t) => t.ply < until || (t.ply === until && f.falls.some((x) => x.ply === until - 1 && x.square === t.square)));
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
export const worth = (f: Future, you: Color, ply: number) => f.falls.reduce((sum, t) => sum + (t.ply < ply ? (t.side === you ? -1 : 1) * VALUE[t.role] : 0), 0);
/** The first moment the better future is ahead in material, with nothing being taken, and stays ahead for a while. */
export function settles(good: Future, worse: Future, you: Color): { ply: number; gap: number } | undefined {
  const quiet = (f: Future, i: number) => i <= f.end && i < f.moves.length && !f.falls.some((t) => t.ply === i);
  const gapAt = (i: number) => (quiet(good, i) && quiet(worse, i) ? worth(good, you, i) - worth(worse, you, i) : undefined);
  let first: { ply: number; gap: number } | undefined;
  for (let i = 1; i <= 8; i++) {
    const gap = gapAt(i);
    if (gap === undefined || gap < 1) continue;
    const after = [1, 2, 3, 4].map((n) => gapAt(i + n)).filter((g): g is number => g !== undefined);
    if (!after.length) continue;
    if (!first) {
      if (after.every((g) => g >= 1)) first = { ply: i, gap };
      // (a pawn on the way to a rook: the rook is what it's about)
    } else if (first.gap < 3 && i <= first.ply + 2 && gap >= first.gap + 2 && after.every((g) => g >= gap - 1)) first = { ply: i, gap };
  }
  return first;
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
export function questions(before: Chess, played: NormalMove, best: NormalMove, reply: NormalMove | undefined, answer?: NormalMove): Partial<Record<keyof Looks, Chess>> {
  const a = afterMove(before, played);
  const b = afterMove(before, best);
  return { played: a, better: b, threat: passed(b), idle: passed(a), ...(reply && b.isLegal(reply) ? { meets: afterMove(b, reply) } : {}), ...(reply && a.isLegal(reply) ? { plan: passed(afterMove(a, reply)), defend: afterMove(a, reply) } : {}), ...(answer && b.isLegal(answer) ? { win: afterMove(b, answer) } : {}) };
}

/** Sentences that give no reason, or one true of many moves: the futures are asked instead. */
const EMPTY = /^The move was |something better to do\.$|a moment to act\.$|asked for more than that\.$|there was a (much )?better move\.$|something stronger\.$|hands over the advantage\.$|was the way to punish it\.$|^There was a better plan\.$|^The trouble is their answer: [^,]*\.$/;
const THIN = /better (diagonal|square)\.$|comes with check\.$|starts a walk .*\.$|into play\.$| develops (your|their) \w+\.$/;
/** A true but soft reason: said unless the futures give one that wins or saves something. */
const SOFT = /could have gone there first|would have (hit|challenged|taken the open|taken space|gone after|brought|developed|had a home|kept|got) |(offers to (?:swap|trade)|goes after|first, then|opens the way for|takes the open|makes room for|backs up|in from the edge|offered to swap) ?/;
const strong = (r: Reason) => ["next", "prepares", "taken", "gain"].includes(r.kind) ? r.share >= 0.7 : r.share >= (r.kind === "wins" || r.kind === "falls" ? 0.6 : 0.8) && (r.kind === "threat" ? /, (forking|winning|with checkmate)/.test(r.words) : ["mate", "falls", "wins", "prevents", "plan"].includes(r.kind) && !/^(stops|doesn't) /.test(r.words));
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
  if (!best) return text;
  const wrong = looks.better && looks.played ? misplaced(text, before, played, best, looks.better.line, looks.played.line) : undefined;
  if (wrong) return putRight(wrong, before, played, best, looks) ?? text;
  if (!lacksReason(text)) return text;
  const said = sentences(text);
  // (what differs on the board, when nothing falls, only fills a gap: it doesn't replace a small reason)
  const soft = !EMPTY.test(said[said.length - 1]) && !THIN.test(said[said.length - 1]);
  const order = /^Right idea, wrong order: (.*) first, then your move\.$/.exec(said[said.length - 1]);
  if (order) {
    const why = reasons(before, played, best, looks).find((r) => r.kind !== "ledger" && r.share >= 0.6 && !/^doesn't |^stops [^,]*$/.test(r.words));
    const words = why && `Right idea, wrong order: ${order[1]} first, because it ${why.words}.`;
    return words && words.length <= 146 ? [...said.slice(0, -1), words].join(" ") : text;
  }
  // (their plan has been said already: no need to say it's stopped)
  const planned = /their plan: |lets them play /.test(text);
  const top = reasons(before, played, best, looks).filter((r) => !(planned && /^(stops|gets there) /.test(r.words))).find((r) => soft ? strong(r) : (r.kind !== "ledger" ? true : EMPTY.test(said[said.length - 1]) && r.share >= 0.5 && SURE.has(r.term!)));
  // (a small reason stays, with something you can point at added to it)
  if (!top && soft && !/^(That trade|This lets|This doesn't|Your own)/.test(said[said.length - 1]) && /^(?:.* would have |Castling )|(goes after|offers to (?:swap|trade)|opens the way|makes room)/.test(said[said.length - 1])) {
    const last = said[said.length - 1];
    const more = reasons(before, played, best, looks).find((r) => (r.kind === "wins" || r.kind === "falls" ? r.share >= 0.4 : r.kind === "ledger" ? r.share >= 0.7 && ["bishopPair", "openFile", "outpost"].includes(r.term!) : ["prepares", "next", "room", "taken", "gain"].includes(r.kind)) && !/^(stops|prepares) [^,]*$/.test(r.words) && !(/makes room for/.test(last) && r.kind === "prepares") && !(/behind your/.test(last) && /behind your/.test(r.words)) && !(/kept (the queens|their)/.test(last) && r.kind === "room"));
    if (more && !planned) {
      // (the same thing said twice: once is enough)
      const spot = / their ([a-h][1-8]) pawn/.exec(more.words)?.[1];
      const words = spot && last.includes(spot) ? `${subject(before, best, before.turn)} was better: it ${more.words}.` : `${last} It also ${more.words.replace(/^doesn't cost you/, "saves you")}.`;
      const all = [...said.slice(0, -1).filter((s) => !EMPTY.test(s) && !THIN.test(s)), words].join(" ");
      return all.length <= 146 ? all : words.length <= 146 ? words : text;
    }
  }
  if (!top) {
    // (nothing to add but which piece should take)
    const [role, other] = [before.board.get(best.from)?.role, before.board.get(played.from)?.role];
    const same = best.to === played.to && before.board.get(best.to) && best.from !== played.from && !isCastling(before, best);
    const near = EMPTY.test(said[said.length - 1]) && looks.better && looks.played && winningChance(looks.better.score, before.turn) - winningChance(looks.played.score, before.turn) <= 10;
    if (near && !same) {
      const words = `${subject(before, best, before.turn)} was a little more accurate.`;
      return [...said.filter((s) => !EMPTY.test(s) && !THIN.test(s)), words].join(" ");
    }
    return same && !soft && role !== other ? [...said.filter((s) => !EMPTY.test(s) && !THIN.test(s)), `Better to take with the ${role}.`].join(" ") : text;
  }
  const kept = said.filter((s, i) => !(soft && i === said.length - 1) && !EMPTY.test(s) && !THIN.test(s) && !/^Their last move was a slip/.test(s));
  const words = `${subject(before, best, before.turn)} was better: it ${top.words}.`;
  const all = [...kept, words].join(" ");
  return all.length > 146 ? words : all;
}

/** Castling: where the rook comes from, and where it goes. */
export const castled = (m: NormalMove): [number, number] => (m.to > m.from ? [m.from | 7, (m.from & ~7) + 5] : [m.from & ~7, (m.from & ~7) + 3]);

/** What a side lost for nothing in a line, swaps crossed off square by square ("a pawn": this one). */
export function lostOutright(f: Future, side: Color): Fall[] {
  const left = [...f.falls];
  for (let i = 0; i < left.length; i++) {
    const back = left.findIndex((t, j) => j > i && t.side !== left[i].side && t.square === left[i].square && t.ply - left[i].ply <= 5 && Math.abs(VALUE[t.role] - VALUE[left[i].role]) < 1);
    if (back > 0) { left.splice(back, 1); left.splice(i--, 1); }
  }
  // (something of theirs went too: no telling what was won for what)
  return left.some((t) => t.side !== side) ? [] : left;
}

/** Where each piece that gets taken in a line stood before it. */
export function fates(before: Chess, f: Future): (Fall & { from: number })[] {
  const at = new Map<number, number>();
  for (const s of before.board.occupied) at.set(s, s);
  const out: (Fall & { from: number })[] = [];
  f.moves.forEach((m, ply) => {
    const fall = f.falls.find((t) => t.ply === ply);
    // (en passant: the pawn stood beside)
    const stood = fall && !f.at[ply].board.get(m.to) ? (m.from & ~7) | (m.to & 7) : m.to;
    if (fall && at.has(stood)) out.push({ ...fall, from: at.get(stood)! });
    if (stood !== m.to) at.delete(stood);
    // (a pawn that became a queen isn't any piece you have now)
    if (m.promotion) at.delete(m.to);
    else if (isCastling(f.at[ply], m)) {
      const [rook, lands] = castled(m);
      at.set(lands, at.get(rook) ?? rook);
      at.delete(rook);
      at.set((m.from & ~7) + (m.to > m.from ? 6 : 2), at.get(m.from) ?? m.from);
    } else at.set(m.to, at.get(m.from) ?? m.from);
    at.delete(m.from);
  });
  return out;
}
const PIECE = "(?:([a-h][1-8]) )?(pawn|knight|bishop|rook|queen)(?: on ([a-h][1-8]))?";
const LOST = new RegExp(`(?:You left your|drops your|costs your|loses your) ${PIECE}`);
const WON = new RegExp(`(?:would have|could have) won their ${PIECE}`);
/** What the coach's words get wrong: both moves take the same piece ("take"), or the piece you're
 *  said to have lost, or missed, falls whichever you play. */
interface Wrong { kind: "take" | "lost" | "won"; fall?: Fall & { from: number } }
export function misplaced(text: string, before: Chess, played: NormalMove, best: NormalMove | undefined, better: string | undefined, mine: string | undefined): Wrong | undefined {
  if (!best || better === undefined || mine === undefined || isCastling(before, best) || isCastling(before, played)) return undefined;
  const [lost, won] = [LOST.exec(text), WON.exec(text)];
  if (won && best.to === played.to && before.board.get(best.to)?.role === won[2] && !/(fork|pin|skewer|starting)/.test(text)) return { kind: "take" };
  const said = lost ?? won;
  if (!said) return undefined;
  const side = lost ? before.turn : opposite(before.turn);
  const [worse, good] = [future(before, `${uci(played)} ${mine}`), future(before, `${uci(best)} ${better}`)];
  const square = said[1] ?? said[3];
  // (swapped for as much, or taken back: a trade, not a loss)
  const free = (f: Future, t: Fall) => t.ply < f.moves.length - 1 && !f.falls.some((x) => x.side !== side && x.square === t.square && Math.abs(x.ply - t.ply) === 1 && VALUE[x.role] >= VALUE[t.role] - 0.5);
  const [here, there] = lost ? [worse, good] : [good, worse];
  const one = fates(before, here).find((t) => t.side === side && t.role === said[2] && (!square || makeSquare(t.square) === square || makeSquare(t.from) === square));
  const too = one && free(here, one) ? fates(before, there).find((t) => t.from === one.from && t.side === side && t.ply <= one.ply + 2) : undefined;
  return too && free(there, too) ? { kind: lost ? "lost" : "won", fall: too } : undefined;
}
/** ...put right, from the two futures (the old words stay when they give nothing better). */
function putRight(wrong: Wrong, before: Chess, played: NormalMove, best: NormalMove, looks: Looks): string | undefined {
  const spot = wrong.fall && makeSquare(wrong.fall.from);
  const taken = wrong.kind === "take" ? before.board.get(best.to)!.role : wrong.kind === "won" ? wrong.fall!.role : undefined;
  const all = reasons(before, played, best, looks).filter((x) => x.kind !== "ledger" && x.kind !== "room" && x.share >= 0.6 && (/with checkmate/.test(x.words) || !(taken && x.words.includes(`wins their ${taken}`)) && !(spot && x.words.includes(spot))) && !/ would (lose|cost them) | a few moves on$/.test(x.words));
  const said = subject(before, best, before.turn);
  if (wrong.kind === "take") {
    const [role, other] = [before.board.get(best.from)!.role, before.board.get(played.from)!.role];
    const why = all.find((x) => x.kind !== "prepares" || x.words.includes(","));
    return `Better to take with the ${role === other ? `${role} on ${makeSquare(best.from)}` : role}${why ? `: it ${why.words}` : ""}.`;
  }
  if (wrong.kind === "won") return all.length ? `${said} was better: it ${all[0].words}.` : undefined;
  const fall = wrong.fall!;
  const you = before.turn;
  const [good, worse] = [future(before, `${uci(best)} ${looks.better!.line ?? ""}`), future(before, `${uci(played)} ${looks.played!.line ?? ""}`)];
  const start = `Your ${fall.role === "pawn" ? `${spot} pawn` : fall.role} falls either way, but ${said.replace(/^./, (c) => c.toLowerCase())}`;
  const prize = before.board.get(best.to);
  if (prize && fall.from === best.from && fall.ply === 1) return `Your ${fall.role} falls either way, but it could take their ${prize.role} with it.`;
  // what it gets for it, that yours doesn't (nothing else going the other way)
  const end = steady(good, you);
  const back = end !== undefined && worth(good, you, end) >= -0.5
    ? good.falls.find((t) => t.side !== you && t.ply > 0 && t.ply <= fall.ply + 5 && t.ply < end && VALUE[t.role] >= VALUE[fall.role] - 0.5
      && !worse.falls.some((w) => w.side !== you && w.square === t.square && w.role === t.role)
      && !good.falls.some((u) => u.side === you && u.ply !== fall.ply && Math.abs(u.ply - t.ply) <= 1)) : undefined;
  if (back) return `${start} wins their ${naming(back)} back, so you lose nothing overall.`;
  const top = all.find((x) => x.kind !== "falls");
  const words = top && `${start} was better: it ${top.words}.`;
  if (words && words.length <= 146) return words;
  return winningChance(looks.better!.score, you) - winningChance(looks.played!.score, you) <= 10 ? `${start} was a little more accurate.` : undefined;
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
  // a pawn about to queen, taken in time
  const runner = isCastling(before, best) ? undefined : before.board.get(best.to);
  if (runner?.role === "pawn" && runner.color === them && best.to !== played.to && best.to >> 3 === (them === "white" ? 6 : 1) && (exchangeGain(before, best) >= 1 || worse.moves.some((m) => m.from === best.to && m.promotion))) give("prevents", 1.2, `takes their ${makeSquare(best.to)} pawn before it can queen`);
  // what the captures on one square say: a piece taken, or lost, on the spot
  const direct = (least: number) => {
    if (out.some((r) => r.kind === "falls" || r.kind === "wins") || (down !== undefined && down < 50)) return;
    const said = (role: Role, square: number) => (role === "pawn" ? `${makeSquare(square)} pawn` : role);
    const prize = isCastling(before, best) ? undefined : before.board.get(best.to);
    const answer = parseUci((mine.line ?? "").split(" ")[0]) as NormalMove | undefined;
    const hit = answer && a.isLegal(answer) && !isCastling(a, answer) ? a.board.get(answer.to) : undefined;
    const net = prize?.color === them ? exchangeGain(before, best) : 0;
    const cost = hit?.color === you ? replyWins(before, played, a, answer!) : 0;
    const part = (n: number) => Math.max(0.4, Math.min(1.2, down === undefined ? 1.2 : (100 * n) / down));
    // (all of it, not something for something)
    const small = (n: number) => down !== undefined && down > 500 * n;
    if (prize && net >= least && !small(net) && best.to !== played.to && net >= VALUE[prize.role] && net >= cost) give("wins", part(net), `wins their ${said(prize.role, best.to)}`);
    else if (hit && cost >= least && !small(cost) && cost >= VALUE[hit.role] && !(b.isLegal(answer!) && exchangeGain(b, answer!) >= 1)) give("falls", part(cost), `keeps your ${said(hit.role, answer!.to)}, which falls otherwise`);
  };
  direct(3);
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
  direct(0);
  // about to do something
  const passes = threat && chance(threat) - chance(better);
  // (when you're well ahead the chances hardly move, so the score itself counts too)
  const up = threat?.score.cp !== undefined && better.score.cp !== undefined ? sign * (threat.score.cp - better.score.cp) : 0;
  // (a piece they take straight back threatens nothing)
  const back = !!before.board.get(best.to) && (better.line ?? "").split(" ")[0].slice(2, 4) === makeSquare(best.to);
  if (threat && !back && (passes! >= 8 || (passes! >= 4 && up >= 150))) {
    const start = turned(b, you);
    const f = future(start, threat.line);
    const first = f.moves[0];
    const same = idle?.line?.split(" ")[0] === threat.line?.split(" ")[0];
    // (new: not a capture that was there already, nor just taking back)
    const target = first && start.board.get(first.to);
    // (nor a take you had all along, by another piece at the same price)
    const all = first && target && first.from !== best.to && before.isLegal(first) && before.board.get(first.to)?.role === target.role && exchangeGain(before, first) >= exchangeGain(start, first) && !(b.board.get(best.to) && attacks(b.board.get(best.to)!, best.to, b.board.occupied).has(first.to)) && !mateFor(threat);
    const could = all || (first && before.isLegal(first) && (target ? exchangeGain(before, first) >= 1 : forkOf(before, first)));
    // (two of the same looking at each other: an offer to swap)
    const swap = first && target && first.from === best.to && target.role === start.board.get(first.from)?.role && target.role !== "pawn" && attacks(target, first.to, start.board.occupied).has(first.from);
    if (first && !could && !swap && !(target && first.to === best.to) && !(same && chance(idle!) >= chance(threat) - 5)) {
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
    const loot = a.board.get(reply.to);
    // ("taking your c5 pawn", not "pawn takes your c5 pawn")
    const said = loot ? `taking your ${loot.role === "pawn" ? `${makeSquare(reply.to)} pawn` : loot.role}` : name(a, reply, you);
    // (stepping out of your check isn't a plan to stop)
    if (!b.isLegal(reply)) { if (wasComing(before, reply) && !b.isCheck() && !a.isCheck() && b.board.get(reply.from)?.color === them) give("prevents", 0.7, `stops ${loot ? `their ${a.board.get(reply.from)!.role} ` : ""}${said}`); }
    // (when doing nothing loses as much, it's the threat, not the answer)
    else if (meets && chance(meets) - chance(better) >= 5 && !(threat && chance(threat) >= chance(meets) - 5 && passes! >= 25)) {
      const f = future(afterMove(b, reply), meets.line);
      const gain = balance(f, you) + (b.board.get(reply.to) ? -VALUE[b.board.get(reply.to)!.role] : 0) + (before.board.get(best.to)?.color === them ? VALUE[before.board.get(best.to)!.role] : 0);
      const same = f.falls[0]?.ply === 0 && f.falls[0].side === them && f.falls[0].square === reply.to && VALUE[f.falls[0].role] <= gain + 1 ? f.falls[0] : undefined;
      const prize = same ?? biggest(lostBy(f, them), gain);
      // (the plainest way to put it: the better move guards the square they need, and would take there; one that takes something has more to it)
      const taken = f.moves[0]?.from === best.to && f.moves[0].to === reply.to && !isCastling(before, best) && !before.board.get(best.to) && !b.board.get(reply.to) && ![...a.board[you]].some((from) => attacks(a.board.get(from)!, from, a.board.occupied).has(reply.to));
      if (taken) {
        const check = worse.at[2]?.isCheck() ? " check" : "";
        const loot = worse.falls.find((t) => t.ply === 3 && t.side === you && worse.moves[3].from === reply.to && lostBy(worse, you).includes(t) && a.board.get(t.square)?.role === t.role);
        const falls = loot && !f.falls.some((t) => t.side === you && t.square === loot.square);
        give("prevents", 1.05, `guards ${makeSquare(reply.to)}, so ${said}${check} no longer ${falls ? `wins your ${naming(loot)}` : "works"}`);
      }
      if (mateFor(meets)) give("prevents", 1.1, `means ${said} would walk into checkmate`);
      else if (gain >= 1 && prize && !(before.board.get(best.to) && f.moves[0]?.from === best.to && f.moves[0].to === reply.to)) give("prevents", 1, `means ${said} would lose ${prize.role === "pawn" ? (prize.square === reply.to && a.board.get(reply.from)!.role === "pawn" && prize === same ? "the pawn" : `the ${naming(prize)}`) : `${prize.role === "queen" ? "the" : "a"} ${prize.role}`}`);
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
    if (next && mover && target?.color === them && target.role !== "pawn" && next.from === best.to && exchangeGain(start, next) >= 0 && next.to !== best.to && !before.isLegal({ from: best.from, to: next.to })) give("chases", 0.65, target.role === mover.role ? `offers to trade ${mover.role}s` : `goes after their ${target.role} on ${makeSquare(next.to)}`);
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
    const why = start.isLegal(onward) && !before.isLegal({ from: best.from, to: onward.to }) && !losesPiece(start, onward) && uci(onward) !== uci(played) ? purpose(start, onward) : undefined;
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
  const taking = parseUci((better.line ?? "").split(" ")[0]) as NormalMove | undefined;
  const answer = parseUci((better.line ?? "").split(" ")[1]) as NormalMove | undefined;
  // they can take it, and there's an answer to that
  if (taking && answer && taking.to === best.to && b.isLegal(taking) && !isCastling(before, best)) {
    const start = afterMove(b, taking);
    const why = start.isLegal(answer) && !isCastling(start, answer) ? strikes(start, answer) : undefined;
    const back = before.board.get(best.to)?.color === them;
    if (why) give("taken", 0.7, `works because if their ${b.board.get(taking.from)!.role} takes ${back ? "back" : "it"}, ${start.board.get(answer.to) ? `your ${answer.to === best.to ? `${start.board.get(answer.from)!.role} takes back` : `${name(start, answer, you)} next`}` : `${name(start, answer, you)}${why.startsWith("where") ? "" : " comes next"}`}, ${why}`);
  }
  if (reply && a.isLegal(reply) && !isCastling(a, reply)) {
    const taker = a.board.get(reply.from)!;
    // the piece they'd take has moved away
    const gone = reply.to === best.from && before.board.get(best.from)?.color === you ? before.board.get(best.from)!.role : undefined;
    if (gone === "queen" && taker.role === "queen") { if (chance(better) <= 60) give("room", 0.6, "keeps the queens on"); }
    else if (gone && !before.board.get(best.to) && (exchangeGain(a, reply) >= 1 || gone !== "pawn")) give("room", 0.6, `gets your ${gone} away from their ${taker.role}`);
    // a square their piece wants, that yours now covers
    const mover = b.board.get(best.to);
    if (mover && !a.board.get(reply.to) && !isCastling(before, best) && attacks(mover, best.to, b.board.occupied).has(reply.to) && !attacks(before.board.get(best.from)!, best.from, before.board.occupied).has(reply.to)
      && (taker.role === "king" || (VALUE[mover.role] < VALUE[taker.role] || exchangeGain(turned(afterMove(turned(b, them), reply), you), { from: best.to, to: reply.to }) >= 1)) && turned(b, them).board.get(reply.from)?.role === taker.role) give("room", 0.65, `keeps their ${taker.role} out of ${makeSquare(reply.to)}`);
    // their answer comes with check only after yours
    if (afterMove(a, reply).isCheck() && b.isLegal(reply) && !afterMove(b, reply).isCheck()) give("room", 0.6, `means ${a.board.get(reply.to) ? `taking your ${a.board.get(reply.to)!.role === "pawn" ? `${makeSquare(reply.to)} pawn` : a.board.get(reply.to)!.role}` : name(a, reply, you)} won't come with check`);
  }
  // the square your other piece needs next, which yours sat on
  if (taking && answer && b.isLegal(taking) && answer.to === played.to && answer.from !== best.to && answer.from !== played.from && !isCastling(before, played) && !before.board.get(played.to)) {
    const start = afterMove(b, taking);
    const piece = start.board.get(answer.from);
    const hit = attacks(b.board.get(taking.from)!, taking.to, start.board.occupied).has(answer.from);
    if (piece && piece.role !== "pawn" && start.isLegal(answer) && hit && !isCastling(start, answer)) give("room", 0.7, `leaves ${makeSquare(played.to)} free for your ${piece.role}, which needs it after ${name(b, taking, you)}`);
  }
  // a pawn that wants the square your piece went to, to guard something
  if (taking && answer && b.isLegal(taking) && answer.to === played.to && b.board.get(answer.from)?.role === "pawn" && !before.board.get(played.to) && !isCastling(before, played)) {
    const start = afterMove(b, taking);
    const kept = start.isLegal(answer) ? [...attacks(start.board.get(answer.from)!, answer.to, start.board.occupied).intersect(start.board[you])].filter((s) => s !== best.to && [...start.board[them]].some((q) => attacks(start.board.get(q)!, q, start.board.occupied).has(s)))[0] : undefined;
    if (kept !== undefined) give("room", 0.65, `leaves ${makeSquare(played.to)} free for your pawn, to guard the ${start.board.get(kept)!.role} on ${makeSquare(kept)}`);
  }
  // one more guard for something they're after, and that falls without it
  if (!isCastling(before, best) && !b.isCheck() && !out.some((x) => x.kind === "falls") && (down === undefined || down >= 50)) {
    const mover = b.board.get(best.to)!;
    const was = attacks(before.board.get(best.from)!, best.from, before.board.occupied);
    const kept = fates(before, worse).filter((t) => t.side === you && t.from !== best.from && t.from !== played.from && t.square === t.from && t.ply <= 7)
      .find((t) => attacks(mover, best.to, b.board.occupied).has(t.square) && !was.has(t.square) && !good.falls.some((g) => g.side === you && g.square === t.square && good.moves[g.ply + 1]?.to !== t.square) && [...before.board[them]].some((q) => attacks(before.board.get(q)!, q, before.board.occupied).has(t.square)));
    if (kept) give("room", 0.65, `guards your ${kept.role === "pawn" ? `${makeSquare(kept.square)} pawn` : `${kept.role} on ${makeSquare(kept.square)}`}, which they're after`);
  }
  // they have to take back with a pawn, on a file that has one already
  if (taking && taking.to === best.to && b.isLegal(taking) && before.board.get(best.to)?.color === them && b.board.get(taking.from)?.role === "pawn") {
    const pawns = [...afterMove(b, taking).board.pieces(them, "pawn")].map((s) => s & 7);
    if (pawns.filter((f) => f === (best.to & 7)).length === 2) give("room", 0.6, Math.abs((b.board.kingOf(them)! & 7) - (best.to & 7)) <= 1 ? "breaks up the pawns in front of their king" : `gives them doubled pawns on the ${"abcdefgh"[best.to & 7]}-file`);
  }
  // an endgame king on its way
  if (before.board.get(best.from)?.role === "king" && !isCastling(before, best) && ![...before.board.queen].length) {
    let at = best.to;
    let steps = 0;
    good.moves.forEach((m, ply) => { if (ply > 0 && ply % 2 === 0 && ply <= 6 && m.from === at) { at = m.to; steps++; } });
    const middle = (s: number) => Math.max(Math.abs((s & 7) - 3.5), Math.abs((s >> 3) - 3.5));
    if (steps >= 2 && at !== best.to && middle(at) < middle(best.from) && middle(at) < middle(played.from === best.from ? played.to : best.from)) give("room", 0.65, `starts your king's walk to ${makeSquare(at)}`);
  }
  // a pawn that goes on up the board, or gets taken back by a piece in the middle
  if (!isCastling(before, best) && b.board.get(best.to)?.role === "pawn" && taking && answer && b.isLegal(taking) && !isCastling(b, taking)) {
    const then = afterMove(b, taking);
    if (then.isLegal(answer) && !isCastling(then, answer)) {
      const target = then.board.get(answer.to);
      const why = answer.from === best.to && !target && !losesPiece(then, answer) ? purpose(then, answer) : undefined;
      if (why) give("gain", 0.75, `gets ready to push on to ${makeSquare(answer.to)}, ${why}`);
      const piece = then.board.get(answer.from)!.role;
      if (taking.to === best.to && answer.to === best.to && ["knight", "bishop"].includes(piece) && [26, 27, 28, 29, 34, 35, 36, 37].includes(best.to)) give("gain", 0.65, `brings your ${piece} to ${makeSquare(best.to)}, in the centre, if they take`);
    }
  }
  // the next move, when nothing else says it
  // (too small a thing to be why a big slip is one)
  if (threat && onward && !b.isCheck() && passes! >= 2 && down !== undefined && down <= 200 && !out.some((x) => x.kind !== "ledger" && x.share >= 0.6)) {
    const start = turned(b, you);
    const same = idle?.line?.split(" ")[0] === uci(onward);
    // (not the very move you played)
    const why = start.isLegal(onward) && !same && uci(onward) !== uci(played) && !losesPiece(start, onward) ? purpose(start, onward) : undefined;
    if (why) give("next", 0.6, `gets ready for ${name(start, onward, you)}, ${why}`);
  }
  // what a hit gains: the piece sent home, kept from what it did after yours, or just the time it takes to move
  const mark = isCastling(before, best) ? undefined : b.board.get(best.to);
  if (mark && taking && b.isLegal(taking) && !b.isCheck() && !isCastling(b, taking)) {
    const now = attacks(mark, best.to, b.board.occupied);
    const was = attacks(before.board.get(best.from)!, best.from, before.board.occupied);
    const struck = (from: number) => {
      const target = b.board.get(from);
      return target?.color === them && target.role !== "pawn" && target.role !== "king" && before.board.get(best.to)?.color !== them && now.has(from) && !was.has(from) && exchangeGain(turned(b, you), { from: best.to, to: from }) >= 1 ? target.role : undefined;
    };
    const role = struck(taking.from);
    const back = you === "white" ? 7 : 0;
    // (what it did instead, after your move)
    const did = reply && struck(reply.from) && a.isLegal(reply) && !isCastling(a, reply) ? struck(reply.from) : undefined;
    if (did && reply) {
      const target = a.board.get(reply.to);
      const why = target ? undefined : purpose(a, reply);
      const can = !(b.isLegal(reply) && b.board.get(reply.to)?.role === target?.role && uci(reply) === uci(taking));
      const does = target?.color === you ? `can take your ${target.role === "pawn" ? `${makeSquare(reply.to)} pawn` : target.role}` : afterMove(a, reply).isCheck() ? `can go to ${makeSquare(reply.to)} with check` : why ? `can go to ${makeSquare(reply.to)}, ${theirs(why)}` : undefined;
      if (can && does) give("gain", 0.8, `hits their ${did} before it ${does}`);
    }
    if (role && !b.board.get(taking.to)) {
      const reach = attacks(b.board.get(taking.from)!, taking.to, afterMove(b, taking).board.occupied).size();
      if (taking.to >> 3 === back && taking.from >> 3 !== back) give("gain", 0.75, `chases their ${role} back to ${makeSquare(taking.to)}`);
      else if (role === "knight" && reach <= 4) give("gain", 0.75, `drives their knight to the rim, on ${makeSquare(taking.to)}`);
      else if (answer && !afterMove(b, taking).isCheck()) {
        // (time for something: a piece brought out, a capture, or a move with a point)
        const then = afterMove(b, taking);
        const piece = then.isLegal(answer) ? then.board.get(answer.from) : undefined;
        const castles = piece && isCastling(then, answer);
        const out = piece && ["knight", "bishop"].includes(piece.role) && answer.from >> 3 === 7 - back;
        const point = piece && !castles && !losesPiece(then, answer) ? purpose(then, answer) : undefined;
        if (piece && then.board.get(answer.to) && !castles) give("gain", 0.7, `gains a tempo: their ${role} has to move, and then your ${name(then, answer, you)}`);
        else if (castles || out || point) give("gain", 0.7, `gains a tempo: their ${role} has to move, and then ${name(then, answer, you)} comes next${point ? `, ${point}` : ""}`);
      }
    }
  }
  // their answer, which it takes away, and what that was for
  if (reply && a.isLegal(reply) && wasComing(before, reply) && !isCastling(a, reply) && !a.board.get(reply.to) && !b.isLegal(reply) && !b.isCheck() && b.board.get(reply.from)?.color === them) {
    const why = purpose(a, reply);
    // (stepping out of your check isn't a plan to stop)
    if (why && !why.startsWith("where") && !a.isCheck()) give("gain", 0.75, reply.to === best.to ? `gets there before their ${a.board.get(reply.from)!.role}, ${would(why)}` : `stops ${name(a, reply, you)}, ${would(why)}`);
  }
  // it clears the way to castle
  if (taking && answer && b.isLegal(taking) && before.board.get(best.from)?.role !== "king") {
    const then = afterMove(b, taking);
    const side = then.isLegal(answer) && isCastling(then, answer) ? (answer.to & 7) > 4 : undefined;
    const path = side === undefined ? [] : (side ? [5, 6] : [1, 2, 3]).map((f) => f + (you === "white" ? 0 : 56));
    if (path.includes(best.from)) give("gain", 0.75, "clears the way to castle, which comes next");
  }
  // a swap that suits you
  if (threat && onward && onward.from === best.to && mark && !b.isCheck()) {
    const other = b.board.get(onward.to);
    if (other?.color === them && other.role === mark.role && !["pawn", "king"].includes(other.role) && attacks(other, onward.to, b.board.occupied).has(best.to)) {
      const count = (side: Color) => [...b.board[side]].reduce((sum, q) => sum + VALUE[b.board.get(q)!.role], 0);
      const reach = (at: Chess, q: number) => attacks(at.board.get(q)!, q, at.board.occupied).diff(at.board[at.board.get(q)!.color]).size();
      // (ahead in pieces, and really better for it)
      if (count(you) - count(them) >= 2 && chance(better) >= 60) give("gain", 0.75, `offers to trade ${mark.role}s, which suits you when you're ahead`);
      else if (reach(before, onward.to) >= reach(before, best.from) + 3) give("gain", 0.75, `offers your ${mark.role} for their more active one on ${makeSquare(onward.to)}`);
    }
  }
  // a rook behind a pawn that wants to run
  if (threat && before.board.get(best.from)?.role === "rook" && (best.from & 7) !== (best.to & 7)) {
    const run = parseUci((threat.line ?? "").split(" ")[0]) as NormalMove | undefined;
    const start = turned(b, you);
    const behind = run && start.board.get(run.from)?.role === "pawn" && (run.from & 7) === (best.to & 7) && attacks(start.board.get(best.to)!, best.to, start.board.occupied).has(run.from) && (run.to > run.from) === (run.from > best.to);
    if (run && behind && start.isLegal(run) && !start.board.get(run.to)) give("room", 0.65, `gets behind your ${"abcdefgh"[run.from & 7]}-pawn, ready to push it to ${makeSquare(run.to)}`);
  }
  // nothing falls: what differs most on the board, at rest
  if (Math.abs(gap) < 1) {
    const diff = compare(good, worse, you);
    const cp = (look: Look) => (look.score.cp ?? 0) * (you === "white" ? 1 : -1);
    const need = Math.max(25, 0.3 * Math.min(300, cp(better) - cp(mine)));
    // (a bishop given up for a knight, soon: not two bishops swapped, or one traded far down the line)
    const gives = (f: Future, side: Color) => { const gone = (c: Color) => f.falls.some((t) => t.role === "bishop" && t.side === c && t.ply <= 6); return gone(side) && !gone(opposite(side)); };
    const pair = (d: { term: Term }) => d.term !== "bishopPair" || gives(good, them) || gives(worse, you);
    for (const d of diff) if (d.worth >= need && pair(d)) { const words = say(d)?.replace(/^gets your (\w+) to ([a-h][1-8]), where/, (all, role: string, spot: string) => (before.board.get(parseSquare(spot)!)?.color === you && before.board.get(parseSquare(spot)!)?.role === role ? `keeps your ${role} on ${spot}, where` : all)); if (words) give("ledger", Math.min(1, d.worth / Math.max(60, cp(better) - cp(mine))), words, d.term); }
  }
  // (on a tie, what's won or lost says it best)
  const first = (r: Reason) => (r.kind === "mate" ? 2 : r.kind === "wins" || r.kind === "falls" ? 1 : 0);
  return out.sort((x, y) => y.share - x.share || first(y) - first(x));
}

const uci = (m: NormalMove) => `${makeSquare(m.from)}${makeSquare(m.to)}${m.promotion ? { knight: "n", bishop: "b", rook: "r", queen: "q", pawn: "", king: "" }[m.promotion] : ""}`;
export function turned(position: Chess, side: Color): Chess {
  const copy = position.clone();
  copy.turn = side;
  copy.epSquare = undefined;
  return copy;
}

/** What a move of theirs is for, from your side: "chasing their knight" is "chasing your knight". */
export const theirs = (why: string) => why.replace(/^pushing your/, "pushing THEIR").replace(/their/g, "your").replace("THEIR", "their");
/** ...and as what it would do: "which would chase your knight". */
const would = (why: string) => theirs(why).replace(/^(chasing|hitting|taking|pushing|breaking|going|making)/, (w) => `which would ${{ chasing: "chase", hitting: "hit", taking: "take", pushing: "push", breaking: "break", going: "go", making: "make" }[w]}`);
/** What a move goes on to do to them: a fork, or a bigger piece hit (none when there's nothing plain). */
function strikes(from: Chess, move: NormalMove): string | undefined {
  if (losesPiece(from, move)) return undefined;
  const fork = forkOf(from, move);
  const then = afterMove(from, move);
  if (fork && fork.hits.length + (fork.check ? 1 : 0) > 1) return `forking ${bothOf([...(fork.check ? ["king"] : []), ...fork.hits.map((h) => h.role)])}`;
  const piece = then.board.get(move.to)!;
  const hit = [...attacks(piece, move.to, then.board.occupied).intersect(then.board[then.turn])].map((x) => then.board.get(x)!.role).filter((x) => x !== "king" && VALUE[x] > VALUE[piece.role] + 1)[0];
  return hit ? `hitting their ${hit}` : purpose(from, move);
}
/** Does it take something worth taking: a pawn or a piece for nothing, or a fair swap for a piece (not back on a square they just took on)? */
function takes(from: Chess, move: NormalMove): boolean {
  const target = from.board.get(move.to);
  return !!target && target.color !== from.turn && exchangeGain(from, move) >= (target.role === "pawn" ? 1 : 0);
}
/** Could they simply take the piece that moved? */
export function losesPiece(from: Chess, move: NormalMove): boolean {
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
    if (!theirPawns.some((q) => Math.abs((q & 7) - file) <= 1 && rank(q) > rank(move.to)) && rank(move.to) >= 4) return rank(move.to) === 7 ? "making a new queen" : "pushing your passed pawn";
    if (fresh.length) return `breaking against their ${makeSquare(fresh[0].s)} pawn`;
  }
  if (piece.role === "rook" && file !== (move.from & 7) && ![...then.board.pawn].some((q) => (q & 7) === file)) return `taking the open ${"abcdefgh"[file]}-file`;
  if (piece.role === "knight" && items(then, you).some((i) => i.term === "outpost" && i.square === move.to)) return "an outpost no pawn can chase it from";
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
    case "castled": return mine ? "gets your king safe in time" : "keeps their king in the centre";
    case "shield": return mine ? "keeps the pawns in front of your king" : "leaves their king with fewer pawns in front";
    case "kingFile": return mine ? "keeps the files by your king closed" : "opens a file towards their king";
    case "kingHeat": return mine ? "brings more pieces at their king" : "keeps their pieces away from your king";
    case "bishopPair": return mine ? "keeps your bishop pair" : "takes away their bishop pair";
    case "atHome": return mine ? (minus !== undefined ? `gets your ${role(d.otherwise, minus)} off the back rank` : undefined) : (plus !== undefined ? `keeps their ${role(d.at, plus)} at home` : undefined);
    case "openFile": return mine ? (plus !== undefined ? `gets your rook the ${file(plus)}-file` : undefined) : (minus !== undefined ? `keeps their rook off the ${file(minus)}-file` : undefined);
    case "outpost": return mine ? (plus !== undefined ? `gets your ${role(d.at, plus)} to ${makeSquare(plus)}, an outpost no pawn can chase it from` : undefined) : (minus !== undefined ? `keeps their ${role(d.otherwise, minus)} out of ${makeSquare(minus)}` : undefined);
    case "farPassed": return mine ? "lets your passed pawn run" : "holds up their passed pawn";
    case "isolated": case "backward": {
      const kind = d.term === "isolated" ? "an isolated" : "a backward";
      return mine ? (minus !== undefined ? `spares you ${kind} pawn on ${makeSquare(minus)}` : undefined) : (plus !== undefined ? `leaves them ${kind} pawn on ${makeSquare(plus)}` : undefined);
    }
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
      return mine ? `makes your ${which}${which === "knight" || which === "rook" ? "s" : ""} more active` : `keeps ${my} ${which}${which === "knight" || which === "rook" ? "s" : ""} passive`;
    }
    default: return undefined;
  }
}
