// Playing a course (its last chapter): games against the coach that start from one
// of its positions. Black answers with the moves the lessons know, then plays on at
// your level. When a course idea is there and you miss it, the coach can nudge you;
// afterwards you see which ideas you used. An idea only counts when Stockfish says it
// works in the position on the board, never just because it's in the course.
import { Chess } from "chessops/chess";
import { makeFen } from "chessops/fen";
import { makeSan } from "chessops/san";
import type { NormalMove } from "chessops/types";
import { makeUci, parseSquare } from "chessops/util";

import type { Score } from "./coach";
import type { Evaluation } from "./review";
import { type Course, type Story, courseStories, gradeAnswer, storyById, storyMove } from "./storyLessons";

export interface Idea {
  id: string;
  name: string; // "Knight to b5"
  hint: string; // where to look, never the move itself
  story: string; // the lesson about it
}
type Status = "found" | "nudged" | "missed";
/** A course idea that was on the board, and what you did about it. */
export interface Moment {
  idea: Idea;
  ply: number; // the game's length before your move
  status: Status;
}

const sq = (name: string) => parseSquare(name)!;
const at = (p: Chess, square: string, color: "white" | "black", role: string) => {
  const piece = p.board.get(sq(square));
  return piece?.color === color && piece.role === role;
};

/** The ideas to look for anywhere in a game (as White). */
const IDEAS: (Idea & { is: (p: Chess, from: string, to: string, role: string) => boolean })[] = [
  { id: "b5", name: "Knight to b5", hint: "Look at c7 once more.", story: "jobava-nf6",
    is: (_p, from, to, role) => role === "knight" && from === "c3" && to === "b5" },
  { id: "c7", name: "Landing on c7", hint: "Look at c7. What could land there?", story: "jobava-fork",
    is: (_p, _from, to, role) => (role === "knight" || role === "bishop") && to === "c7" },
  { id: "h5", name: "The free knight on h5", hint: "Look at the knight on h5. Is anything guarding it?", story: "jobava-h5",
    is: (p, _from, to, role) => role === "queen" && to === "h5" && at(p, "h5", "black", "knight") },
  { id: "hfile", name: "Bishop takes h7, with the h-file open", hint: "Look at h7. Who's guarding it?", story: "jobava-hfile",
    is: (p, _from, to, role) => role === "bishop" && to === "h7" && at(p, "h7", "black", "pawn") && at(p, "h1", "white", "rook") && !at(p, "h2", "white", "pawn") && !at(p, "h4", "white", "pawn") },
  { id: "h7", name: "The bishop sacrifice on h7", hint: "Look at h7. Who's guarding it?", story: "jobava-gift",
    is: (p, _from, to, role) => role === "bishop" && to === "h7" && at(p, "h7", "black", "pawn") },
  { id: "g3", name: "Taking back with the h-pawn", hint: "Which pawn is standing in front of a rook?", story: "jobava-hfile",
    is: (p, from, to, role) => role === "pawn" && from === "h2" && to === "g3" && at(p, "h1", "white", "rook") },
  { id: "c5", name: "Taking on c5 before it reaches c4", hint: "Look at the pawn on c5. Where does it want to go next?", story: "jobava-hit-d4",
    is: (p, from, to, role) => role === "pawn" && from === "d4" && to === "c5" && at(p, "c5", "black", "pawn") && at(p, "d3", "white", "bishop") },
  { id: "ne5", name: "Knight to e5", hint: "Your knight has a favourite square. Can it get there?", story: "jobava-ne5",
    is: (p, _from, to, role) => role === "knight" && to === "e5" && !p.board.occupied.has(sq("e5")) },
  { id: "e4", name: "The pawn break to e4", hint: "Is the middle ready to open?", story: "jobava-break",
    is: (_p, from, to, role) => role === "pawn" && (from === "e2" || from === "e3") && to === "e4" },
  { id: "e5", name: "Pushing on to e5", hint: "One of your pawns can hit something.", story: "jobava-break",
    is: (p, from, to, role) => role === "pawn" && from === "e4" && to === "e5" && ["d6", "f6"].some((s) => at(p, s, "black", "knight") || at(p, s, "black", "bishop")) },
  { id: "g", name: "Chasing the knight with the g-pawn", hint: "The knight on f6 guards Black's king. Can you chase it?", story: "jobava-ne5",
    is: (p, from, to, role) => role === "pawn" && ((to === "g4" && (from === "g2" || from === "g3")) || (from === "g4" && to === "g5"))
      && at(p, "f6", "black", "knight") && at(p, "g8", "black", "king") },
];

export const positionKey = (position: Chess) => makeFen(position.toSetup()).split(" ").slice(0, 4).join(" ");

/** The course idea a move carries out, if it does. */
export function ideaOf(position: Chess, move: NormalMove): Idea | undefined {
  const uci = makeUci(move);
  const role = position.board.get(move.from)?.role;
  return role && position.turn === "white" ? IDEAS.find((i) => i.is(position, uci.slice(0, 2), uci.slice(2, 4), role)) : undefined;
}

interface Known {
  replies: Record<string, Record<string, number>>; // position -> Black's moves in the lessons (SAN)
  asks: Map<string, { ask: string; best: string; idea: Idea }>; // position -> its "Your move"
}
const known = new Map<string, Known>();

