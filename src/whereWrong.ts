// Where did it go wrong (the words and the answer; the screen is src/app/whereWrong.ts).

import type { Color } from "chessops/types";

import type { Review } from "./review";

const SWING = 20; // (as for the turning points)
const side = (chance: number) => (chance >= 65 ? 1 : chance <= 35 ? -1 : 0);
export const moveNo = (ply: number) => Math.ceil(ply / 2);

/** The move that turned the game against you: your biggest swing that changed
 *  who was better (else your biggest drop, if it's a real slip). */
export function turningMove(list: (Review | undefined)[], user: Color, moverOf: (ply: number) => Color): number | null {
  let best: { ply: number; drop: number; turned: boolean } | null = null;
  list.forEach((review, i) => {
    const ply = i + 1;
    if (!review || moverOf(ply) !== user) return;
    const drop = review.chanceBefore - review.chanceAfter;
    const turned = drop >= SWING && side(review.chanceAfter) < side(review.chanceBefore);
    if (!best || (turned && !best.turned) || (turned === best.turned && drop > best.drop)) best = { ply, drop, turned };
  });
  const found = best as { ply: number; drop: number; turned: boolean } | null;
  return found && (found.turned || found.drop >= 10) ? found.ply : null;
}

/** Your move at or before this point (the move you'd be pointing at). */
export function yourMoveAt(ply: number, user: Color, moverOf: (ply: number) => Color): number | null {
  for (let p = ply; p >= 1; p--) if (moverOf(p) === user) return p;
  return null;
}

/** What the coach says about your answer. */
export function verdictWords(guess: number | null, answer: number | null, others: number[], why: string, guessRating?: string): { text: string; right: boolean } {
  const said = verdictLine(guess, answer, others, why, guessRating);
  return { ...said, text: said.text.trim() };
}

function verdictLine(guess: number | null, answer: number | null, others: number[], why: string, guessRating?: string): { text: string; right: boolean } {
  if (answer === null) {
    return { text: "There wasn't one move that lost it: the game slipped away a little at a time. That's worth knowing too.", right: guess === null };
  }
  const n = moveNo(answer);
  if (guess === null) return { text: `It turned at move ${n}. ${why}`, right: false };
  if (guess === answer) return { text: `Spot on: move ${n} is where it turned. ${why}`, right: true };
  if (Math.abs(guess - answer) <= 2) {
    return { text: `Close: it turned one move ${guess > answer ? "earlier" : "later"}, at move ${n}. ${why}`, right: true };
  }
  if (others.includes(guess)) return { text: `Move ${moveNo(guess)} hurt too, but the big turn was move ${n}. ${why}`, right: false };
  const fine = !guessRating || ["Brilliant", "Great", "Best", "Excellent", "Good", "Book"].includes(guessRating);
  return { text: `Not this time: your move ${moveNo(guess)} was ${fine ? "fine" : "a small slip, no more"}. It turned at move ${n}. ${why}`, right: false };
}

