// My repertoire: the openings you're playing (or trying out), and how a game
// measured up to the one you meant to play.
//
// You choose as many openings as you like as White and, as Black, against 1.e4,
// against 1.d4 and against anything else, each optionally "since" a month
// (older games aren't judged against it). A single game can be
// marked as something else. A game's check: the setup goals you reached in
// the first 12 moves, and whether you drifted into another opening (the
// Black Lion's ...g6 is a Pirc move). Stockfish then says whether your own
// setup was still playable there (a drift to practise) or not (they forced
// it, and the coach suggests a new plan).

import type { Chess } from "chessops/chess";
import type { Color, NormalMove } from "chessops/types";
import { makeUci } from "chessops/util";

import {
  type Goal, type Opening, type OpeningSystem, REPERTOIRE, adaptationMoves, goalMet, openingNamed, setupMoves,
  currentName, systemFor,
} from "./openings";
import { winningChance } from "./review";
import type { CoachEngine } from "./strategy";

export const REPERTOIRE_KEY = "chess-trainer-repertoire";
export const GAME_PLANS_KEY = "chess-trainer-repertoire-games";

/** Where a choice applies: as White, or as Black against a first move. */
export type Slot = "white" | "e4" | "d4" | "other";
export const SLOTS: Slot[] = ["white", "e4", "d4", "other"];

export interface Choice {
  opening: string;
  since?: string; // "2026-10": games before this month aren't judged against it
}

export type MyRepertoire = Partial<Record<Slot, Choice[]>>;

/** How far into a game the opening is judged: 12 moves each. */
export const OPENING_PLIES = 24;
/** A setup move costing at most this much winning chance (in %) was still
 *  fine, so leaving the setup was a drift rather than forced. */
export const STILL_FINE = 8;
const CHECK_SECONDS = 2;

function read<T>(key: string, empty: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? empty;
  } catch {
    return empty;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage blocked: kept until the page closes
  }
}

export function loadRepertoire(): MyRepertoire {
  const saved = read<Record<string, Choice | Choice[]>>(REPERTOIRE_KEY, {});
  const repertoire: MyRepertoire = {};
  for (const slot of SLOTS) {
    // (it used to be one choice for each slot, with "white2" and "white3" beside "white")
    const list: Choice[] = [];
    for (const choice of (slot === "white" ? ["white", "white2", "white3"] : [slot]).flatMap((key) => saved[key] ?? [])) {
      const opening = currentName(choice.opening);
      if (!list.some((c) => c.opening === opening)) list.push({ ...choice, opening });
    }
    if (list.length) repertoire[slot] = list;
  }
  return repertoire;
}

export function saveRepertoire(repertoire: MyRepertoire) {
  write(REPERTOIRE_KEY, repertoire);
}

export function inRepertoire(opening: string, repertoire = loadRepertoire()): boolean {
  return SLOTS.some((slot) => repertoire[slot]?.some((c) => c.opening === opening));
}

/** Where an opening goes when you add it: White's, or the first move it's mainly an answer to. */
export function mainSlot(opening: Opening): Slot {
  if (opening.colour === "white") return "white";
  const first = (opening.against ?? "e4").split(" ")[0];
  return first === "e4" || first === "d4" ? first : "other";
}

/** Add an opening, from this month on (your older games aren't judged against it). */
export function addToRepertoire(opening: Opening, slot = mainSlot(opening), today = new Date()) {
  const repertoire = loadRepertoire();
  const list = repertoire[slot] ?? [];
  if (list.some((c) => c.opening === opening.name)) return;
  const since = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
  saveRepertoire({ ...repertoire, [slot]: [...list, { opening: opening.name, since }] });
}

/** Take an opening out: of one slot, or of everywhere it is. */
export function removeFromRepertoire(opening: string, from: Slot[] = SLOTS) {
  const repertoire = loadRepertoire();
  for (const slot of from) repertoire[slot] = repertoire[slot]?.filter((c) => c.opening !== opening);
  saveRepertoire(repertoire);
}

/** The openings that fit a slot: White's openings, or Black's for that first move. */
export function openingsForSlot(slot: Slot): Opening[] {
  if (slot === "white") return REPERTOIRE.filter((o) => o.colour === "white");
  const black = REPERTOIRE.filter((o) => o.colour === "black");
  if (slot === "other") return black;
  return black.filter((o) => (o.against ?? "").split(" ").includes(slot));
}

