// A move Stockfish marks down that people can play. Nothing is lost, nothing
// was missed, and only one quiet reply makes it worse than it looks: most
// opponents don't find it. It's shown as Playable, and the coach goes through
// it one step at a time, with the board: the verdict, their reply and what it
// does, what that costs you, and the better move. Only when the reply does
// something the coach can name. Pure.

import { attacks } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import type { Color, NormalMove, Role } from "chessops/types";
import { makeSquare, opposite, parseUci } from "chessops/util";

import { afterMove, isCastling } from "./coach";
import { wrongOrder } from "./missedChance";
import { type PointArrow, mainPoint } from "./pointArrows";
import { onlyAim, subject, worseThanBest } from "./quietMove";
import { type Evaluation, isDrawnPosition, winningChance } from "./review";
import type { Mark } from "./drawings";
import { forkOf, freeTake } from "./tactics";

export interface PlayableStep {
  text: string;
  board?: { position: Chess; last?: NormalMove; from?: Chess; worth?: Chess }; // (none: the game's own position; worth: the one whose score it has)
  via?: { position: Chess; last: NormalMove; from: Chess; worth?: Chess }[]; // seen first, one after the other: the answer (or the moves) that lead to this board
  arrows: PointArrow[];
  drawing?: { marks: Mark[]; tag?: string; at?: [number, number] }; // the reason, drawn (tag: whose move the board shows); at: which step, of how many); it stays until you tap
}

const VALUE: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 };
const COUNT = ["none", "one", "two", "three", "four", "five"];
/** Reasons too thin to name a reply for: true of many moves, and no trouble to anyone. */
const THIN = /into play$|better (diagonal|square)$|^takes space|^sits where|^opens (a line|the way)|^starts a walk|into the game$|^brings|^clears the way|^leaves a pawn/;
/** Tactics, and hits on a big piece (most people find those): a move that allows one isn't just "playable". */
const TACTIC = /fork|pins? |at once|checkmate|threatens|ties|(goes after|chases) your (queen|rook)/;

/** What `side` has more of at the end of a line. */
function material(from: Chess, line: string[], side: Color): number {
  let at = from;
  for (const uci of line.slice(0, 10)) {
    const move = parseUci(uci) as NormalMove | undefined;
    if (!move || !at.isLegal(move)) break;
    at = afterMove(at, move);
  }
  let sum = 0;
  for (const square of at.board.occupied) {
    const piece = at.board.get(square)!;
    sum += piece.color === side ? VALUE[piece.role] : -VALUE[piece.role];
  }
  return sum;
}

/** What their reply does, when `played` (a small slip) is one people can play; undefined when it isn't. */
export function playableReply(before: Chess, played: NormalMove, was: Evaluation | undefined, is: Evaluation | undefined): string | undefined {
  const you = before.turn;
  if (!was?.best || !was.line || !is?.best || !is.line || !is.secondScore) return undefined;
  if ([was, is].some((look) => look.score.mate !== undefined) || is.secondScore.mate !== undefined) return undefined;
  const [best, now, without] = [was.score, is.score, is.secondScore].map((score) => winningChance(score, you));
  const loss = best - now;
  if (loss < 4 || loss >= 10.5 || without - now < 0.6 * loss) return undefined;
  if (best >= 60 && now < 55) return undefined; // (a real advantage gone)
  // nothing missed: no piece or pawn free to take, no fork
  if (freeTake(before, was.best) || forkOf(before, was.best)) return undefined;
  // their reply is a quiet one, and nothing falls
  const after = afterMove(before, played);
  if (after.isEnd() || isDrawnPosition(after) || !after.isLegal(is.best) || after.board.get(is.best.to)?.color === you || is.best.promotion || isCastling(after, is.best)) return undefined;
  const replied = afterMove(after, is.best);
  if (replied.isCheck() || replied.isEnd()) return undefined;
  if (material(before, was.line.split(" "), you) - material(after, is.line.split(" "), you) >= 1) return undefined;
  const does = onlyAim(after, is.best, is.line, you, { moves: [], all: true }, was.best);
  return does && !THIN.test(does) && !TACTIC.test(does) ? does : undefined;
}

/** What it costs, in pawns' worth. */
export function costWords(was: number, now: number): string {
  const [a, b] = [Math.round(now / 100), Math.round(was / 100)];
  const say = (n: number) => COUNT[n] ?? String(n);
  const pawns = (n: number) => `${say(n)} pawn${n === 1 ? "" : "s"}`;
  if (a > 5) return "You'd still be winning.";
  if (a >= 1) return b > a ? `You'd still be ahead: ${pawns(a)}, not ${say(Math.min(b, 5))}${b > 5 ? " or more" : ""}.` : "You'd still be ahead, just by a little less.";
  if (Math.abs(now) < 50) return "The game would be about level.";
  if (a > -1) return "They'd be a little better, no more.";
  if (a < -5) return "You were already losing: it changes little.";
  return b < 0 && b > a ? `You'd be about ${pawns(-a)} behind, not ${say(-b)}.` : b <= a ? "You'd be a little further behind." : `They'd be better, by about ${pawns(-a)}.`;
}

/** The steps the coach goes through, with the board for each. */
export function playableSteps(before: Chess, played: NormalMove, was: Evaluation, is: Evaluation, does: string): PlayableStep[] {
  const you = before.turn;
  const best = was.best!;
  const reply = is.best!;
  const after = afterMove(before, played);
  const replied = afterMove(after, reply);
  const better = afterMove(before, best);
  const covers = does.startsWith("covers");
  const named = subject(after, reply, you); // (each step short enough for the bubble at one go)
  const theirs: PlayableStep = {
    text: covers ? `${named} keeps your ${before.board.get(best.from)!.role} off ${makeSquare(best.to)}.` : `${named} ${does}.`,
    board: { position: replied, last: reply, from: after },
    arrows: covers ? [{ from: reply.to, to: best.to, kind: "threat" }] : (mainPoint(after, reply, you, is.line!.split(" ").slice(1).join(" "))?.arrows ?? []),
  };
  const sign = you === "white" ? 1 : -1;
  const cost: PlayableStep = { text: costWords(sign * (was.score.cp ?? 0), sign * (is.score.cp ?? 0)), board: theirs.board, arrows: [] };
  const why = onlyAim(before, best, was.line, you, worseThanBest(played, was, you));
  const order = wrongOrder(before, played, best, was.line);
  // the better move meets their reply: it guards the square the reply goes to
  const piece = better.board.get(best.to);
  const theirTurn = better.turn === opposite(you) && better.isLegal(reply);
  const meets = !!piece && !isCastling(before, best) && theirTurn && attacks(piece, best.to, better.board.occupied).has(reply.to);
  const bestNamed = subject(before, best, you);
  return [
    { text: "Playable: many players won't find the answer.", arrows: [] },
    theirs,
    cost,
    {
      text: order ? order.replace(/^Right idea, wrong order: (.*) first, then/, "Play $1 first, then")
        : why ? `Better: ${why.startsWith("swaps") ? why.replace(/^swaps/, "swap").replace(/\bdoubles\b/, "double") : `${bestNamed.charAt(0).toLowerCase()}${bestNamed.slice(1)} ${why}`}.` : `${bestNamed} was a little more accurate.`,
      board: { position: better, last: best, from: before },
      arrows: meets ? [{ from: reply.from, to: reply.to, kind: "threat" }, { from: best.to, to: reply.to, kind: "point" }] : (mainPoint(before, best, you, was.line!.split(" ").slice(1).join(" "))?.arrows ?? []),
    },
  ];
}

