// Lichess's puzzles by theme, at about your level, as positions to practise:
// the puzzles in a training set (src/app/tests.ts).

import type { NormalMove } from "chessops/types";
import { makeFen } from "chessops/fen";
import { parseUci } from "chessops/util";

import { afterMove } from "../coach";
import type { Mistake } from "../mistakes";
import { readPgn } from "../pgn";
import { loadHistory } from "./coach";

export type PuzzleBand = "first" | "beginner" | "club" | "advanced";
type Row = [string, string, string, number, string];

let puzzles: Promise<Record<string, Record<PuzzleBand, Row[]>>> | null = null;

export const themed = async () => {
  puzzles ??= fetch(`${import.meta.env.BASE_URL}puzzles/themes.json`).then((r) => r.json());
  return puzzles.catch(() => ({} as Record<string, Record<PuzzleBand, Row[]>>));
};

/** Puzzles at about your level: from your opponents' ratings, else your puzzle level. */
export function bandFor(): PuzzleBand {
  const ratings = loadHistory().flatMap((g) => (g.opponentRating ? [g.opponentRating] : [])).slice(0, 40).sort((a, b) => a - b);
  const typical = ratings[ratings.length >> 1];
  if (typical) return typical < 900 ? "first" : typical < 1200 ? "beginner" : typical < 1600 ? "club" : "advanced";
  return "beginner";
}

const today = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60_000) / 86_400_000);

/** A Lichess puzzle as a position to solve: their move first, then yours to find. */
export function puzzleMistake(row: Row): Mistake[] {
  const [id, fen, moves] = row;
  const [theirs, yours] = moves.split(" ");
  const parsed = readPgn(`[FEN "${fen}"]\n[SetUp "1"]\n\n*`)[0]?.load().game;
  const move = parseUci(theirs) as NormalMove | undefined;
  if (!parsed || !move || !yours || !parsed.position.isLegal(move)) return [];
  const after = afterMove(parsed.position, move);
  const phase = row[4].includes("endgame") ? "endgame" : row[4].includes("opening") ? "opening" : "middlegame";
  return [{
    id: `puzzle:${id}`, fen: makeFen(after.toSetup()), best: yours, kind: "drill", phase, source: "a puzzle", added: today(), due: today(), stage: 0,
    solution: moves.split(" ").slice(2),
    // (it opens a move early, so their move is played in and shown, from and to)
    line: { start: fen, moves: [theirs] },
  }];
}
