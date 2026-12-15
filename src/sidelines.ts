// When your opponents leave your line: for each move of theirs that takes the
// game off your opening's main road, which of your own setups fits best there.
// Stockfish checks each by playing the setup on for three moves of yours
// (its best order, with their best replies) and comparing where it ends with
// the best play from the start. The coach then says keep (and in which order)
// or switch, and to which setup.

import type { Chess } from "chessops/chess";
import { makeFen } from "chessops/fen";
import { parseSan } from "chessops/san";
import type { Color, NormalMove } from "chessops/types";
import { makeUci, parseUci } from "chessops/util";
import { normalizeMove } from "chessops/chess";

import type { Score } from "./coach";
import {
  type Goal, type Opening, type OpeningSystem, adaptationMoves, goalMet, goalWords, openingNamed, setupMoves, systemFor,
} from "./openings";
import { type OpeningCard, type Summary, moveWords, openingDetail, sanWords, tally } from "./openingSummary";
import { winningChance } from "./review";

/** One move of theirs that leaves your line, with how you've scored against it. */
export interface Sideline {
  san: string; // their move
  name: string; // "Bishop to c4"
  games: number;
  score: number;
  line: string[]; // the moves up to and including theirs (SAN)
  position: Chess; // after it: your move
  fen: string;
  first: string | null; // the game's first moves, as systemFor wants them
}

/** A setup tried there by Stockfish. */
export interface SetupTry {
  opening: string; // its name
  adapt?: boolean; // your opening, starting with its known answer to this move
  moves: string[]; // your moves in the plan (UCI, from the sideline's position)
  line: string[]; // the whole plan with their replies (UCI)
  words: string[]; // your moves in words: "pawn to g6"
  have: string[]; // the setup's pieces you already have in place: "a pawn on d6"
  loss: number; // winning-chance points behind the best play, after the plan
}

export interface SidelineAdvice {
  kind: "keep" | "switch";
  current: string; // the card's opening
  opening: string; // the one to play here
  pick: SetupTry;
  tries: SetupTry[];
  words: string; // the coach's words
}

/** The plan's search: Stockfish's best line, from these moves only if given. */
export type BestLine = (position: Chess, seconds: number, first?: NormalMove[]) =>
  Promise<{ score: Score; pv: NormalMove[] } | undefined>;

const MIN_GAMES = 3; // games with their move before it gets advice
const PLAN_MOVES = 3; // your moves played on in each setup
const WINDOW = 5; // ...from the setup's next this many goals
const HOLDS = 3; // points behind the best play that still count as holding level
const CLOSE = 3; // your own opening is kept when it's within this of the best...
const FINE = 5; // ...or no more than this behind the best play (the engine's scores wobble a little)
const TOP_SECONDS = 2;
const MOVE_SECONDS = 1.5;
const REPLY_SECONDS = 1.2;
const END_SECONDS = 2;
export const CHECK_VERSION = 1; // bump when the check changes, so old answers are worked out again

// Setups built on the same pawns, so a switch between them is natural
const COUSINS: Record<string, string[]> = {
  "Black Lion": ["Pirc", "King's Indian"],
  "Pirc": ["Black Lion", "King's Indian"],
  "King's Indian": ["Black Lion", "Pirc"],
  "Jobava": ["London"],
  "London": ["Jobava"],
  "Caro-Kann": ["Slav"],
  "Slav": ["Caro-Kann"],
  "Open Game": ["Queen's Gambit Declined"],
  "Queen's Gambit Declined": ["Open Game"],
};

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The moves of theirs where your games of this opening split off its main line. */
export function sidelinesOf(card: OpeningCard): Sideline[] {
  if (!card.opening || !card.list.length) return [];
  const colour = card.list[0].colour;
  const table = openingDetail(card).tables.find((t) => t.whose === "theirs");
  if (!table) return [];
  // (every move of theirs there with a few games, not only the table's top rows)
  const groups = new Map<string, typeof card.list>();
  for (const game of card.list) {
    if (!table.line.every((san, i) => game.sans[i] === san)) continue;
    const san = game.sans[table.line.length];
    if (!san) continue;
    groups.set(san, [...(groups.get(san) ?? []), game]);
  }
  const found: Sideline[] = [];
  for (const [san, games] of groups) {
    if (games.length < MIN_GAMES) continue;
    const line = [...table.line, san];
    const position = games[0].positions[line.length];
    if (!position || position.turn !== colour) continue;
    const { score } = tally(games);
    found.push({
      san, name: capital(sanWords(games[0].positions[line.length - 1], san)), games: games.length, score, line,
      position: position.clone(), fen: makeFen(position.toSetup()), first: line.slice(0, 2).join(" ") || null,
    });
  }
  found.sort((a, b) => b.games - a.games);
  // (a move they play in most of your games is your opening's main road, not a sideline)
  const total = [...groups.values()].reduce((sum, list) => sum + list.length, 0);
  if (found[0] && found[0].games * 2 > total) found.shift();
  return found;
}

