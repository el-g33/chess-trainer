// Reasons you can see: the coach's idea about your slip, drawn on the board. The bubble names the idea ("Fork"),
// the board shows why, and a tap gives the sentence. What is drawn is worked out from the position again and has to
// agree with the sentence (the same pieces, on the same squares): when it doesn't, or the idea has nothing to show,
// there's no drawing and the coach just says it.

import { attacks, between, ray } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import type { Color, NormalMove, Role } from "chessops/types";
import { makeSquare, opposite } from "chessops/util";

import { afterMove, isCastling } from "./coach";
import { turned } from "./futures";
import type { Said } from "./phrasebook";
import { forkOf } from "./tactics";
import { bearers } from "./winIdea";

/** good: yours; bad: theirs; plan: what gets stopped, or the shape of the pawns. */
export type Tone = "good" | "bad" | "plan";
export type Mark =
  | { kind: "arrow"; from: number; to: number; tone: Tone; thin?: boolean; dashed?: boolean; bare?: boolean } // (bare: no head)
  | { kind: "square"; at: number; tone: Tone } // a piece that falls, or the one it's all about
  | { kind: "ring"; at: number; tone: Tone; dashed?: boolean } // a target (dashed: a hole)
  | { kind: "path"; at: number[]; tone: Tone } // squares in a row: an open line, a rank taken over, squares it controls
  | { kind: "chain"; at: number[] } // a line with a dot behind each pawn
  | { kind: "piece"; at: number; role: Role; color: Color } // see-through: where it goes next
  | { kind: "stop"; at: number } // a cross where a plan ends
  | { kind: "shut"; at: number; tone: Tone }; // a square the king can't go to
export interface Drawing {
  title: string; // the idea's name, all the bubble says at first
  on: "played" | "better" | "before"; // the board it's drawn on: after your move, after the better one, or as you had it to play (what you could take)
  marks: Mark[];
}

const MOST_ARROWS = 4; // more on one square can't be read on a phone

