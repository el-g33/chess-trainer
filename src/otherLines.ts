// Stockfish's other lines, before a reason is given: a pawn that's only lost if you defend badly isn't what your move
// cost, and one they needn't give up wasn't there to win. The story is told on the line most of the level ones agree
// with, not on the most dramatic. tools/lines-check.mjs puts the reasons to four lines instead of two. Pure.
import type { Chess } from "chessops/chess";
import type { NormalMove } from "chessops/types";
import { makeUci } from "chessops/util";

import { afterMove } from "./coach";
import { type Evaluation, winningChance } from "./review";

/** Two moves this close (winning chance, of 100) are as good as each other. */
const LEVEL = 2.5;

/** The lines from a position that are as good as the best for whoever is to move. */
function level(at: Chess, look: Evaluation | undefined): string[] {
  if (!look?.line) return [];
  if (!look.secondLine || !look.secondScore) return [look.line];
  const [first, second] = [look.own ?? look.score, look.secondScore].map((s) => winningChance(s, at.turn));
  return first - second <= LEVEL ? [look.line, look.secondLine] : [look.line];
}

/** Every line about as good as the one each move leads to, from the move itself: `yours` with your best defences to their
 *  best answer (when that position has been looked at), `better` with their best answers, and how you go on after the first of them. The line the coach reads is first. */
export function otherLines(before: Chess, played: NormalMove, best: NormalMove, find: (position: Chess) => Evaluation | undefined): { yours: string[]; better: string[] } {
  const [after, good] = [afterMove(before, played), afterMove(before, best)];
  const reply = find(after)?.best;
  const then = reply && after.isLegal(reply) ? afterMove(after, reply) : undefined;
  const answer = find(good)?.best;
  const next = answer && good.isLegal(answer) ? afterMove(good, answer) : undefined;
  return {
    yours: then ? level(then, find(then)).map((line) => `${makeUci(played)} ${makeUci(reply!)} ${line}`) : [],
    better: level(good, find(good)).slice(1).map((line) => `${makeUci(best)} ${line}`).concat(next ? level(next, find(next)).map((line) => `${makeUci(best)} ${makeUci(answer!)} ${line}`) : []),
  };
}
