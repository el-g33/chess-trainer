// The last thing to try before "There was a better move": what the better move did that yours doesn't, said only when the board
// shows it and two in three of Stockfish's lines bear it out (2 January 2027, from the bigger slips that got no reason: in
// most of them the better move plainly attacks, takes, checks or castles, and the slip cost too much for a softer headline).
// Also: the right moves in the wrong order, and who gets the open file. Pure.
import { attacks } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import type { Color, Role } from "chessops/types";
import { makeSquare, opposite } from "chessops/util";

import { isCastling } from "./coach";
import { does } from "./coachRead";
import type { Similar } from "./similar";

interface Line { at: Chess[]; moves: { from: number; to: number; promotion?: Role }[] }
const BIGGER = 10; // points of winning chance: a smaller slip is left at "a better move" sooner than given a soft reason

const pieceAt = (at: Chess, s: number) => at.board.get(s);
const takes = (line: Line, i: number) => (!line.moves[i] || isCastling(line.at[i], line.moves[i]) ? undefined : pieceAt(line.at[i], line.moves[i].to)?.role);
const most = (lines: Line[], so: (line: Line) => boolean) => lines.filter(so).length * 3 >= lines.length * 2;
const same = (a: Line["moves"][0] | undefined, b: Line["moves"][0]) => !!a && a.from === b.from && a.to === b.to;
const open = (at: Chess, file: number) => ![...at.board.pawn].some((s) => (s & 7) === file);
const canCastle = (at: Chess, side: Color) => [...at.castles.castlingRights].some((s) => pieceAt(at, s)?.color === side);
/** The move at which `side` can't castle any more without having castled (undefined: it still can, or did). */
const castlingGone = (line: Line, side: Color, by: number) => {
  for (let i = 0; i < Math.min(by, line.moves.length); i++) {
    if (isCastling(line.at[i], line.moves[i]) && line.at[i].turn === side) return undefined;
    if (canCastle(line.at[i], side) && !canCastle(line.at[i + 1], side)) return i;
  }
  return undefined;
};
const WORTH: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 };

