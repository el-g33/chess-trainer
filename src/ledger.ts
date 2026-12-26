// What a position is worth, item by item: the things a player can point at
// (a king in the middle, a bishop with no squares, a weak pawn, an open file).
// What each is worth was learnt from Stockfish's own scores (tools/fitLedger.ts),
// so comparing two positions says which of them the score is about. Pure.

import { attacks, pawnAttacks } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import { SquareSet } from "chessops/squareSet";
import type { Color, Role } from "chessops/types";
import { opposite } from "chessops/util";

export const TERMS = ["material", "bishopPair", "castled", "canCastle", "shield", "kingFile", "kingHeat", "minorRoom", "rookRoom", "queenRoom", "atHome",
  "openFile", "seventh", "outpost", "passed", "farPassed", "isolated", "doubled", "backward", "centre", "space", "loose", "kingActive"] as const;
export type Term = (typeof TERMS)[number];
/** One thing on the board: what kind, how much of it, and which piece. */
export interface Item { term: Term; size: number; square?: number }

const VALUE: Record<Role, number> = { pawn: 1, knight: 3.1, bishop: 3.3, rook: 5, queen: 9.3, king: 0 };
const fileOf = (s: number) => s & 7;
const rel = (side: Color, s: number) => (side === "white" ? s >> 3 : 7 - (s >> 3));
const near = (a: number, b: number) => Math.max(Math.abs(fileOf(a) - fileOf(b)), Math.abs((a >> 3) - (b >> 3)));

/** Everything one side has, good and bad (bad things have a weight below nothing). */
export function items(position: Chess, side: Color): Item[] {
  const board = position.board;
  const them = opposite(side);
  const out: Item[] = [];
  const add = (term: Term, size: number, square?: number) => { if (size) out.push({ term, size, ...(square === undefined ? {} : { square }) }); };
  const pawns = [...board.pieces(side, "pawn")];
  const theirs = [...board.pieces(them, "pawn")];
  const king = board.kingOf(side)!;
  const theirKing = board.kingOf(them)!;
  let pawnHits = SquareSet.empty();
  for (const p of theirs) pawnHits = pawnHits.union(pawnAttacks(them, p));
  const heavy = board.queen.size() + board.rook.size() / 2 + (board.knight.size() + board.bishop.size()) / 4;
  const middle = Math.min(1, heavy / 5); // (1 with most pieces on, towards 0 in an endgame)

  for (const s of board[side]) add("material", VALUE[board.get(s)!.role], s);
  if (board.pieces(side, "bishop").size() >= 2) add("bishopPair", 1);
  // the king
  const home = rel(side, king) === 0;
  const tucked = home && (fileOf(king) >= 6 || fileOf(king) <= 2);
  if (tucked) add("castled", middle, king);
  else if (position.castles.castlingRights.intersect(SquareSet.fromRank(side === "white" ? 0 : 7)).nonEmpty()) add("canCastle", middle, king);
  if (home) add("shield", middle * pawns.filter((p) => Math.abs(fileOf(p) - fileOf(king)) <= 1 && rel(side, p) <= 2).length, king);
  for (let f = Math.max(0, fileOf(king) - 1); f <= Math.min(7, fileOf(king) + 1); f++) if (!pawns.some((p) => fileOf(p) === f)) add("kingFile", middle, king);
  let heat = 0;
  for (const s of board[side]) {
    const piece = board.get(s)!;
    if (piece.role === "pawn" || piece.role === "king") continue;
    const seen = attacks(piece, s, board.occupied);
    if ([...seen].some((t) => near(t, theirKing) <= 1)) heat += piece.role === "queen" ? 2 : 1;
    const room = seen.diff(board[side]).diff(pawnHits).size();
    if (piece.role === "knight" || piece.role === "bishop") add("minorRoom", room, s);
    if (piece.role === "rook") add("rookRoom", room, s);
    if (piece.role === "queen") add("queenRoom", room, s);
    if ((piece.role === "knight" || piece.role === "bishop") && rel(side, s) === 0) add("atHome", middle, s);
    if (piece.role === "rook" && !pawns.some((p) => fileOf(p) === fileOf(s))) add("openFile", theirs.some((p) => fileOf(p) === fileOf(s)) ? 0.5 : 1, s);
    if (piece.role === "rook" && rel(side, s) === 6) add("seventh", 1, s);
    if ((piece.role === "knight" || piece.role === "bishop") && rel(side, s) >= 3 && rel(side, s) <= 5 && pawnAttacks(them, s).intersect(board.pieces(side, "pawn")).nonEmpty()
      && !theirs.some((p) => Math.abs(fileOf(p) - fileOf(s)) === 1 && rel(side, p) > rel(side, s))) add("outpost", 1, s);
    // attacked with nothing guarding it
    if (position.kingAttackers(s, them, board.occupied).nonEmpty() && position.kingAttackers(s, side, board.occupied).isEmpty()) add("loose", VALUE[piece.role], s);
  }
  add("kingHeat", middle * heat * heat, theirKing);
  // the pawns
  for (const p of pawns) {
    const f = fileOf(p);
    const beside = pawns.filter((q) => Math.abs(fileOf(q) - f) === 1);
    if (!theirs.some((q) => Math.abs(fileOf(q) - f) <= 1 && rel(side, q) > rel(side, p))) {
      add("passed", 1, p);
      if (rel(side, p) >= 4) add("farPassed", (rel(side, p) - 3) ** 2, p);
    }
    if (!beside.length) add("isolated", 1, p);
    else if (beside.every((q) => rel(side, q) > rel(side, p)) && pawnHits.has(p + (side === "white" ? 8 : -8))) add("backward", 1, p);
    if (pawns.some((q) => fileOf(q) === f && rel(side, q) > rel(side, p))) add("doubled", 1, p);
    if ((f === 3 || f === 4) && (rel(side, p) === 3 || rel(side, p) === 4)) add("centre", middle, p);
    if (f >= 2 && f <= 5 && rel(side, p) >= 4) add("space", middle, p);
  }
  if (middle < 0.45) add("kingActive", 4 - Math.max(Math.abs(fileOf(king) - 3.5), Math.abs((king >> 3) - 3.5)), king);
  return out;
}

/** How much of each kind `side` has over the other. */
export function totals(position: Chess, side: Color): Record<Term, number> {
  const sum = Object.fromEntries(TERMS.map((t) => [t, 0])) as Record<Term, number>;
  for (const item of items(position, side)) sum[item.term] += item.size;
  for (const item of items(position, opposite(side))) sum[item.term] -= item.size;
  return sum;
}
