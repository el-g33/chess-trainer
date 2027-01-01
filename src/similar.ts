// Right idea, wrong piece: when nothing was lost or missed that the coach can name, the move played is put beside the
// better one. The same square with the other rook; a capture with the other piece; the same piece to another square; a
// pawn that could have waited; a check that only hands them a move. Each only when the board shows it (1 January 2027,
// from fifty slips looked at as deep as possible: `trial/deep50` in the data repo). Pure.
import { attacks } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import { makeBoardFen } from "chessops/fen";
import type { Role } from "chessops/types";
import { makeSquare } from "chessops/util";

import { isCastling } from "./coach";
import { type Answer, does } from "./coachRead";
import type { Mark } from "./drawings";

interface Line { at: Chess[]; moves: { from: number; to: number; promotion?: Role }[] }
/** `steps`: what your move left behind, said on the board after that move of the line (0: your move itself). */
export interface Similar { head: string; steps: { ply: number; text: string; marks: Mark[] }[] }

const pieceAt = (at: Chess, s: number) => at.board.get(s);
const sees = (at: Chess, from: number, s: number) => attacks(pieceAt(at, from)!, from, at.board.occupied).has(s);
const takes = (line: Line, i: number) => !!line.moves[i] && !isCastling(line.at[i], line.moves[i]) && !!pieceAt(line.at[i], line.moves[i].to);
const name = (role: Role, s: number) => (role === "pawn" ? `${makeSquare(s)} pawn` : `${role} on ${makeSquare(s)}`);

/** `yours`, `top`: every line of Stockfish's about as good as the first, from each of the two moves. */
export function similar(before: Chess, it: Answer, yours: Line[], top: Line[]): Similar | undefined {
  const you = before.turn;
  const [m, b] = [yours[0].moves[0], top[0].moves[0]];
  if (!m || !b || isCastling(before, m) || isCastling(before, b) || m.promotion || b.promotion) return undefined;
  const [mover, other] = [pieceAt(before, m.from)!, pieceAt(before, b.from)!];
  const taken = pieceAt(before, m.to);

  // a check, and then the move that was better at once: the same position, with them to move
  const wasted = yours.flatMap((line) => top.map((best) => [line, best])).find(([line, best]) => line.at[1].isCheck() && !best.at[1].isCheck() && line.at[3] && best.at[2]
    && makeBoardFen(line.at[3].board) === makeBoardFen(best.at[2].board))?.[0];
  if (wasted) {
    const [, reply, then] = wasted.moves;
    const [who, piece] = [pieceAt(wasted.at[1], reply.from)!.role, pieceAt(wasted.at[2], then.from)!.role];
    return { head: "Your check gave them a free move", steps: [
      { ply: 1, text: `Their ${who} wanted to go to ${makeSquare(reply.to)} anyway.`, marks: [{ kind: "square", at: reply.to, tone: "bad" }] },
      { ply: 2, text: `Your ${piece} could have gone to ${makeSquare(then.to)} at once. Now it's their turn.`, marks: [{ kind: "square", at: then.to, tone: "good" }] },
    ] };
  }

  // the same square, with another piece
  if (m.to === b.to && m.from !== b.from && mover.role !== "king" && (taken || (mover.role === other.role && mover.role !== "pawn"))) {
    return { head: mover.role === other.role && mover.role !== "pawn" ? `Right idea, wrong ${mover.role}` : "You took with the wrong piece", steps: behind(before, yours, top) };
  }

  // both moves go for the same piece, and the better one for another as well
  const also = it.mech === "alsoHits" ? /^Both moves attack their (?!pawn)\w+\. .* attacks their (?!pawn)\w+ on [a-h][1-8] too\.$/.test(it.say) : false;
  if (also) return { head: "You attacked one piece instead of two", steps: [] };

  // a pawn or a piece that could have waited: the better move comes first, and another piece of yours takes it
  if (taken && !takes(top[0], 0) && !top[0].at[1].isCheck() && top.filter((line) => [2, 4].some((i) => takes(line, i) && line.moves[i].to === m.to && line.moves[i].from !== m.from && pieceAt(line.at[i], m.to)!.role === taken.role)).length * 3 >= top.length * 2)
    return { head: `There was no rush to take the ${taken.role}`, steps: [] };

  // the same piece, to another square: where it goes after something your move doesn't
  if (m.from === b.from && m.to !== b.to && !["pawn", "king"].includes(mover.role) && !takes(top[0], 0) && !taken) {
    const targets = (to: typeof m) => does(before, to, you).all.filter((h) => h.by === to.to && h.g >= 1).map((h) => h.s);
    const mine = targets(m);
    if (!yours[0].at[1].isCheck() && targets(b).some((s) => !mine.includes(s))) return { head: `Your ${mover.role} went to the wrong square`, steps: [] };
  }
  return undefined;
}

/** What the piece you moved was doing where it stood, when Stockfish's lines show it mattered. */
function behind(before: Chess, yours: Line[], top: Line[]): Similar["steps"] {
  const you = before.turn;
  const [m, after] = [yours[0].moves[0], yours[0].at[1]];
  const { role } = pieceAt(before, m.from)!;
  const done = (s: number) => sees(before, m.from, s) && !sees(after, m.to, s);
  // (something of theirs it was attacking, and that it takes after the better move)
  for (const line of top) for (const i of [2, 4]) {
    const then = line.moves[i];
    if (then && then.from === m.from && then.to !== m.to && takes(line, i) && done(then.to) && pieceAt(before, then.to)?.color === pieceAt(line.at[i], then.to)!.color)
      return [{ ply: 0, text: `This ${role} was attacking their ${name(pieceAt(before, then.to)!.role, then.to)}.`, marks: [{ kind: "ring", at: then.to, tone: "good" }] }];
  }
  // (something of yours it was guarding, and that they take now)
  for (const line of yours) for (const i of [1, 3]) {
    const s = takes(line, i) ? line.moves[i].to : undefined;
    const kept = s === undefined ? undefined : pieceAt(before, s);
    if (s !== undefined && kept?.color === you && kept.role !== "king" && s !== m.from && s !== m.to && done(s))
      return [{ ply: 0, text: `This ${role} was guarding your ${name(kept.role, s)}.`, marks: [{ kind: "ring", at: s, tone: "bad" }] }];
  }
  // (a rook behind your own pawn, on the file where they push next)
  const reply = yours[0].moves[1];
  const file = m.from & 7;
  if (role === "rook" && reply && pieceAt(after, reply.from)?.role === "pawn" && (reply.to & 7) === file) {
    const pawn = [...before.board.pieces(you, "pawn")].find((s) => (s & 7) === file && sees(before, m.from, s));
    if (pawn !== undefined) return [{ ply: 0, text: `This rook was behind your ${makeSquare(pawn)} pawn.`, marks: [{ kind: "ring", at: pawn, tone: "bad" }] }];
  }
  return [];
}