/** The slot a game falls in, from your colour and White's first move. */
export function slotOf(colour: Color, firstMove: string | null): Slot {
  if (colour === "white") return "white";
  const first = firstMove?.split(" ")[0];
  return first === "e4" || first === "d4" ? first : "other";
}

// Per-game choices ("in this game I was trying..."), by the game's key:
// an opening's name, or "" for "not one of mine".
export function loadGamePlans(): Record<string, string> {
  return read<Record<string, string>>(GAME_PLANS_KEY, {});
}

export function setGamePlan(key: string, opening: string | null) {
  const plans = loadGamePlans();
  if (opening === null) delete plans[key];
  else plans[key] = opening;
  write(GAME_PLANS_KEY, plans);
}

/** "2026.11.05" or "2026-11-05" -> "2026-11" (undefined if not a date). */
export function monthOf(date: string | undefined): string | undefined {
  const match = date?.match(/^(\d{4})[.-](\d{2})/);
  return match ? `${match[1]}-${match[2]}` : undefined;
}

/** The opening you meant to play in a game: the game's own choice, else your
 *  repertoire's for its slot (if the game isn't from before you took it up).
 *  With more than one there, the one whose setup the game shows best
 *  (that needs the game's positions; without them, the first). */
export function intendedOpening(
  colour: Color, firstMove: string | null, date?: string, gameKey?: string,
  repertoire = loadRepertoire(), plans = loadGamePlans(), positions?: Chess[],
): Opening | undefined {
  if (gameKey && gameKey in plans) return plans[gameKey] ? openingNamed(plans[gameKey]) : undefined;
  const month = monthOf(date);
  const candidates: Opening[] = [];
  for (const choice of repertoire[slotOf(colour, firstMove)] ?? []) {
    if ((choice.since && month && month < choice.since)) continue;
    const opening = openingNamed(choice.opening);
    if (opening?.colour === colour && !candidates.includes(opening)) candidates.push(opening);
  }
  if (candidates.length < 2 || !positions) return candidates[0];
  return closest(positions, colour, candidates, firstMove);
}

// -- What doesn't belong: moves of a neighbouring opening -------------------

interface Foreign {
  goal: Goal;
  into: string; // the opening that move belongs to
}

/** By system label and White's first move ("*": any other). */
const FOREIGN: Record<string, Record<string, Foreign[]>> = {
  "Black Lion": {
    e4: [{ goal: ["P", ["g6"]], into: "Pirc" }, { goal: ["B", ["g7"]], into: "Pirc" }],
    "*": [{ goal: ["P", ["g6"]], into: "King's Indian" }, { goal: ["B", ["g7"]], into: "King's Indian" }],
  },
  London: { "*": [{ goal: ["N", ["c3"]], into: "Jobava" }] },
  Jobava: { "*": [{ goal: ["P", ["c3"]], into: "London" }] },
};

function foreignFor(system: OpeningSystem, firstMove: string | null): Foreign[] {
  const table = FOREIGN[system.label];
  if (!table) return [];
  const first = firstMove?.split(" ")[0] ?? "";
  return table[first] ?? table["*"] ?? [];
}

// -- A game's check ----------------------------------------------------------

export interface Drift {
  ply: number; // the move that left the setup (1 = White's first move)
  goal: Goal;
  into: string;
}

export interface OpeningCheck {
  opening: Opening;
  system: OpeningSystem;
  colour: Color;
  reached: Goal[]; // setup goals reached in the first 12 moves
  missing: Goal[];
  drift?: Drift;
  plies: number; // how many plies were judged
}

/** Your setup in the first 12 moves, and the first move that belongs to
 *  another opening. `positions[i]` is the position after i plies. */
export function checkOpening(
  positions: Chess[], colour: Color, opening: Opening, firstMove: string | null,
): OpeningCheck {
  const system = systemFor(opening, firstMove);
  const plies = Math.min(OPENING_PLIES, positions.length - 1);
  const reached = system.setup.filter((goal) => positions.slice(0, plies + 1).some((p) => goalMet(p, colour, goal)));
  const missing = system.setup.filter((goal) => !reached.includes(goal));
  let drift: Drift | undefined;
  const foreign = foreignFor(system, firstMove);
  for (let ply = 1; ply <= plies && !drift && foreign.length; ply++) {
    if (positions[ply - 1].turn !== colour) continue; // only your own moves
    for (const f of foreign) {
      if (!goalMet(positions[ply - 1], colour, f.goal) && goalMet(positions[ply], colour, f.goal)) {
        drift = { ply, goal: f.goal, into: f.into };
        break;
      }
    }
  }
  return { opening, system, colour, reached, missing, drift, plies };
}