/** `yours`, `top`: every line of Stockfish's about as good as the first, from each of the two moves. `loss`: what the slip cost. `better`: what's said of the better move. */
export function missedMove(before: Chess, yours: Line[], top: Line[], loss: number, better: string, whole: (line: Line, side: Color) => number): Similar | undefined {
  const you = before.turn;
  const they = opposite(you);
  const [m, b] = [yours[0].moves[0], top[0].moves[0]];
  if (!m || !b || same(m, b) || m.promotion || b.promotion) return undefined;
  const castles = isCastling(before, b);

  // (a check that costs them castling)
  if (loss >= BIGGER && !castles && top[0].at[1].isCheck() && !yours[0].at[1].isCheck() && canCastle(before, they) && most(top, (line) => castlingGone(line, they, 2) === 1))
    return { head: "You missed a chance to stop them castling", steps: [] };

  // who gets the open file: their rook goes where yours could have gone
  const file = b.to & 7;
  const rook = !castles && pieceAt(before, b.from)!.role === "rook" && (b.from & 7) !== file && open(before, file)
    && ![...before.board[they]].some((s) => (s & 7) === file && ["rook", "queen"].includes(pieceAt(before, s)!.role));
  if (rook && most(yours, (line) => !!line.moves[1] && !isCastling(line.at[1], line.moves[1]) && pieceAt(line.at[1], line.moves[1].from)!.role === "rook" && (line.moves[1].to & 7) === file && (line.moves[1].from & 7) !== file && open(line.at[2], file)))
    return { head: "They get the open file first", steps: [] };

  // the right moves in the wrong order: after the better move, yours comes next, whatever they answer
  const played = pieceAt(before, m.from)!;
  const order: Similar | undefined = !isCastling(before, m) && played.role !== "king" && m.from !== b.from && !castles && top.length > 1 && most(top, (line) => same(line.moves[2], m)) && !yours[0].at[1].isCheck()
    ? { head: "Right moves, wrong order", steps: [] } : undefined;

  if (loss < BIGGER) return order;

  // castling gone, by a check or a swap of queens, when after the better move it isn't
  const gone = yours.map((line) => castlingGone(line, you, 5)).filter((i) => i !== undefined);
  if (canCastle(before, you) && gone.length === yours.length && gone[0]! > 0 && most(top, (line) => castlingGone(line, you, 6) === undefined))
    return { head: "You lose the right to castle", steps: [{ ply: gone[0]!, text: "Your king has to move, so it can't castle any more.", marks: [{ kind: "square", at: yours[0].at[gone[0]! + 1].board.kingOf(you)!, tone: "bad" }] }] };
  if (castles && !isCastling(before, m) && most(yours, (line) => !line.moves.some((x, i) => line.at[i].turn === you && isCastling(line.at[i], x))))
    return { head: "You missed a chance to castle", steps: [] };
  if (castles) return undefined;

  // what the better move goes after, and yours doesn't: and they have to do something about it
  const targets = (x: typeof m) => (isCastling(before, x) ? [] : does(before, x, you).all.filter((h) => h.role !== "pawn" && h.g >= 1 && h.by === x.to).map((h) => h.s));
  const mine = targets(m);
  // (in view of the piece you moved all the same, if only for a swap)
  const seen = (s: number) => attacks(pieceAt(yours[0].at[1], m.to)!, m.to, yours[0].at[1].board.occupied).has(s);
  const aims = targets(b).filter((s) => mine.includes(s) || isCastling(before, m) || !seen(s));
  const dealt = (line: Line, s: number) => line.moves.slice(1, 7).some((x, i) => (line.at[i + 1].turn === they ? x.from === s || (i === 0 && x.to === b.to) : x.to === s));
  if (aims.length >= 2 && !aims.some((s) => mine.includes(s)) && most(top, (line) => aims.some((s) => dealt(line, s)))) return { head: "You missed a chance to attack two pieces at once", steps: [] };
  // (both moves go for the same piece, each with another pawn or piece)
  const both = aims.find((s) => mine.includes(s));
  const [role, other] = [played.role, pieceAt(before, b.from)!.role];
  if (both !== undefined && m.from !== b.from && !takes(yours[0], 0) && !takes(top[0], 0) && mine.length === 1)
    return { head: role === other ? `Right idea, wrong ${role}` : `You attacked their ${pieceAt(before, both)!.role} with the wrong piece`, steps: [] };
  const aim = aims.find((s) => !mine.includes(s) && most(top, (line) => dealt(line, s)));
  const taken = takes(top[0], 0);
  if (aim !== undefined && !mine.length && !taken) return { head: `You missed a chance to attack their ${pieceAt(before, aim)!.role}`, steps: [] };

  if (order) return order;

  // what there was to take
  if (taken && m.to !== b.to) {
    const back = most(top, (line) => line.moves[1]?.to === b.to);
    if (back && WORTH[other] === WORTH[taken]) return { head: other === taken ? `You missed a chance to swap ${other}s` : `You missed a chance to swap your ${other} for their ${taken}`, steps: [] };
    if (back && other === "rook" && WORTH[taken] === 3 && most(top, (line) => whole(line, you) <= -1)) return { head: "You missed an exchange sacrifice", steps: [] };
    // (a pawn has to stay won)
    if (taken === "pawn" && !most(top, (line) => whole(line, you) >= 1)) return undefined;
    if (!back || WORTH[other] < WORTH[taken] || most(top, (line) => whole(line, you) >= 0)) return { head: `You missed a chance to take their ${taken === "pawn" ? `pawn on ${makeSquare(b.to)}` : taken}`, steps: [] };
  }
  // a pawn break, or a rook for the open file
  if (/is the pawn break/.test(better)) return { head: "You missed the pawn break", steps: [] };
  if (rook && !takes(yours[0], 0)) return { head: "You missed a chance to take the open file", steps: [] };
  return undefined;
}
