// A review's first word on a move: its grade, and a set line for that grade. The
// lines only say how much the move changed (they're picked by the winning chance
// either side of it), so they can't give a wrong reason: the reasons wait behind
// the two Why? buttons (src/app/grading.ts).
import type { Review } from "./review";
import type { Said } from "./phrasebook";

export type Teller = "yours" | "theirs" | "watching";

type Lines = readonly string[];
// Said of your move, of theirs, and of a game you only watch
const GOOD: Record<string, Record<Teller, Lines>> = {
  Brilliant: {
    yours: ["Brave, and it works!", "You gave something up, and it pays off."],
    theirs: ["A sacrifice from them, and it works."],
    watching: ["A sacrifice, and it works."],
  },
  Great: {
    yours: ["You found the one that matters.", "Nothing else came close."],
    theirs: ["They found the one that matters."],
    watching: ["Nothing else came close."],
  },
  Best: {
    yours: ["Nothing better here.", "Spot on.", "Just right."],
    theirs: ["They had nothing better.", "They got that one right."],
    watching: ["Nothing better here."],
  },
  Excellent: {
    yours: ["Nearly the best.", "Hardly anything between this and the best."],
    theirs: ["Nearly their best."],
    watching: ["Nearly the best."],
  },
  Good: {
    yours: ["A good move. There was a touch more here.", "Good enough. You keep most of what you had."],
    theirs: ["A good move, though they had a touch more."],
    watching: ["A good move. There was a touch more here."],
  },
  Book: {
    yours: ["A known opening move.", "Straight from opening theory."],
    theirs: ["A known opening move."],
    watching: ["A known opening move."],
  },
  Forced: {
    yours: ["The only legal move."],
    theirs: ["Their only legal move."],
    watching: ["The only legal move."],
  },
  Playable: {
    yours: ["Fine in a real game: the answer is hard to find."],
    theirs: ["Fine in a real game."],
    watching: ["Fine in a real game."],
  },
  Inaccuracy: {
    yours: ["There was a bit more here.", "A small slip.", "Not quite. It costs a little."],
    theirs: ["They had a bit more here.", "A small slip from them."],
    watching: ["There was a bit more here."],
  },
  Miss: {
    yours: ["You had a chance here, and it got away.", "They slipped, and this lets it go."],
    theirs: ["They had a chance here, and let it go."],
    watching: ["There was a chance here, and it got away."],
  },
  "Missed Win": {
    yours: ["You had a win here."],
    theirs: ["They had a win here, and missed it."],
    watching: ["There was a win here."],
  },
};

/** What a big slip did to the game, from the mover's winning chance before and after it. */
function turnOf(was: number, is: number, teller: Teller): string {
  const say = (yours: string, theirs: string, watching: string) => ({ yours, theirs, watching })[teller];
  if (was >= 60 && is >= 60) return say("You're still ahead, but by less.", "They're still ahead, but by less.", "Still ahead, but by less.");
  if (was >= 60 && is >= 40) return say("That lets them back in the game.", "That lets you back in the game.", "That lets the other side back in.");
  if (was >= 60) return say("That turns the game around.", "That turns the game around for you.", "That turns the game around.");
  if (was >= 40 && is >= 40) return say("That gives away your edge.", "That gives away their edge.", "That gives away the edge.");
  if (was >= 40) return say("Now they're on top.", "Now you're on top.", "Now the other side is on top.");
  return say("That makes it harder to hold.", "That makes it harder for them.", "That makes it harder to hold.");
}

/** The set line for a graded move. (By the move's number, so two in a row don't sound alike.) */
export function gradeWords(review: Pick<Review, "rating" | "chanceBefore" | "chanceAfter" | "symbol">, ply: number, teller: Teller): string {
  if (review.symbol === "#") return "Checkmate!";
  const lines = GOOD[review.rating]?.[teller];
  if (lines) return lines[Math.floor((ply - 1) / 2) % lines.length];
  return turnOf(review.chanceBefore, review.chanceAfter, teller);
}

/** Is a reason about the move you played (it allows something), and not about the better one? */
export const aboutPlayed = (said: Said) => said.id !== "either" && /^(That |Your |You left |They can )/.test(said.words);

/** The better move's reason, once its board is showing: "Rook to d8 was better: it guards
 *  your knight." needs no more than "It guards your knight." */
export function betterReason(said: Said): string {
  if (said.id === "level") return "It's only a little more accurate. Nothing to worry about.";
  const why = / was (?:better|the prophylactic move): (it(?:'s)? .*)$/.exec(said.words)?.[1];
  return why ? why.charAt(0).toUpperCase() + why.slice(1) : said.words;
}

/** What a good move does, in a few words. (One that gives something up is good for what comes
 *  later: naming only what it gives would sound like a mistake.) */
export const goodIdea = (words: string) => (/^Gives up/.test(words) ? "It gives something up, and gets more back a few moves on." : words);

/** Your own move, when the reason is all in the better one. */
export function nothingFalls(said: Said | undefined, missed: boolean): string {
  if (said?.id === "level") return "Nothing went wrong here. It's a small difference.";
  return missed ? "The cost is what you passed up. Show best has it." : "Nothing falls at once. The better move simply does more.";
}
