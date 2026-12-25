// "Did they slip?": your opponents' moves, from your own checked games. Some
// were slips and some were fine: you say which, and find the answer to a slip.
// Which moves to ask about, how each is judged, and the coach's words. Pure:
// the screen is src/app/slipTraining.ts.

import type { Chess } from "chessops/chess";
import type { Color, NormalMove } from "chessops/types";
import { makeSquare, parseUci } from "chessops/util";

import { afterMove, isCastling } from "./coach";
import { balanceFor, materialWords } from "./materialWords";
import { leftWeak, missedChance } from "./missedChance";
import { chanceOf } from "./plan";
import { type PointArrow, mainPoint } from "./pointArrows";
import type { Evaluation } from "./review";
import { exchangeGain, freeTake } from "./tactics";
import { wouldHave } from "./whyWorse";

export const SET_SIZE = 10;
export const SET_SLIPS = 6; // of the ten (the rest were fine)

const SLIP = 12; // their move handed you at least this much (winning chance, 0-100), by the quick check
const SURE_SLIP = 10; // ...and by the look just before it's asked
const FINE = 2; // gave away no more than this
const SURE_FINE = 3;
const GAVE_BACK = 10; // your answer lost this much of it: the chance was missed
export const AS_GOOD = 4; // your answer within this of the best one counts as found

const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export interface CheckedGame { id: string; colour: Color; chances: number[] } // your winning chance at each ply, -1 unknown
export interface Asked { id: string; ply: number; slip: boolean; missed: boolean } // `ply`: the position after their move; `missed`: in the game

export const keyOf = (asked: Pick<Asked, "id" | "ply">) => `${asked.id}:${asked.ply}`;

/** Their moves worth asking about in one game (from move 5 on, while the game was still a game). */
export function theirMoves(game: CheckedGame): Asked[] {
  const out: Asked[] = [];
  for (let ply = 9; ply < game.chances.length - 1; ply++) {
    if ((ply % 2 === 1) === (game.colour === "white")) continue; // (yours)
    const [was, is, then] = [game.chances[ply - 1], game.chances[ply], game.chances[ply + 1]];
    if (was < 0 || is < 0) continue;
    const gave = is - was;
    if (gave >= SLIP && was <= 85 && is >= 30) out.push({ id: game.id, ply, slip: true, missed: then >= 0 && is - then >= GAVE_BACK });
    else if (Math.abs(gave) <= FINE && is >= 25 && is <= 75) out.push({ id: game.id, ply, slip: false, missed: false });
  }
  return out;
}

/** Did a real chance go by in this game (they slipped, and you gave it back)? */
export const missedChances = (game: CheckedGame) => theirMoves(game).filter((a) => a.missed).length;

export type Memory = Record<string, { day: number; ok: boolean }>; // what you've been asked: when, and did you get it

/** The moves to ask about, in the order to try them: the ones you missed before (from the next day), then new ones
 *  (chances missed in the game first), then those you got, the oldest first. One game isn't asked about twice in a row. */
export function lineUp(all: Asked[], memory: Memory, day: number, random: () => number = Math.random): Asked[] {
  const rank = (a: Asked) => {
    const known = memory[keyOf(a)];
    if (!known) return a.missed ? 1 : 2;
    return !known.ok && known.day < day ? 0 : 3;
  };
  const keyed = all.map((a) => ({ a, rank: rank(a), day: memory[keyOf(a)]?.day ?? 0, dice: random() }))
    // (some of the chances you did take are mixed in, so there's something to be proud of)
    .map((x) => (x.rank === 2 && x.dice < 0.4 ? { ...x, rank: 1 } : x));
  keyed.sort((x, y) => x.rank - y.rank || (x.rank === 3 ? x.day - y.day : 0) || x.dice - y.dice);
  const used = new Map<string, number>();
  // (each game's second move waits until the others have had one)
  return keyed.map((x) => {
    const turn = used.get(x.a.id) ?? 0;
    used.set(x.a.id, turn + 1);
    return { ...x, turn: x.rank === 0 ? 0 : turn };
  }).sort((x, y) => (x.rank === 0 ? -1 : 0) - (y.rank === 0 ? -1 : 0) || (x.rank === 3 ? 1 : 0) - (y.rank === 3 ? 1 : 0) || x.turn - y.turn).map((x) => x.a);
}

