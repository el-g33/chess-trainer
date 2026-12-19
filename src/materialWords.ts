// What a line comes to in material, as the coach says it at its end. It looks at
// where material stands when the line is over, not only at what the line wins: a
// line that wins back two pawns you were already down leaves you level, not ahead.
// Pure, so the tests can check it.

import type { Chess } from "chessops/chess";
import type { Color, Role } from "chessops/types";
import { opposite } from "chessops/util";

import { colourName } from "./coach";

const VALUE: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 };

/** `side`'s material minus the other side's, in pawns. */
export function balanceFor(position: Chess, side: Color): number {
  let total = 0;
  for (const square of position.board.occupied) {
    const piece = position.board.get(square)!;
    total += (piece.color === side ? 1 : -1) * VALUE[piece.role];
  }
  return total;
}

/** The words for a line's material from `start` to `end`, for `side` (`viewer`: who the
 *  coach talks to; null when watching). Undefined: the line wins nothing worth saying. */
export function materialWords(start: Chess, end: Chess, side: Color, viewer: Color | null): string | undefined {
  const gain = balanceFor(end, side) - balanceFor(start, side); // what the line wins
  const standing = balanceFor(end, side); // where material stands at its end
  if (gain < 1) return undefined;
  const named = viewer === null; // watching: "White wins Black's queen"
  const who = named ? colourName(side) : side === viewer ? "you" : "they";
  const [win, come, are] = named ? ["wins", "comes", "is"] : ["win", "come", "are"];
  if (standing < 1) {
    if (standing > -1) return `${who} ${win} the material back, and it's level.`;
    return `${who} ${win} some of it back, but ${who} ${are} still ${standing <= -3 ? "behind in material" : standing <= -2 ? "two pawns down" : "a pawn down"}.`;
  }
  if (gain >= 3 && standing >= 3) {
    // the most valuable piece of theirs that went missing (net: a queen each is a trade, not a queen won)
    const them = opposite(side);
    const gone = (colour: Color, role: Role) => start.board.pieces(colour, role).size() - end.board.pieces(colour, role).size();
    const lost = (["queen", "rook", "bishop", "knight"] as Role[]).find((role) => gone(them, role) > gone(side, role));
    const whose = named ? `${colourName(them)}'s` : them === viewer ? "your" : "their";
    if (lost === "queen") return `${who} ${win} ${whose} queen.`;
    return standing >= 5 ? `${who} ${come} out well ahead in material.` : `${who} ${come} out a ${lost ?? "piece"} up.`;
  }
  return `${who} ${come} out ${standing >= 3 ? "a piece" : standing >= 2 ? "two pawns" : "a pawn"} up.`;
}