/** A Black opening that answers this first move of White's. */
function answers(opening: Opening, whiteFirst: string | undefined): boolean {
  if (!opening.against) return true;
  return !!whiteFirst && opening.against.split(" ").includes(whiteFirst);
}

/** Your setups worth trying there: the card's opening, its cousins, and the
 *  other openings you've played from the same first moves. Only ones that
 *  every move you've made so far belongs to. */
export function candidatesFor(card: OpeningCard, summary: Summary, sideline: Sideline): Opening[] {
  const colour = card.list[0].colour;
  const names = [card.opening!.name, ...(COUSINS[card.opening!.name] ?? [])];
  for (const other of summary.cards) {
    if (other.section === card.section && other.opening && other.games >= 3) names.push(other.opening.name);
  }
  for (const row of openingDetail(card).kept ?? []) {
    if (row.into && row.games >= 2) names.push(row.into);
  }
  const own = Math.floor((sideline.line.length + (colour === "white" ? 1 : 0)) / 2); // your moves so far
  const openings: Opening[] = [];
  for (const name of names) {
    const opening = openingNamed(name);
    if (!opening || opening.gambit || opening.colour !== colour || openings.includes(opening)) continue;
    if (colour === "black" && !answers(opening, sideline.line[0])) continue;
    const setup = systemFor(opening, sideline.first).setup;
    const met = setup.filter((goal) => goalMet(sideline.position, colour, goal)).length;
    if (met < own) continue; // a move of yours that isn't in this setup
    if (colour === "white" && !goalMet(sideline.position, colour, setup[0])) continue; // it starts with another first move
    openings.push(opening);
  }
  return openings;
}

const chanceOf = (score: Score, colour: Color) => winningChance(score, colour);

function after(position: Chess, move: NormalMove): Chess {
  const next = position.clone();
  next.play(move);
  return next;
}

const PIECE_NAMES: Record<string, string> = { P: "pawn", N: "knight", B: "bishop", R: "rook", Q: "queen", K: "king" };

/** "a pawn on d6", for a setup goal you already have. */
function haveWords(goal: Goal): string {
  if (typeof goal === "string") return goalWords(goal);
  const [letter, squares] = goal;
  return `a ${PIECE_NAMES[letter]} on ${squares.join(" or ")}`;
}

/** Plays a setup on from the position: its best move each turn, their best reply. */
async function trySetup(
  best: BestLine, start: Chess, opening: Opening, system: OpeningSystem, top: number, adapt: boolean, stop: () => boolean,
): Promise<SetupTry | undefined> {
  const colour = start.turn;
  let position = start.clone();
  const moves: string[] = [];
  const line: string[] = [];
  const words: string[] = [];
  // The setup's next goal first (what makes it this setup: the London's bishop out
  // before pawn to e3), then the best order Stockfish finds among its next few
  const open = system.setup.filter((goal) => !goalMet(start, colour, goal));
  const ahead = open.slice(0, WINDOW);
  const key = open[0];
  const meets = (at: Chess, move: NormalMove, goals: Goal[]) => {
    const next = after(at, move);
    return goals.some((goal) => !goalMet(at, colour, goal) && goalMet(next, colour, goal));
  };
  for (let i = 0; i < PLAN_MOVES; i++) {
    let choices = setupMoves(position, system.setup).filter((move) => meets(position, move, ahead));
    if (!adapt && key && i === 0) {
      const first = choices.filter((move) => meets(position, move, [key]));
      if (first.length) choices = first; // (not when it can't be played yet, as in check)
    }
    if (adapt && i === 0) choices = adaptationMoves(position, system).map((a) => a.move);
    if (!choices.length) break;
    const found = await best(position, MOVE_SECONDS, choices.slice(0, 6));
    if (stop()) return undefined;
    const move = found?.pv[0];
    if (!move) break;
    words.push(moveWords(position, move));
    moves.push(makeUci(move));
    line.push(makeUci(move));
    position = after(position, move);
    if (position.isEnd()) break;
    const reply = (await best(position, REPLY_SECONDS))?.pv[0];
    if (stop()) return undefined;
    if (!reply) break;
    line.push(makeUci(reply));
    position = after(position, reply);
    if (position.isEnd()) break;
  }
  if (!moves.length) return undefined;
  const end = await best(position, END_SECONDS);
  if (stop() || !end) return undefined;
  const have = system.setup.filter((goal: Goal) => typeof goal !== "string" && goalMet(start, colour, goal)).map(haveWords);
  return { opening: opening.name, adapt: adapt || undefined, moves, line, words, have, loss: Math.max(0, top - chanceOf(end.score, colour)) };
}

