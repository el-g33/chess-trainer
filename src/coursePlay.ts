// Playing a course (its last chapter): games against the coach that start from one
// of its positions. The coach answers with the moves the lessons know, then plays on at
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

type Pattern = Idea & { is: (p: Chess, from: string, to: string, role: string) => boolean };
/** A pawn or a piece going to a square: what most ideas are. */
const goes = (what: string, to: string, from?: string) => (_p: Chess, f: string, t: string, role: string) => role === what && t === to && (!from || f === from);
const takesOn = (what: string, to: string, color: "white" | "black", role = "pawn") => (p: Chess, _f: string, t: string, r: string) => r === what && t === to && at(p, to, color, role);

/** The ideas to look for anywhere in a game with a course's opening. */
const IDEAS: Record<string, Pattern[]> = {
  jobava: [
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
  ],
  catalan: [
    { id: "cat-a4", name: "Breaking the pawn chain with a4", hint: "Black is holding on to c4. Hit the chain from the side.", story: "cat-dxc4-early",
      is: (p, _from, to, role) => role === "pawn" && to === "a4" && at(p, "c4", "black", "pawn") },
    { id: "cat-ne5", name: "Uncovering the bishop with knight to e5", hint: "What does your bishop on g2 see if a piece steps aside?", story: "cat-ne5-trick",
      is: (p, from, to, role) => role === "knight" && from === "f3" && to === "e5" && at(p, "g2", "white", "bishop") },
    { id: "cat-ng5", name: "Knight to g5, with two threats", hint: "Look at h7 and a8 at the same time.", story: "cat-ng5-trick",
      is: (p, from, to, role) => role === "knight" && from === "f3" && to === "g5" && at(p, "g2", "white", "bishop") && at(p, "c2", "white", "queen") },
    { id: "cat-qc2", name: "Queen to c2", hint: "Which piece can look at c4 and e4 at once?", story: "cat-dxc4-late", is: goes("queen", "c2", "d1") },
    { id: "cat-qa4", name: "Queen to a4", hint: "A queen move can hit two things here.", story: "cat-nc6",
      is: (p, _from, to, role) => role === "queen" && to === "a4" && at(p, "c4", "black", "pawn") },
    { id: "cat-e4", name: "The pawn break to e4", hint: "Is the middle ready to open?", story: "cat-e4-plan",
      is: (_p, from, to, role) => role === "pawn" && (from === "e2" || from === "e3") && to === "e4" },
    { id: "cat-e5", name: "Pushing on to e5", hint: "One of your pawns can gain time.", story: "cat-e4-plan",
      is: (p, from, to, role) => role === "pawn" && from === "e4" && to === "e5" && (at(p, "f6", "black", "knight") || at(p, "d6", "black", "bishop")) },
    { id: "cat-cxd5", name: "Swapping on d5", hint: "Look at d5. What happens to your bishop's diagonal if the pawns come off?", story: "cat-c5", is: takesOn("pawn", "d5", "black") },
    { id: "cat-dxc5", name: "Leaving Black a lonely pawn", hint: "Which swap leaves the pawn on d5 without neighbours?", story: "cat-iqp",
      is: (p, _from, to, role) => role === "pawn" && to === "c5" && at(p, "c5", "black", "pawn") && at(p, "d5", "black", "pawn") && !at(p, "e6", "black", "pawn") },
  ],
  lion: [
    { id: "lion-e5", name: "The push to e5", hint: "Your setup is built for one push. Is it ready?", story: "lion-idea", is: goes("pawn", "e5", "e7") },
    { id: "lion-ne4", name: "Taking the pawn on e4", hint: "Count who guards e4.", story: "lion-trick", is: takesOn("knight", "e4", "white") },
    { id: "lion-fork", name: "The pawn fork", hint: "One of your pawns can hit two pieces.", story: "lion-fork",
      is: (p, _from, to, role) => role === "pawn" && ((to === "d5" && at(p, "e4", "white", "knight") && at(p, "c4", "white", "bishop")) || (to === "e4" && at(p, "d3", "white", "bishop") && at(p, "f3", "white", "knight"))) },
    { id: "lion-b5", name: "Gaining time with b5", hint: "Can a pawn on the queenside chase something?", story: "lion-queenside", is: goes("pawn", "b5") },
    { id: "lion-b4", name: "Chasing the knight with b4", hint: "The knight on c3 has a job. Can you chase it away?", story: "lion-queenside",
      is: (p, _from, to, role) => role === "pawn" && to === "b4" && at(p, "c3", "white", "knight") },
    { id: "lion-c6", name: "Hitting the chain with c6", hint: "White's front pawn is on d5. What can hit it?", story: "lion-d5",
      is: (p, _from, to, role) => role === "pawn" && to === "c6" && at(p, "d5", "white", "pawn") },
    { id: "lion-f5", name: "The push to f5", hint: "The middle is shut. Where can you open the game?", story: "lion-d5",
      is: (p, _from, to, role) => role === "pawn" && to === "f5" && at(p, "e4", "white", "pawn") },
    { id: "lion-exd4", name: "Opening the file to e4", hint: "What stands between your rook and e4?", story: "lion-e4",
      is: (p, from, to, role) => role === "pawn" && from === "e5" && to === "d4" && at(p, "d4", "white", "pawn") && at(p, "e8", "black", "rook") },
    { id: "lion-nc5", name: "Knight to c5", hint: "One of your knights can join in against e4.", story: "lion-e4", is: goes("knight", "c5") },
    { id: "lion-d5", name: "Striking with d5", hint: "Is the middle ready to open?", story: "lion-e4", is: goes("pawn", "d5") },
    { id: "lion-g5", name: "The claw", hint: "White's h-pawn has moved. What could grab it?", story: "lion-claw",
      is: (p, _from, to, role) => role === "pawn" && (to === "g5" || to === "g4") && at(p, "h3", "white", "pawn") && at(p, "h8", "black", "rook") },
  ],
  pirc: [
    { id: "pirc-ne4", name: "Taking the pawn on e4", hint: "Look at e4. Is it really guarded?", story: "pirc-b4", is: takesOn("knight", "e4", "white") },
    { id: "pirc-fork", name: "The pawn fork on d5", hint: "One of your pawns can hit two pieces.", story: "pirc-bc4",
      is: (p, _from, to, role) => role === "pawn" && to === "d5" && at(p, "e4", "white", "knight") },
    { id: "pirc-e5", name: "The push to e5", hint: "Is it time to hit the middle?", story: "pirc-be2", is: goes("pawn", "e5") },
    { id: "pirc-c5", name: "The push to c5", hint: "Can you hit White's middle from the side?", story: "pirc-f4", is: goes("pawn", "c5") },
    { id: "pirc-b4", name: "Chasing the knight with b4", hint: "The knight on c3 has a job. Can you chase it away?", story: "pirc-b4",
      is: (p, _from, to, role) => role === "pawn" && to === "b4" && at(p, "c3", "white", "knight") },
    { id: "pirc-b5", name: "Space with b5", hint: "Your queenside pawns can start moving.", story: "pirc-be3", is: goes("pawn", "b5") },
    { id: "pirc-ng4", name: "Knight to g4", hint: "Look at e5 and f2.", story: "pirc-e5", is: goes("knight", "g4", "f6") },
    { id: "pirc-nh5", name: "Going after the bishop on g3", hint: "Your knight can win a bishop for itself.", story: "pirc-bg5",
      is: (p, _from, to, role) => role === "knight" && to === "h5" && (at(p, "g3", "white", "bishop") || at(p, "f4", "white", "bishop")) },
    { id: "pirc-f5", name: "The push to f5", hint: "The middle is shut. Where can you open the game?", story: "pirc-locked",
      is: (p, _from, to, role) => role === "pawn" && to === "f5" && at(p, "e4", "white", "pawn") },
    { id: "pirc-nc5", name: "A knight on c5", hint: "Which square can White's pawns no longer guard?", story: "pirc-locked", is: goes("knight", "c5") },
  ],
  "kings-indian": [
    { id: "kid-ne4", name: "Taking the pawn on e4", hint: "Count who guards e4.", story: "kid-be3-trick", is: takesOn("knight", "e4", "white") },
    { id: "kid-e5", name: "The push to e5", hint: "Is it time to hit the middle?", story: "kid-idea", is: goes("pawn", "e5") },
    { id: "kid-c5", name: "The push to c5", hint: "Can you hit d4 from the side?", story: "kid-f4", is: goes("pawn", "c5") },
    { id: "kid-f5", name: "The push to f5", hint: "The middle is shut. Where do your pawns point?", story: "kid-oo",
      is: (p, _from, to, role) => role === "pawn" && to === "f5" && at(p, "e4", "white", "pawn") },
    { id: "kid-f4", name: "Locking it with f4", hint: "One of your pawns can gain time and space.", story: "kid-storm", is: goes("pawn", "f4", "f5") },
    { id: "kid-g", name: "The storm", hint: "Your pawns point at White's king. Which one goes next?", story: "kid-storm",
      is: (p, _from, to, role) => role === "pawn" && ["g5", "g4", "g3"].includes(to) && at(p, "g1", "white", "king") },
    { id: "kid-nh5", name: "Knight to h5", hint: "One of your knights can clear the way and look at f4.", story: "kid-oo", is: goes("knight", "h5") },
    { id: "kid-a5", name: "Holding c5 with a5", hint: "How do you stop White's b-pawn?", story: "kid-d5", is: goes("pawn", "a5", "a7") },
    { id: "kid-nc5", name: "A knight on c5", hint: "Which square can White's pawns no longer guard?", story: "kid-knight-c5", is: goes("knight", "c5") },
    { id: "kid-nd4", name: "A knight on d4", hint: "White's middle has a hole in it.", story: "kid-nge2", is: goes("knight", "d4") },
  ],
  "open-game": [
    { id: "og-ne4", name: "Taking the pawn on e4", hint: "Look at e4. Is it really guarded?", story: "og-forktrick", is: takesOn("knight", "e4", "white") },
    { id: "og-fork", name: "The pawn fork on d5", hint: "One of your pawns can hit two pieces.", story: "og-forktrick",
      is: (p, _from, to, role) => role === "pawn" && to === "d5" && at(p, "e4", "white", "knight") && at(p, "c4", "white", "bishop") },
    { id: "og-d5", name: "The push to d5", hint: "Is it time to strike in the middle?", story: "og-e5", is: goes("pawn", "d5") },
    { id: "og-bb4", name: "Bishop to b4", hint: "Your bishop can come out with a threat.", story: "og-scotch", is: goes("bishop", "b4") },
    { id: "og-ba7", name: "A home on a7", hint: "Where can your best bishop hide from White's pawns?", story: "og-quietplan", is: goes("pawn", "a6") },
    { id: "og-na5", name: "Knight to a5", hint: "One of your knights can hit White's bishop.", story: "og-ruyplan",
      is: (p, _from, to, role) => role === "knight" && to === "a5" && (at(p, "c4", "white", "bishop") || at(p, "b3", "white", "bishop")) },
    { id: "og-c5", name: "Space with c5", hint: "Your queenside pawns can start moving.", story: "og-ruyplan", is: goes("pawn", "c5") },
    { id: "og-be6", name: "Offering a swap on e6", hint: "Which of White's pieces looks at f7? Offer to swap it.", story: "og-quietplan",
      is: (p, _from, to, role) => role === "bishop" && to === "e6" && (at(p, "c4", "white", "bishop") || at(p, "b3", "white", "bishop")) },
    { id: "og-h6", name: "Keeping White out of g5", hint: "White's pieces would like to use g5. Can a pawn stop them?", story: "og-d3", is: goes("pawn", "h6") },
  ],
  "caro-kann": [
    { id: "ck-d5", name: "Pawn to d5", hint: "Which pawn can hit e4, now that c6 is in?", story: "ck-idea",
      is: (p, _from, to, role) => role === "pawn" && to === "d5" && at(p, "c6", "black", "pawn") && at(p, "e4", "white", "pawn") },
    { id: "ck-bf5", name: "Bishop to f5", hint: "Which piece should go out before your e-pawn moves?", story: "ck-idea", is: goes("bishop", "f5", "c8") },
    { id: "ck-bg4", name: "Bishop to g4", hint: "Which piece should go out before your e-pawn moves?", story: "ck-exnf3", is: goes("bishop", "g4", "c8") },
    { id: "ck-c5", name: "The push to c5", hint: "Which pawn attacks the base of White's chain?", story: "ck-advnf3",
      is: (p, _from, to, role) => role === "pawn" && to === "c5" && at(p, "d4", "white", "pawn") },
    { id: "ck-qb6", name: "Queen to b6", hint: "Which piece could look at b2 and d4?", story: "ck-advf4", is: goes("queen", "b6") },
    { id: "ck-h5", name: "Stopping the storm", hint: "Your bishop needs air. Which pawn stops White's?", story: "ck-advh4",
      is: (p, _from, to, role) => role === "pawn" && to === "h5" && at(p, "h4", "white", "pawn") && at(p, "e5", "white", "pawn") },
    { id: "ck-h6", name: "A home on h7", hint: "Where can your bishop hide if the h-pawn comes?", story: "ck-clh4",
      is: (p, _from, to, role) => role === "pawn" && to === "h6" && at(p, "g6", "black", "bishop") },
    { id: "ck-swap", name: "Swapping on d3", hint: "White offers a swap. Whose bishop is better?", story: "ck-advbd3", is: takesOn("bishop", "d3", "white") },
    { id: "ck-e5", name: "The push to e5", hint: "White left the middle to you. Which pawn takes it?", story: "ck-d3",
      is: (p, _from, to, role) => role === "pawn" && to === "e5" && at(p, "d5", "black", "pawn") },
    { id: "ck-nf5", name: "A knight on f5", hint: "There's a hole in front of White's pawn on e5. Who belongs there?", story: "ck-c5plan", is: goes("knight", "f5") },
  ],
  petroff: [
    { id: "pt-nf6", name: "Hitting back", hint: "White hits your e-pawn. Which piece can hit White's?", story: "pt-idea", is: goes("knight", "f6", "g8") },
    { id: "pt-d6", name: "Chasing the knight first", hint: "White's knight took on e5. What do you do before you take?", story: "pt-idea", is: goes("pawn", "d6", "d7") },
    { id: "pt-nxe4", name: "Taking on e4", hint: "Is it safe to take on e4 now? Which piece does it?", story: "pt-idea", is: takesOn("knight", "e4", "white") },
    { id: "pt-d5", name: "A guard for your knight", hint: "Your knight stands on e4. Which pawn can hold it there?", story: "pt-idea", is: goes("pawn", "d5") },
    { id: "pt-bd6", name: "Bishop to d6", hint: "Which square lets your bishop look at White's king?", story: "pt-c4", is: goes("bishop", "d6", "f8") },
    { id: "pt-c6", name: "Backing up d5", hint: "White's c-pawn hits d5. Which pawn can hold it?", story: "pt-c4", is: goes("pawn", "c6", "c7") },
    { id: "pt-nxc3", name: "Trading on c3", hint: "White's knight came to c3. What trade leaves White's pawns weaker?", story: "pt-onc3", is: takesOn("knight", "c3", "white") },
    { id: "pt-bg4", name: "The pin", hint: "Which bishop move sticks White's knight to the queen?", story: "pt-onc3", is: goes("bishop", "g4", "c8") },
    { id: "pt-re8", name: "The rook on the open file", hint: "Who can stand behind your knight on the e-file?", story: "pt-re1", is: goes("rook", "e8", "f8") },
    { id: "pt-qe7", name: "Blocking the file", hint: "White's queen looks down the e-file at your king. Who steps in between?", story: "pt-qe2", is: goes("queen", "e7", "d8") },
    { id: "pt-nc5", name: "Chasing the bishop", hint: "Can your knight on e4 go after a white bishop?", story: "pt-d4bd3", is: goes("knight", "c5", "e4") },
    { id: "pt-bb4", name: "The bishop to b4", hint: "A white piece in front of the king: which bishop move pins it, or checks?", story: "pt-nc3bb4", is: goes("bishop", "b4") },
  ],
  philidor: [
    { id: "ph-d6", name: "A pawn guards e5", hint: "White hits e5. Which small pawn move guards it?", story: "ph-idea", is: goes("pawn", "d6", "d7") },
    { id: "ph-exd4", name: "Trading in the middle", hint: "White's pawn came to d4. Do you hold on, or trade?", story: "ph-idea", is: takesOn("pawn", "d4", "white") },
    { id: "ph-nf6", name: "Knight to f6", hint: "Which piece can hit e4?", story: "ph-idea", is: goes("knight", "f6", "g8") },
    { id: "ph-be7", name: "Bishop to e7", hint: "You want to castle, and cover g5. Which bishop move does both?", story: "ph-3bc4", is: goes("bishop", "e7", "f8") },
    { id: "ph-nxe4", name: "Taking on e4", hint: "Count the guards of e4. And does your d-pawn have a fork after it?", story: "ph-bc4", is: takesOn("knight", "e4", "white") },
    { id: "ph-d5", name: "The d-pawn strikes", hint: "Which pawn can hit the bishop on c4, or the pawn on e4?", story: "ph-bc4", is: goes("pawn", "d5") },
    { id: "ph-re8", name: "The rook looks at e4", hint: "Which rook move lines up with e4?", story: "ph-bd3", is: goes("rook", "e8", "f8") },
    { id: "ph-bf8", name: "Bishop back, file open", hint: "Your rook is on e8. Which piece stands in its way?", story: "ph-be2", is: goes("bishop", "f8", "e7") },
    { id: "ph-nc6", name: "Hitting the queen", hint: "White's queen came to d4. Which piece can hit her?", story: "ph-qxd4", is: goes("knight", "c6", "b8") },
    { id: "ph-na5", name: "Chasing the bishop on c4", hint: "White's bishop on c4 looks at f7. Which knight move chases it?", story: "ph-3bc4", is: goes("knight", "a5", "c6") },
    { id: "ph-c6", name: "Backing up d5", hint: "You want to push the d-pawn. Which pawn gets it ready?", story: "ph-3bc4re1", is: goes("pawn", "c6", "c7") },
    { id: "ph-b5", name: "The b-pawn runs", hint: "White castled long. Which pawn can run at the king?", story: "ph-be3", is: goes("pawn", "b5", "b7") },
  ],
  benoni: [
    { id: "bn-c5", name: "The c-pawn hits d4", hint: "White's pawn stands on d4. Which pawn can hit it from the side?", story: "bn-idea", is: goes("pawn", "c5", "c7") },
    { id: "bn-e6", name: "Hitting the front pawn", hint: "White pushed to d5. Which pawn can hit it?", story: "bn-idea", is: goes("pawn", "e6", "e7") },
    { id: "bn-exd5", name: "Trading on d5", hint: "What can your e-pawn take?", story: "bn-idea", is: takesOn("pawn", "d5", "white") },
    { id: "bn-d6", name: "The wall", hint: "Which small pawn move holds c5, and stops White's d-pawn?", story: "bn-idea", is: goes("pawn", "d6", "d7") },
    { id: "bn-g6", name: "The bishop's road", hint: "Your bishop wants the long diagonal. Which pawn makes way?", story: "bn-idea", is: goes("pawn", "g6", "g7") },
    { id: "bn-bg7", name: "Bishop to g7", hint: "The road is open. Where does the bishop go?", story: "bn-g3", is: goes("bishop", "g7", "f8") },
    { id: "bn-re8", name: "The rook on the e-file", hint: "Which file did you open? Who wants it?", story: "bn-be2nd2", is: goes("rook", "e8", "f8") },
    { id: "bn-a6", name: "Getting b5 ready", hint: "You have more pawns on the queenside. Which small move gets them going?", story: "bn-be2qc2", is: goes("pawn", "a6", "a7") },
    { id: "bn-bg4", name: "Trading for the knight", hint: "White's knight on f3 guards e5. Which piece can you trade for it?", story: "bn-bd3", is: goes("bishop", "g4", "c8") },
    { id: "bn-nd7", name: "The knight heads for e5", hint: "Which knight can head for e5?", story: "bn-bd3", is: goes("knight", "d7", "b8") },
    { id: "bn-na6", name: "The knight by a6", hint: "Your last knight has another road: from c7 it helps the b-pawn. Which way does it go?", story: "bn-be2nd2", is: goes("knight", "a6", "b8") },
    { id: "bn-b5", name: "The b-pawn goes", hint: "Does the knight on c3 have to guard e4? Then what can your b-pawn do?", story: "bn-h3", is: goes("pawn", "b5") },
    { id: "bn-h6", name: "Asking the bishop", hint: "White's bishop pins your knight. Which pawn can ask it?", story: "bn-bg5", is: goes("pawn", "h6", "h7") },
  ],
  "queens-gambit-accepted": [
    { id: "qa-dxc4", name: "Taking the pawn", hint: "White offers a side pawn. Which pawn takes it?", story: "qa-idea", is: takesOn("pawn", "c4", "white") },
    { id: "qa-e5", name: "Hitting back", hint: "White is busy with c4, and no knight stops your e-pawn. What can it do?", story: "qa-idea", is: goes("pawn", "e5", "e7") },
    { id: "qa-exd4", name: "Taking on d4", hint: "What can your e-pawn take?", story: "qa-idea", is: takesOn("pawn", "d4", "white") },
    { id: "qa-nf6", name: "The knight to f6", hint: "Which piece looks at d5 and e4?", story: "qa-idea", is: goes("knight", "f6", "g8") },
    { id: "qa-bd6", name: "Bishop to d6", hint: "Which square lets your bishop look at White's king?", story: "qa-e3nf3", is: goes("bishop", "d6", "f8") },
    { id: "qa-nc6", name: "Hitting d4", hint: "Which piece can come out and hit d4?", story: "qa-e3nf3", is: goes("knight", "c6", "b8") },
    { id: "qa-bg4", name: "Pinning the guard", hint: "White's knight on f3 guards d4. Which piece can pin it?", story: "qa-e3bg5", is: goes("bishop", "g4", "c8") },
    { id: "qa-e6", name: "Making way", hint: "White's knight stops your e-pawn's big step. What about a small one?", story: "qa-mainnc3", is: goes("pawn", "e6", "e7") },
    { id: "qa-c5", name: "The c-pawn's break", hint: "Which pawn can hit d4 from the side?", story: "qa-mainnc3", is: goes("pawn", "c5", "c7") },
    { id: "qa-a6", name: "Getting b5 ready", hint: "You want to hit the bishop on c4. Which small pawn move gets it ready?", story: "qa-mainnc3", is: goes("pawn", "a6", "a7") },
    { id: "qa-b5", name: "The b-pawn hits", hint: "Can your b-pawn hit the bishop, or guard c4?", story: "qa-mainnc3", is: goes("pawn", "b5", "b7") },
    { id: "qa-bb7", name: "The long road", hint: "The b-pawn has moved. Where does your last bishop go?", story: "qa-main6nc3", is: goes("bishop", "b7", "c8") },
  ],
  dutch: [
    { id: "du-f5", name: "The f-pawn guards e4", hint: "White wants to push the e-pawn. Which pawn can stop it from the side?", story: "du-idea", is: goes("pawn", "f5", "f7") },
    { id: "du-nf6", name: "Knight to f6", hint: "Which piece can guard e4 as well?", story: "du-idea", is: goes("knight", "f6", "g8") },
    { id: "du-g6", name: "The bishop's road", hint: "Your bishop wants the long diagonal. Which pawn makes way?", story: "du-idea", is: goes("pawn", "g6", "g7") },
    { id: "du-bg7", name: "Bishop to g7", hint: "The road is open. Where does the bishop go?", story: "du-idea", is: goes("bishop", "g7", "f8") },
    { id: "du-d6", name: "The small d-pawn move", hint: "You want to push the e-pawn soon. Which pawn gets it ready?", story: "du-g3e5", is: goes("pawn", "d6", "d7") },
    { id: "du-e5", name: "Your big break", hint: "Is e5 guarded enough? Which pawn hits d4?", story: "du-g3e5", is: goes("pawn", "e5") },
    { id: "du-qe8", name: "Queen to e8", hint: "Who can stand behind your e-pawn, and swing to the kingside later?", story: "du-g3e5", is: goes("queen", "e8", "d8") },
    { id: "du-ne4", name: "The jump to e4", hint: "White's bishop came to g5. Which piece can hit it?", story: "du-bg5g7", is: goes("knight", "e4", "f6") },
    { id: "du-nh5", name: "Chasing the bishop on f4", hint: "White's bishop holds e5. Which piece can hit it?", story: "du-bf4", is: goes("knight", "h5", "f6") },
    { id: "du-d5", name: "A pawn on d5", hint: "White's knight is on c3 already, and e4 comes next. Which pawn stops it?", story: "du-nc3bf4", is: goes("pawn", "d5") },
    { id: "du-e4", name: "The fork on e4", hint: "Do two white pieces stand side by side on the third row? Which pawn hits both?", story: "du-tfork", is: goes("pawn", "e4", "e5") },
    { id: "du-qa5", name: "The check from a5", hint: "White's f-pawn moved, or the king has no cover. Which check is there?", story: "du-tqa5", is: goes("queen", "a5") },
  ],
  "kings-gambit": [
    { id: "kg-f4", name: "The offer", hint: "Black's e-pawn holds the middle. Which pawn can pull it away?", story: "kg-idea", is: goes("pawn", "f4", "f2") },
    { id: "kg-nf3", name: "Covering h4", hint: "Is there a queen check on h4? Which piece can stop it?", story: "kg-idea", is: goes("knight", "f3", "g1") },
    { id: "kg-d4", name: "The middle is yours", hint: "Black's e-pawn has left. What can your d-pawn do?", story: "kg-idea", is: goes("pawn", "d4") },
    { id: "kg-bxf4", name: "Collecting the pawn", hint: "Is the pawn on f4 ready to be taken?", story: "kg-idea", is: takesOn("bishop", "f4", "black") },
    { id: "kg-nc3", name: "Hitting the queen, or guarding e4", hint: "Which piece can come out, and hit the queen or hold e4?", story: "kg-nc6d5", is: goes("knight", "c3", "b1") },
    { id: "kg-e5", name: "Chasing the knight", hint: "Can your e-pawn hit the knight on f6?", story: "kg-nf6nd5", is: goes("pawn", "e5", "e4") },
    { id: "kg-h4", name: "Hitting the chain", hint: "Black's g-pawn guards f4. Which pawn can hit it?", story: "kg-g5g4ng", is: goes("pawn", "h4", "h2") },
    { id: "kg-ne5", name: "The jump to e5", hint: "Your knight is chased. Can it go forward, and look at f7?", story: "kg-g5h5", is: goes("knight", "e5", "f3") },
    { id: "kg-bc4", name: "The bishop looks at f7", hint: "Which piece can join in on f7?", story: "kg-g5h5", is: goes("bishop", "c4", "f1") },
    { id: "kg-oo", name: "The rook on the f-file", hint: "Which king move also brings a rook to the open file?", story: "kg-d5qd8", is: goes("king", "g1", "e1") },
    { id: "kg-fxe5", name: "Taking on e5", hint: "Is h4 covered, or can the queen not get there? Then what can your f-pawn take?", story: "kg-dnf6", is: takesOn("pawn", "e5", "black") },
    { id: "kg-d5", name: "Pushing past", hint: "A knight on c6: can your d-pawn hit it?", story: "kg-nc6g5", is: goes("pawn", "d5", "d4") },
  ],
  "anti-pirc": [
    { id: "pm-d4", name: "Two pawns in the middle", hint: "Black made a small pawn move. What can you take?", story: "pm-idea", is: goes("pawn", "d4", "d2") },
    { id: "pm-nc3", name: "A guard for e4", hint: "Which piece can guard e4, and watch d5?", story: "pm-idea", is: goes("knight", "c3", "b1") },
    { id: "pm-be3", name: "The bishop to e3", hint: "Where does your bishop go, if the queen comes behind it?", story: "pm-idea", is: goes("bishop", "e3", "c1") },
    { id: "pm-qd2", name: "The queen behind the bishop", hint: "Which queen move looks at h6, through your bishop?", story: "pm-idea", is: goes("queen", "d2", "d1") },
    { id: "pm-long", name: "Castling long", hint: "Black's king is on the kingside. Where should yours go?", story: "pm-nc6", is: goes("king", "c1", "e1") },
    { id: "pm-f3", name: "Holding e4 and g4", hint: "Which small pawn move guards e4, and keeps a knight out of g4?", story: "pm-nc6", is: goes("pawn", "f3", "f2") },
    { id: "pm-d5", name: "Pushing past", hint: "Is d4 hit? What does your pawn hit if it goes one further?", story: "pm-nc6", is: goes("pawn", "d5", "d4") },
    { id: "pm-h4", name: "The h-pawn runs", hint: "Is the middle safe? Which pawn can run at Black's king?", story: "pm-nbd7", is: goes("pawn", "h4", "h2") },
    { id: "pm-g4", name: "The g-pawn joins in", hint: "Is there a knight on f6 or h5 that a pawn can bother?", story: "pm-nbd7", is: goes("pawn", "g4", "g2") },
    { id: "pm-bh6", name: "Swapping the bishop on g7", hint: "Your queen and bishop both look at h6. What could you swap off?", story: "pm-c6early", is: goes("bishop", "h6", "e3") },
    { id: "pm-bg5", name: "Forward, not back", hint: "A knight on g4 hits your bishop. Can it go forward?", story: "pm-ng4", is: goes("bishop", "g5", "e3") },
    { id: "pm-e5", name: "Chasing the knight", hint: "Can your e-pawn hit the knight on f6?", story: "pm-mnf6", is: goes("pawn", "e5", "e4") },
  ],
  "caro-advance": [
    { id: "ac-d4", name: "Two pawns in the middle", hint: "Black made a small pawn move. What can you take?", story: "ac-idea", is: goes("pawn", "d4", "d2") },
    { id: "ac-e5", name: "Pushing past", hint: "Black hits your e-pawn. Where can it go?", story: "ac-idea", is: goes("pawn", "e5", "e4") },
    { id: "ac-nf3", name: "Knight to f3", hint: "Which piece guards both d4 and e5?", story: "ac-idea", is: goes("knight", "f3", "g1") },
    { id: "ac-be2", name: "The calm bishop", hint: "Your king wants to castle. Which bishop square is easiest?", story: "ac-idea", is: goes("bishop", "e2", "f1") },
    { id: "ac-be3", name: "A guard for d4", hint: "Black hits d4 with the c-pawn. Which piece can back it up?", story: "ac-c5bg6", is: goes("bishop", "e3", "c1") },
    { id: "ac-nxd4", name: "The knight lands on d4", hint: "Which piece should take back on d4, and hit the bishop on f5?", story: "ac-c5bg6", is: takesOn("knight", "d4", "black") },
    { id: "ac-c4", name: "Opening the middle", hint: "Are you castled, and Black not? Which pawn opens lines?", story: "ac-nd7c5", is: goes("pawn", "c4", "c2") },
    { id: "ac-dxc5", name: "Taking on c5", hint: "Can Black win the pawn on c5 back quickly?", story: "ac-3c5e6", is: takesOn("pawn", "c5", "black") },
    { id: "ac-b4", name: "Holding the extra pawn", hint: "You're a pawn up on c5. Which pawn can guard it?", story: "ac-3c5e6", is: goes("pawn", "b4") },
    { id: "ac-nh4", name: "Hitting the bishop", hint: "Black's bishop on f5 has few squares. Which piece can hit it?", story: "ac-bb4", is: goes("knight", "h4", "f3") },
    { id: "ac-e6", name: "The e-pawn breaks in", hint: "Black hasn't moved the e-pawn. What if yours goes one further?", story: "ac-h6early", is: goes("pawn", "e6", "e5") },
    { id: "ac-qa4", name: "The check on a4", hint: "Is a black knight loose, with the king behind it? Which check is there?", story: "ac-tqa4", is: goes("queen", "a4") },
  ],
  "anti-scandinavian": [
    { id: "as-exd5", name: "Taking on d5", hint: "Black put a pawn next to yours. What's the simplest answer?", story: "as-idea", is: takesOn("pawn", "d5", "black") },
    { id: "as-nc3", name: "Chasing the queen", hint: "Black's queen is in the middle. Which piece can hit her?", story: "as-idea", is: goes("knight", "c3", "b1") },
    { id: "as-d4", name: "The middle", hint: "The middle is yours to take. Which pawn?", story: "as-idea", is: goes("pawn", "d4", "d2") },
    { id: "as-bd2", name: "The bishop behind the knight", hint: "Can you put something behind your knight on c3, in line with her?", story: "as-qa5bf5", is: goes("bishop", "d2", "c1") },
    { id: "as-nf3", name: "Knight to f3", hint: "Your king wants to castle. Which piece comes out first?", story: "as-qd8e6", is: goes("knight", "f3", "g1") },
    { id: "as-h3", name: "Asking the bishop", hint: "A bishop is on g4, or wants to be. What do you ask it?", story: "as-qd8bg4", is: goes("pawn", "h3", "h2") },
    { id: "as-g4", name: "Chasing the bishop", hint: "Black's bishop has few squares left. Which pawn can hit it?", story: "as-qd8bg4", is: goes("pawn", "g4") },
    { id: "as-ne5", name: "The jump to e5", hint: "Which square in the middle can Black's pawns hardly reach?", story: "as-qd8bf5", is: goes("knight", "e5", "f3") },
    { id: "as-c4", name: "The c-pawn against the knight", hint: "A knight stands on d5. Which pawn can chase it?", story: "as-nf6nxd5bg4", is: goes("pawn", "c4", "c2") },
    { id: "as-d5", name: "The d-pawn's push", hint: "Black's king is still at home. Which pawn opens the middle?", story: "as-qd8nc6", is: goes("pawn", "d5", "d4") },
    { id: "as-be2", name: "Blocking the check", hint: "The queen checks on the e-file. Which piece wants to come out anyway?", story: "as-qe6nc6", is: goes("bishop", "e2", "f1") },
    { id: "as-nd5", name: "The knight jump that wins her", hint: "Your bishop on d2 looks at a5. What's in its way?", story: "as-tcross", is: goes("knight", "d5", "c3") },
  ],
  "french-advance": [
    { id: "af-d4", name: "Two pawns in the middle", hint: "Black made a small pawn move. What can you take?", story: "af-idea", is: goes("pawn", "d4", "d2") },
    { id: "af-e5", name: "Pushing past", hint: "Black hits your e-pawn. Where can it go?", story: "af-idea", is: goes("pawn", "e5", "e4") },
    { id: "af-c3", name: "The base of the chain", hint: "What does d4 need, before Black takes on it?", story: "af-idea", is: goes("pawn", "c3", "c2") },
    { id: "af-cxd4", name: "Taking back with the c-pawn", hint: "Which piece should take back on d4, to keep the chain whole?", story: "af-qb6", is: takesOn("pawn", "d4", "black") },
    { id: "af-a3", name: "The a-pawn's small step", hint: "Which small move gets b4 ready?", story: "af-qb6", is: goes("pawn", "a3", "a2") },
    { id: "af-b4", name: "Room on the queenside", hint: "Which pawn can take room, and end the pressure?", story: "af-qb6bd7", is: goes("pawn", "b4") },
    { id: "af-nc3", name: "Knight to c3", hint: "The c-pawn is gone from c3. Which piece wants that square?", story: "af-cxd4early", is: goes("knight", "c3", "b1") },
    { id: "af-na4", name: "Chasing the queen", hint: "The queen on b6 stands in a knight's way. How?", story: "af-qb6", is: goes("knight", "a4", "c3") },
    { id: "af-bd3", name: "Bishop to d3", hint: "Which square points your bishop at h7?", story: "af-a6", is: goes("bishop", "d3") },
    { id: "af-bc2", name: "The step back to c2", hint: "Your bishop stands between your queen and d4. Where else can it look at h7?", story: "af-cxd4nge7", is: goes("bishop", "c2", "d3") },
    { id: "af-dxc5", name: "Taking on c5", hint: "Is c5 guarded? And does d4 need some air?", story: "af-qb6nge7", is: takesOn("pawn", "c5", "black") },
    { id: "af-bxh7", name: "The gift on h7", hint: "Who guards h7? Look at your bishop, knight and queen.", story: "af-tgreek", is: takesOn("bishop", "h7", "black") },
  ],
  vienna: [
    { id: "vi-nc3", name: "The Vienna knight", hint: "Which knight comes out, and leaves the f-pawn's road free?", story: "vi-idea", is: goes("knight", "c3", "b1") },
    { id: "vi-f4", name: "The f-pawn's push", hint: "You kept a pawn's road clear. Which one?", story: "vi-idea", is: goes("pawn", "f4", "f2") },
    { id: "vi-e5", name: "Pushing to e5", hint: "A knight stands on f6. Which pawn can kick it?", story: "vi-exf4", is: goes("pawn", "e5", "e4") },
    { id: "vi-d4", name: "Pushing to d4", hint: "Which push takes the middle, and wakes up your bishop?", story: "vi-exf4d5", is: goes("pawn", "d4", "d2") },
    { id: "vi-bxf4", name: "Collecting on f4", hint: "There's a pawn on f4. Which piece is it waiting for?", story: "vi-exf4d5", is: takesOn("bishop", "f4", "black") },
    { id: "vi-fxe5", name: "Taking on e5", hint: "Which pawn can your f-pawn take?", story: "vi-f4nc6", is: takesOn("pawn", "e5", "black") },
    { id: "vi-bc4", name: "Bishop to c4", hint: "Where does your bishop look at f7?", story: "vi-nc6bc5", is: goes("bishop", "c4", "f1") },
    { id: "vi-qg4", name: "Queen to g4", hint: "Who guards g7? Your queen might want to know.", story: "vi-nc6bc5", is: goes("queen", "g4", "d1") },
    { id: "vi-nd5", name: "Knight to d5", hint: "Which jump looks at c7 and f6 together?", story: "vi-nc6qf6", is: goes("knight", "d5", "c3") },
    { id: "vi-qe2", name: "Queen to e2", hint: "Something matters on the e-file. Which piece can line up there?", story: "vi-d5", is: goes("queen", "e2", "d1") },
    { id: "vi-bb5", name: "The pin on b5", hint: "Black's knight on c6 holds things together. How do you pin it?", story: "vi-d5nc6", is: goes("bishop", "b5") },
    { id: "vi-nxe5", name: "The trick on e5", hint: "A knight and a bishop could stand side by side. How do you get them there?", story: "vi-tfork", is: takesOn("knight", "e5", "black") },
  ],
  alapin: [
    { id: "ap-c3", name: "The small pawn move", hint: "Which pawn gets d4 ready?", story: "ap-idea", is: goes("pawn", "c3", "c2") },
    { id: "ap-d4", name: "Pushing to d4", hint: "Your c-pawn is waiting to back something up. What?", story: "ap-idea", is: goes("pawn", "d4", "d2") },
    { id: "ap-cxd4", name: "Taking back with the c-pawn", hint: "Which piece should take back on d4, to keep two pawns side by side?", story: "ap-idea", is: takesOn("pawn", "d4", "black") },
    { id: "ap-nc3", name: "Knight to c3", hint: "c3 is free now. Which piece wants it?", story: "ap-nc6d5", is: goes("knight", "c3", "b1") },
    { id: "ap-d5", name: "Pushing to d5", hint: "Black's knight on c6 is a target. Which pawn can hit it?", story: "ap-g6", is: goes("pawn", "d5", "d4") },
    { id: "ap-e5", name: "Pushing to e5", hint: "Which push takes room, and squares from Black's pieces?", story: "ap-e6", is: goes("pawn", "e5", "e4") },
    { id: "ap-exd5", name: "Taking on d5", hint: "No pawn backs up d5. What does taking there pull out?", story: "ap-d5", is: takesOn("pawn", "d5", "black") },
    { id: "ap-bb5", name: "The check on b5", hint: "Which piece can check, and make Black block?", story: "ap-ne5", is: goes("bishop", "b5") },
    { id: "ap-be2", name: "Breaking the pin", hint: "Your knight is pinned. Which quiet move frees it?", story: "ap-d5", is: goes("bishop", "e2", "f1") },
    { id: "ap-a3", name: "The a-pawn's small step", hint: "Which small move keeps Black off b4?", story: "ap-e6", is: goes("pawn", "a3", "a2") },
    { id: "ap-bd3", name: "Bishop to d3", hint: "Which piece can guard e4, and look at h7?", story: "ap-d6", is: goes("bishop", "d3", "f1") },
    { id: "ap-bxh7", name: "The gift on h7", hint: "Who guards h7? Look at your bishop, knight and queen.", story: "ap-tgreek", is: takesOn("bishop", "h7", "black") },
  ],
  alien: [
    { id: "al-ng5", name: "The jump to g5", hint: "Your knight is hit. Which square looks at f7?", story: "al-idea", is: goes("knight", "g5", "e4") },
    { id: "al-nxf7", name: "The gambit", hint: "Black kicked your knight. Do you have to go back?", story: "al-idea", is: takesOn("knight", "f7", "black") },
    { id: "al-nf3", name: "The next knight", hint: "Which piece can come out, and look at e5?", story: "al-idea", is: goes("knight", "f3", "g1") },
    { id: "al-ne5", name: "The jump to e5", hint: "Which piece can jump into the middle, close to Black's king?", story: "al-bg4", is: goes("knight", "e5") },
    { id: "al-nxg4", name: "Winning the bishop on g4", hint: "Your knight on e5 hits more than the king. What else?", story: "al-bg4", is: takesOn("knight", "g4", "black") },
    { id: "al-bc4", name: "Bishop to c4", hint: "Which piece can look down the open line to f7?", story: "al-kg8", is: goes("bishop", "c4", "f1") },
    { id: "al-bd3", name: "Bishop to d3", hint: "There's a hole on g6. Which piece can look at it?", story: "al-nbd7", is: goes("bishop", "d3", "f1") },
    { id: "al-ng6", name: "Knight to g6", hint: "Which square shuts in the rook on h8?", story: "al-e6be7", is: goes("knight", "g6") },
    { id: "al-qe2", name: "Queen to e2", hint: "The pawn on e6 is weak, and your king wants to castle long. Which piece helps with both?", story: "al-nbd7", is: goes("queen", "e2") },
    { id: "al-ne6", name: "Knight to e6", hint: "What if Black's f-pawn takes? Look at the lines to the king.", story: "al-nd7", is: goes("knight", "e6") },
    { id: "al-g4", name: "Chasing with the g-pawn", hint: "Which pawn can hit a piece, or open a line to the king?", story: "al-bf5", is: goes("pawn", "g4") },
    { id: "al-h4", name: "Running with the h-pawn", hint: "Which pawn takes room on the king's side?", story: "al-bf5main", is: goes("pawn", "h4") },
    { id: "al-e5", name: "Pushing to e5", hint: "Which push takes room, and squares from Black's pieces?", story: "al-3nf6", is: goes("pawn", "e5", "e4") },
  ],
  stafford: [
    { id: "st-nc6", name: "The gambit", hint: "White took on e5. Which piece offers a swap, and opens your lines?", story: "st-idea",
      is: (p, _from, to, role) => role === "knight" && to === "c6" && at(p, "e5", "white", "knight") },
    { id: "st-dxc6", name: "Taking back with the d-pawn", hint: "White took on c6. Which pawn opens your bishop and your queen?", story: "st-idea",
      is: (p, from, to, role) => role === "pawn" && from === "d7" && to === "c6" && at(p, "c6", "white", "knight") },
    { id: "st-bc5", name: "Bishop to c5", hint: "The weakest square near White's king is f2. Which piece can look at it?", story: "st-idea", is: goes("bishop", "c5", "f8") },
    { id: "st-ng4", name: "Knight to g4", hint: "Which piece can jump next to White's king?", story: "st-oo", is: goes("knight", "g4") },
    { id: "st-h5", name: "Pawn to h5", hint: "Your knight wants g4. Which pawn makes it safe there?", story: "st-idea", is: goes("pawn", "h5") },
    { id: "st-hxg4", name: "Opening the h-file", hint: "White took on g4. Which way back opens your rook?", story: "st-8bxg4",
      is: (_p, from, to, role) => role === "pawn" && from === "h5" && to === "g4" },
    { id: "st-qd4", name: "Queen to d4", hint: "f2 has one guard. Can your queen look at it too?", story: "st-6be2", is: goes("queen", "d4") },
    { id: "st-qh4", name: "Queen to h4", hint: "White's king needs guards. Which line brings your queen close to it?", story: "st-6bc4", is: goes("queen", "h4") },
    { id: "st-bxf2", name: "Taking on f2", hint: "How many pieces look at f2, yours and White's?", story: "st-7dxe4", is: takesOn("bishop", "f2", "white") },
    { id: "st-nxe4", name: "Taking on e4", hint: "Is White's pawn on e4 really guarded?", story: "st-5bc4", is: takesOn("knight", "e4", "white") },
    { id: "st-long", name: "Getting ready to castle long", hint: "Your last bishop wants to come out, and clear the way for your king. Where?", story: "st-6h3", is: goes("bishop", "e6", "c8") },
    { id: "st-d5", name: "Pawn to d5", hint: "Which push hits White's bishop, or takes the middle?", story: "st-3bc4", is: goes("pawn", "d5") },
  ],
  "nimzo-indian": [
    { id: "nim-pin", name: "The pin on b4", hint: "White's knight on c3 wants e4. Which piece can pin it?", story: "nim-idea",
      is: (p, _from, to, role) => role === "bishop" && to === "b4" && at(p, "c3", "white", "knight") },
    { id: "nim-check", name: "The check on b4", hint: "There's no knight on c3. Can a bishop give a check?", story: "nim-3nf3",
      is: (p, _from, to, role) => role === "bishop" && to === "b4" && !at(p, "c3", "white", "knight") },
    { id: "nim-bxc3", name: "Taking on c3", hint: "White's pawn hits your bishop. What can it take?", story: "nim-4a3", is: takesOn("bishop", "c3", "white", "knight") },
    { id: "nim-e6", name: "Pawn to e6", hint: "Your bishop on f8 needs a door. Which pawn opens it?", story: "nim-idea", is: goes("pawn", "e6", "e7") },
    { id: "nim-c5", name: "Pawn to c5", hint: "White's middle stands on d4. Which side pawn can hit it?", story: "nim-idea", is: goes("pawn", "c5") },
    { id: "nim-d5", name: "Pawn to d5", hint: "White wants e4. Which pawn can guard it, and hit c4?", story: "nim-idea", is: goes("pawn", "d5") },
    { id: "nim-ne4", name: "Knight to e4", hint: "Which square in the middle is free for your knight?", story: "nim-nf3a3", is: goes("knight", "e4") },
    { id: "nim-h6", name: "Asking the bishop", hint: "White's bishop came to g5. Which pawn can ask it a question?", story: "nim-4bg5",
      is: (p, _from, to, role) => role === "pawn" && to === "h6" && at(p, "g5", "white", "bishop") },
    { id: "nim-ba6", name: "Bishop to a6", hint: "Your last bishop wants to look at c4 and f1. From where?", story: "nim-qc2a3", is: goes("bishop", "a6", "c8") },
    { id: "nim-bb7", name: "The long line", hint: "Which line has the best view for your last bishop?", story: "nim-4nbd2", is: goes("bishop", "b7") },
    { id: "nim-na5", name: "Knight to a5", hint: "White's pawn on c4 is weak. Which knight can hit it?", story: "nim-mgc4",
      is: (p, _from, to, role) => role === "knight" && to === "a5" && at(p, "c4", "white", "pawn") },
    { id: "nim-na6", name: "Knight to a6", hint: "White took on c5. Which knight can win the pawn back?", story: "nim-qc2nf3",
      is: (p, _from, to, role) => role === "knight" && to === "a6" && at(p, "c5", "white", "pawn") },
    { id: "nim-bd6", name: "Bishop to d6", hint: "White's best bishop stands on f4. Can you offer a swap?", story: "nim-2bf4",
      is: (p, _from, to, role) => role === "bishop" && to === "d6" && (at(p, "f4", "white", "bishop") || at(p, "g3", "white", "bishop")) },
    { id: "nim-nd5", name: "A knight in front of the pawn", hint: "White's pawn on d4 stands alone. Which square stops it?", story: "nim-mgiso",
      is: (p, _from, to, role) => role === "knight" && to === "d5" && at(p, "d4", "white", "pawn") },
  ],
  "anti-english": [
    { id: "ae-e5", name: "Pawn to e5", hint: "White's c-pawn can't cover one of the middle squares. Which one can you take?", story: "ae-idea",
      is: (p, from, to, role) => role === "pawn" && from === "e7" && to === "e5" && at(p, "c4", "white", "pawn") },
    { id: "ae-push", name: "Pawn to e4", hint: "White's knight is on f3. Can a pawn hit it?", story: "ae-2nf3",
      is: (p, from, to, role) => role === "pawn" && from === "e5" && to === "e4" && at(p, "f3", "white", "knight") },
    { id: "ae-d4", name: "Pawn to d4", hint: "White's knight is on c3. Can a pawn hit it, and take room?", story: "ae-4bg2",
      is: (p, from, to, role) => role === "pawn" && from === "d5" && to === "d4" && at(p, "c3", "white", "knight") },
    { id: "ae-d5", name: "Pawn to d5", hint: "Which push opens the game for you?", story: "ae-idea", is: (_p, _from, to, role) => role === "pawn" && to === "d5" },
    { id: "ae-nb6", name: "Knight to b6", hint: "White's bishop looks at your knight on d5. Where is it safe, with an eye on c4?", story: "ae-idea", is: goes("knight", "b6", "d5") },
    { id: "ae-nd4", name: "Knight to d4", hint: "Which square in the middle can no white pawn guard?", story: "ae-4e4", is: goes("knight", "d4", "c6") },
    { id: "ae-nf6", name: "Knight to f6", hint: "Which piece gets d5 ready?", story: "ae-idea", is: goes("knight", "f6", "g8") },
    { id: "ae-qh", name: "Hitting the queen", hint: "White's queen came out early. Which new piece can hit her?", story: "ae-2d4",
      is: (p, _from, to, role) => role === "knight" && to === "c6" && at(p, "d4", "white", "queen") },
    { id: "ae-nc6", name: "Knight to c6", hint: "White may hit e5. Which piece can guard it?", story: "ae-idea", is: goes("knight", "c6", "b8") },
    { id: "ae-bb4", name: "Bishop to b4", hint: "Look at the knight on c3. Which piece can pin it, or swap it off?", story: "ae-4e3", is: goes("bishop", "b4", "f8") },
    { id: "ae-bc5", name: "Bishop to c5", hint: "White's pawns left a hole on d4. Which piece can look at it?", story: "ae-3e4", is: goes("bishop", "c5", "f8") },
    { id: "ae-be6", name: "Bishop to e6", hint: "Your last bishop wants to look at c4. From where?", story: "ae-idea", is: goes("bishop", "e6", "c8") },
    { id: "ae-bf5", name: "Bishop to f5", hint: "Which piece should go out before your e-pawn moves?", story: "ae-r3e3",
      is: (p, from, to, role) => role === "bishop" && from === "c8" && to === "f5" && at(p, "e7", "black", "pawn") },
    { id: "ae-bh3", name: "Swapping the star bishop", hint: "White's bishop on g2 guards the king. Can you offer a swap?", story: "ae-mgswap",
      is: (p, _from, to, role) => role === "bishop" && to === "h3" && at(p, "g2", "white", "bishop") },
    { id: "ae-c5", name: "Pawn to c5", hint: "Which pawn takes room on the queen's side?", story: "ae-r3g3",
      is: (p, _from, to, role) => role === "pawn" && to === "c5" && at(p, "d5", "black", "pawn") },
  ],
  english: [
    { id: "eng-c4", name: "Pawn to c4", hint: "Which side pawn looks at d5?", story: "eng-idea", is: (_p, from, to, role) => role === "pawn" && from === "c2" && to === "c4" },
    { id: "eng-nc3", name: "Knight to c3", hint: "Which piece adds control of d5?", story: "eng-idea", is: goes("knight", "c3", "b1") },
    { id: "eng-g3", name: "Pawn to g3", hint: "Your light bishop needs a home. Which small pawn makes one?", story: "eng-idea",
      is: (_p, from, to, role) => role === "pawn" && from === "g2" && to === "g3" },
    { id: "eng-bg2", name: "Bishop to g2", hint: "Your star bishop can see all the way to b7. From where?", story: "eng-idea", is: goes("bishop", "g2", "f1") },
    { id: "eng-cxd5", name: "The swap on d5", hint: "Black put a pawn on d5. What can your side pawn do?", story: "eng-idea",
      is: (p, from, to, role) => role === "pawn" && from === "c4" && to === "d5" && at(p, "d5", "black", "pawn") },
    { id: "eng-e3", name: "Pawn to e3", hint: "Black's bishop on c5 looks at f2. Which small pawn shuts it out?", story: "eng-3bc5",
      is: (p, from, to, role) => role === "pawn" && from === "e2" && to === "e3" && at(p, "c5", "black", "bishop") },
    { id: "eng-nge2", name: "Knight to e2", hint: "Your last knight wants a square that leaves the long line open. Which one?", story: "eng-3bc5", is: goes("knight", "e2", "g1") },
    { id: "eng-d4", name: "The push to d4", hint: "Which pawn push opens the middle for your bishops?", story: "eng-1c5",
      is: (_p, from, to, role) => role === "pawn" && (from === "d2" || from === "d3") && to === "d4" },
    { id: "eng-e4", name: "Pawn to e4", hint: "Which push takes the middle?", story: "eng-2e6",
      is: (_p, from, to, role) => role === "pawn" && (from === "e2" || from === "e3") && to === "e4" },
    { id: "eng-e5", name: "The push to e5", hint: "A black knight stands on f6. Which pawn can hit it?", story: "eng-2e6",
      is: (p, from, to, role) => role === "pawn" && from === "e4" && to === "e5" && at(p, "f6", "black", "knight") },
    { id: "eng-nd5", name: "The jump to d5", hint: "Where would your knight on c3 like to land?", story: "eng-4bb4", is: goes("knight", "d5", "c3") },
    { id: "eng-qa4", name: "Queen to a4", hint: "Black's bishop on b4 has no friends. Which queen move looks at it with check?", story: "eng-qa4",
      is: (p, _from, to, role) => role === "queen" && to === "a4" && at(p, "b4", "black", "bishop") },
    { id: "eng-star", name: "The long diagonal", hint: "Look all the way down your star bishop's line. What stands there?", story: "eng-star",
      is: (p, from, to, role) => role === "bishop" && from === "g2" && ((to === "a8" && at(p, "a8", "black", "rook")) || (to === "b7" && at(p, "b7", "black", "pawn"))) },
    { id: "eng-rb1", name: "Rook to b1", hint: "Your b-pawn wants to run. Which piece can stand behind it?", story: "eng-2nc6", is: goes("rook", "b1", "a1") },
    { id: "eng-b4", name: "The b-pawn runs", hint: "Your star bishop looks at b7. Which pawn helps on that side?", story: "eng-mgpush",
      is: (_p, from, to, role) => role === "pawn" && from[0] === "b" && (to === "b4" || to === "b5") },
    { id: "eng-b3", name: "A second long diagonal", hint: "Your other bishop could look across the board too. From where?", story: "eng-1e6",
      is: (_p, from, to, role) => (role === "bishop" && from === "c1" && to === "b2") || (role === "pawn" && from === "b2" && to === "b3") },
    { id: "eng-f4", name: "The push to f4", hint: "You have the wall c4, d3 and e4. Which pawn opens the other side?", story: "eng-mgwall",
      is: (p, from, to, role) => role === "pawn" && from === "f2" && to === "f4" && at(p, "e4", "white", "pawn") && at(p, "d3", "white", "pawn") },
  ],
  scotch: [
    { id: "sco-d4", name: "Pawn to d4", hint: "Which pawn can hit e5 and open the middle?", story: "sco-idea",
      is: (p, from, to, role) => role === "pawn" && from === "d2" && to === "d4" && at(p, "e5", "black", "pawn") },
    { id: "sco-nxd4", name: "Knight takes on d4", hint: "Black took your pawn. Which piece takes back?", story: "sco-idea",
      is: (p, _from, to, role) => role === "knight" && to === "d4" && at(p, "d4", "black", "pawn") },
    { id: "sco-count", name: "The trick on c6", hint: "Your bishop on e3 looks at c5. What if the knight steps out of the way?", story: "sco-5nf6",
      is: (p, _from, to, role) => role === "knight" && to === "c6" && at(p, "e3", "white", "bishop") && at(p, "c5", "black", "bishop") },
    { id: "sco-be3", name: "Bishop to e3", hint: "Your knight on d4 needs a guard. Which new piece can help?", story: "sco-idea",
      is: (p, from, to, role) => goes("bishop", "e3", "c1")(p, from, to, role) && at(p, "d4", "white", "knight") },
    { id: "sco-c3", name: "Pawn to c3", hint: "Black keeps hitting d4. Which small pawn holds it?", story: "sco-idea",
      is: (p, from, to, role) => role === "pawn" && from === "c2" && to === "c3" && at(p, "d4", "white", "knight") },
    { id: "sco-nc3", name: "Knight to c3", hint: "Which piece can guard e4, and look at d5?", story: "sco-nf6",
      is: goes("knight", "c3", "b1") },
    { id: "sco-bd3", name: "Bishop to d3", hint: "Which square guards e4, and looks at h7?", story: "sco-nf6", is: goes("bishop", "d3") },
    { id: "sco-bc4", name: "Bishop to c4", hint: "Which square looks at f7?", story: "sco-idea", is: goes("bishop", "c4", "f1") },
    { id: "sco-e5", name: "The push to e5", hint: "A black piece stands on f6. Which pawn can hit it?", story: "sco-4nf6",
      is: (p, from, to, role) => role === "pawn" && from === "e4" && to === "e5" && (at(p, "f6", "black", "knight") || at(p, "f6", "black", "queen")) },
    { id: "sco-bf4", name: "Bishop to f4", hint: "Look at d6. Which piece can aim at it, and clear the road to castle long?", story: "sco-d6", is: goes("bishop", "f4", "c1") },
    { id: "sco-bg5", name: "The pin on g5", hint: "The knight on f6 stands in front of the queen. Who can pin it?", story: "sco-8d6",
      is: (p, _from, to, role) => role === "bishop" && to === "g5" && at(p, "f6", "black", "knight") },
    { id: "sco-f3", name: "Pawn to f3", hint: "Which pawn can hold e4 for good?", story: "sco-4d6",
      is: (p, from, to, role) => role === "pawn" && from === "f2" && to === "f3" && at(p, "e4", "white", "pawn") },
    { id: "sco-f4", name: "The push to f4", hint: "Your pawn on e4 would like to go on. Which pawn helps it?", story: "sco-8d6",
      is: (p, from, to, role) => role === "pawn" && from === "f2" && to === "f4" && at(p, "e4", "white", "pawn") },
    { id: "sco-storm", name: "The pawn storm", hint: "Your king is on the queen's side. Which pawns can run at Black's?", story: "sco-mgstorm",
      is: (p, from, _to, role) => role === "pawn" && (from[0] === "g" || from[0] === "h") && (at(p, "c1", "white", "king") || at(p, "b1", "white", "king")) },
  ],
  "ruy-lopez": [
    { id: "ruy-bb5", name: "Bishop to b5", hint: "Which piece guards e5, and who can hit it?", story: "ruy-idea", is: goes("bishop", "b5", "f1") },
    { id: "ruy-ba4", name: "Bishop to a4", hint: "Your bishop was asked. Can it stay on the same line?", story: "ruy-idea", is: goes("bishop", "a4", "b5") },
    { id: "ruy-re1", name: "Rook to e1", hint: "Which piece can guard e4, and look at e5?", story: "ruy-idea", is: goes("rook", "e1", "f1") },
    { id: "ruy-bb3", name: "Bishop to b3", hint: "The b-pawn hit your bishop. Which square looks at f7?", story: "ruy-idea", is: goes("bishop", "b3", "a4") },
    { id: "ruy-c3", name: "Pawn to c3", hint: "One small step helps your d-pawn, and gives your bishop a home.", story: "ruy-idea",
      is: (_p, from, to, role) => role === "pawn" && from === "c2" && to === "c3" },
    { id: "ruy-h3", name: "Pawn to h3", hint: "Look at g4. Who would like to land there?", story: "ruy-idea",
      is: (p, from, to, role) => role === "pawn" && from === "h2" && to === "h3" && at(p, "f3", "white", "knight") },
    { id: "ruy-bc2", name: "Bishop to c2", hint: "A knight hunts your bishop, or e4 needs a guard. Which quiet square helps?", story: "ruy-na5", is: goes("bishop", "c2") },
    { id: "ruy-d4", name: "The push to d4", hint: "Is it time for the d-pawn to hit the middle?", story: "ruy-bb7",
      is: (_p, from, to, role) => role === "pawn" && (from === "d2" || from === "d3") && to === "d4" },
    { id: "ruy-d5", name: "Locking the middle", hint: "Can a pawn step past, and shut Black's pieces in?", story: "ruy-mgking",
      is: (_p, from, to, role) => role === "pawn" && from === "d4" && to === "d5" },
    { id: "ruy-tour", name: "The knight's long trip", hint: "One knight hasn't found its best square. Which way round can it go?", story: "ruy-nb8",
      is: (_p, from, to, role) => role === "knight" && ((from === "d2" && to === "f1") || (from === "f1" && to === "g3")) },
    { id: "ruy-a4", name: "Pawn to a4", hint: "Black's pawns on the queen's side have run ahead. Which pawn can hit them?", story: "ruy-mga4",
      is: (p, from, to, role) => role === "pawn" && from === "a2" && to === "a4" && at(p, "b5", "black", "pawn") },
    { id: "ruy-bxc6", name: "Taking the guard", hint: "Look at the knight on c6. What does it hold up?", story: "ruy-berother",
      is: (p, _from, to, role) => role === "bishop" && to === "c6" && at(p, "c6", "black", "knight") },
    { id: "ruy-nxe5", name: "Winning the pawn on e5", hint: "Count who hits e5 and who guards it.", story: "ruy-berlin",
      is: (p, _from, to, role) => role === "knight" && to === "e5" && at(p, "e5", "black", "pawn") },
    { id: "ruy-pinned", name: "Hitting the pinned knight", hint: "The knight on c6 is pinned. Can a pawn hit it?", story: "ruy-bc5d6",
      is: (p, _from, to, role) => role === "pawn" && to === "d5" && at(p, "c6", "black", "knight") && (at(p, "b5", "white", "bishop") || at(p, "a4", "white", "bishop")) },
    { id: "ruy-nf5", name: "Knight to f5", hint: "Which outpost looks at g7?", story: "ruy-nge7", is: goes("knight", "f5") },
  ],
  "queens-gambit": [
    { id: "qg-c4", name: "Pawn to c4", hint: "Which pawn can hit d5 from the side?", story: "qg-idea",
      is: (p, from, to, role) => role === "pawn" && from === "c2" && to === "c4" && at(p, "d5", "black", "pawn") },
    { id: "qg-cxd5", name: "Taking on d5", hint: "Swap a side pawn for one in the middle. Can you?", story: "qg-idea",
      is: (_p, from, to, role) => role === "pawn" && from === "c4" && to === "d5" },
    { id: "qg-bg5", name: "Bishop to g5", hint: "One bishop wants out before pawn to e3. Whom can it pin?", story: "qg-idea",
      is: (p, _from, to, role) => role === "bishop" && to === "g5" && at(p, "f6", "black", "knight") },
    { id: "qg-bf4", name: "Bishop to f4", hint: "There's no knight to pin. Where else can the bishop go before pawn to e3?", story: "qg-3bb4", is: goes("bishop", "f4", "c1") },
    { id: "qg-bd3", name: "Bishop to d3", hint: "Which square looks at h7?", story: "qg-be7", is: goes("bishop", "d3") },
    { id: "qg-qc2", name: "Queen to c2", hint: "Can your queen line up behind the bishop?", story: "qg-be7",
      is: (p, _from, to, role) => role === "queen" && to === "c2" && at(p, "d3", "white", "bishop") },
    { id: "qg-bxc4", name: "Getting the pawn back", hint: "Black took your c-pawn. Can the bishop take it back?", story: "qg-tnf6",
      is: (p, _from, to, role) => role === "bishop" && to === "c4" && at(p, "c4", "black", "pawn") },
    { id: "qg-a4", name: "Pawn to a4", hint: "Black holds on with the b-pawn, or wants to. Which pawn stops that?", story: "qg-b5",
      is: (p, from, to, role) => role === "pawn" && from === "a2" && to === "a4" && at(p, "c4", "black", "pawn") },
    { id: "qg-qb3", name: "Queen to b3", hint: "Has the bishop on c8 left b7 alone?", story: "qg-sbf5",
      is: (p, _from, to, role) => role === "queen" && to === "b3" && at(p, "b7", "black", "pawn") },
    { id: "qg-e4", name: "The push to e4", hint: "Is anything stopping your e-pawn from taking the middle?", story: "qg-3dxc4",
      is: (p, from, to, role) => role === "pawn" && (from === "e2" || from === "e3") && to === "e4" && at(p, "d4", "white", "pawn") },
    { id: "qg-nc3", name: "Knight to c3 with a hit", hint: "Black's queen is out early. Which knight can win time?", story: "qg-nf6q",
      is: (p, _from, to, role) => role === "knight" && to === "c3" && at(p, "d5", "black", "queen") },
    { id: "qg-ne5", name: "Knight to e5", hint: "Is there a square in the middle that no black pawn can hit yet?", story: "qg-sbg4", is: goes("knight", "e5", "f3") },
    { id: "qg-f3", name: "Pawn to f3", hint: "Which pawn could help a push to e4?", story: "qg-centre",
      is: (p, from, to, role) => role === "pawn" && from === "f2" && to === "f3" && at(p, "e2", "white", "knight") },
    { id: "qg-b4", name: "Two pawns against three", hint: "Look at the queen's side. Can your b-pawn go to work?", story: "qg-minority",
      is: (_p, from, to, role) => role === "pawn" && ((from === "b2" && to === "b4") || (from === "b4" && to === "b5")) },
    { id: "qg-d5", name: "The lone pawn's push", hint: "Your d-pawn stands alone. Is it time for it to run?", story: "qg-iqp",
      is: (p, from, to, role) => role === "pawn" && from === "d4" && to === "d5" && !at(p, "e3", "white", "pawn") && !at(p, "e4", "white", "pawn") },
  ],
  italian: [
    { id: "ita-bc4", name: "Bishop to c4", hint: "Which square looks straight at f7?", story: "ita-idea", is: goes("bishop", "c4", "f1") },
    { id: "ita-c3", name: "Pawn to c3", hint: "Which pawn will help you push to d4 later?", story: "ita-idea",
      is: (p, from, to, role) => role === "pawn" && from === "c2" && to === "c3" && at(p, "c4", "white", "bishop") },
    { id: "ita-d3", name: "Holding e4 with the d-pawn", hint: "Black hits e4. One small step guards it.", story: "ita-idea",
      is: (p, from, to, role) => role === "pawn" && from === "d2" && to === "d3" && at(p, "e4", "white", "pawn") },
    { id: "ita-d4", name: "The push to d4", hint: "Can a pawn hit the middle, and maybe a bishop too?", story: "ita-4d6",
      is: (_p, from, to, role) => role === "pawn" && (from === "d2" || from === "d3") && to === "d4" },
    { id: "ita-h3", name: "Pawn to h3", hint: "Look at g4. Who would like to land there?", story: "ita-d6",
      is: (p, from, to, role) => role === "pawn" && from === "h2" && to === "h3" && at(p, "f3", "white", "knight") },
    { id: "ita-exd5", name: "Taking on d5", hint: "Black struck in the middle. What does taking open?", story: "ita-oo",
      is: (p, from, to, role) => role === "pawn" && from === "e4" && to === "d5" && at(p, "d5", "black", "pawn") },
    { id: "ita-re1", name: "Rook to e1", hint: "Is there an open road to e5 for a rook?", story: "ita-oo", is: goes("rook", "e1", "f1") },
    { id: "ita-bb3", name: "Bishop to b3", hint: "Your bishop on c4 could be hit. Where is it safe, on the same line?", story: "ita-d6", is: goes("bishop", "b3", "c4") },
    { id: "ita-tour", name: "The knight's long trip", hint: "One knight hasn't found its best square. Which way round can it go?", story: "ita-tour",
      is: (p, from, to, role) => role === "knight" && ((from === "d2" && to === "f1") || (from === "f1" && to === "g3")) && at(p, "d3", "white", "pawn") },
    { id: "ita-b4", name: "Chasing the bishop", hint: "Can a pawn gain room and hit a bishop?", story: "ita-room",
      is: (p, _from, to, role) => role === "pawn" && ((to === "b4" && at(p, "c5", "black", "bishop")) || (to === "a4" && at(p, "b6", "black", "bishop"))) },
    { id: "ita-ng5", name: "Knight to g5", hint: "Count the hits on f7. Can you add one?", story: "ita-2n-d6",
      is: (p, from, to, role) => role === "knight" && from === "f3" && to === "g5" && at(p, "c4", "white", "bishop") && at(p, "f7", "black", "pawn") },
    { id: "ita-qb3", name: "Queen to b3", hint: "Is there one square that hits f7 and something else?", story: "ita-3d6", is: goes("queen", "b3") },
    { id: "ita-qh5", name: "Queen to h5", hint: "Look at e5 and f7. Can your queen hit both?", story: "ita-3be7", is: goes("queen", "h5") },
    { id: "ita-f7", name: "Taking on f7", hint: "Look at f7. How many of your pieces hit it?", story: "ita-ng5-nxd5",
      is: (p, _from, to, role) => (role === "bishop" || role === "knight") && to === "f7" && at(p, "f7", "black", "pawn") },
    { id: "ita-nxe5", name: "Winning the pawn on e5", hint: "Count who hits e5 and who guards it.", story: "ita-2n-be7",
      is: (p, _from, to, role) => role === "knight" && to === "e5" && at(p, "e5", "black", "pawn") },
  ],
  london: [
    { id: "lon-bf4", name: "Bishop to f4", hint: "Which piece should come out before your pawns lock it in?", story: "lon-idea", is: goes("bishop", "f4", "c1") },
    { id: "lon-c3", name: "The triangle", hint: "Black hits d4. Which pawn can back it up?", story: "lon-idea",
      is: (p, from, to, role) => role === "pawn" && from === "c2" && to === "c3" && at(p, "d4", "white", "pawn") },
    { id: "lon-bg3", name: "Bishop to g3", hint: "Black offers to swap bishops. Who should do the swapping?", story: "lon-bd6", is: goes("bishop", "g3", "f4") },
    { id: "lon-hxg3", name: "Taking back with the h-pawn", hint: "Which pawn is standing in front of a rook?", story: "lon-bd6",
      is: (p, from, to, role) => role === "pawn" && from === "h2" && to === "g3" && at(p, "h1", "white", "rook") },
    { id: "lon-qb3", name: "Queen to b3", hint: "Who's looking after b7, or b2? Your queen can do something about it.", story: "lon-qb6", is: goes("queen", "b3") },
    { id: "lon-nc3", name: "Knight to c3 against the queen", hint: "She's on b6. Is the c3 square still free?", story: "lon-c5qb6",
      is: (p, _from, to, role) => role === "knight" && to === "c3" && at(p, "b6", "black", "queen") },
    { id: "lon-nb5", name: "Knight to b5", hint: "Look at c7. Two of your pieces could hit it.", story: "lon-b2",
      is: (_p, from, to, role) => role === "knight" && from === "c3" && to === "b5" },
    { id: "lon-c4", name: "Pawn to c4", hint: "No black pawn is hitting d4. Can you take more room?", story: "lon-bf5",
      is: (p, from, to, role) => role === "pawn" && from === "c2" && to === "c4" && at(p, "d5", "black", "pawn") },
    { id: "lon-h3", name: "A hiding place on h2", hint: "Could a knight hunt your bishop on f4? Make it a place to hide.", story: "lon-be7",
      is: (p, from, to, role) => role === "pawn" && from === "h2" && to === "h3" && at(p, "f4", "white", "bishop") },
    { id: "lon-ne5", name: "Knight to e5", hint: "Your knight has a favourite square. Can it get there?", story: "lon-e5plan", is: goes("knight", "e5", "f3") },
    { id: "lon-dxe5", name: "Taking back with the d-pawn", hint: "Look at e5. What would a pawn there hit?", story: "lon-piece",
      is: (p, from, to, role) => role === "pawn" && from === "d4" && to === "e5" && p.board.occupied.has(sq("e5")) },
    { id: "lon-e4", name: "The push to e4", hint: "Is the middle ready to open?", story: "lon-e4plan", is: goes("pawn", "e4", "e3") },
    { id: "lon-h7", name: "The bishop sacrifice on h7", hint: "Look at h7. Who's guarding it?", story: "lon-gift",
      is: (p, _from, to, role) => role === "bishop" && to === "h7" && at(p, "h7", "black", "pawn") },
    { id: "lon-h5", name: "The free knight on h5", hint: "Look at the knight on h5. Is anything guarding it?", story: "lon-loose",
      is: (p, _from, to, role) => role === "queen" && to === "h5" && at(p, "h5", "black", "knight") },
  ],
  sicilian: [
    { id: "si-c5", name: "Pawn to c5", hint: "Which pawn can hit d4 from the side?", story: "si-idea", is: goes("pawn", "c5", "c7") },
    { id: "si-cxd4", name: "Taking on d4", hint: "Look at d4. A side pawn for a middle pawn is a good swap.", story: "si-idea", is: takesOn("pawn", "d4", "white") },
    { id: "si-bg7", name: "Bishop to g7", hint: "Where does your bishop get its long line?", story: "si-idea", is: goes("bishop", "g7", "f8") },
    { id: "si-bxc6", name: "Taking back towards the middle", hint: "Two pawns can take on c6. Which one goes towards the middle?", story: "si-6nxc6",
      is: (p, from, to, role) => role === "pawn" && from === "b7" && to === "c6" && p.board.occupied.has(sq("c6")) },
    { id: "si-d5", name: "The jump to d5", hint: "Can your d-pawn go all the way in one move?", story: "si-d5plan", is: goes("pawn", "d5", "d7") },
    { id: "si-ng4", name: "Knight to g4", hint: "Look at White's bishop on e3. Who could chase it?", story: "si-qd2",
      is: (p, _from, to, role) => role === "knight" && to === "g4" && at(p, "e3", "white", "bishop") },
    { id: "si-fork", name: "The fork trick", hint: "Count who guards e4.", story: "si-fork",
      is: (p, _from, to, role) => role === "knight" && to === "e4" && at(p, "e4", "white", "pawn") && at(p, "c4", "white", "bishop") },
    { id: "si-qb6", name: "Queen to b6", hint: "Which piece could look at b2 and d4?", story: "si-qb6", is: goes("queen", "b6") },
    { id: "si-nd4", name: "Knight to d4", hint: "A bishop on b5 wants your knight. Where could it jump?", story: "si-gpbb5",
      is: (p, from, to, role) => role === "knight" && from === "c6" && to === "d4" && at(p, "b5", "white", "bishop") },
    { id: "si-e6", name: "Shutting out the bishop", hint: "White's bishop on c4 looks at f7. Which pawn can shut that door?", story: "si-2bc4",
      is: (p, from, to, role) => role === "pawn" && from === "e7" && to === "e6" && at(p, "c4", "white", "bishop") },
    { id: "si-rc8", name: "A rook on the c-file", hint: "Your c-pawn is gone. Which piece likes that road?", story: "si-cfile", is: goes("rook", "c8") },
    { id: "si-nc4", name: "A knight on c4", hint: "There's a square deep in White's camp for your knight.", story: "si-cfile", is: goes("knight", "c4") },
    { id: "si-nc5", name: "A knight on c5", hint: "Which square can no white pawn chase your knight from?", story: "si-swap", is: goes("knight", "c5") },
  ],
  kan: [
    { id: "kn-c5", name: "Pawn to c5", hint: "Which pawn can hit d4 from the side?", story: "kn-idea", is: goes("pawn", "c5", "c7") },
    { id: "kn-e6", name: "Pawn to e6", hint: "Which small pawn move lets your bishop out and covers d5?", story: "kn-idea", is: goes("pawn", "e6", "e7") },
    { id: "kn-cxd4", name: "Taking on d4", hint: "Look at d4. A side pawn for a middle pawn is a good swap.", story: "kn-idea", is: takesOn("pawn", "d4", "white") },
    { id: "kn-a6", name: "Pawn to a6", hint: "White's pieces like b5. Which pawn keeps them out?", story: "kn-idea", is: goes("pawn", "a6", "a7") },
    { id: "kn-qc7", name: "Queen to c7", hint: "Where can your queen look down the c-file and watch e5?", story: "kn-idea", is: goes("queen", "c7", "d8") },
    { id: "kn-nf6", name: "Hitting e4", hint: "Which piece can hit the pawn on e4?", story: "kn-be3", is: goes("knight", "f6", "g8") },
    { id: "kn-b5", name: "Pawn to b5", hint: "Which pawn makes room for the bishop on c8?", story: "kn-be3", is: goes("pawn", "b5") },
    { id: "kn-bb7", name: "Bishop to b7", hint: "The long line is open. Which piece likes it?", story: "kn-be3", is: goes("bishop", "b7", "c8") },
    { id: "kn-bb4", name: "Going for the guard", hint: "The knight on c3 guards e4. Which piece can go for it?", story: "kn-be2",
      is: (p, _from, to, role) => role === "bishop" && to === "b4" && at(p, "c3", "white", "knight") },
    { id: "kn-bc5", name: "Bishop to c5", hint: "Who guards White's knight on d4? Which piece can hit it?", story: "kn-5bd3",
      is: (p, _from, to, role) => role === "bishop" && to === "c5" && at(p, "d4", "white", "knight") },
    { id: "kn-nc6", name: "Asking the knight on d4", hint: "White's best piece stands on d4. Which knight can ask it a question?", story: "kn-swap",
      is: (p, _from, to, role) => role === "knight" && to === "c6" && at(p, "d4", "white", "knight") },
    { id: "kn-d5", name: "The jump to d5", hint: "Is White's middle ready for your d-pawn?", story: "kn-d5plan", is: goes("pawn", "d5") },
    { id: "kn-c4", name: "Shutting the door", hint: "Look at White's bishop on b3. Where can it go?", story: "kn-door",
      is: (p, from, to, role) => role === "pawn" && from === "c5" && to === "c4" && at(p, "b3", "white", "bishop") },
  ],
  french: [
    { id: "fr-d5", name: "Pawn to d5", hint: "Which pawn can hit e4, now that e6 is in?", story: "fr-idea",
      is: (p, _from, to, role) => role === "pawn" && to === "d5" && at(p, "e6", "black", "pawn") && at(p, "e4", "white", "pawn") },
    { id: "fr-c5", name: "The push to c5", hint: "Which pawn attacks the base of White's chain?", story: "fr-idea",
      is: (p, _from, to, role) => role === "pawn" && to === "c5" && at(p, "d4", "white", "pawn") },
    { id: "fr-qb6", name: "Queen to b6", hint: "Which piece could look at b2 and d4?", story: "fr-advbd3", is: goes("queen", "b6") },
    { id: "fr-nf5", name: "A knight on f5", hint: "There's a square next to White's pawn on e5. Who belongs there?", story: "fr-advbe2", is: goes("knight", "f5") },
    { id: "fr-d4", name: "Winning d4", hint: "Count who hits d4 and who guards it.", story: "fr-advbe2", is: takesOn("knight", "d4", "white") },
    { id: "fr-f6", name: "The push to f6", hint: "The chain has a head too. Which pawn can hit it?", story: "fr-f6plan",
      is: (p, _from, to, role) => role === "pawn" && to === "f6" && at(p, "e5", "white", "pawn") },
    { id: "fr-bd7", name: "Bishop to d7", hint: "One of your pieces is still at home, and b5 needs a guard.", story: "fr-advbb5", is: goes("bishop", "d7", "c8") },
    { id: "fr-b6", name: "A long line for the bishop", hint: "How can your bishop on c8 get out?", story: "fr-badbishop",
      is: (p, _from, to, role) => role === "pawn" && to === "b6" && at(p, "c8", "black", "bishop") && at(p, "e6", "black", "pawn") },
    { id: "fr-b5", name: "The storm on the queen's side", hint: "Where do your pawns point? Go there.", story: "fr-storm",
      is: (p, _from, to, role) => role === "pawn" && to === "b5" && at(p, "e5", "white", "pawn") },
    { id: "fr-bb4", name: "Bishop to b4", hint: "Your bishop can pin a knight.", story: "fr-exnc3",
      is: (p, _from, to, role) => role === "bishop" && to === "b4" && at(p, "c3", "white", "knight") },
  ],
  slav: [
    { id: "sl-c6", name: "Backing up d5", hint: "Which pawn can back up d5 without shutting in a bishop?", story: "sl-idea",
      is: (p, _from, to, role) => role === "pawn" && to === "c6" && at(p, "d5", "black", "pawn") },
    { id: "sl-bf5", name: "Bishop to f5", hint: "Which piece should go out before your e-pawn moves?", story: "sl-idea", is: goes("bishop", "f5", "c8") },
    { id: "sl-bg4", name: "Bishop to g4", hint: "Which piece should go out before your e-pawn moves?", story: "sl-2e3", is: goes("bishop", "g4", "c8") },
    { id: "sl-dxc4", name: "Taking on c4", hint: "Is anybody guarding the pawn on c4?", story: "sl-a4", is: takesOn("pawn", "c4", "white") },
    { id: "sl-b5", name: "Holding on with pawn to b5", hint: "Can you back up your pawn on c4?", story: "sl-e4",
      is: (p, _from, to, role) => role === "pawn" && to === "b5" && (at(p, "c4", "black", "pawn") || at(p, "c4", "white", "bishop")) },
    { id: "sl-b4", name: "On to b4", hint: "Your chain is hit. Can a pawn go forward and hit something?", story: "sl-e3b5",
      is: (p, _from, to, role) => role === "pawn" && to === "b4" && at(p, "c3", "white", "knight") },
    { id: "sl-nd5", name: "A knight on d5", hint: "Your knight is hit. What's its best square?", story: "sl-e4",
      is: (p, _from, to, role) => role === "knight" && to === "d5" && at(p, "e5", "white", "pawn") },
    { id: "sl-qb6", name: "Queen to b6", hint: "Which piece could look at b2, or guard b7?", story: "sl-qb3", is: goes("queen", "b6") },
    { id: "sl-e5", name: "Taking the middle", hint: "White ran past. Who gets the middle?", story: "sl-c5",
      is: (p, _from, to, role) => role === "pawn" && to === "e5" && at(p, "c5", "white", "pawn") },
    { id: "sl-bb4", name: "Bishop to b4", hint: "Which square did White's a-pawn leave behind?", story: "sl-a4", is: goes("bishop", "b4", "f8") },
    { id: "sl-c5", name: "The push to c5", hint: "Which pawn attacks d4?", story: "sl-main", is: goes("pawn", "c5") },
  ],
  qgd: [
    { id: "qd-e6", name: "Backing up d5", hint: "Which pawn can back up your pawn on d5?", story: "qd-idea",
      is: (p, _from, to, role) => role === "pawn" && to === "e6" && at(p, "c4", "white", "pawn") && at(p, "d5", "black", "pawn") },
    { id: "qd-c5", name: "The push to c5", hint: "Which pawn attacks d4?", story: "qd-london", is: goes("pawn", "c5") },
    { id: "qd-be7", name: "Bishop to e7", hint: "Can a quiet move end the pin and get you closer to castling?", story: "qd-bg5", is: goes("bishop", "e7", "f8") },
    { id: "qd-h6", name: "Asking the bishop", hint: "Can a pawn ask that bishop what it wants?", story: "qd-bg5",
      is: (p, _from, to, role) => role === "pawn" && to === "h6" && at(p, "g5", "white", "bishop") },
    { id: "qd-b6", name: "A road for the bishop on c8", hint: "One of your pieces is shut in. Find it a road.", story: "qd-bg5", is: goes("pawn", "b6") },
    { id: "qd-dxc4", name: "Taking on c4", hint: "Is the pawn on c4 still guarded well?", story: "qd-e3", is: takesOn("pawn", "c4", "white") },
    { id: "qd-bg4", name: "Bishop to g4", hint: "Can your bishop come out before the e-pawn moves?", story: "qd-colle", is: goes("bishop", "g4", "c8") },
    { id: "qd-bd6", name: "Swapping the London bishop", hint: "Which of White's pieces would you like to swap off?", story: "qd-3bf4",
      is: (p, _from, to, role) => role === "bishop" && to === "d6" && at(p, "f4", "white", "bishop") },
    { id: "qd-a6", name: "Stopping the jump to b5", hint: "Where would White's knight like to jump?", story: "qd-2nc3",
      is: (p, _from, to, role) => role === "pawn" && to === "a6" && at(p, "c3", "white", "knight") },
    { id: "qd-ne4", name: "A knight on e4", hint: "Which square in the middle could your knight use?", story: "qd-exchplan", is: goes("knight", "e4") },
  ],
  scandinavian: [
    { id: "sc-c6", name: "The queen's road home", hint: "If your queen is attacked, where can she go? Make a road.", story: "sc-bd2", is: goes("pawn", "c6") },
    { id: "sc-bf5", name: "Bishop to f5", hint: "One of your pieces wants to get out before the e-pawn moves.", story: "sc-nf3", is: goes("bishop", "f5", "c8") },
    { id: "sc-bg4", name: "Bishop to g4", hint: "Can you pin the knight that guards d4?", story: "sc-bd3", is: goes("bishop", "g4", "c8") },
    { id: "sc-bb4", name: "Pressing the knight on c3", hint: "Your queen looks at a knight. Can another piece help her?", story: "sc-wall",
      is: (p, _from, to, role) => role === "bishop" && to === "b4" && at(p, "c3", "white", "knight") },
    { id: "sc-nd5", name: "A knight on d5", hint: "Which square can no white pawn easily guard?", story: "sc-wall", is: goes("knight", "d5") },
    { id: "sc-d4", name: "Taking the pawn on d4", hint: "Count who guards d4.", story: "sc-3d4", is: takesOn("queen", "d4", "white") },
    { id: "sc-e4check", name: "Queen to e4, with check", hint: "Your queen is hit. Could she move with check?", story: "sc-c4",
      is: (p, _from, to, role) => role === "queen" && to === "e4" && at(p, "e1", "white", "king") && at(p, "c4", "white", "pawn") && !at(p, "e2", "white", "pawn") },
    { id: "sc-e5", name: "The push to e5", hint: "Is there a white pawn stopping you in the middle?", story: "sc-4nf3", is: goes("pawn", "e5") },
    { id: "sc-c5", name: "The push to c5", hint: "Can you hit the bottom of White's chain?", story: "sc-e5", is: goes("pawn", "c5") },
    { id: "sc-long", name: "Castling long", hint: "Which rook would like to be on the d-file?", story: "sc-3nf3", is: goes("king", "c8", "e8") },
  ],
};