/** Which of the ten were slips, mixed up. */
export function slipOrder(size = SET_SIZE, slips = SET_SLIPS, random: () => number = Math.random): boolean[] {
  const order = Array.from({ length: size }, (_, i) => i < slips);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

/** Is it a fair question? Not when they were only taking back, or had hardly a choice, or you're in check. */
export function fairQuestion(prior: Chess, theirs: NormalMove, before: NormalMove | undefined, earlier: Chess | undefined): boolean {
  if (before && earlier && before.to === theirs.to && earlier.board.get(before.to)) return false;
  let choices = 0;
  for (const [, dests] of prior.allDests()) choices += dests.size();
  return choices > 4 && !afterMove(prior, theirs).isCheck();
}

/** A closer look, just before it's asked: was it a slip, or fine? Undefined: neither clearly. */
export function judged(prior: Evaluation, after: Evaluation, you: Color): "slip" | "fine" | undefined {
  const [was, is] = [chanceOf(prior.score, you), chanceOf(after.score, you)];
  if (was === undefined || is === undefined) return undefined;
  if (is - was >= SURE_SLIP) return "slip";
  return is - was <= SURE_FINE ? "fine" : undefined;
}

export interface Told { words: string; arrows: PointArrow[]; quiet: boolean }

const NOW: [string, string][] = [
  ["hit", "hits"], ["threatened", "threatens"], ["gone after", "goes after"], ["swapped", "swaps"], ["opened", "opens"], ["drawn", "draws"], ["kept", "keeps"],
  ["got", "gets"], ["challenged", "challenges"], ["chased", "chases"], ["stopped", "stops"], ["brought", "brings"], ["taken", "takes"], ["blocked", "blocks"],
  ["guarded", "guards"], ["attacked", "attacks"], ["pinned", "pins"], ["traded", "trades"], ["won", "wins"], ["left", "leaves"], ["forced", "forces"],
];

/** "Pawn to e4 would have hit their queen." as it stands now, with you to move: "That hits their queen." */
export function asNow(text: string): string | undefined {
  const found = /^[^,.]*? would have (.+)$/.exec(text);
  if (!found || found[1].includes("would")) return undefined;
  const verb = NOW.find(([was]) => found[1].startsWith(`${was} `));
  return verb && `That ${verb[1]}${found[1].slice(verb[0].length)}`.replace(" and doubled ", " and doubles ");
}

/** A move as a sentence: "Their knight went to h5", "Your pawn takes the knight on d5", "You castle". */
export function moveSentence(position: Chess, move: NormalMove, yours: boolean, past: boolean): string {
  if (isCastling(position, move)) return `${yours ? "You" : "They"} ${past ? "castled" : "castle"}`;
  const role = position.board.get(move.from)!.role;
  const target = position.board.get(move.to);
  const to = makeSquare(move.to);
  const who = `${yours ? "Your" : "Their"} ${role}`;
  if (target) return `${who} ${past ? "took" : "takes"} ${yours ? "their" : "your"} ${target.role} on ${to}`;
  if (role === "pawn" && (move.from & 7) !== (move.to & 7)) return `${who} ${past ? "took" : "takes"} on ${to}`;
  return `${who} ${past ? "went" : "goes"} to ${to}`;
}

/** What the line wins, once the taking is over: "In a few moves, you come out a piece up." */
function linePays(position: Chess, line: string | undefined): string | undefined {
  const at = [position];
  for (const uci of (line ?? "").split(" ").slice(0, 9)) {
    const move = parseUci(uci) as NormalMove | undefined;
    const here = at[at.length - 1];
    if (!move || !here.isLegal(move)) break;
    at.push(afterMove(here, move));
  }
  const you = position.turn;
  const gains = at.map((p) => balanceFor(p, you) - balanceFor(position, you));
  // (won, and still won for the rest of the line, with nobody left to take back)
  const from = gains.findIndex((g, i) => g >= 1 && i + 2 < gains.length && gains.slice(i).every((x) => x >= g));
  if (from < 1) return undefined;
  const words = materialWords(position, at[at.length - 1], you, you);
  return words && `${from > 1 ? "In a few moves, " : ""}${from > 1 ? words : cap(words)}`;
}

/** Why their move was a slip: what it left weak, and what your best answer does. `line`: from the position, your
 *  answer first; `other`: another move you had (the one you played, or the next best). */
export function slipWords(prior: Chess, position: Chess, best: NormalMove, line: string | undefined, other?: NormalMove): Told {
  const you = position.turn;
  const after = afterMove(position, best);
  const quiet = !position.board.get(best.to) && !after.isCheck();
  const mine = moveSentence(position, best, true, false);
  if (after.isCheckmate()) return { words: `${mine}: checkmate!`, arrows: [], quiet };
  const free = freeTake(position, best);
  const point = mainPoint(position, best, you, line?.split(" ").slice(1).join(" "));
  const chance = free || point || !other ? undefined : missedChance(position, other, best, line, undefined, 0);
  const now = chance ? asNow(chance.text) : free || point || !other ? undefined : asNow(wouldHave(position, other, best, line, 0) ?? "");
  const target = free ? free.square : point?.arrows.find((a) => a.kind === "point" && a.from === best.to && position.board.get(a.to)?.color === prior.turn && position.board.get(a.to)?.role !== "king")?.to ?? chance?.target;
  const left = leftWeak(prior, position, best, target);
  const why = !left ? "" : left.how === "guard" ? `Their ${left.role} stopped guarding the ${left.what}. `
    : left.how === "put" && left.role !== "king" ? `Their ${left.role} wasn't safe there. `
      : left.how === "way" ? `Their ${left.role} moved out of your way. ` : "";
  if (free && exchangeGain(position, best) >= 1) return { words: `${why}${mine}${free.free ? ", for free" : " and comes out ahead"}.`, arrows: [], quiet };
  if (point) return { words: `${why}${point.words}`, arrows: point.arrows, quiet };
  const pays = now ? undefined : linePays(position, line);
  return { words: `${why}${mine}. ${now ?? pays ?? "Nothing flashy, but it's the strongest answer."}`, arrows: [], quiet };
}

/** Why their move was fine: its point, when it has one. */
export function fineWords(prior: Chess, theirs: NormalMove, you: Color, line: string | undefined): Told {
  const point = mainPoint(prior, theirs, you, line);
  return { words: point ? point.words : "It gives nothing away. Carry on with your own plan.", arrows: point?.arrows ?? [], quiet: false };
}

export interface Answer { key: string; slip: boolean; spotted: boolean; found?: boolean; quiet?: boolean } // `spotted`: you said it right

/** Did you get the whole of it? */
export const gotIt = (a: Answer) => a.spotted && (!a.slip || !!a.found);

export interface Score { slips: [number, number]; answers: [number, number]; fine: [number, number]; say: string; missed?: string }

/** How the set went. */
export function scoreOf(answers: Answer[]): Score {
  const slips = answers.filter((a) => a.slip);
  const fine = answers.filter((a) => !a.slip);
  const right = (list: Answer[], test: (a: Answer) => boolean | undefined): [number, number] => [list.filter(test).length, list.length];
  const spotted = right(slips, (a) => a.spotted);
  const found = right(slips, (a) => a.found);
  const trusted = right(fine, (a) => a.spotted);
  const all = answers.length > 0 && answers.every(gotIt);
  // (what went wrong most often: not seeing it, seeing one that wasn't there, or not finding the answer)
  const [unseen, wary, unfound] = [spotted[1] - spotted[0], trusted[1] - trusted[0], slips.filter((a) => a.spotted && !a.found).length];
  const say = all ? "Every one right. Well done!"
    : unseen >= Math.max(wary, unfound) ? "Some slips got past you. After each of their moves, ask what it stopped guarding."
      : wary > unfound ? "You saw slips that weren't there. When nothing is loose, trust your own plan."
        : "You spot the slips. Now it's about finding the best answer.";
  const lost = slips.filter((a) => !a.found);
  const quiet = lost.filter((a) => a.quiet).length;
  const missed = quiet > 0 && quiet * 2 > lost.length
    ? `${quiet === lost.length ? (quiet === 1 ? "The answer you missed was a quiet move" : `All ${quiet} answers you missed were quiet moves`) : `${quiet} of the ${lost.length} answers you missed were quiet moves`}, not a check or a capture.`
    : undefined;
  return { slips: spotted, answers: found, fine: trusted, say, ...(missed ? { missed } : {}) };
}

/** A move from the board, a pawn on the last rank becoming a queen. */
export function boardMove(position: Chess, uci: string): NormalMove | undefined {
  const move = parseUci(uci) as NormalMove | undefined;
  if (!move) return undefined;
  if (position.board.get(move.from)?.role === "pawn" && (move.to >> 3 === 0 || move.to >> 3 === 7)) move.promotion ??= "queen";
  return position.isLegal(move) ? move : undefined;
}
