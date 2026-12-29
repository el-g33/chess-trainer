// A picture for any reason: when an idea has no drawing of its own (src/drawings.ts), the pieces, squares and files its
// sentence names are marked on the board, with an arrow from the move that does it to what it bears on. Only what
// the sentence says and the board shows; nothing named, just the move and the squares it takes hold of. Pure.
import { attacks } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import type { Color, NormalMove, Role } from "chessops/types";
import { opposite } from "chessops/util";

import { afterMove, isCastling } from "./coach";
import { type Mark, type Tone, lineThrough, target } from "./drawings";

const squareAt = (name: string) => "abcdefgh".indexOf(name[0]) + 8 * (Number(name[1]) - 1);
const CENTRE = [27, 28, 35, 36];
const MOST = 3; // (more to look at than this, and nothing stands out)
const NAMES = /\b(your|their) (?:(king|queen|rook|bishop|knight|pawn) on ([a-h][1-8])|([a-h][1-8]) pawn|(king|queen|rook|bishop|knight|pawn)\b)|\b([a-h])-file\b|\b([a-h][1-8])\b/g;

/** `from`: the board the move is played in. `said`: what it does ("guards your knight on c6"). `shown`: is it on the board
 *  already (the better move), or still to come (their reply)? `you`: the side that slipped. */
export function pictureOf(from: Chess, move: NormalMove, said: string, shown: boolean, you: Color): Mark[] {
  const then = afterMove(from, move);
  const side = from.turn;
  const tone: Tone = side === you ? "good" : "bad";
  const step: Mark[] = shown ? [] : [{ kind: "arrow", from: move.from, to: move.to, tone }];
  if (isCastling(from, move)) {
    const king = then.board.kingOf(side)!;
    return [{ kind: "arrow", from: move.from, to: king, tone }, { kind: "ring", at: king, tone }];
  }
  const mover = then.board.get(move.to)!;
  const seen = attacks(mover, move.to, then.board.occupied);
  const marks: Mark[] = [];
  const done = new Set<number>([move.to]);
  for (const m of said.matchAll(NAMES)) {
    if (done.size > MOST) break;
    const [, whose, role, on, pawn, bare, file, spot] = m;
    if (file) {
      const f = "abcdefgh".indexOf(file);
      const line = mover.role === "rook" && (move.to & 7) === f ? [...seen].filter((s) => (s & 7) === f && !then.board.get(s)) : Array.from({ length: 8 }, (_, r) => f + 8 * r).filter((s) => !then.board.get(s));
      marks.push({ kind: "path", at: line, tone });
      continue;
    }
    if (spot) {
      const s = squareAt(spot);
      if (done.has(s)) continue;
      done.add(s);
      marks.push(then.board.get(s) ? { kind: "ring", at: s, tone } : { kind: "path", at: [s], tone: "plan" });
      if (seen.has(s)) marks.push({ kind: "arrow", from: move.to, to: s, tone, thin: true });
      continue;
    }
    const owner = whose === "your" ? you : opposite(you);
    const kind = (role ?? (pawn ? "pawn" : bare)) as Role;
    const named = on ?? pawn;
    const mine = [...seen.intersect(then.board.pieces(owner, kind))];
    const s = named ? squareAt(named) : kind === "king" ? then.board.kingOf(owner) : owner !== side ? target(then, move.to, kind) : mine.length === 1 ? mine[0] : undefined;
    if (s === undefined || done.has(s) || then.board.get(s)?.role !== kind || then.board.get(s)!.color !== owner) continue;
    done.add(s);
    if (seen.has(s)) marks.push({ kind: "square", at: s, tone }, { kind: "arrow", from: move.to, to: s, tone, thin: !shown });
    else marks.push({ kind: "ring", at: s, tone });
  }
  if (/\bcastling\b/.test(said)) {
    const king = then.board.kingOf(opposite(side))!;
    marks.push({ kind: "square", at: king, tone }, ...(seen.has(king) ? [{ kind: "arrow", from: move.to, to: king, tone } as Mark] : []));
  }
  if (marks.length) return [...step, ...marks];
  // nothing named: the move, and what it takes hold of
  const hold = mover.role === "rook" ? longest(then, move.to) : ["pawn", "knight", "bishop"].includes(mover.role) ? CENTRE.filter((s) => seen.has(s)) : [];
  return [...(hold.length ? [{ kind: "path", at: hold, tone } as Mark] : []), { kind: "arrow", from: move.from, to: move.to, tone }];
}
/** The longest way a rook can go up or down its file. */
function longest(at: Chess, from: number): number[] {
  return [from + 8, from - 8].filter((s) => s >= 0 && s < 64).map((s) => lineThrough(at, from, s)).sort((a, b) => b.length - a.length)[0] ?? [];
}