export const positionKey = (position: Chess) => makeFen(position.toSetup()).split(" ").slice(0, 4).join(" ");

/** The course idea a move carries out, if it does. */
export function ideaOf(course: Course, position: Chess, move: NormalMove): Idea | undefined {
  const uci = makeUci(move);
  const role = position.board.get(move.from)?.role;
  return role && position.turn === course.user ? IDEAS[course.id].find((i) => i.is(position, uci.slice(0, 2), uci.slice(2, 4), role)) : undefined;
}

interface Known {
  replies: Record<string, Record<string, number>>; // position -> the other side's moves in the lessons (SAN)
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
        const idea = ideaOf(course, position, best) ?? { id: beat.ask.id, name: words[0].toUpperCase() + words.slice(1), hint: beat.ask.hint, story: story.id };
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
export function ideaHere(course: Course, before: Chess, look: Evaluation): { idea: Idea; move: NormalMove } | undefined {
  const white = before.turn === "white";
  const top = cp(look.score, white);
  if (Math.abs(top) >= DECIDED && Math.abs(top) < 10000) return undefined;
  if (look.best) {
    const idea = ideaOf(course, before, look.best);
    if (idea) return { idea, move: look.best };
  }
  if (look.second && look.secondScore && top - cp(look.secondScore, white) <= CLOSE) {
    const idea = ideaOf(course, before, look.second);
    if (idea) return { idea, move: look.second };
  }
  return undefined;
}

/** Your move against the idea that was there. `after`: Stockfish's score once you'd played it. */
export function judgeMove(course: Course, before: Chess, played: NormalMove, look: Evaluation, after: Score | undefined): Judged | null {
  const here = ideaHere(course, before, look);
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
