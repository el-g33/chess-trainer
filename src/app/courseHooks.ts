// How a course game (src/app/coursePlay.ts) joins in an ordinary game against the coach.
// On its own, so it is ready whichever screen loads first.
import type { CoachSay } from "./coach";

export const courseHooks: {
  /** True while your last move is being looked at, or a nudge waits for your answer: the coach doesn't move yet. */
  hold?: () => boolean;
  /** Your turn: look at the position while you think. */
  yourTurn?: () => void;
  says?: () => CoachSay;
  /** The game is over: the look back, in place of the result pop-up. */
  ended?: (text: string) => void;
} = {};