/** The enemy piece of this role that the piece on `from` attacks (undefined: none, or it could be either of two). */
export function target(at: Chess, from: number, role: string): number | undefined {
  const piece = at.board.get(from)!;
  const hits = [...attacks(piece, from, at.board.occupied).intersect(at.board[opposite(piece.color)])].filter((s) => at.board.get(s)!.role === role);
  return hits.length === 1 ? hits[0] : undefined;
}
/** The two pieces a fork hits ("king and rook", "two rooks"). `wins`: what it can win, when it hits two of a kind. */
export function forked(at: Chess, from: number, words: string, wins: number[] = []): number[] | undefined {
  const piece = at.board.get(from)!;
  const all = [...attacks(piece, from, at.board.occupied).intersect(at.board[opposite(piece.color)])];
  const two = /^(?:two|both) (\w+)s$/.exec(words)?.[1];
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

/** Where a piece named in the words stands ("rook on h8", "e5 pawn"), when that's what is there. */
export function named(at: Chess, words: string, side: Color): number | undefined {
  const [, role, on, pawn] = /^(?:(\w+) on ([a-h][1-8])|([a-h][1-8]) pawn)$/.exec(words) ?? [];
  const square = on ?? pawn;
  return square ? [...at.board.pieces(side, (role ?? "pawn") as Role)].find((s) => makeSquare(s) === square) : undefined;
}

/** The drawing for what the coach says about a slip. `reply`: their best answer to it. `next`: what you'd play after the better move, if they did nothing. */
export function drawingOf(said: Said, before: Chess, played: NormalMove, best: NormalMove, reply?: NormalMove, next?: NormalMove): Drawing | undefined {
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

  const goesAfter = (what: string) => lookingAt(better, best.to, named(better, what, them), "good", (role) => `Goes after their ${role}`);

  switch (id) {
    case "hanging": case "unsafe": case "unguarded": case "opened": {
      if (!answer || !after.board.get(answer.to)) return undefined;
      const it = after.board.get(answer.to)!.role;
      const title = { hanging: `Your ${it} is hanging`, unsafe: `Not safe on ${makeSquare(answer.to)}`, unguarded: `Your ${it} lost its guard`, opened: `Your ${it} is open to attack` }[id];
      // (the piece you moved used to guard it: where it stood, and what it held)
      const guard = before.board.get(played.from)!;
      const held = id === "unguarded" && attacks(guard, played.from, before.board.occupied).has(answer.to) && !after.board.get(played.from);
      const gone: Mark[] = held ? [{ kind: "ring", at: played.from, tone: "plan", dashed: true }, { kind: "piece", at: played.from, role: guard.role, color: you }, arrow(played.from, answer.to, "plan", { thin: true, dashed: true, bare: true })] : [];
      return { title, on: "played", marks: [square(answer.to, "bad"), ...gone, arrow(answer.from, answer.to, "bad")] };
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
      if (id === "free") return { title: `Free ${prize.role}`, on: "before", marks: [square(best.to, "good"), arrow(best.from, best.to, "good")] };
      const [attack, guard] = [bearers(before, you, best.to), bearers(before, them, best.to)];
      const every = attack.length + guard.length <= MOST_ARROWS;
      return {
        title: `Attacked ${attack.length}, guarded ${guard.length}`, on: "before",
        marks: [square(best.to, "good"), ...(every ? [...attack.map((s) => arrow(s, best.to, "good", { thin: true })), ...guard.map((s) => arrow(s, best.to, "bad", { thin: true }))] : [arrow(best.from, best.to, "good")])],
      };
    }
    case "fork": {
      const hits = forked(better, best.to, part(/forked their (.+)\.$/)?.[0] ?? "", forkOf(before, best)?.hits.map((h) => h.square));
      return hits && { title: `Fork: ${part(/forked their (.+)\.$/)![0]}`, on: "better", marks: hits.flatMap((s) => [arrow(best.to, s, "good"), ring(s, "good")]) };
    }
    case "forked": {
      if (!answer) return undefined;
      const hits = forked(afterMove(after, answer), answer.to, part(/forking your (.+)\.$/)?.[0] ?? "");
      return hits && { title: `They fork ${part(/forking your (.+)\.$/)![0]}`, on: "played", marks: [...arrives(answer), ...hits.flatMap((s) => [arrow(answer.to, s, "bad", { thin: true }), ring(s, "bad")])] };
    }
    case "pin": case "pins": {
      const front = part(/which is pinned to their (\w+)\.$/)?.[0] as Role | undefined;
      if (front) return held(better, best.to, them, front, "good", "better");
      const [role, behind] = part(id === "pin" ? /pinned their (\w+) to their (king)/ : /pins their (\w+) to the (\w+)\.$/) ?? [];
      const line = role ? pinned(better, best.to, role, behind) : undefined;
      return line && { title: `Pins their ${role}`, on: "better", marks: [square(line[0], "good"), arrow(best.to, line[0], "good"), arrow(line[0], line[1], "good", { dashed: true, bare: true }), ring(line[1], "good")] };
    }
    case "pinned": {
      const front = part(/which is pinned to your (\w+)\.$/)?.[0] as Role | undefined;
      if (front) return answer && held(after, answer.to, you, front, "bad", "played", answer);
      const role = part(/pinning your (\w+) to your king/)?.[0];
      const line = role && answer ? pinned(afterMove(after, answer), answer.to, role, "king") : undefined;
      return line && { title: `They pin your ${role}`, on: "played", marks: [square(line[0], "bad"), ...arrives(answer!), arrow(answer!.to, line[0], "bad", { thin: true }), arrow(line[0], line[1], "bad", { dashed: true, bare: true }), ring(line[1], "bad")] };
    }
    case "breaks": case "window": case "lostTempo": {
      if (id === "lostTempo" && !/pawn break/.test(words)) {
        const what = part(/goes after their (.+)\.$/)?.[0];
        return what ? goesAfter(what) : undefined;
      }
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
      // the line your piece holds, right through the square they wanted
      const wall = isCastling(before, best) ? [] : lineThrough(better, best.to, end);
      if (wall.length > 1) marks.unshift({ kind: "path", at: wall, tone: "good" });
      // what it was going for, when the words say so
      const aim = part(/, which would .*\byour (?:([a-h][1-8]) pawn|\w+ on ([a-h][1-8]))/);
      const spot = aim && [...better.board[you]].find((s) => makeSquare(s) === (aim[0] ?? aim[1]));
      if (spot !== undefined && !castles && attacks(mover, end, afterMove(after, reply).board.occupied).has(spot)) marks.unshift(square(spot, "good"), arrow(end, spot, "plan", { dashed: true, thin: true }));
      return { title: castles ? "Stops castling" : /prophylactic/.test(words) ? "Prophylactic move" : "Stops their plan", on: "better", marks };
    }
    case "covers": {
      const said = part(/it guards ([a-h][1-8]), so (\w+) to ([a-h][1-8])/);
      const mover = reply && better.board.get(reply.from);
      if (!said || !reply || mover?.role !== said[1] || makeSquare(reply.to) !== said[0] || !better.isLegal(reply) || !attacks(better.board.get(best.to)!, best.to, better.board.occupied).has(reply.to)) return undefined;
      const check = afterMove(better, reply).isCheck();
      return { title: `${check ? "Stops the check on" : "Guards"} ${said[0]}`, on: "better", marks: [arrow(reply.from, reply.to, "plan", { dashed: true, bare: true }), arrow(best.to, reply.to, "good"), { kind: "stop", at: reply.to }] };
    }
    case "tempo": {
      // (hitting a piece and what follows: played out in `nextSteps`)
      const role = part(/it gains a tempo by chasing their (\w+)\.$/)?.[0];
      const hit = role ? target(better, best.to, role) : undefined;
      if (hit !== undefined) return { title: "Gains a tempo", on: "better", marks: [square(hit, "good"), arrow(best.to, hit, "good")] };
      if (!/it clears the way to castle, which comes next\.$/.test(words)) return undefined;
      const king = better.board.kingOf(you)!;
      const side = best.from > king ? 1 : -1;
      return { title: "Room to castle", on: "better", marks: [arrow(king, king + 2 * side, "plan"), { kind: "piece", at: king + 2 * side, role: "king", color: you }] };
    }
    case "weakness": {
      const file = part(/^That opens the ([a-h])-file in front of your king\.$/)?.[0];
      if (file) {
        const king = after.board.kingOf(you)!;
        const then = answer ? afterMove(after, answer) : after;
        const from = [...then.board[them]].find((s) => (s & 7) === (king & 7) && ["rook", "queen"].includes(then.board.get(s)!.role) && attacks(then.board.get(s)!, s, then.board.occupied).has(king));
        if (from === undefined || "abcdefgh"[king & 7] !== file) return undefined;
        const safe = isCastling(before, best) ? better.board.kingOf(you) : undefined;
        return { title: "Your king is on an open file", on: "played", marks: [
          { kind: "path", at: [...between(from, king)], tone: "bad" }, square(king, "bad"), ...(answer && answer.from !== from ? [arrow(answer.from, answer.to, "bad", { thin: true })] : []), arrow(from, king, "bad", { dashed: true }),
          ...(safe === undefined ? [] : [{ kind: "ring", at: safe, tone: "good", dashed: true } as Mark, ...(after.board.get(safe) ? [] : [{ kind: "piece", at: safe, role: "king", color: you } as Mark])]),
        ] };
      }
      const hole = part(/hole on ([a-h][1-8])/)?.[0];
      if (!hole) return undefined;
      return { title: `Hole on ${hole}: no pawn can guard it`, on: "played", marks: [{ kind: "ring", at: "abcdefgh".indexOf(hole[0]) + 8 * (Number(hole[1]) - 1), tone: "bad", dashed: true }] };
    }
    case "withTempo": {
      const hit = target(better, best.to, part(/hitting their (\w+)\.$/)?.[0] ?? "king");
      return hit === undefined ? undefined : { title: "Develop with tempo", on: "better", marks: [square(hit, "good"), arrow(best.to, hit, "good")] };
    }
    case "letTempo": {
      const hit = answer && target(afterMove(after, answer), answer.to, part(/hits your (\w+)\.$/)?.[0] ?? "king");
      return hit === undefined ? undefined : { title: "They gain a tempo", on: "played", marks: [square(hit, "bad"), ...arrives(answer!), arrow(answer!.to, hit, "bad", { thin: true })] };
    }
    case "threatens": {
      const start = turned(better, you);
      const after = part(/goes after their (\w+ on [a-h][1-8])\.$/)?.[0];
      if (after) {
        const hit = named(start, after, them);
        if (hit === undefined || !attacks(start.board.get(best.to)!, best.to, start.board.occupied).has(hit)) return undefined;
        return { title: `Going after a ${start.board.get(hit)!.role}`, on: "better", marks: [square(hit, "good"), arrow(best.to, hit, "good")] };
      }
      // (what the words threaten has to be the move Stockfish would play next)
      if (!next || !start.isLegal(next) || isCastling(start, next)) return undefined;
      const [take, step, , more] = part(/it threatens (?:to take their ([^,]+?)|(\w+ to [a-h][1-8]))(, (.+))?\.$/) ?? [];
      const mover = start.board.get(next.from)!;
      if (take ? named(start, take, them) !== next.to : step !== `${mover.role} to ${makeSquare(next.to)}`) return undefined;
      const then = afterMove(start, next);
      const marks: Mark[] = take ? [square(next.to, "good"), arrow(next.from, next.to, "good")] : [arrow(next.from, next.to, "good"), { kind: "piece", at: next.to, role: next.promotion ?? mover.role, color: you }];
      const hitsAll = (hits: number[]) => marks.push(...hits.flatMap((s) => [arrow(next.to, s, "good", { thin: true }), ring(s, "good")]));
      const fork = /^forking (.+)$/.exec(more ?? "")?.[1];
      if (fork) {
        const hits = forked(then, next.to, fork, forkOf(start, next)?.hits.map((h) => h.square));
        if (hits) hitsAll(hits);
        // (the piece it takes on the way is a threat of its own)
        if (hits || !take) return hits && { title: "Threat: a fork", on: "better", marks };
      }
      if (/checkmate/.test(more ?? "")) {
        const king = then.board.kingOf(them);
        return king === undefined ? undefined : { title: "Threat: checkmate", on: "better", marks: [...marks, ring(king, "good")] };
      }
      if (take) return { title: `Threat on their ${start.board.get(next.to)!.role}`, on: "better", marks };
      const [, what] = /^(?:winning the|hitting their) (.+)$/.exec(more ?? "") ?? [];
      const hit = !what ? undefined : named(then, what, them) ?? target(then, next.to, what);
      if (hit === undefined || !attacks(then.board.get(next.to)!, next.to, then.board.occupied).has(hit)) return undefined;
      hitsAll([hit]);
      return { title: `Threat on their ${then.board.get(hit)!.role}`, on: "better", marks };
    }
    case "prepares": {
      // the next move, and what it's for: yellow, like every plan
      const start = turned(better, you);
      const [way, role, to, , aim] = part(/it (makes way for|gets ready for|prepares) (\w+) to ([a-h][1-8])(, (.+))?\.$/) ?? [];
      if (!way) return undefined;
      const end = "abcdefgh".indexOf(to[0]) + 8 * (Number(to[1]) - 1);
      const able = [...start.board.pieces(you, role as Role)].filter((from) => start.isLegal({ from, to: end }));
      const from = able.length === 1 ? able[0] : able.find((s) => s === next?.from && end === next.to);
      if (from === undefined || start.board.get(end)) return undefined;
      const then = afterMove(start, { from, to: end });
      const hits = attacks(then.board.get(end)!, end, then.board.occupied);
      const marks: Mark[] = [arrow(from, end, "plan"), { kind: "piece", at: end, role: role as Role, color: you }];
      const title = way === "makes way for" ? `Room for the ${role}` : `Prepares ${role} to ${to}`;
      const [, hit, pawn] = /^(?:(?:hitting|chasing) their (\w+)|(?:going after|breaking against) their ([a-h][1-8] pawn))$/.exec(aim ?? "") ?? [];
      if (hit || pawn) {
        const at = hit ? target(then, end, hit) : named(then, pawn, them);
        if (at === undefined || !hits.has(at)) return undefined;
        return { title, on: "better", marks: [square(at, "good"), ...marks, arrow(end, at, "plan", { thin: true })] };
      }
      if (/^taking the open/.test(aim ?? "")) {
        const down = [...hits].filter((s) => (s & 7) === (end & 7) && (you === "white" ? s > end : s < end));
        if (down.length) marks.push(arrow(end, you === "white" ? Math.max(...down) : Math.min(...down), "plan", { thin: true, dashed: true }));
      }
      return { title, on: "better", marks };
    }
    case "letsThem": {
      const [move, aim] = part(/^That lets them play (.+? to [a-h][1-8]), (.+)\.$/) ?? [];
      if (!answer || !aim || move !== `${after.board.get(answer.from)!.role} to ${makeSquare(answer.to)}`) return undefined;
      const then = afterMove(after, answer);
      const it = then.board.get(answer.to)!;
      const hits = attacks(it, answer.to, then.board.occupied);
      const [, how, role] = /^(hitting|chasing) your (\w+)$/.exec(aim) ?? [];
      const [, against, pawn] = /^(going after|breaking against) your ([a-h][1-8] pawn)$/.exec(aim) ?? [];
      const hit = role ? target(then, answer.to, role) : pawn ? named(then, pawn, you) : undefined;
      if (role || pawn) {
        if (hit === undefined || !hits.has(hit)) return undefined;
        const title = role ? `They ${how === "chasing" ? "chase" : "hit"} your ${role}` : against === "going after" ? "They go after your pawn" : "Their pawn break";
        return { title, on: "played", marks: [square(hit, "bad"), ...arrives(answer), arrow(answer.to, hit, "bad", { thin: true })] };
      }
      const file = /^taking the open ([a-h])-file$/.exec(aim)?.[1];
      if (file) {
        // (as far down the file as it sees)
        const down = [...hits].filter((s) => (s & 7) === (answer.to & 7) && (them === "white" ? s > answer.to : s < answer.to));
        const end = down.length ? (them === "white" ? Math.max(...down) : Math.min(...down)) : undefined;
        return end === undefined ? undefined : { title: `They take the ${file}-file`, on: "played", marks: [...arrives(answer), arrow(answer.to, end, "bad", { thin: true, dashed: true })] };
      }
      return /^pushing their passed pawn$/.test(aim) ? { title: "Their passed pawn runs", on: "played", marks: arrives(answer) } : undefined;
    }
    case "retake": return before.board.get(best.from) && { title: `Take with the ${before.board.get(best.from)!.role}`, on: "before", marks: [arrow(best.from, best.to, "good")] };
    case "castle": {
      if (!isCastling(before, best)) return undefined;
      const king = better.board.kingOf(you)!;
      return { title: "Time to castle", on: "better", marks: [arrow(best.from, king, "good"), ring(king, "good")] };
    }
    case "freesThem": {
      if (!reply || !/time to castle\.$/.test(words) || !after.isLegal(reply) || !isCastling(after, reply)) return undefined;
      const end = (reply.from & ~7) + (reply.to > reply.from ? 6 : 2);
      return { title: "They get to castle", on: "played", marks: [arrow(reply.from, end, "bad"), { kind: "piece", at: end, role: "king", color: them }] };
    }
    case "attack": return goesAfter(part(/goes after their (.+)\.$/)?.[0] ?? "");
    case "swap": {
      const what = part(/for their more active one on ([a-h][1-8])\.$/)?.[0];
      const role = part(/offers to trade (\w+)s,/)?.[0];
      const spot = what ? [...better.board[them]].find((s) => makeSquare(s) === what) : role ? target(better, best.to, role) : undefined;
      return lookingAt(better, best.to, spot, "good", (r) => (/when you're ahead\.$/.test(words) ? `Trade ${r}s: you're ahead` : `Offers to trade ${r}s`), true);
    }
    case "safer": case "ready": case "guards": {
      const shut = part(/it keeps their king out of ([a-h][1-8])\.$/)?.[0];
      if (shut) {
        const at = "abcdefgh".indexOf(shut[0]) + 8 * (Number(shut[1]) - 1);
        const king = better.board.kingOf(them)!;
        if (!attacks(better.board.get(best.to)!, best.to, better.board.occupied).has(at) || !attacks({ role: "king", color: them }, king, better.board.occupied).has(at)) return undefined;
        return { title: `Keeps their king off ${shut}`, on: "better", marks: [arrow(king, at, "plan", { dashed: true, bare: true }), arrow(best.to, at, "good"), { kind: "stop", at }] };
      }
      const what = part(/it guards your ([a-h][1-8] pawn|\w+ on [a-h][1-8]|\w+)(?:,| from|\.)/)?.[0];
      if (!what) return undefined;
      const mine = [...attacks(better.board.get(best.to)!, best.to, better.board.occupied).intersect(better.board[you])].filter((s) => better.board.get(s)!.role === what);
      return lookingAt(better, best.to, named(better, what, you) ?? (mine.length === 1 ? mine[0] : undefined), "good", (role) => `Guards your ${role}`);
    }
    case "file": {
      const file = part(/takes the open ([a-h])-file\.$/)?.[0];
      const down = [...attacks(better.board.get(best.to)!, best.to, better.board.occupied)].filter((s) => (s & 7) === (best.to & 7) && (you === "white" ? s > best.to : s < best.to));
      return file && down.length ? { title: `Takes the ${file}-file`, on: "better", marks: [arrow(best.to, you === "white" ? Math.max(...down) : Math.min(...down), "good", { thin: true })] } : undefined;
    }
    default: return undefined;
  }
}

/** The squares a rook, bishop or queen holds in one direction, when `over` is one of them. */
export function lineThrough(at: Chess, from: number, over: number): number[] {
  const piece = at.board.get(from)!;
  const seen = attacks(piece, from, at.board.occupied);
  if (!["bishop", "rook", "queen"].includes(piece.role) || !seen.has(over)) return [];
  return [...ray(from, over).intersect(seen)].filter((s) => s === over || between(from, s).has(over) || between(from, over).has(s)).filter((s) => !at.board.get(s));
}
/** The line each long arrow runs along, coloured in (it opened up, or it goes through one piece to another). */
export function withLines(at: Chess, marks: Mark[]): Mark[] {
  const lines = marks.flatMap((m): Mark[] => {
    if (m.kind !== "arrow" || !["bishop", "rook", "queen"].includes(at.board.get(m.from)?.role ?? "")) return [];
    const way = [...between(m.from, m.to)];
    return way.length ? [{ kind: "path", at: way, tone: m.tone }] : [];
  });
  return [...lines, ...marks];
}

/** One piece bearing on another: an arrow between them. */
function lookingAt(at: Chess, from: number, to: number | undefined, tone: Tone, title: (role: Role) => string, ringed = false): Drawing | undefined {
  const it = to === undefined ? undefined : at.board.get(to);
  if (!it || !attacks(at.board.get(from)!, from, at.board.occupied).has(to!)) return undefined;
  return { title: title(it.role), on: "better", marks: [{ kind: ringed ? "ring" : "square", at: to!, tone }, { kind: "arrow", from, to: to!, tone }] };
}

/** A piece pinned already to its king, or to something dearer (`role`), and the move that goes after it (`by`: that move, when it's still to come). */
function held(at: Chess, from: number, side: Color, role: Role, tone: Tone, on: Drawing["on"], by?: NormalMove): Drawing | undefined {
  const then = by ? afterMove(at, by) : at;
  const hits = [...attacks(then.board.get(from)!, from, then.board.occupied).intersect(then.board[side])].flatMap((s) => [...then.board.pieces(side, role)].flatMap((king) => {
    const pinner = [...then.board[opposite(side)]].find((p) => ["bishop", "rook", "queen"].includes(then.board.get(p)!.role) && attacks(then.board.get(p)!, p, then.board.occupied).has(s) && between(p, king).has(s) && between(s, king).intersect(then.board.occupied).isEmpty());
    return pinner === undefined || s === king ? [] : [{ s, pinner, king }];
  }));
  if (hits.length !== 1) return undefined;
  const [{ s, pinner, king }] = hits;
  return {
    title: `${tone === "good" ? "Their" : "Your"} pinned ${then.board.get(s)!.role} can't run`, on,
    marks: [{ kind: "square", at: s, tone }, ...(by ? [{ kind: "arrow", from: by.from, to: by.to, tone } as Mark, { kind: "piece", at: by.to, role: then.board.get(from)!.role, color: opposite(side) } as Mark] : []),
      { kind: "arrow", from, to: s, tone, ...(by ? { thin: true } : {}) }, { kind: "arrow", from: pinner, to: king, tone, thin: true, dashed: true, bare: true }, { kind: "ring", at: king, tone }],
  };
}
