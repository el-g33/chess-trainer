// Today: one of your games, walked through (the screen is src/app/todayGame.ts; which
// games, src/todayPlan.ts). What to say about its opening, why the turning move happened (only when the board shows it: an earlier
// move of yours took a guard off the square the piece was lost on), and the one
// rule to take into your next game. Pure: no screen, no engine.

import { attacks } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import type { Color, NormalMove, Square } from "chessops/types";
import { makeSquare } from "chessops/util";

import type { Theme } from "./plan";

export const OPENING_END = 20; // plies: the opening is moves 1 to 10

/** How it stood: "about even", "you were better", "you were worse" (your winning chance). */
export function standingWords(chance: number): string {
  if (chance >= 70) return "you were clearly better";
  if (chance >= 58) return "you were a little better";
  if (chance > 42) return "it was about even";
  if (chance > 30) return "you were a little worse";
  return "you were clearly worse";
}

const ROLE: Record<string, string> = { pawn: "pawn", knight: "knight", bishop: "bishop", rook: "rook", queen: "queen", king: "king" };

/** Does a piece of this side guard the square (in this position)? */
function guards(position: Chess, from: Square, square: Square): boolean {
  const piece = position.board.get(from);
  return !!piece && attacks(piece, from, position.board.occupied).has(square);
}

function guardedBy(position: Chess, side: Color, square: Square): boolean {
  for (const from of position.board[side]) if (from !== square && guards(position, from, square)) return true;
  return false;
}

export interface Why {
  ply: number; // your move that took the guard away
  move: string; // "pawn to f4"
  square: string; // "e5"
  guard: string; // "pawn"
  piece: string; // the piece that was lost: "rook"
  onto?: boolean; // the turning move put it there (nothing guarded the square), rather than taking a guard away
}

/** Why it happened: their reply took a piece of yours that was left with no guard, and
 *  one of your last few moves (the turning move included) moved the piece that had been
 *  guarding it. `positions[i]` is the position after i plies; `reply` their move after
 *  the turning move. Undefined unless the board shows exactly that. */
export function whyItHappened(positions: Chess[], moves: NormalMove[], user: Color, turn: number, reply: NormalMove | undefined): Why | undefined {
  const after = positions[turn];
  if (!reply || !after) return undefined;
  const taken = after.board.get(reply.to);
  if (!taken || taken.color !== user || taken.role === "king") return undefined;
  if (guardedBy(after, user, reply.to)) return undefined; // (still guarded: it wasn't a loose piece)
  for (let ply = turn; ply >= Math.max(1, turn - 6); ply -= 2) {
    const before = positions[ply - 1], move = moves[ply - 1];
    if (!before || !move || before.turn !== user) continue;
    const piece = before.board.get(move.from);
    if (!piece || move.from === reply.to || move.to === reply.to) continue; // (the guard itself: not the piece lost)
    if (!guards(before, move.from, reply.to)) continue;
    // (the piece lost stood there all along, from before that move to the turn: it was guarding that piece)
    let stood = true;
    for (let k = ply - 1; k <= turn; k++) {
      const there = positions[k]?.board.get(reply.to);
      if (!there || there.color !== user || there.role !== taken.role) stood = false;
    }
    if (!stood) continue;
    if (guards(positions[ply], move.to, reply.to)) continue; // (it still guards it from its new square)
    const castle = piece.role === "king" && Math.abs((move.from % 8) - (move.to % 8)) > 1;
    return { ply, move: castle ? "castling" : `${ROLE[piece.role]} to ${makeSquare(move.to)}`, square: makeSquare(reply.to), guard: ROLE[piece.role], piece: ROLE[taken.role] };
  }
  // The turning move itself put the piece on a square nothing guarded
  const last = moves[turn - 1];
  if (last && last.to === reply.to && positions[turn - 1]?.board.get(last.from)?.role === taken.role) {
    return { ply: turn, move: `${ROLE[taken.role]} to ${makeSquare(last.to)}`, square: makeSquare(reply.to), guard: "", piece: ROLE[taken.role], onto: true };
  }
  return undefined;
}

/** The piece their reply took, when it was left with no guard ("pawn", "knight"...). */
export function loosePiece(positions: Chess[], user: Color, turn: number, reply: NormalMove | undefined): string | undefined {
  const after = positions[turn];
  if (!reply || !after) return undefined;
  const taken = after.board.get(reply.to);
  if (!taken || taken.color !== user || taken.role === "king" || guardedBy(after, user, reply.to)) return undefined;
  return ROLE[taken.role];
}

/** The one rule to take into your next game, for this kind of slip. */
export function ruleFor(theme: Theme | undefined, why?: Why): string {
  if (why?.onto) return "Before a piece moves: will anything guard it on its new square?";
  if (why) return why.guard === "pawn" ? "Before a pawn moves: what was it guarding?" : `Before a piece moves: what was it guarding?`;
  switch (theme) {
    case "hung": return "Before each move: is every piece still guarded?";
    case "pawn": return "Before each move: is every pawn still guarded?";
    case "fork": return "Before each move: can their knight or queen hit two of your pieces at once?";
    case "mated": return "Before each move: what checks can they give?";
    default: return "Before each move: what is their best reply?";
  }
}

/** The opening's name from a game's PGN (its Opening header, else the name in its ECOUrl). */
export function pgnOpening(pgn: string): string | undefined {
  const named = /\[Opening "([^"]+)"\]/.exec(pgn)?.[1];
  if (named && named !== "?") return named;
  const slug = /\[ECOUrl "[^"]*\/openings\/([^"]+)"\]/.exec(pgn)?.[1];
  if (!slug) return undefined;
  const name = slug.split(/[-.]*\d/)[0].replace(/-/g, " ").trim();
  // (the opening, not its variation: "Pirc Defense", not "Pirc Defense Modern Defense Geller")
  return /^.*?\b(?:Defense|Defence|Opening|Game|Gambit|Attack|System)\b/.exec(name)?.[0] ?? (name || undefined);
}
