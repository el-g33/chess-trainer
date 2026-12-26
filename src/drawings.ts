// Reasons you can see: the coach's idea about your slip, drawn on the board. The bubble names the idea ("Fork"),
// the board shows why, and a tap gives the sentence. What is drawn is worked out from the position again and has to
// agree with the sentence (the same pieces, on the same squares): when it doesn't, or the idea has nothing to show,
// there's no drawing and the coach just says it.

import { attacks, between, ray } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import type { Color, NormalMove, Role } from "chessops/types";
import { makeSquare, opposite } from "chessops/util";

import { afterMove, isCastling } from "./coach";
import type { Said } from "./phrasebook";
import { forkOf } from "./tactics";
import { bearers } from "./winIdea";

/** good: yours; bad: theirs; plan: what gets stopped, or the shape of the pawns. */
export type Tone = "good" | "bad" | "plan";
export type Mark =
  | { kind: "arrow"; from: number; to: number; tone: Tone; thin?: boolean; dashed?: boolean; bare?: boolean } // (bare: no head)
  | { kind: "square"; at: number; tone: Tone } // a piece that falls, or the one it's all about
  | { kind: "ring"; at: number; tone: Tone; dashed?: boolean } // a target (dashed: a hole)
  | { kind: "chain"; at: number[] } // a line with a dot behind each pawn
  | { kind: "piece"; at: number; role: Role; color: Color } // see-through: where it goes next
  | { kind: "stop"; at: number }; // a cross where a plan ends
export interface Drawing {
  title: string; // the idea's name, all the bubble says at first
  on: "played" | "better" | "before"; // the board it's drawn on: after your move, after the better one, or as you had it to play (what you could take)
  marks: Mark[];
}

const MOST_ARROWS = 4; // more on one square can't be read on a phone

/** The enemy piece of this role that the piece on `from` attacks (undefined: none, or it could be either of two). */
function target(at: Chess, from: number, role: string): number | undefined {
  const piece = at.board.get(from)!;
  const hits = [...attacks(piece, from, at.board.occupied).intersect(at.board[opposite(piece.color)])].filter((s) => at.board.get(s)!.role === role);
  return hits.length === 1 ? hits[0] : undefined;
}
/** The two pieces a fork hits ("king and rook", "two rooks"). `wins`: what it can win, when it hits two of a kind. */
function forked(at: Chess, from: number, words: string, wins: number[] = []): number[] | undefined {
  const piece = at.board.get(from)!;
  const all = [...attacks(piece, from, at.board.occupied).intersect(at.board[opposite(piece.color)])];
  const two = /^two (\w+)s$/.exec(words)?.[1];
  if (two) {
    const both = all.filter((s) => at.board.get(s)!.role === two);
    return both.length === 2 ? both : undefined;
  }
  const hits = words.split(" and ").map((role) => {
    const some = wins.filter((s) => at.board.get(s)?.role === role);
    return target(at, from, role) ?? (some.length === 1 ? some[0] : undefined);
  });
  return hits.length === 2 && hits.every((s) => s !== undefined) ? (hits as number[]) : undefined;
}
/** The piece pinned by the one on `from`, and what stands behind it. */
function pinned(at: Chess, from: number, role: string, behind: string): [number, number] | undefined {
  const piece = at.board.get(from)!;
  if (!["bishop", "rook", "queen"].includes(piece.role)) return undefined;
  const held = target(at, from, role);
  if (held === undefined) return undefined;
  const back = [...ray(from, held)].find((s) => between(from, s).has(held) && at.board.get(s)?.color === opposite(piece.color) && at.board.get(s)!.role === behind && between(held, s).intersect(at.board.occupied).isEmpty());
  return back === undefined ? undefined : [held, back];
}
/** The chain a pawn stands at the head of: the pawns that guard it, each guarded by the next (the longest way back). */
export function chainFrom(at: Chess, head: number): number[] {
  const side = at.board.get(head)!.color;
  const back = [...attacks({ role: "pawn", color: opposite(side) }, head, at.board.occupied).intersect(at.board.pieces(side, "pawn"))];
  return [head, ...back.map((s) => chainFrom(at, s)).sort((a, b) => b.length - a.length)[0] ?? []];
}