/** What the lessons know about each position: their "Your move"s, and the other side's replies. */
export function courseBook(course: Course): Known {
  const had = known.get(course.id);
  if (had) return had;
  const book: Known = { replies: {}, asks: new Map() };
  for (const story of courseStories(course)) {
    let position = Chess.default();
    let kept = position.clone();
    story.beats.forEach((beat, i) => {
      if ("keep" in beat) kept = position.clone();
      else if ("back" in beat) position = kept.clone();
      else if ("ask" in beat) {
        const next = story.beats.slice(i + 1).find((b) => "move" in b);
        const best = next && "move" in next ? storyMove(position, next.move) : undefined;
        if (!best) return;
        const words = beat.ask.best;
        const idea = ideaOf(position, best) ?? { id: beat.ask.id, name: words[0].toUpperCase() + words.slice(1), hint: beat.ask.hint, story: story.id };
        book.asks.set(positionKey(position), { ask: beat.ask.id, best: makeUci(best), idea });
      } else if ("move" in beat) {
        const move = storyMove(position, beat.move)!;
        if (position.turn !== course.user) {
          const moves = (book.replies[positionKey(position)] ??= {});
          moves[makeSan(position, move)] = 1; // (each one as likely as the next)
        }
        position.play(move);
      }
    });
  }
  known.set(course.id, book);
  return book;
}

const cp = (score: Score, white: boolean) => {
  const value = score.mate !== undefined ? (score.mate > 0 ? 10000 : -10000) : score.cp!;
  return white ? value : -value;
};
export interface Judged { idea: Idea; status: "found" | "missed" }

/** A position the lessons ask about: graded from what they know, at once.
 *  undefined: not one of theirs; null: theirs, but nothing to say about this move. */
export function judgeKnown(course: Course, before: Chess, played: NormalMove): Judged | null | undefined {
  const here = courseBook(course).asks.get(positionKey(before));
  if (!here) return undefined;
  const uci = makeUci(played);
  if (uci === here.best) return { idea: here.idea, status: "found" };
  const graded = gradeAnswer(here.ask, uci);
  return graded && graded.grade !== "best" && graded.grade !== "good" ? { idea: here.idea, status: "missed" } : null;
}

const CLOSE = 20; // an idea this near Stockfish's first choice (hundredths of a pawn) is as good
const COSTS = 60; // missing it has to cost this much to be worth a word
const DECIDED = 800; // so far ahead or behind, ideas don't matter any more

/** The idea Stockfish likes here: its first choice, or a second one just as good. */
export function ideaHere(before: Chess, look: Evaluation): { idea: Idea; move: NormalMove } | undefined {
  const white = before.turn === "white";
  const top = cp(look.score, white);
  if (Math.abs(top) >= DECIDED && Math.abs(top) < 10000) return undefined;
  if (look.best) {
    const idea = ideaOf(before, look.best);
    if (idea) return { idea, move: look.best };
  }
  if (look.second && look.secondScore && top - cp(look.secondScore, white) <= CLOSE) {
    const idea = ideaOf(before, look.second);
    if (idea) return { idea, move: look.second };
  }
  return undefined;
}

/** Your move against the idea that was there. `after`: Stockfish's score once you'd played it. */
export function judgeMove(before: Chess, played: NormalMove, look: Evaluation, after: Score | undefined): Judged | null {
  const here = ideaHere(before, look);
  if (!here) return null;
  if (makeUci(here.move) === makeUci(played)) return { idea: here.idea, status: "found" };
  if (!after) return null;
  const white = before.turn === "white";
  return cp(look.score, white) - cp(after, white) >= COSTS ? { idea: here.idea, status: "missed" } : null;
}

/** The look back: one line for each idea, in the order they came up. */
export function lookBack(moments: Moment[]): { idea: Idea; status: Status | "later"; words: string; missedAt?: number }[] {
  const ids = [...new Set(moments.map((m) => m.idea.id))];
  return ids.map((id) => {
    const mine = moments.filter((m) => m.idea.id === id);
    const missed = mine.find((m) => m.status === "missed");
    const found = mine.find((m) => m.status !== "missed");
    const move = missed ? Math.floor(missed.ply / 2) + 1 : 0;
    const { idea } = mine[0];
    if (!missed) return { idea, status: found!.status, words: mine.some((m) => m.status === "nudged") ? "Found it, after a nudge" : "Found it yourself" };
    if (found && found.ply > missed.ply) return { idea, status: "later", words: `Missed on move ${move}, found later`, missedAt: missed.ply };
    return { idea, status: "missed", words: `Missed, on move ${move}`, missedAt: missed.ply };
  });
}

/** What the coach says about it all. */
export function lookBackWords(lines: ReturnType<typeof lookBack>): string {
  if (!lines.length) return "No ideas from the course came up this time. It happens! Try another reply.";
  const used = lines.filter((l) => l.status !== "missed").length;
  const away = lines.length - used;
  const count = (n: number) => ["no", "one", "two", "three", "four", "five", "six"][n] ?? String(n);
  if (!away) return `You found ${lines.length === 1 ? "the idea" : `all ${count(lines.length)} ideas`} from the course. Lovely!`;
  if (!used) return `${away === 1 ? "An idea" : `${count(away)[0].toUpperCase()}${count(away).slice(1)} ideas`} from the course got away. Have another go at ${away === 1 ? "it" : "them"}.`;
  return `You used ${count(used)} idea${used === 1 ? "" : "s"} from the course, and ${count(away)} got away.`;
}

/** The moves (SAN) to a lesson's first "Your move" (or, for a reply, its line). */
export function startOf(story: Story): string[] {
  if (story.line) return story.line.split(" ");
  const position = Chess.default();
  const sans: string[] = [];
  for (const beat of story.beats) {
    if ("ask" in beat) break;
    if (!("move" in beat)) continue;
    const move = storyMove(position, beat.move)!;
    sans.push(makeSan(position, move));
    position.play(move);
  }
  return sans;
}

/** The replies to choose from, and the middlegames. */
export const playReplies = (course: Course) => courseStories(course).filter((s) => s.line);
export const playMiddles = (course: Course) => (course.middles ?? []).map(storyById);
