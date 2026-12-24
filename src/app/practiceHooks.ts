// On its own, so it is ready whichever screen loads first.
import type { Practice } from "./openingDemos";

/** A test (src/app/tests.ts) follows a practice set: each position as it comes up,
 *  each answer (right first time or not), and the words at the end. */
export const practiceHooks: {
  shown?: (p: Practice) => void;
  result?: (p: Practice, right: boolean) => void;
  done?: (p: Practice) => string | undefined;
} = {};