/** The drawing for what the coach says about a slip. `reply`: their best answer to it. */
export function drawingOf(said: Said, before: Chess, played: NormalMove, best: NormalMove, reply?: NormalMove): Drawing | undefined {
  const { id, words } = said;
  const you = before.turn;
  const them = opposite(you);
  const after = afterMove(before, played);
  const better = afterMove(before, best);
  const answer = reply && after.isLegal(reply) && !isCastling(after, reply) ? reply : undefined;
  const part = (pattern: RegExp) => pattern.exec(words)?.slice(1);
  const arrow = (from: number, to: number, tone: Tone, how: { thin?: boolean; dashed?: boolean; bare?: boolean } = {}): Mark => ({ kind: "arrow", from, to, tone, ...how });
  const square = (at: number, tone: Tone): Mark => ({ kind: "square", at, tone });
  const ring = (at: number, tone: Tone): Mark => ({ kind: "ring", at, tone });
  // their next move: the arrow, and the piece where it lands
  const arrives = (move: NormalMove): Mark[] => [arrow(move.from, move.to, "bad"), { kind: "piece", at: move.to, role: move.promotion ?? after.board.get(move.from)!.role, color: them }];

  switch (id) {
    case "hanging": case "unsafe": case "unguarded": case "opened": {
      if (!answer || !after.board.get(answer.to)) return undefined;
      const title = { hanging: "Hanging piece", unsafe: "Unsafe square", unguarded: "Guard moved away", opened: "Open to attack" }[id];
      return { title: id === "hanging" && after.board.get(answer.to)!.role === "pawn" ? "Hanging pawn" : title, on: "played", marks: [square(answer.to, "bad"), arrow(answer.from, answer.to, "bad")] };
    }
    case "outnumbered": {
      if (!answer || !after.board.get(answer.to)) return undefined;
      const [attack, guard] = [bearers(after, them, answer.to), bearers(after, you, answer.to)];
      const every = attack.length + guard.length <= MOST_ARROWS;
      return {
        title: `Attacked ${attack.length}, guarded ${guard.length}`, on: "played",
        marks: [square(answer.to, "bad"), ...(every ? [...attack.map((s) => arrow(s, answer.to, "bad", { thin: true })), ...guard.map((s) => arrow(s, answer.to, "good", { thin: true }))] : [arrow(answer.from, answer.to, "bad")])],
      };
    }
    case "free": case "weakSpot": {
      // what you could take, still standing there
      const prize = before.board.get(best.to);
      if (!prize || !words.includes(prize.role === "pawn" ? `${makeSquare(best.to)} pawn` : `${prize.role} on ${makeSquare(best.to)}`)) return undefined;
      if (id === "free") return { title: prize.role === "pawn" ? "Free pawn" : "Free piece", on: "before", marks: [square(best.to, "good"), arrow(best.from, best.to, "good")] };
      const [attack, guard] = [bearers(before, you, best.to), bearers(before, them, best.to)];
      const every = attack.length + guard.length <= MOST_ARROWS;
      return {
        title: `Attacked ${attack.length}, guarded ${guard.length}`, on: "before",
        marks: [square(best.to, "good"), ...(every ? [...attack.map((s) => arrow(s, best.to, "good", { thin: true })), ...guard.map((s) => arrow(s, best.to, "bad", { thin: true }))] : [arrow(best.from, best.to, "good")])],
      };
    }
    case "fork": {
      const hits = forked(better, best.to, part(/forked their (.+)\.$/)?.[0] ?? "", forkOf(before, best)?.hits.map((h) => h.square));
      return hits && { title: "Fork", on: "better", marks: hits.flatMap((s) => [arrow(best.to, s, "good"), ring(s, "good")]) };
    }
    case "forked": {
      if (!answer) return undefined;
      const hits = forked(afterMove(after, answer), answer.to, part(/forking your (.+)\.$/)?.[0] ?? "");
      return hits && { title: "They get a fork", on: "played", marks: [...arrives(answer), ...hits.flatMap((s) => [arrow(answer.to, s, "bad", { thin: true }), ring(s, "bad")])] };
    }
    case "pin": case "pins": {
      const [role, behind] = part(id === "pin" ? /pinned their (\w+) to their (king)/ : /pins their (\w+) to the (\w+)\.$/) ?? [];
      const line = role ? pinned(better, best.to, role, behind) : undefined;
      return line && { title: "Pin", on: "better", marks: [square(line[0], "good"), arrow(best.to, line[0], "good"), arrow(line[0], line[1], "good", { dashed: true, bare: true }), ring(line[1], "good")] };
    }
    case "pinned": {
      const role = part(/pinning your (\w+) to your king/)?.[0];
      const line = role && answer ? pinned(afterMove(after, answer), answer.to, role, "king") : undefined;
      return line && { title: "They get a pin", on: "played", marks: [square(line[0], "bad"), ...arrives(answer!), arrow(answer!.to, line[0], "bad", { thin: true }), arrow(line[0], line[1], "bad", { dashed: true, bare: true }), ring(line[1], "bad")] };
    }
    case "breaks": case "window": case "lostTempo": {
      if (id === "lostTempo" && !/pawn break/.test(words)) return undefined;
      const met = [...attacks({ role: "pawn", color: you }, best.to, better.board.occupied).intersect(better.board.pieces(them, "pawn"))];
      const named = part(/challenging their ([a-h][1-8]) pawn/)?.[0];
      const hit = named ? met.find((s) => makeSquare(s) === named) : met[0];
      if (hit === undefined) return undefined;
      const chain = chainFrom(better, hit);
      return { title: "Pawn break", on: "better", marks: [...(chain.length > 1 ? [{ kind: "chain", at: chain } as Mark] : []), arrow(best.to, hit, "good")] };
    }
    case "blocksIt": case "noCastle": {
      if (!reply || !after.isLegal(reply) || (id === "blocksIt" ? !/: it stops /.test(words) : !isCastling(after, reply))) return undefined;
      const castles = isCastling(after, reply);
      const mover = after.board.get(reply.from)!;
      if (better.board.get(reply.from)?.role !== mover.role || (castles && id === "blocksIt" && !/stops castling/.test(words))) return undefined;
      if (!castles && !words.includes(`${mover.role} ${after.board.get(reply.to) ? "taking on" : "to"} ${makeSquare(reply.to)}`)) return undefined;
      const end = castles ? (reply.from & ~7) + (reply.to > reply.from ? 6 : 2) : reply.to;
      const marks: Mark[] = [arrow(reply.from, end, "plan", { dashed: true, bare: true }), { kind: "stop", at: end }];
      // what it was going for, when the words say so
      const aim = part(/, which would .*\byour (?:([a-h][1-8]) pawn|\w+ on ([a-h][1-8]))/);
      const spot = aim && [...better.board[you]].find((s) => makeSquare(s) === (aim[0] ?? aim[1]));
      if (spot !== undefined && !castles && attacks(mover, end, afterMove(after, reply).board.occupied).has(spot)) marks.unshift(square(spot, "good"), arrow(end, spot, "plan", { dashed: true, thin: true }));
      return { title: castles ? "Stops castling" : /prophylactic/.test(words) ? "Prophylactic move" : "Stops their plan", on: "better", marks };
    }
    case "weakness": {
      const hole = part(/hole on ([a-h][1-8])/)?.[0];
      if (!hole) return undefined;
      return { title: `Hole on ${hole}`, on: "played", marks: [{ kind: "ring", at: "abcdefgh".indexOf(hole[0]) + 8 * (Number(hole[1]) - 1), tone: "bad", dashed: true }] };
    }
    case "withTempo": {
      const hit = target(better, best.to, part(/hitting their (\w+)\.$/)?.[0] ?? "king");
      return hit === undefined ? undefined : { title: "Develop with tempo", on: "better", marks: [square(hit, "good"), arrow(best.to, hit, "good")] };
    }
    case "letTempo": {
      const hit = answer && target(afterMove(after, answer), answer.to, part(/hits your (\w+)\.$/)?.[0] ?? "king");
      return hit === undefined ? undefined : { title: "They gain a tempo", on: "played", marks: [square(hit, "bad"), ...arrives(answer!), arrow(answer!.to, hit, "bad", { thin: true })] };
    }
    default: return undefined;
  }
}
