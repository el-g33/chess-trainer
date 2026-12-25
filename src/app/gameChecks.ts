// Your games, checked by Stockfish in the background (a light look, like the
// lesson plan's "Check my games"), a few at a time while the screen that needs
// them is open. What's kept per game is small: your winning chance at each
// move, Stockfish's move where you were to move in the opening and before each
// slip, and the slips themselves. My openings' practice sets and stories use it.

import type { Color } from "chessops/types";
import type { NormalMove } from "chessops/types";
import { makeUci } from "chessops/util";

import { divide } from "../accuracy";
import { Analyser, type ReviewDepth } from "../analyser";
import type { Game } from "../game";
import type { GameCheck } from "../openingStory";
import { readPgn } from "../pgn";
import { chanceOf, planGameOf } from "../plan";
import { rateGame } from "../rateGame";
import { OPENING_PLIES } from "../repertoire";
import { checkedFully } from "../howYouDo";
import { fenOf } from "../review";
import { getItem, setItem } from "../store";

import type { SavedGame } from "./coach";

const KEY = "chess-trainer-game-checks"; // { history id: GameCheck }

let cache: { raw: string | null; checks: Record<string, GameCheck> } | null = null;

/** Your games' checks, unpacked once and kept ready (again only when what's kept has changed). */
export function loadChecks(): Record<string, GameCheck> {
  const raw = getItem(KEY);
  if (cache?.raw !== raw) {
    let checks: Record<string, GameCheck> = {};
    try {
      checks = JSON.parse(raw ?? "{}") as Record<string, GameCheck>;
    } catch {
      // (unreadable: none)
    }
    cache = { raw, checks };
  }
  return cache.checks;
}

function keepCheck(id: string, check: GameCheck) {
  const all = loadChecks();
  all[id] = check;
  try {
    setItem(KEY, JSON.stringify(all));
    cache = { raw: getItem(KEY), checks: all };
  } catch {
    // storage full or blocked: it's checked again next time
  }
}

let checker: Analyser | null = null;
let latest: object | null = null; // the newest check waiting its turn (one at a time)
let running: { stop: boolean } | null = null;
// Games just brought in, and full reviews ahead of time, go first: the slow
// check of everything else waits for them, then carries on where it was
let first = 0;

/** Do this before the checks running for the screen that's open. */
export async function goFirst<T>(work: () => Promise<T>): Promise<T> {
  first++;
  try {
    while (running) await new Promise((resolve) => setTimeout(resolve, 50));
    return await work();
  } finally {
    first--;
  }
}

/** Check one game (null if it can't be read or is too short). */
async function checkGame(saved: SavedGame, stop: () => boolean): Promise<GameCheck | null | undefined> {
  const [parsed] = readPgn(saved.pgn);
  if (!parsed) return null;
  const { game } = parsed.load();
  if (game.length < 8) return null;
  if (!checker) {
    checker = new Analyser(() => {});
    checker.depth = "light";
  }
  checker.forget();
  const ratings = await rateGame(game, checker, 0, stop);
  if (!ratings) return undefined; // stopped part-way
  const user = saved.user;
  const positions = Array.from({ length: game.length + 1 }, (_, i) => game.positionAt(i));
  const evals = checker.evals;
  const chances = positions.map((position) => {
    if (position.isCheckmate()) return position.turn === user ? 0 : 100;
    const chance = chanceOf(evals.get(fenOf(position))?.score, user);
    return chance === undefined ? -1 : Math.round(chance);
  });
  const division = divide(positions);
  const phaseOf = (ply: number) => (division.end !== undefined && division.end <= ply ? "endgame"
    : ply < (division.middle ?? division.end ?? Infinity) ? "opening" : "middlegame") as "opening" | "middlegame" | "endgame";
  const { game: planned } = planGameOf(saved.id, user, saved.result, positions, game.moves.map((m) => m.move as NormalMove),
    game.moves.map((m) => m.san), evals, ratings, phaseOf);
  const slips = planned.slips.map((s) => ({ ply: s.ply, theme: s.theme, phase: s.phase, drop: Math.round(s.drop) }));
  const best: Record<number, string> = {};
  const wanted = new Set(slips.map((s) => s.ply - 1));
  positions.forEach((position, ply) => {
    if (position.turn !== user || (ply >= OPENING_PLIES && !wanted.has(ply))) return;
    const move = evals.get(fenOf(position))?.best;
    if (move && position.isLegal(move)) best[ply] = makeUci(move);
  });
  return { len: game.length, chances, best, slips, v: 2, mid: division.middle, end: division.end };
}

/** Check these games (the ones not checked yet), one after another, until
 *  done or `keepGoing` says stop. `onEach` after each game. */
export async function checkGames(games: SavedGame[], keepGoing: () => boolean, onEach: () => void, urgent = false) {
  if (running && !(first && !urgent)) running.stop = true;
  const state = { stop: false };
  const waits = () => first > 0 && !urgent;
  latest = state;
  if (!waits()) running = state;
  const stop = () => state.stop || !keepGoing();
  for (let i = 0; i < games.length; ) {
    const saved = games[i];
    if (checkedFully(loadChecks()[saved.id])) {
      i++;
      continue;
    }
    if (stop()) break;
    if (waits()) {
      if (running === state) running = null;
      while (waits() && !stop() && latest === state) await new Promise((resolve) => setTimeout(resolve, 300));
      if (stop() || latest !== state) break;
      running = state;
    }
    const found = await checkGame(saved, () => stop() || waits());
    if (found === undefined) {
      if (stop()) break;
      continue; // (it was only waiting: this game again)
    }
    i++;
    keepCheck(saved.id, found ?? { len: 0, chances: [], best: {}, slips: [] }); // (one that can't be read isn't tried again)
    onEach();
  }
  if (running === state) running = null;
}

/** Today's game, looked at ahead of time (once your games are checked), as a review
 *  would: `keep` saves what was found, so the review opens at once. False: stopped. */
export async function prepareReview(game: Game, depth: ReviewDepth, keepGoing: () => boolean, keep: (found: Analyser) => void, you?: Color): Promise<boolean> {
  if (running) return false;
  const state = { stop: false };
  running = state;
  if (!checker) checker = new Analyser(() => {});
  checker.depth = depth;
  checker.forget();
  try {
    const ratings = await rateGame(game, checker, 6, () => state.stop || !keepGoing(), you);
    if (!ratings) return false;
    keep(checker);
    return true;
  } finally {
    checker.depth = "light";
    checker.forget();
    if (running === state) running = null;
  }
}

/** Stop checking (another screen needs Stockfish). */
export function stopChecks() {
  if (running) running.stop = true;
}