// -- Stockfish's word on a drift ----------------------------------------------

export interface DriftJudgement {
  /** "drift": your setup was still fine there; "forced": it wasn't, or couldn't be played */
  kind: "drift" | "forced";
  setupMove?: NormalMove; // your setup's best move there
  loss?: number; // what it would have cost, in winning chance (%)
}

/** Was your own setup still playable where you left it? */
export async function judgeDrift(engine: CoachEngine, before: Chess, system: OpeningSystem): Promise<DriftJudgement> {
  const colour = before.turn;
  const candidates = [...setupMoves(before, system.setup), ...adaptationMoves(before, system).map((a) => a.move)];
  const unique = candidates.filter((m, i) => candidates.findIndex((c) => makeUci(c) === makeUci(m)) === i).slice(0, 3);
  if (!unique.length || !engine.moveScore) return { kind: "forced" };
  const [best] = await engine.analyse(before, CHECK_SECONDS);
  if (!best) return { kind: "forced" };
  const bestChance = winningChance(best.score, colour);
  // The setup's own order comes first (the Lion's knight to d7 before ...e5):
  // the first of its moves that was still fine, else the least costly
  let pick: { move: NormalMove; loss: number } | undefined;
  for (const move of unique) {
    const score = await engine.moveScore(before, move, CHECK_SECONDS);
    const loss = Math.max(0, bestChance - winningChance(score, colour));
    if (loss <= STILL_FINE) {
      pick = { move, loss };
      break;
    }
    if (!pick || loss < pick.loss) pick = { move, loss };
  }
  if (!pick) return { kind: "forced" };
  return { kind: pick.loss <= STILL_FINE ? "drift" : "forced", setupMove: pick.move, loss: pick.loss };
}

// -- Your past games, sorted for you to confirm ---------------------------------

export type GroupKind = "kept" | "drift" | "mixed" | "unclear";

/** Which group a game falls in: kept to the opening, drifted into another
 *  (before much of the setup), a mix of both, or not clear by move 12. */
export function groupOf(check: OpeningCheck): { kind: GroupKind; into?: string } {
  const half = check.reached.length >= Math.ceil(check.system.setup.length / 2);
  if (check.drift) return half ? { kind: "mixed", into: check.drift.into } : { kind: "drift", into: check.drift.into };
  return { kind: half ? "kept" : "unclear" };
}

// -- What you actually play as White -----------------------------------------------

/** How well a game shows an opening's setup: the share of its goals reached
 *  by move 12, less a half for drifting out of it. */
export function setupFit(positions: Chess[], colour: Color, opening: Opening, firstMove: string | null): number {
  const check = checkOpening(positions, colour, opening, firstMove);
  return check.reached.length / check.system.setup.length - (check.drift ? 0.5 : 0);
}

/** Of the openings you play here, the one a game shows. As White, the one it fits best; as Black (the Lion
 *  and the Pirc start alike), the one with most of its setup moves played, the first you chose if equal. */
export function closest(positions: Chess[], colour: Color, openings: Opening[], firstMove: string | null): Opening {
  const how = (o: Opening) => (colour === "white" ? setupFit(positions, colour, o, firstMove) : checkOpening(positions, colour, o, firstMove).reached.length);
  return openings.reduce((best, o) => (how(o) > how(best) ? o : best));
}

/** What makes a game each White opening: its first move (the first goal),
 *  then the moves no neighbour shares. */
const SIGNATURES: Record<string, Goal[]> = {
  Italian: [["P", ["e4"]], ["B", ["c4"]]],
  Alapin: [["P", ["e4"]], ["P", ["c3"]]],
  Vienna: [["P", ["e4"]], ["N", ["c3"]]],
  "Advance Caro-Kann": [["P", ["e4"]], ["P", ["d4"]], ["P", ["e5"]]],
  "King's Gambit": [["P", ["e4"]], ["P", ["f4"]]],
  "Anti-Pirc": [["P", ["e4"]], ["P", ["d4"]], ["N", ["c3"]], ["B", ["e3"]]],
  "Anti-Scandinavian": [["P", ["e4"]], ["P", ["d5"]]],
  "Advance French": [["P", ["e4"]], ["P", ["d4"]], ["P", ["e5"]]],
  "Ruy Lopez": [["P", ["e4"]], ["B", ["b5"]]],
  Scotch: [["P", ["e4"]], ["N", ["d4"]]],
  London: [["P", ["d4"]], ["B", ["f4"]], ["P", ["e3"]]],
  Jobava: [["P", ["d4"]], ["N", ["c3"]], ["B", ["f4"]]],
  "Queen's Gambit": [["P", ["d4"]], ["P", ["c4"]], ["N", ["c3"]]],
  Catalan: [["P", ["d4"]], ["P", ["c4"]], ["B", ["g2"]]],
  English: [["P", ["c4"]], ["N", ["c3"]]],
};

