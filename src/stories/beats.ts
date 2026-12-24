// What a story lesson is made of (src/storyLessons.ts says how they work), for the
// courses beside this file.
/** What's drawn while a line is said: arrows ("f4c7"), squares to look at, squares in trouble. */
interface Marks {
  arrows?: string[];
  plan?: string[]; // arrows for moves still to come
  look?: string[];
  bad?: string[];
}
export type Beat =
  | ({ move: string; quick?: true } & Marks) // a move that plays itself ("d2d4"); `quick`: on the way to the point
  | ({ id: string; say: string } & Marks) // **bold** words stand out
  | { keep: true } // remember this position...
  | { back: true } // ...and return to it
  | { ask: Ask };

export interface Ask {
  id: string; // its answers in storyAnswers.ts
  say: string;
  hint: string; // said when you try again
  best: string; // the best move in words, after a good one that isn't it
  look: string[];
  wrong: Record<string, { why: string; see?: Beat[] }>; // moves with their own explanation
}

export interface Story {
  id: string;
  opening: string; // the REPERTOIRE name
  title: string;
  about: string;
  user: "white" | "black";
  line: string; // the moves that lead to it (SAN), for your own games with it ("" when it's about them all)
  reply?: string; // the move it's about, when that isn't the last of the line ("1…Nf6"); a tactic's short name
  beats: Beat[];
}

/** Moves you already know, played quickly on the way to the point. */
export const quick = (moves: string): Beat[] => moves.split(" ").map((move) => ({ move, quick: true }));
