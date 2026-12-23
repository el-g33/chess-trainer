// Story lessons: one position of an opening told as a story on a moving board.
// The coach talks a move at a time, you play the moves that matter, and a wrong
// one shows what it allows. Written as data, so a new lesson is only words and
// moves; src/app/storyLesson.ts plays them. Every reason was checked with
// Stockfish 19. Each spoken line has its own name (`id`), so a recording of it
// can be added later; numbers from your own games stay out of the spoken lines.
import { Chess, normalizeMove } from "chessops/chess";
import type { NormalMove } from "chessops/types";
import { parseUci } from "chessops/util";

import { STORY_ANSWERS } from "./storyAnswers";

export type StoryGrade = "best" | "good" | "inaccuracy" | "mistake" | "blunder";
export const GRADE_WORDS: Record<StoryGrade, string> = {
  best: "Best move", good: "Good move", inaccuracy: "Inaccuracy", mistake: "Mistake", blunder: "Blunder",
};

/** What's drawn while a line is said: arrows ("f4c7"), squares to look at, squares in trouble. */
interface Marks {
  arrows?: string[];
  plan?: string[]; // arrows for moves still to come
  look?: string[];
  bad?: string[];
}
export type Beat =
  | ({ move: string } & Marks) // a move that plays itself ("d2d4")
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
  line: string; // the moves that lead to it (SAN), for your own games with it
  beats: Beat[];
}

export const STORIES: Story[] = [
  {
    id: "jobava-nc6",
    opening: "Jobava",
    title: "When Black plays 2…Nc6",
    about: "Jobava · you play the key moves",
    user: "white",
    line: "d4 d5 Nc3 Nc6",
    beats: [
      { id: "intro", say: "Black answers your Jobava with knight to c6. It looks natural, but it leaves a target. Let's find it." },
      { move: "d2d4" }, { move: "d7d5" }, { move: "b1c3" },
      { id: "nc3", say: "Knight to c3, before the c-pawn: your Jobava." },
      { move: "b8c6", look: ["c7"] },
      { id: "nc6", say: "Black copies you. But now the c-pawn is stuck behind the knight, so only pieces can guard **c7**.", look: ["c7"] },
      { move: "c1f4" },
      { id: "bf4", say: "Bishop to f4. It already looks at c7.", arrows: ["f4c7"] },
      { move: "g8f6" },
      { id: "nf6", say: "Black brings out the other knight. A natural move, and it does nothing for c7.", arrows: ["f4c7"], look: ["c7"] },
      { ask: {
        id: "jobava-nc6-b5", say: "Your move. Can you hit **c7** a second time?", best: "knight to b5", look: ["c7"],
        hint: "Look at c7: which of your pieces can reach a square that hits it?",
        wrong: {
          e2e3: { why: "Solid, but slow. It gives Black time to cover c7.", see: [
            { move: "c8f5" }, { id: "e3-bf5", say: "Black's bishop comes out, and that frees the c8 square." },
            { move: "c3b5" }, { move: "a8c8", look: ["c7"] },
            { id: "e3-rc8", say: "Your knight arrives, but the rook has stepped to c8 and c7 is covered. The chance is gone.", look: ["c7"] },
          ] },
        },
      } },
      { move: "c3b5" },
      { id: "nb5", say: "**Knight to b5.** Two of your pieces hit c7, and only Black's queen guards it.", arrows: ["b5c7", "f4c7"], look: ["c7"] },
      { keep: true },
      { id: "trap", say: "If Black carries on as normal, say bishop to f5…", arrows: ["b5c7", "f4c7"] },
      { move: "c8f5" }, { move: "b5c7" },
      { id: "trap-queen", say: "…the knight takes on c7 with check. If the queen takes it, your bishop takes the queen.", arrows: ["f4c7"] },
      { move: "e8d7" }, { move: "c7a8" },
      { id: "trap-rook", say: "If the king steps away, the rook in the corner is yours." },
      { back: true },
      { id: "answer", say: "A stronger player has one answer that holds.", arrows: ["b5c7", "f4c7"], look: ["c7"] },
      { move: "e7e5" },
      { id: "e5", say: "Pawn to e5. Black gives up a pawn to hit back at your bishop.", look: ["e5"] },
      { ask: {
        id: "jobava-nc6-e5", say: "Your move. Take the pawn.", best: "taking with the bishop", look: ["e5"],
        hint: "The pawn on e5 can be taken.", wrong: {},
      } },
      { move: "f4e5" }, { move: "c6e5" },
      { id: "nxe5", say: "Black's knight takes your bishop." },
      { move: "d4e5" },
      { id: "dxe5", say: "You take back with the pawn, and now it attacks the knight on f6.", look: ["f6"] },
      { move: "a7a6" },
      { id: "a6", say: "Black doesn't save the knight. Pawn to a6 attacks yours instead.", look: ["b5"] },
      { ask: {
        id: "jobava-nc6-c3", say: "Your knight on b5 is attacked. Where does it go?", best: "knight to c3", look: ["b5"],
        hint: "Back towards the middle, the way it came.",
        wrong: {
          b5d4: { why: "Natural, but it lets Black's knight escape to e4, out of reach of your pawn, and your edge is gone.", see: [
            { move: "f6e4" }, { id: "nd4-ne4", say: "The knight on e4 is safe, and you're no longer the one pressing.", bad: ["e4"] },
          ] },
        },
      } },
      { move: "b5c3" }, { move: "d5d4" },
      { id: "d4", say: "Black pushes again and hits your knight.", look: ["c3"] },
      { move: "e5f6" }, { id: "exf6", say: "You take the knight on f6." },
      { move: "d4c3" }, { id: "dxc3", say: "And Black takes yours on c3." },
      { ask: {
        id: "jobava-nc6-queens", say: "A big moment. You can take back on c3, or swap the queens first. Which?", best: "swapping the queens", look: ["c3", "d8"],
        hint: "Look at the two queens facing each other on the d-file.",
        wrong: {
          b2c3: { why: "Black's queen takes back on f6, and then your pawn on c3 is loose, with your rook on a1 behind it.", see: [
            { move: "d8f6" }, { id: "bxc3-qxf6", say: "See the line from the queen on f6 through c3 to your rook. You're the one in trouble now.", bad: ["c3", "a1"] },
          ] },
        },
      } },
      { move: "d1d8" }, { id: "qxd8", say: "Queens off, with check." },
      { move: "e8d8" }, { move: "b2c3" }, { id: "bxc3", say: "Now you take back on c3." },
      { move: "g7f6" }, { id: "gxf6", say: "And Black takes back on f6." },
      { id: "count", say: "Count it up. You're **a pawn ahead**, and Black's king is stuck in the middle: it can't castle any more.", look: ["d8"] },
      { id: "plan-rook", say: "Next: rook to d1, with check. The d-file is open, and the king is standing on it.", plan: ["a1d1"] },
      { id: "plan-bishop", say: "Then pawn to e3, and the bishop comes out to d3.", plan: ["e2e3", "f1d3"] },
      { id: "plan-knight", say: "Knight to e2, and castle. Then you're playing for the win.", plan: ["g1e2"] },
      { id: "rule", say: "The rule: when Black's knight blocks the c-pawn, bishop to f4, then knight to b5 at once.", plan: ["a1d1", "e2e3", "f1d3", "g1e2"] },
    ],
  },
];