/** The White opening a game shows, if any: its first move and signature
 *  moves by move 12, and the best fit of its whole setup among those. */
export function whiteOpeningOf(positions: Chess[], firstMove: string | null): Opening | undefined {
  if (positions.length < 2) return undefined;
  const plies = Math.min(OPENING_PLIES, positions.length - 1);
  const ever = (goal: Goal) => positions.slice(0, plies + 1).some((p) => goalMet(p, "white", goal));
  // (the Italian, the Ruy Lopez and the Scotch are all answers to 1...e5, the Ruy Lopez with a knight on c6:
  // a bishop on b5 against the French isn't one)
  const theirs = (goal: Goal, within: number) => positions.slice(0, within + 1).some((p) => goalMet(p, "black", goal));
  const openGame = (name: string) => theirs(["P", ["e5"]], 6) && (name !== "Ruy Lopez" || theirs(["N", ["c6"]], 8));
  // The Alapin answers 1...c5, with the c-pawn in the first three moves
  // (with Black's pawn already on d4, it's a Smith-Morra Gambit)
  const alapin = () => {
    const pushed = positions.slice(0, 7).find((p) => goalMet(p, "white", ["P", ["c3"]]));
    return !!pushed && theirs(["P", ["c5"]], 4) && !goalMet(pushed, "black", ["P", ["d4"]]);
  };
  // The Vienna: against 1...e5, the queen's knight in the first three moves, before the king's knight
  // or the d-pawn. Its games often look like an Italian later on, so it comes first.
  const vienna = () => {
    const out = positions.slice(0, 6).find((p) => goalMet(p, "white", ["N", ["c3"]]));
    return !!out && theirs(["P", ["e5"]], 4) && !goalMet(out, "white", ["N", ["f3"]]) && !goalMet(out, "white", ["P", ["d4"]]);
  };
  const isVienna = vienna();
  // The King's Gambit: against 1...e5, the f-pawn at move two (its games often look like an Italian later on)
  const isKingsGambit = !!positions[3] && goalMet(positions[3], "white", ["P", ["f4"]]) && goalMet(positions[3], "white", ["P", ["e4"]]) && goalMet(positions[2], "black", ["P", ["e5"]]);
  // The Advance: White pushes to e5 past a black pawn on d5, with ...e6 or ...c6 behind it, before the queen's knight is out
  const advance = (held: string) => {
    const pushed = positions.slice(0, 10).find((p) => goalMet(p, "white", ["P", ["e5"]]));
    return !!pushed && goalMet(pushed, "white", ["P", ["d4"]]) && goalMet(pushed, "black", ["P", ["d5"]]) && goalMet(pushed, "black", ["P", [held]]) &&
      !goalMet(pushed, "white", ["N", ["c3"]]) && !goalMet(pushed, "white", ["N", ["d2"]]);
  };
  const own: Record<string, () => boolean> = { Vienna: () => isVienna, "King's Gambit": () => isKingsGambit, Alapin: alapin, "Advance French": () => advance("e6"), "Advance Caro-Kann": () => advance("c6") && !advance("e6"),
    // (against 1...d6 and 1...g6 only: the same setup is common against the Sicilian)
    "Anti-Pirc": () => goalMet(positions[2], "black", ["P", ["d6", "g6"]]),
    "Anti-Scandinavian": () => goalMet(positions[2], "black", ["P", ["d5"]]) && !!positions[3] && goalMet(positions[3], "white", ["P", ["d5"]]) };
  const fits = (name: string) => (own[name] ? own[name]() : !isVienna && !isKingsGambit && openGame(name));
  let best: { opening: Opening; fit: number } | undefined;
  for (const opening of REPERTOIRE.filter((o) => o.colour === "white" && !o.gambit)) {
    const signature = SIGNATURES[opening.name];
    if (!signature || !goalMet(positions[1], "white", signature[0]) || !signature.every(ever)) continue;
    if (signature[0][1][0] === "e4" && !fits(opening.name)) continue;
    const fit = setupFit(positions, "white", opening, firstMove);
    if (!best || fit > best.fit) best = { opening, fit };
  }
  return best?.opening;
}
