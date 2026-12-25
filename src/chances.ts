// When they slip, do you punish it? Every chance your opponents gave you (a move of
// theirs that raised your winning chance a good deal), what kind it was, and whether
// you took it. Made from the background checks, so nothing here runs Stockfish: a
// chance you missed is named by the move that was there (kept before each slip), one
// you took by the move you played.

import type { Chess } from "chessops/chess";
import type { Color, NormalMove, Role } from "chessops/types";
import { parseUci } from "chessops/util";

import type { GameCheck } from "./openingStory";
import { forkOf, freeTake } from "./tactics";
import type { GameRef, StatGame, StatRow, Train } from "./yourStats";

export type ChanceKind = "mate" | "free" | "fork" | "tactic" | "quiet";

export interface Chance {
  ply: number; // after your move (1 = the game's first move)
  kind: ChanceKind;
  taken: boolean;
}

const VALUE: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 };
const GIFT = 10; // their move gave you at least this much winning chance
const KEPT = 10; // you took it if you kept all but this much
const MATE = 100; // (only a forced checkmate is a certain win)
const AHEAD = 2; // a tactic: up this much material...
const SOON = 5; // ...within these plies

function material(position: Chess, colour: Color): number {
  let sum = 0;
  for (const [, piece] of position.board) sum += piece.color === colour ? VALUE[piece.role] : -VALUE[piece.role];
  return sum;
}

/** The chances you were given in one game. */
export function chancesOf(positions: Chess[], moves: NormalMove[], colour: Color, check: GameCheck): Chance[] {
  const { chances } = check;
  const slips = new Map(check.slips.map((s) => [s.ply, s.theme]));
  const out: Chance[] = [];
  for (let i = 1; i < moves.length; i++) {
    const before = positions[i];
    const [then, now, next] = [chances[i - 1], chances[i], chances[i + 1]];
    if (!before || before.turn !== colour || [then, now, next].some((c) => c === undefined || c < 0)) continue;
    if (now - then < GIFT) continue;
    const taken = !slips.has(i + 1) && now - next < KEPT;
    const best = check.best[i] ? parseUci(check.best[i]) as NormalMove | undefined : undefined;
    const move = taken ? moves[i] : best;
    if (!move || !before.isLegal(move)) {
      out.push({ ply: i + 1, kind: now === MATE ? "mate" : "quiet", taken });
      continue;
    }
    // (taking back what they just took is no chance to spot)
    if (positions[i - 1].board.get(moves[i - 1].to) && moves[i - 1].to === move.to) continue;
    const take = freeTake(before, move);
    let kind: ChanceKind = "quiet";
    if (now === MATE) kind = "mate";
    else if (take?.free && take.victim !== "pawn") kind = "free";
    else if (forkOf(before, move)) kind = "fork";
    else if (taken ? wins(positions, chances, i, colour) : slips.get(i + 1) === "missed-tactic") kind = "tactic";
    out.push({ ply: i + 1, kind, taken });
  }
  return out;
}

/** What you played there won material within a few moves (and not because they slipped again). */
function wins(positions: Chess[], chances: number[], i: number, colour: Color): boolean {
  const start = material(positions[i], colour);
  for (let k = 1; k <= SOON && positions[i + k]; k++) {
    if (k > 1 && k % 2 === 0 && chances[i + k] - chances[i + k - 1] >= GIFT) return false;
    // (counted once they've had their chance to take back)
    if (k % 2 === 0 && material(positions[i + k], colour) - start >= AHEAD) return true;
  }
  return false;
}

// -- Over your games ----------------------------------------------------------------------

export const CHANCE_KINDS: ChanceKind[] = ["mate", "free", "quiet", "fork", "tactic"];
export const CHANCE_WORDS: Record<ChanceKind, string> = {
  mate: "Checkmates", free: "Free pieces", quiet: "Quieter chances", fork: "Forks", tactic: "Other winning tactics",
};

export interface ChanceFigures {
  kind: ChanceKind;
  given: number;
  taken: number;
  low: boolean; // you let a lot of these go, and there's something to practise
  missed: GameRef[]; // every one you missed
}

export function chanceFigures(games: StatGame[]): { given: number; taken: number; kinds: ChanceFigures[] } {
  const kinds = CHANCE_KINDS.map((kind) => {
    const all = games.flatMap((g) => (g.chancesGiven ?? []).filter((c) => c.kind === kind).map((c) => ({ id: g.id, ply: c.ply, taken: c.taken })));
    const taken = all.filter((c) => c.taken).length;
    return { kind, given: all.length, taken, low: kind !== "quiet" && all.length >= 5 && taken < all.length * 0.6,
      missed: all.filter((c) => !c.taken).map(({ id, ply }) => ({ id, ply })) };
  }).filter((k) => k.given).sort((a, b) => b.taken / b.given - a.taken / a.given);
  return { given: kinds.reduce((s, k) => s + k.given, 0), taken: kinds.reduce((s, k) => s + k.taken, 0), kinds };
}

/** Each kind that can be practised, as Today's training takes them (free pieces have a row of their own). */
const TRAINS: Partial<Record<ChanceKind, Omit<Train, "positions" | "key" | "take">>> = {
  fork: { name: "Spotting forks", themes: ["fork"], cue: "You had a fork here. Find it.", puzzleCue: "Look for a fork: one piece hitting two things." },
  tactic: { name: "Spotting tactics", themes: ["pin", "skewer", "discoveredAttack", "trappedPiece", "capturingDefender"],
    cue: "You could have won material here. Find how.", puzzleCue: "There's a way to win material here." },
  mate: { name: "Finishing with checkmate", themes: ["mateIn1", "mateIn2"], cue: "You had a checkmate here. Checks first.", puzzleCue: "There's a checkmate here." },
};

export function chanceRows(games: StatGame[]): StatRow[] {
  return chanceFigures(games).kinds.flatMap(({ kind, given, missed }) => {
    const train = TRAINS[kind];
    if (!train || !missed.length) return [];
    const share = missed.length / given;
    return [{
      key: "chance" as const, group: "board" as const, question: CHANCE_WORDS[kind],
      answer: `You missed ${missed.length} of the ${given} you were given`,
      tone: given < 5 ? "none" as const : share >= 0.4 ? "bad" as const : share >= 0.2 ? "mid" as const : "good" as const,
      games: missed, train: { ...train, key: `chance:${kind}`, take: true, positions: missed },
    }];
  });
}