export const askCount = (story: Story) => story.beats.filter((b) => "ask" in b).length;

/** Plays a move written as two squares; undefined if it isn't legal there. */
export function storyMove(position: Chess, uci: string): NormalMove | undefined {
  const given = parseUci(uci);
  if (!given) return undefined;
  const move = normalizeMove(position, given) as NormalMove;
  return position.isLegal(move) ? move : undefined;
}

/** How good your move is: by how much of the best move's edge it gives away (hundredths of a pawn). */
export function gradeAnswer(ask: string, uci: string): { grade: StoryGrade; then: string[] } | undefined {
  const all = STORY_ANSWERS[ask].map((line) => line.split(" "));
  const mine = all.find(([move]) => move === uci) ?? all.find(([move]) => move.slice(0, 4) === uci.slice(0, 4));
  if (!mine) return undefined;
  const drop = Math.max(...all.map(([, score]) => Number(score))) - Number(mine[1]);
  const grade = drop <= 10 ? "best" : drop <= 40 ? "good" : drop <= 90 ? "inaccuracy" : drop <= 180 ? "mistake" : "blunder";
  return { grade, then: mine.slice(2) };
}

/** What the coach says about a move that isn't the best. */
export function answerWords(ask: Ask, uci: string, grade: StoryGrade): string {
  if (grade === "good") return ask.wrong[uci]?.why ?? `That works too, but ${ask.best} is a little more accurate, so we'll carry on with that.`;
  return ask.wrong[uci]?.why
    ?? `${grade === "inaccuracy" ? "There's a better move here." : grade === "mistake" ? "This costs you." : "This loses a lot."} ${ask.hint}`;
}

/** Your own games that reached the lesson's position, as your side. */
export function storyRecord(story: Story, games: { colour: string; result: string; sans: string[] }[]): { win: number; loss: number; draw: number } {
  const record = { win: 0, loss: 0, draw: 0 };
  const line = story.line.split(" ");
  for (const game of games) {
    if (game.colour !== story.user || !line.every((san, i) => game.sans[i] === san)) continue;
    if (game.result === "win" || game.result === "loss" || game.result === "draw") record[game.result]++;
  }
  return record;
}