/** Each of your setups played on from the sideline, and what the coach makes of them. */
export async function checkSideline(
  best: BestLine, card: OpeningCard, candidates: Opening[], sideline: Sideline, stop: () => boolean = () => false,
): Promise<SidelineAdvice | undefined> {
  const position = sideline.position;
  const colour = position.turn;
  const start = await best(position, TOP_SECONDS);
  if (!start || stop()) return undefined;
  const top = chanceOf(start.score, colour);
  const tries: SetupTry[] = [];
  for (const opening of candidates) {
    const system = systemFor(opening, sideline.first);
    const tried = await trySetup(best, position, opening, system, top, false, stop);
    if (stop()) return undefined;
    if (tried) tries.push(tried);
    // your own opening's known answer to this move, if it has one
    if (opening === card.opening && adaptationMoves(position, system).length) {
      const adapted = await trySetup(best, position, opening, system, top, true, stop);
      if (stop()) return undefined;
      if (adapted) tries.push(adapted);
    }
  }
  return adviceFrom(card.opening!.name, tries);
}

/** Keep or switch, in the coach's words. */
export function adviceFrom(current: string, tries: SetupTry[]): SidelineAdvice | undefined {
  if (!tries.length) return undefined;
  const best = [...tries].sort((a, b) => a.loss - b.loss)[0];
  const own = tries.find((t) => t.opening === current && !t.adapt);
  const adapt = tries.find((t) => t.opening === current && t.adapt);
  const order = (t: SetupTry) => t.words.join(", ");
  // Your own opening, its known answer first, when that's clearly better than the usual order
  // (a known answer from the opening books: it only has to be clearly better)
  if (adapt && (!own || adapt.loss + CLOSE < own.loss) && adapt.loss <= best.loss + CLOSE) {
    return {
      kind: "keep", current, opening: current, pick: adapt, tries,
      words: `Your ${current} holds ${adapt.loss <= HOLDS ? "level" : "up"} here if you start with ${adapt.words[0]}. In this order: ${order(adapt)}.`,
    };
  }
  if (own && (own.loss <= FINE || own.loss <= best.loss + CLOSE)) {
    return {
      kind: "keep", current, opening: current, pick: own, tries,
      words: `Your ${current} holds ${own.loss <= HOLDS ? "level" : "up"} here. In this order: ${order(own)}.`,
    };
  }
  const have = best.have.length ? ` You already have ${best.have.join(" and ")}.` : "";
  const behind = own ? ` Your ${current} falls ${own.loss < 10 ? "a little " : ""}behind here.` : "";
  return {
    kind: "switch", current, opening: best.opening, pick: best, tries,
    words: `Your ${best.opening} setup holds ${best.loss <= HOLDS ? "level" : "up better"} here.${have} Next: ${order(best)}.${behind}`,
  };
}

/** The plan's moves as chessops moves, from the sideline's position. */
export function planMoves(position: Chess, uci: string[]): NormalMove[] {
  const moves: NormalMove[] = [];
  let walk = position.clone();
  for (const text of uci) {
    const move = normalizeMove(walk, parseUci(text) as NormalMove) as NormalMove;
    if (!walk.isLegal(move)) break;
    moves.push(move);
    walk = after(walk, move);
  }
  return moves;
}

/** The moves up to the sideline (UCI), from the usual starting position. */
export function lineUci(start: Chess, sans: string[]): string[] {
  const moves: string[] = [];
  let position = start.clone();
  for (const san of sans) {
    const move = parseSan(position, san) as NormalMove | undefined;
    if (!move) break;
    moves.push(makeUci(move));
    position = after(position, move);
  }
  return moves;
}

// -- Kept on the device, so each is worked out once ----------------------------------

const KEY = "chess-trainer-sidelines"; // { position key|opening|candidates: SidelineAdvice }

const positionKey = (fen: string) => fen.split(" ").slice(0, 4).join(" ");

export function adviceKey(sideline: Sideline, current: string, candidates: Opening[]): string {
  return `${CHECK_VERSION}|${positionKey(sideline.fen)}|${current}|${candidates.map((c) => c.name).join(",")}`;
}

let cache: Record<string, SidelineAdvice> | null = null;

export function loadAdvice(): Record<string, SidelineAdvice> {
  if (cache) return cache;
  try {
    cache = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
  } catch {
    cache = {};
  }
  return cache!;
}

export function keepAdvice(key: string, advice: SidelineAdvice) {
  const all = loadAdvice();
  all[key] = advice;
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // (full: it's worked out again next time)
  }
}

/** Advice already worked out for this position, when you play this opening (for the game review). */
export function adviceAt(fen: string, current: string): SidelineAdvice | undefined {
  const at = positionKey(fen);
  const all = loadAdvice();
  for (const [key, advice] of Object.entries(all)) {
    const [version, position, opening] = key.split("|");
    if (version === String(CHECK_VERSION) && position === at && opening === current) return advice;
  }
  return undefined;
}

export { capital as capitalFirst };
