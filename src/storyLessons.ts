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
const quick = (moves: string): Beat[] => moves.split(" ").map((move) => ({ move, quick: true }));

export const STORIES: Story[] = [
  {
    id: "jobava-idea",
    opening: "Jobava",
    title: "The idea",
    about: "Two pieces, one target",
    user: "white",
    line: "",
    beats: [
      { id: "idea-intro", say: "This is the Jobava London: two quick pieces, and one target. Let's build it." },
      { move: "d2d4" }, { move: "d7d5" }, { move: "b1c3" },
      { id: "idea-nc3", say: "Knight to c3 first, before the c-pawn moves. From here it can jump to **b5**.", arrows: ["c3b5"] },
      { move: "g8f6" },
      { id: "idea-target", say: "The target is the pawn on **c7**. At the start of a game, only Black's queen guards it.", look: ["c7"] },
      { ask: {
        id: "jobava-idea-bf4", say: "Your move. Which piece can look at **c7** from far away?", best: "bishop to f4", look: ["c7"],
        hint: "Your bishop on c1 has an open road. Find the square that lines it up with c7.",
        wrong: {
          c1g5: { why: "An active square, but from g5 the bishop doesn't look at c7." },
          e2e3: { why: "Solid, but it shuts your bishop in. Bring the bishop out first, then play e3." },
        },
      } },
      { move: "c1f4" },
      { id: "idea-bf4", say: "Bishop to f4, out before pawn to e3 can shut it in. Now both pieces are ready.", arrows: ["f4c7", "c3b5"], look: ["c7"] },
      { keep: true },
      { move: "b8d7" },
      { id: "idea-nd7", say: "Say Black plays knight to d7. It looks sensible, but it does nothing for c7.", look: ["c7"] },
      { ask: {
        id: "jobava-idea-b5", say: "Your move. Hit **c7** a second time.", best: "knight to b5", look: ["c7"],
        hint: "The knight on c3 can jump to a square that hits c7.",
        wrong: { e2e3: { why: "A useful move, but it can wait. Right now c7 has only the queen to guard it." } },
      } },
      { move: "c3b5" }, { move: "a7a6" },
      { id: "idea-a6", say: "Black pushes a pawn to chase your knight away. Too late!", look: ["b5"] },
      { ask: {
        id: "jobava-idea-c7", say: "Your knight is attacked. What does it do?", best: "knight takes c7", look: ["b5", "c7"],
        hint: "Two of your pieces hit c7. Go in with check.",
        wrong: { f4c7: { why: "This wins the queen too, but Black gets two pieces for it. The knight gets it for just one." } },
      } },
      { move: "b5c7" },
      { id: "idea-check", say: "Check! The king has no square to go to, so the queen has to take.", arrows: ["f4c7"] },
      { move: "d8c7" }, { move: "f4c7" },
      { id: "idea-queen", say: "And your bishop takes the queen. That's the Jobava dream: a queen for a knight." },
      { back: true },
      { id: "idea-covered", say: "But what if Black covers b5 in time?", arrows: ["f4c7", "c3b5"] },
      { move: "c7c6" },
      { id: "idea-c6", say: "Pawn to c6 guards b5, so the jump is off. Don't force it. Build instead.", look: ["b5"] },
      { move: "e2e3" }, { move: "c8f5" }, { move: "f1d3" }, { move: "e7e6" }, { move: "g1f3" }, { move: "b8d7" },
      { id: "idea-build", say: "Pawn to e3, bishop to d3, knight to f3, and now you castle. Every piece has a good square.", plan: ["e1g1"] },
      { id: "idea-rule", say: "The rule: look at c7 first. If Black can't cover it, jump to b5. If b5 is guarded, build.", plan: ["e1g1"] },
    ],
  },
  {
    id: "jobava-nf6",
    opening: "Jobava",
    title: "When Black plays 2…Nf6",
    about: "You play the key moves",
    user: "white",
    line: "d4 d5 Nc3 Nf6",
    beats: [
      { id: "nf6-intro", say: "Knight to f6 is the reply you'll meet most. Let's learn the normal plan." },
      { move: "d2d4" }, { move: "d7d5" }, { move: "b1c3" }, { move: "g8f6" }, { move: "c1f4" },
      { id: "nf6-bf4", say: "Bishop to f4, looking at c7. You know this part.", arrows: ["f4c7"], look: ["c7"] },
      { move: "e7e6" },
      { id: "nf6-e6", say: "Pawn to e6. It opens the way for one bishop, but shuts in the one on c8.", look: ["e6", "c8"] },
      { ask: {
        id: "jobava-nf6-b5", say: "Your move. Does Black have **c7** covered?", best: "knight to b5", look: ["c7"],
        hint: "Only the queen guards c7. Hit it a second time.",
        wrong: { e2e3: { why: "Playable, but it gives Black time to pin your knight with bishop to b4. Jumping to b5 sets a problem at once." } },
      } },
      { move: "c3b5" },
      { id: "nf6-nb5", say: "Knight to b5. Black has to do something about c7 right now.", arrows: ["b5c7", "f4c7"], look: ["c7"] },
      { keep: true },
      { move: "b8a6" },
      { id: "nf6-na6", say: "Knight to a6 is a good answer: it guards c7. So you carry on with your setup.", arrows: ["f4c7"] },
      { move: "e2e3" }, { move: "c7c6" },
      { id: "nf6-c6", say: "Pawn to e3 for you, and Black's pawn hits your knight.", look: ["b5"] },
      { ask: {
        id: "jobava-nf6-back", say: "Your knight has to move. Where to?", best: "knight to c3", look: ["b5"],
        hint: "Back towards the middle, the way it came.",
        wrong: { b5a3: { why: "The queen checks from a5, and your king ends up stuck in the middle." } },
      } },
      { move: "b5c3" },
      { id: "nf6-home", say: "Home again, and Black's knight is out on the edge. Next: knight to f3, then e5.", plan: ["g1f3", "f3e5"], look: ["a6"] },
      { back: true },
      { move: "f8b4" }, { move: "c2c3" },
      { id: "nf6-check", say: "If the bishop checks on b4, pawn to c3 blocks it and hits the bishop. Your threat on c7 is still there.", arrows: ["b5c7", "f4c7"], look: ["b4"] },
      { back: true },
      { move: "f8d6" },
      { id: "nf6-bd6", say: "Many players cover c7 with the bishop instead, on d6.", look: ["d6"] },
      { ask: {
        id: "jobava-nf6-take", say: "Your move. Which piece takes on **d6**?", best: "taking with the knight", look: ["d6"],
        hint: "You want to keep your bishop. Take with the other piece.",
        wrong: {
          f4d6: { why: "This gives up your best bishop, and your knight on b5 is left without a target: the queen guards d6.", see: [
            { move: "c7d6" }, { id: "nf6-bxd6", say: "The bishop is gone, and Black will soon chase the knight with pawn to a6.", bad: ["b5"] },
          ] },
        },
      } },
      { move: "b5d6" }, { move: "c7d6" },
      { id: "nf6-pair", say: "Now you have **both bishops** and Black has only one. In open positions that's a real plus.", look: ["f4", "f1"] },
      { id: "nf6-d6", say: "Leave the pawn on d6 alone: the queen guards it. Pawn to e3 instead.", look: ["d6"] },
      { move: "e2e3" }, { move: "e6e5" },
      { id: "nf6-e5", say: "Black pushes to e5 and hits your bishop. It feels strong, but look closely.", look: ["e5", "f4"] },
      { ask: {
        id: "jobava-nf6-e5", say: "Your move. What's best against the pawn on **e5**?", best: "taking with the d-pawn", look: ["e5"],
        hint: "Count who attacks e5. Take with the pawn first.",
        wrong: {
          f4g5: { why: "The bishop is safe, but so is Black's pawn. You could have won it.", see: [
            { move: "e8g8" }, { id: "nf6-bg5", say: "Black castles, and the strong pawns in the middle are still there.", bad: ["e5", "d5"] },
          ] },
          f4g3: { why: "The bishop is safe, but so is Black's pawn. You could have won it." },
          f4e5: { why: "Right pawn, wrong piece. Black takes your bishop, and you only get two pawns for it." },
        },
      } },
      { move: "d4e5" }, { move: "d6e5" }, { move: "f4e5" },
      { id: "nf6-won", say: "Pawn takes, pawn takes, bishop takes. You've won a **clean pawn**.", look: ["e5"] },
      { id: "nf6-qa5", say: "And if the queen checks from a5, pawn to c3 blocks it. Your bishop stays safe.", plan: ["c2c3"] },
      { move: "b8c6" }, { move: "g1f3" }, { move: "e8g8" },
      { id: "nf6-plan", say: "Black will try to get your bishop. Bring yours to e2, castle, and make the extra pawn count.", plan: ["f1e2", "e1g1"] },
      { id: "nf6-rule", say: "The rule: when Black plays pawn to e6, jump to b5. If a bishop comes to d6, take it with the knight.", plan: ["f1e2", "e1g1"] },
    ],
  },
  {
    id: "jobava-nc6",
    opening: "Jobava",
    title: "When Black plays 2…Nc6",
    about: "You play the key moves",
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
  {
    id: "jobava-e6",
    opening: "Jobava",
    title: "When Black plays 2…e6",
    about: "You play the key moves",
    user: "white",
    line: "d4 d5 Nc3 e6",
    beats: [
      { id: "e6-intro", say: "Black plays pawn to e6 at once. Three follow-ups are worth knowing, each with its own answer." },
      { move: "d2d4" }, { move: "d7d5" }, { move: "b1c3" }, { move: "e7e6" }, { move: "c1f4" },
      { id: "e6-bf4", say: "Bishop to f4 as always. If the knight now comes to f6, jump to b5 as you did in the last lesson.", arrows: ["f4c7"] },
      { keep: true },
      { move: "a7a6" },
      { id: "e6-a6", say: "First, pawn to a6. Black stops your knight from jumping to b5.", look: ["b5"] },
      { ask: {
        id: "jobava-e6-e4", say: "Black spent a move at the edge. How do you use yours?", best: "pawn to e4", look: ["e4", "d5"],
        hint: "Take space in the middle. Your knight on c3 is ready to help.",
        wrong: { e2e3: { why: "Solid, but one step is modest. Black has just spent a move at the edge, so go two steps." } },
      } },
      { move: "e2e4" },
      { id: "e6-e4", say: "Pawn to e4! Your knight on c3 backs it up, and you have the bigger centre.", arrows: ["c3e4"], look: ["d4", "e4"] },
      { move: "d5e4" }, { move: "c3e4" },
      { id: "e6-nxe4", say: "If Black takes, your knight takes back and stands proudly in the middle.", look: ["e4"] },
      { back: true },
      { move: "g7g5" },
      { id: "e6-g5", say: "Second, the wild one: pawn to g5, straight at your bishop.", look: ["g5", "f4"] },
      { ask: {
        id: "jobava-e6-g5", say: "Your bishop is attacked. What do you do?", best: "bishop to g3", look: ["f4"],
        hint: "Keep the bishop on the same diagonal, where no pawn can reach it yet.",
        wrong: {
          f4g5: { why: "The queen guards that pawn. You lose a bishop for it.", see: [
            { move: "d8g5" }, { id: "e6-bxg5", say: "The queen takes, and you're a whole piece down.", bad: ["g5"] },
          ] },
          f4e5: { why: "Just as good on e5. Black will hit it with pawn to f6, and then it drops back to g3 anyway." },
        },
      } },
      { move: "f4g3" },
      { id: "e6-bg3", say: "Bishop to g3, still looking at c7. And that g-pawn can never go back to guard its king.", arrows: ["g3c7"] },
      { move: "g8f6" }, { move: "e2e3" },
      { id: "e6-h4", say: "Then push your h-pawn to h4 and hit those loose pawns. Black's kingside is full of holes.", plan: ["h2h4"], look: ["g5"] },
      { back: true },
      { move: "f8d6" },
      { id: "e6-bd6", say: "Third, bishop to d6. Black offers to swap bishops. Careful here.", look: ["d6", "f4"] },
      { ask: {
        id: "jobava-e6-d6", say: "Your move. Is the jump to b5 a good idea this time?", best: "pawn to e3", look: ["f4", "b5"],
        hint: "Your bishop on f4 is attacked, and nothing guards it. A small pawn move fixes that.",
        wrong: {
          c3b5: { why: "Your bishop on f4 has no guard, so Black simply takes it.", see: [
            { move: "d6f4" }, { id: "e6-bxf4", say: "A whole bishop gone. Your knight can wait. The bishop can't.", bad: ["f4"] },
          ] },
          f4d6: { why: "A fair swap, and fine for you. Guarding the bishop keeps a little more." },
        },
      } },
      { move: "e2e3" },
      { id: "e6-e3", say: "Pawn to e3 guards the bishop. If Black takes, you take back with the pawn.", arrows: ["e3f4"], look: ["f4"] },
      { move: "d6f4" }, { move: "e3f4" },
      { id: "e6-f4", say: "That pawn on f4 now holds the e5 square for you.", look: ["e5"], arrows: ["f4e5"] },
      { move: "g8f6" }, { move: "g1f3" }, { move: "e8g8" },
      { id: "e6-ne5", say: "Your knight is heading for e5, right in the middle of Black's camp. The bishop comes to d3.", plan: ["f3e5", "f1d3"] },
      { id: "e6-rule", say: "The rule: before you jump to b5, make sure your bishop on f4 is safe.", plan: ["f3e5", "f1d3"] },
    ],
  },
  {
    id: "jobava-c6",
    opening: "Jobava",
    title: "When Black plays 2…c6",
    about: "You play the key moves",
    user: "white",
    line: "d4 d5 Nc3 c6",
    beats: [
      { id: "c6-intro", say: "Pawn to c6 is Black's most solid reply. It takes away your favourite jump, so you need another plan." },
      { move: "d2d4" }, { move: "d7d5" }, { move: "b1c3" }, { move: "c7c6" },
      { id: "c6-c6", say: "The pawn on c6 guards b5. Bishop to f4 is still a good move.", look: ["b5"] },
      { move: "c1f4" }, { move: "g8f6" },
      { ask: {
        id: "jobava-c6-e3", say: "Your move. The jump to b5 is off. So what do you build?", best: "pawn to e3", look: ["b5"],
        hint: "Open the way for your other bishop, and give d4 some support.",
        wrong: {
          c3b5: { why: "The pawn on c6 simply takes your knight.", see: [
            { move: "c6b5" }, { id: "c6-cxb5", say: "A knight for nothing. Always check whether b5 is guarded.", bad: ["b5"] },
          ] },
        },
      } },
      { move: "e2e3" },
      { id: "c6-build", say: "Pawn to e3: d4 is solid, and your bishop on f1 can come out.", arrows: ["f1d3"] },
      { keep: true },
      { move: "c8g4" },
      { id: "c6-bg4", say: "Sometimes Black's bishop comes to g4 and hits your queen.", look: ["g4"] },
      { ask: {
        id: "jobava-c6-f3", say: "Your move. How do you deal with that bishop?", best: "pawn to f3", look: ["g4"],
        hint: "Chase it. Which pawn can hit g4?",
        wrong: {
          g1f3: { why: "Now the bishop pins your knight to the queen. You can chase it away instead." },
          g1e2: { why: "The knight blocks well there, but chasing the bishop gives you more." },
        },
      } },
      { move: "f2f3" }, { move: "g4h5" }, { move: "g2g4" }, { move: "h5g6" }, { move: "h2h4" },
      { id: "c6-h4", say: "You gain time with every push. Now you want pawn to h5, trapping the bishop.", plan: ["h4h5"], look: ["g6"] },
      { back: true },
      { move: "c8f5" },
      { id: "c6-bf5", say: "Most often the bishop comes to f5, where it's outside Black's pawns.", look: ["f5"] },
      { move: "f1d3" },
      { id: "c6-bd3", say: "Bishop to d3 meets it head on and offers a swap.", arrows: ["d3f5"] },
      { move: "f5d3" },
      { ask: {
        id: "jobava-c6-d3", say: "Black takes on d3. How do you take back?", best: "taking with the c-pawn", look: ["d3"],
        hint: "Two pieces can take back: the queen, or a pawn towards the middle.",
        wrong: { d1d3: { why: "Natural, and fine. Taking with the c-pawn opens a file for your rook and backs up pawn to e4." } },
      } },
      { move: "c2d3" },
      { id: "c6-cxd3", say: "The pawn on d3 supports e4, and the c-file is open for your rook.", arrows: ["d3e4"], look: ["c1"] },
      { move: "e7e6" }, { move: "g1f3" }, { move: "f8d6" }, { move: "f4d6" }, { move: "d8d6" },
      { id: "c6-swap", say: "Black swaps the other bishops too. Everything is solid, so it's time to open the middle.", look: ["d5"] },
      { move: "e3e4" },
      { id: "c6-e4", say: "Pawn to e4, backed up by the pawn on d3. Look at Black's queen and knight. There's a threat.", look: ["d6", "f6"] },
      { keep: true },
      { move: "e8g8" },
      { ask: {
        id: "jobava-c6-e5", say: "Black castles and misses it. Your move!", best: "pawn to e5", look: ["d6", "f6"],
        hint: "One pawn move can hit two pieces at once.",
        wrong: {},
      } },
      { move: "e4e5" },
      { id: "c6-fork", say: "**A fork!** The pawn hits the queen and the knight, and only one can get away.", arrows: ["e5d6", "e5f6"] },
      { move: "d6b4" }, { move: "e5f6" },
      { id: "c6-won", say: "The queen runs, and you win the knight." },
      { back: true },
      { move: "d6c7" },
      { id: "c6-plan", say: "If Black sees it, the queen steps back. You castle, with more space in the middle.", plan: ["e1g1"], look: ["d4", "e4"] },
      { id: "c6-rule", say: "The rule: when a pawn guards b5, forget the jump. Pawn to e3, then get ready for pawn to e4.", plan: ["e1g1"] },
    ],
  },
  // -- Chapter 3: when they won't let you
  {
    id: "jobava-bf5",
    opening: "Jobava",
    title: "When Black plays 2…Bf5",
    about: "Chase the bishop",
    user: "white",
    line: "d4 d5 Nc3 Bf5",
    beats: [
      { id: "bf5-intro", say: "Sometimes Black's bishop comes out before yours. It looks clever, but it can be chased." },
      { move: "d2d4" }, { move: "d7d5" }, { move: "b1c3" }, { move: "c8f5" },
      { id: "bf5-bf5", say: "Bishop to f5. It watches e4, the square your pawn would love to reach.", arrows: ["f5e4"], look: ["e4"] },
      { ask: {
        id: "jobava-bf5-f3", say: "Your move. How do you get ready to push a pawn to **e4**?", best: "pawn to f3", look: ["e4"],
        hint: "One small pawn move backs up e4, and g4 as well.",
        wrong: {
          c1f4: { why: "Your usual move, and it's fine. But it lets the bishop sit there in peace. Pawn to f3 asks a question." },
          e2e4: { why: "The right idea, one move too soon. Black just takes the pawn. Back it up first." },
        },
      } },
      { move: "f2f3" },
      { id: "bf5-f3", say: "Pawn to f3 backs up **e4**, and it gets g4 ready too.", arrows: ["f3e4", "f3g4"] },
      { keep: true },
      { move: "e7e6" },
      { id: "bf5-e6", say: "Say Black plays pawn to e6. It's natural, but it doesn't stop your push.", look: ["e4"] },
      { ask: {
        id: "jobava-bf5-e4", say: "Your move. Hit the bishop and take the middle.", best: "pawn to e4", look: ["f5", "e4"],
        hint: "This is the push you prepared a move ago.",
        wrong: {},
      } },
      { move: "e2e4" }, { move: "f5g6" },
      { id: "bf5-centre", say: "The bishop has to run, and you have two pawns in the middle. Next, pawn to h4 chases it again.", look: ["d4", "e4"], plan: ["h2h4"] },
      { back: true },
      { move: "g8f6" },
      { id: "bf5-nf6", say: "Knight to f6 is better. Now Black guards e4 again, so go the other way.", arrows: ["f6e4"], look: ["e4"] },
      { ask: {
        id: "jobava-bf5-g4", say: "Your move. Which pawn can hit the bishop now?", best: "pawn to g4", look: ["f5"],
        hint: "Your pawn on f3 guards another square next to the bishop.",
        wrong: { c1f4: { why: "Too calm. Black gets time to settle. Chase the bishop while you can." } },
      } },
      { move: "g2g4" }, { move: "f5g6" }, { move: "h2h4" },
      { id: "bf5-h4", say: "And pawn to h4 straight after. The threat is h5, and the bishop would have nowhere safe to go.", plan: ["h4h5"], look: ["g6"] },
      { keep: true },
      { move: "e7e6" },
      { ask: {
        id: "jobava-bf5-h5", say: "Black plays pawn to e6 and misses it. Your move!", best: "pawn to h5", look: ["g6"],
        hint: "Look at the bishop on g6. Can it get away if you hit it?",
        wrong: {},
      } },
      { move: "h4h5" }, { move: "g6h5" }, { move: "g4h5" },
      { id: "bf5-won", say: "**Trapped!** It takes a pawn on the way out, but you've won a bishop.", look: ["h5"] },
      { back: true },
      { move: "h7h6" },
      { id: "bf5-h6", say: "If Black sees it, pawn to h6 gives the bishop a way out to h7.", look: ["h7"] },
      { ask: {
        id: "jobava-bf5-nh3", say: "Your move. Which piece can go after the bishop next?", best: "knight to h3", look: ["g6"],
        hint: "A knight on f4 would hit the bishop. Which one can get there, and how?",
        wrong: { h4h5: { why: "It pushes the bishop to h7, where it's safe. Bring a new piece instead." } },
      } },
      { move: "g1h3" }, { move: "e7e6" }, { move: "h3f4" },
      { id: "bf5-nf4", say: "Knight to f4 hits the bishop. Now you can take it whenever you like.", arrows: ["f4g6"] },
      { move: "f8e7" }, { move: "f4g6" }, { move: "f7g6" },
      { id: "bf5-g6", say: "Black's pawns by the king are broken. Next, queen to d3 goes after the one on g6.", look: ["g6"], plan: ["d1d3", "d3g6"] },
      { id: "bf5-rule", say: "The rule: when the bishop comes out early, chase it. Pawn to f3 first, then e4 or g4.", plan: ["d1d3", "d3g6"] },
    ],
  },
  {
    id: "jobava-c5",
    opening: "Jobava",
    title: "When Black plays 3…c5",
    about: "Hold the middle, then jump",
    user: "white",
    line: "d4 d5 Nc3 Nf6 Bf4 c5",
    beats: [
      { id: "c5-intro", say: "This is Black's most direct answer: a pawn straight at your centre. Stay calm." },
      { move: "d2d4" }, { move: "d7d5" }, { move: "b1c3" }, { move: "g8f6" }, { move: "c1f4" }, { move: "c7c5" },
      { id: "c5-c5", say: "Pawn to c5 hits d4. Your c-pawn is stuck behind the knight, so it can't help.", arrows: ["c5d4"], look: ["d4"] },
      { ask: {
        id: "jobava-c5-e3", say: "Your move. How do you keep **d4** solid?", best: "pawn to e3", look: ["d4"],
        hint: "Give d4 a helper, so you can take back with a pawn.",
        wrong: {
          d4c5: { why: "You win a pawn for a moment, but now Black's d-pawn charges.", see: [
            { move: "d5d4" }, { id: "c5-d4", say: "Your knight has to move, and pawn to e5 comes next, hitting your bishop. You're being pushed around.", bad: ["c3", "f4"] },
          ] },
          e2e4: { why: "A sharp try, and it holds up. Pawn to e3 is simpler to play." },
        },
      } },
      { move: "e2e3" },
      { id: "c5-e3", say: "Pawn to e3. If Black takes on d4, your e-pawn takes back.", arrows: ["e3d4"] },
      { keep: true },
      { move: "b8c6" },
      { id: "c5-nc6", say: "Knight to c6 looks natural. But the pawn has left **c7**, so look at that square again.", look: ["c7"] },
      { ask: {
        id: "jobava-c5-b5", say: "Your move. You know this jump.", best: "knight to b5", look: ["c7"],
        hint: "A knight on c7 would check the king and hit the rook.",
        wrong: { g1f3: { why: "A good move at another time. Right now, c7 is wide open." } },
      } },
      { move: "c3b5" },
      { id: "c5-threat", say: "The threat is knight to c7: check, and the rook in the corner is hit too.", plan: ["b5c7", "c7a8"], look: ["c7"] },
      { id: "c5-qa5", say: "If the queen checks from a5, pawn to c3 blocks it, and the threat is still there.", plan: ["c2c3"] },
      { move: "e7e5" },
      { id: "c5-e5", say: "The tricky answer is pawn to e5, to block your bishop.", look: ["e5"] },
      { id: "c5-take", say: "Take it. The pawn and the bishop are both good; with the pawn, you hit the knight on f6 too.", arrows: ["d4e5"] },
      { move: "d4e5" }, { move: "f6e4" },
      { ask: {
        id: "jobava-c5-qd5", say: "The knight jumps to e4. Your move. What's really guarding **d5**?", best: "queen takes d5", look: ["d5"],
        hint: "Black's queen guards d5. But what happens on c7 if she takes back?",
        wrong: {},
      } },
      { move: "d1d5" },
      { id: "c5-qxd5", say: "Queen takes d5! It looks like you're giving your queen away. Watch.", look: ["d5"] },
      { move: "d8d5" }, { move: "b5c7" },
      { id: "c5-fork", say: "**A fork!** Check to the king, and the knight hits the queen as well.", arrows: ["c7e8", "c7d5"] },
      { move: "e8d8" }, { move: "c7d5" },
      { id: "c5-up", say: "You have the queen back, and you're two pawns up." },
      { back: true },
      { move: "c5d4" }, { move: "e3d4" }, { move: "a7a6" },
      { id: "c5-a6", say: "A careful player swaps on d4, then plays pawn to a6. No jump to b5 now, so you build.", look: ["b5"] },
      { move: "g1f3" }, { move: "c8g4" }, { move: "f1e2" }, { move: "e7e6" }, { move: "f3e5" },
      { id: "c5-ne5", say: "Bishop to e2 breaks the pin, and the knight lands on e5. The game is level, and you know your plan.", look: ["e5"], plan: ["e1g1"] },
      { id: "c5-rule", say: "The rule: meet pawn to c5 with pawn to e3. Then jump to b5, unless pawn to a6 stops you.", plan: ["e1g1"] },
    ],
  },
  {
    id: "jobava-no-d5",
    opening: "Jobava",
    title: "When Black plays 1…Nf6",
    about: "No pawn on d5: take the middle",
    user: "white",
    line: "d4 Nf6 Nc3",
    reply: "1…Nf6",
    beats: [
      { id: "nod5-intro", say: "Not everyone plays pawn to d5. When Black holds it back, you can have something even better." },
      { move: "d2d4" }, { move: "g8f6" }, { move: "b1c3" },
      { id: "nod5-nc3", say: "Knight to c3 as usual. If pawn to d5 comes now, you're back in the lines you know.", look: ["d5"] },
      { move: "g7g6" },
      { id: "nod5-g6", say: "But Black plays pawn to g6, and leaves the middle to you.", look: ["d5", "e4"] },
      { ask: {
        id: "jobava-nod5-e4", say: "Your move. There's no pawn on d5. What can you take?", best: "pawn to e4", look: ["e4"],
        hint: "Put a second pawn next to the one on d4.",
        wrong: { c1f4: { why: "Your usual move, but it lets Black play pawn to d5 after all. Take the middle while it's free." } },
      } },
      { move: "e2e4" },
      { id: "nod5-e4", say: "Pawn to e4! Two pawns side by side, and your knight already guards e4.", arrows: ["c3e4"], look: ["d4", "e4"] },
      { keep: true },
      { move: "f8g7" },
      { ask: {
        id: "jobava-nod5-e5", say: "Bishop to g7 is a slip. Your move. Look at the knight on **f6**.", best: "pawn to e5", look: ["f6"],
        hint: "A pawn can chase that knight.",
        wrong: {},
      } },
      { move: "e4e5" },
      { id: "nod5-e5", say: "The knight has no good square in the middle. If it goes to d5, you simply take it.", arrows: ["e5f6", "c3d5"] },
      { move: "f6g8" }, { move: "c1f4" },
      { id: "nod5-home", say: "So it goes all the way home, and your bishop comes to f4. You have far more space.", look: ["g8"] },
      { back: true },
      { move: "d7d6" },
      { id: "nod5-d6", say: "Pawn to d6 is better: now your pawn can't come to e5 so easily.", arrows: ["d6e5"] },
      { move: "c1e3" }, { move: "f8g7" }, { move: "d1d2" },
      { id: "nod5-battery", say: "This time the bishop goes to e3, with the queen behind it. Together they point at h6.", arrows: ["d2h6"] },
      { move: "e8g8" }, { move: "g1f3" }, { move: "b8d7" },
      { ask: {
        id: "jobava-nod5-bh6", say: "Black has castled. Your move. What are your queen and bishop lined up for?", best: "bishop to h6", look: ["g7"],
        hint: "The bishop on g7 is the king's best guard. Offer to swap it.",
        wrong: { h2h4: { why: "A good idea too. Swapping the g7 bishop first makes the attack easier." } },
      } },
      { move: "e3h6" },
      { id: "nod5-bh6", say: "Bishop to h6. Once the g7 bishop is gone, the squares around Black's king are weak.", look: ["g7"] },
      { id: "nod5-plan", say: "Then castle on the queenside, and push your h-pawn at the king.", plan: ["e1c1", "h2h4"] },
      { id: "nod5-rule", say: "The rule: no pawn on d5? Play pawn to e4. It's the same if Black starts with d6 or g6.", plan: ["e1c1", "h2h4"] },
    ],
  },
  {
    id: "jobava-f5",
    opening: "Jobava",
    title: "When Black plays 1…f5",
    about: "The Dutch: fight for e4",
    user: "white",
    line: "d4 f5 Nc3",
    reply: "1…f5",
    beats: [
      { id: "f5-intro", say: "Pawn to f5 is the Dutch. Black wants to stop you from ever playing pawn to e4." },
      { move: "d2d4" }, { move: "f7f5" }, { move: "b1c3" },
      { id: "f5-nc3", say: "Knight to c3 as usual. The whole fight is about **e4**.", arrows: ["c3e4", "f5e4"], look: ["e4"] },
      { keep: true },
      { move: "d7d5" }, { move: "c1f4" }, { move: "g8f6" },
      { id: "f5-same", say: "If pawn to d5 comes next, play your Jobava. Bishop to f4, and look at c7.", arrows: ["f4c7"], look: ["c7"] },
      { ask: {
        id: "jobava-f5-b5", say: "Your move. Is **c7** covered?", best: "knight to b5", look: ["c7"],
        hint: "Only the queen guards c7. Hit it a second time.",
        wrong: { e2e3: { why: "Solid, but c7 is only guarded by the queen. Jump while you can." } },
      } },
      { move: "c3b5" }, { move: "b8a6" }, { move: "e2e3" },
      { id: "f5-na6", say: "Black's knight has to guard c7 from the edge. You build with pawn to e3, as always.", look: ["a6"] },
      { back: true },
      { move: "g8f6" },
      { id: "f5-nf6", say: "More often Black plays knight to f6. Now e4 is guarded twice.", arrows: ["f6e4", "f5e4"] },
      { ask: {
        id: "jobava-f5-bg5", say: "Your move. Where can your bishop go after one of the guards of **e4**?", best: "bishop to g5", look: ["f6"],
        hint: "The knight on f6 guards e4. Which square hits that knight?",
        wrong: { c1f4: { why: "Your usual square, but c7 isn't the point today. The knight on f6 is." } },
      } },
      { move: "c1g5" },
      { id: "f5-bg5", say: "Bishop to g5, not f4. The target is the knight on f6, because it guards e4.", arrows: ["g5f6"] },
      { keep: true },
      { move: "e7e6" },
      { id: "f5-e6", say: "Pawn to e6 pins Black's own knight: if it moves, your bishop takes the queen.", arrows: ["g5d8"] },
      { ask: {
        id: "jobava-f5-e4", say: "Your move. Is it time?", best: "pawn to e4", look: ["e4"],
        hint: "The knight on f6 is pinned. This is your chance to open the middle.",
        wrong: {
          e2e3: { why: "Solid, but the knight is pinned right now. Go two steps." },
          g2g4: { why: "Brave, but pawn to e4 opens the middle while the knight is pinned." },
        },
      } },
      { move: "e2e4" }, { move: "f5e4" }, { move: "c3e4" },
      { id: "f5-nxe4", say: "You got it in. The f-pawn is gone, so Black's king has less cover.", look: ["e4", "e8"] },
      { move: "f8e7" }, { move: "g5f6" }, { move: "e7f6" }, { move: "d1h5" },
      { id: "f5-qh5", say: "Queen to h5, **check**, along the line the f-pawn used to cover.", arrows: ["h5e8"] },
      { move: "g7g6" }, { move: "h5h6" },
      { id: "f5-qh6", say: "From h6 your queen stops Black from castling on that side. You castle long and attack.", look: ["f8"], plan: ["e1c1"] },
      { back: true },
      { move: "d7d5" },
      { id: "f5-d5", say: "Pawn to d5 is stronger: two pawns hold e4. So change the plan.", arrows: ["d5e4", "f5e4"] },
      { ask: {
        id: "jobava-f5-take", say: "Your move. What can you do to Black's pawns?", best: "bishop takes f6", look: ["f6"],
        hint: "Take the knight, and see which pawn has to take back.",
        wrong: { g1f3: { why: "A good move too. Taking on f6 spoils Black's pawns for the whole game." } },
      } },
      { move: "g5f6" }, { move: "e7f6" },
      { id: "f5-doubled", say: "Now Black has two pawns on the same file. The front one, on f5, will need looking after.", look: ["f5", "f6"] },
      { move: "e2e3" }, { move: "c8e6" }, { move: "f1d3" },
      { id: "f5-bd3", say: "Pawn to e3, bishop to d3 to look at f5, and your knight goes to f4 by way of e2.", arrows: ["d3f5"], plan: ["g1e2", "e2f4"] },
      { id: "f5-rule", say: "The rule: against the Dutch, fight for e4. The bishop goes to g5 when the knight is on f6.", plan: ["g1e2", "e2f4"] },
    ],
  },
  // -- Chapter 4: the tactics that keep coming up (chosen from the owner's games and Lichess's puzzles) --
  {
    id: "jobava-fork",
    opening: "Jobava",
    title: "The fork on c7",
    about: "One jump, two targets",
    user: "white",
    line: "",
    reply: "Fork on c7",
    beats: [
      { id: "fork-intro", say: "The most common tactic in your opening: one piece lands on c7 and hits two things." },
      ...quick("d2d4 d7d5 b1c3 b8c6 c1f4 g8f6 c3b5"),
      { id: "fork-aim", say: "Bishop and knight both hit c7. Black needs an answer right now.", arrows: ["b5c7", "f4c7"], look: ["c7"] },
      { keep: true },
      { move: "c8f5" },
      { id: "fork-bf5", say: "Say Black just brings the bishop out. A natural move, and a big mistake.", look: ["f5"] },
      { ask: {
        id: "jobava-fork-nc7", say: "Your move. Bishop or knight: which one takes on **c7**?", best: "knight takes c7", look: ["c7"],
        hint: "From c7, which piece hits the king and the rook at the same time?",
        wrong: { f4c7: { why: "This hits the queen, and she steps away. The knight hits the king and the rook at once." } },
      } },
      { move: "b5c7" },
      { id: "fork-check", say: "Check, and the rook on a8 is hit too. The bishop on f4 guards your knight.", arrows: ["c7e8", "c7a8", "f4c7"] },
      { move: "e8d7" },
      { ask: {
        id: "jobava-fork-na8", say: "The king steps up and hits your knight. What now?", best: "knight takes a8", look: ["c7", "a8"],
        hint: "The king had to move. What else was your knight hitting?",
        wrong: {},
      } },
      { move: "c7a8" },
      { id: "fork-rook", say: "A whole rook. And Black's king is stuck in the middle, with no castling left.", look: ["d7"] },
      { back: true },
      { move: "a8b8" },
      { id: "fork-rb8", say: "Now say the rook steps off a8 first. There's nothing for the knight to fork.", look: ["b8"] },
      { ask: {
        id: "jobava-fork-bc7", say: "Your move. Which piece takes on **c7** this time?", best: "bishop takes c7", look: ["c7"],
        hint: "Queen on d8, rook on b8. Which piece on c7 hits both?",
        wrong: { b5c7: { why: "Still good, but the rook has gone from a8. The bishop hits the queen and the rook together." } },
      } },
      { move: "f4c7" },
      { id: "fork-both", say: "The bishop hits queen and rook, both on its diagonals. The queen can't save them both.", arrows: ["c7d8", "c7b8"] },
      { move: "d8d7" }, { move: "c7b8" },
      { id: "fork-rule", say: "The rule: before you take on c7, look at what each piece would hit from there. Then pick." },
    ],
  },
  {
    id: "jobava-h5",
    opening: "Jobava",
    title: "The free knight",
    about: "When a knight chases your bishop to h5",
    user: "white",
    line: "",
    reply: "Free knight",
    beats: [
      { id: "h5-intro", say: "Black's knight often jumps to h5 to chase your bishop. Out there, it has no friends." },
      ...quick("d2d4 d7d5 b1c3 g8f6 c1f4"),
      { move: "f6h5" }, { move: "f4e5" },
      { id: "h5-be5", say: "Slide the bishop to e5. Now look along the line from your queen to **h5**.", look: ["h5"], plan: ["d1h5"] },
      { id: "h5-pawn", say: "Only one thing is in the way: your own pawn on e2.", look: ["e2"], plan: ["d1h5"] },
      { keep: true },
      { move: "b8d7" },
      { id: "h5-nd7", say: "Knight to d7 hits your bishop, and Black thinks all is well.", arrows: ["d7e5"] },
      { ask: {
        id: "jobava-h5-e4", say: "Your move. How do you open the queen's road, and hit the middle too?", best: "pawn to e4", look: ["e2", "h5"],
        hint: "Move the e-pawn. Two steps does more than one.",
        wrong: { e2e3: { why: "This opens the road too, but it's quiet, and the knight goes home. Two steps hits d5 as well." } },
      } },
      { move: "e2e4" },
      { id: "h5-e4", say: "Two threats with one pawn move: the knight on h5, and the pawn on d5.", arrows: ["d1h5", "e4d5"] },
      { move: "d5e4" },
      { ask: {
        id: "jobava-h5-take", say: "Black took your pawn. What did they forget?", best: "queen takes h5", look: ["h5"],
        hint: "Look along the open line from your queen.",
        wrong: { c3e4: { why: "You win the pawn back, but there was a whole knight for free on h5." } },
      } },
      { move: "d1h5" },
      { id: "h5-free", say: "A free knight. Nothing was guarding it.", look: ["h5"] },
      { back: true },
      { move: "f7f6" },
      { id: "h5-f6", say: "The tougher answer: pawn to f6 hits your bishop. But look what else it did.", arrows: ["f6e5"], look: ["e8"] },
      { ask: {
        id: "jobava-h5-leave", say: "Your bishop is attacked. Does it have to move?", best: "pawn to e4", look: ["e5"],
        hint: "The f-pawn has moved. If your queen gets to h5, what does she say to the king?",
        wrong: { e5g3: { why: "Just as safe. But you can also leave the bishop there, and set a trap." } },
      } },
      { move: "e2e4" }, { move: "f6e5" },
      { id: "h5-greedy", say: "Black takes the bishop. Now count what's waiting for you.", look: ["h5", "e5"] },
      { ask: {
        id: "jobava-h5-check", say: "Your move.", best: "queen takes h5", look: ["h5", "e8"],
        hint: "Take the knight, with check.",
        wrong: { d4e5: { why: "That wins a pawn back, but the knight on h5 is free, and it comes with check." } },
      } },
      { move: "d1h5" }, { move: "g7g6" },
      { ask: {
        id: "jobava-h5-e5", say: "The pawn hits your queen. Where can she go and win more?", best: "queen takes e5", look: ["h5"],
        hint: "There's a pawn she can take, and from there she looks all the way to h8.",
        wrong: { f1b5: { why: "A clever check, but the simple move wins more: take on e5 and hit the rook on h8." } },
      } },
      { move: "h5e5" },
      { id: "h5-rook", say: "The piece is back, with a pawn on top, and now the rook on h8 is hit.", arrows: ["e5h8"] },
      { id: "h5-rule", say: "The rule: a knight on h5? Look for the e-pawn move that lets your queen see it." },
    ],
  },
  {
    id: "jobava-mate",
    opening: "Jobava",
    title: "The mate on c7",
    about: "A trap that ends the game early",
    user: "white",
    line: "",
    reply: "Mate on c7",
    beats: [
      { id: "mate-intro", say: "This time c7 isn't about winning a rook. It's checkmate." },
      ...quick("d2d4 d7d5 b1c3 g8f6 c1f4 c7c5"),
      { id: "mate-c5", say: "Against pawn to c5 you know pawn to e3. Here's a sharper try, full of traps.", look: ["c5"] },
      { move: "e2e4" }, { move: "c5d4" }, { move: "d1d4" }, { move: "b8c6" }, { move: "f1b5" },
      { id: "mate-bb5", say: "The bishop pins the knight on c6, so your queen is safe in the middle.", arrows: ["b5e8"], look: ["c6"] },
      { move: "f6e4" },
      { id: "mate-nxe4", say: "Black takes a pawn. It looks free. It isn't.", look: ["e4"] },
      { ask: {
        id: "jobava-mate-d5", say: "Your move. Where does your knight want to be, with **c7** in mind?", best: "knight takes d5", look: ["d5", "c7"],
        hint: "Take the pawn that puts your knight one jump from c7.",
        wrong: { c3e4: { why: "This trades knights and lets Black off. Taking on d5 puts your knight one jump from c7." } },
      } },
      { move: "c3d5" },
      { id: "mate-nd5", say: "Now the knight and the bishop both look at c7, like always.", arrows: ["d5c7", "f4c7"], look: ["c7"] },
      { move: "d8a5" },
      { id: "mate-qa5", say: "Queen to a5, check. She guards c7, and she wants your bishop on b5.", arrows: ["a5e1", "a5b5"] },
      { ask: {
        id: "jobava-mate-b4", say: "You're in check. Can you block it and hit the queen?", best: "pawn to b4", look: ["a5", "b5"],
        hint: "A pawn can stand between the queen and your king.",
        wrong: { c2c3: { why: "This blocks the check, but pawn to b4 blocks it and hits the queen." } },
      } },
      { move: "b2b4" },
      { id: "mate-b4", say: "The queen is attacked. If she takes the bishop on b5, she leaves c7 alone.", arrows: ["b4a5"], look: ["c7"] },
      { move: "a5b5" },
      { ask: {
        id: "jobava-mate-c7", say: "She took it. Finish the game.", best: "knight to c7", look: ["c7", "e8"],
        hint: "The square you always look at.",
        wrong: {},
      } },
      { move: "d5c7" },
      { id: "mate-end", say: "**Checkmate.** Your queen covers the whole d-file, and Black's own pieces do the rest.", arrows: ["d4d8", "c7e8", "f4c7"] },
      { id: "mate-rule", say: "The rule: when the queen stops guarding c7, look for the check there first. It may be mate.", look: ["c7"] },
    ],
  },
  {
    id: "jobava-d4",
    opening: "Jobava",
    title: "The poisoned pawn",
    about: "Let them take on d4",
    user: "white",
    line: "",
    reply: "Poisoned pawn",
    beats: [
      { id: "d4-intro", say: "Sometimes your pawn on d4 looks free. Your bishop on d3 has a surprise ready." },
      ...quick("d2d4 d7d5 b1c3 g8f6 c1f4 e7e6 e2e3 c7c5 g1f3 c5d4 e3d4 b8c6 f1d3 f8e7 e1g1"),
      { id: "d4-setup", say: "Your normal setup. Look at the d-file: queen, then bishop, then the pawn on **d4**.", look: ["d1", "d3", "d4"] },
      { keep: true },
      { move: "e8g8" }, { move: "h2h3" }, { move: "d8b6" }, { move: "a2a3" },
      { id: "d4-count", say: "Two black pieces hit d4: queen and knight. Only your knight guards it.", arrows: ["b6d4", "c6d4", "f3d4"], look: ["d4"] },
      { move: "c6d4" }, { move: "f3d4" }, { move: "b6d4" },
      { id: "d4-took", say: "So Black takes, you take, and the queen takes again. But where is she standing?", look: ["d4"] },
      { ask: {
        id: "jobava-d4-h7", say: "Your move. The bishop is in your queen's way. Move it with **check**.", best: "bishop takes h7", look: ["d1", "d3", "d4"],
        hint: "Which square can the bishop reach that attacks the king on g8?",
        wrong: { d3b5: { why: "The bishop is out of the way, but there's no check, so Black's queen simply takes yours." } },
      } },
      { move: "d3h7" },
      { id: "d4-check", say: "Check! Black has to deal with that first. And your queen can see all the way to d4.", arrows: ["h7g8", "d1d4"] },
      { move: "g8h7" }, { move: "d1d4" },
      { id: "d4-won", say: "You gave a bishop and got the queen. It's called a discovered attack.", look: ["d4"] },
      { back: true },
      { move: "a7a6" }, { move: "f1e1" }, { move: "d8b6" }, { move: "a2a3" }, { move: "c6d4" }, { move: "f3d4" }, { move: "b6d4" },
      { id: "d4-early", say: "The same idea, but this time Black hasn't castled. The king is still on **e8**.", look: ["e8"] },
      { ask: {
        id: "jobava-d4-b5", say: "Your move. Where is the check now?", best: "bishop to b5", look: ["d3", "d4", "e8"],
        hint: "The king is on e8. Which diagonal from there reaches your bishop?",
        wrong: { d3h7: { why: "No check this time: the king is on e8. So Black's queen simply takes yours." } },
      } },
      { move: "d3b5" },
      { id: "d4-b5", say: "Check again. A pawn can take your bishop, but then you take the queen.", arrows: ["b5e8", "d1d4"] },
      { move: "a6b5" }, { move: "d1d4" },
      { id: "d4-rule", say: "The rule: king castled, check on h7. King on e8, check on b5. Either way you win the queen." },
    ],
  },
  {
    id: "jobava-cross",
    opening: "Jobava",
    title: "The crossing bishops",
    about: "Give your queen, get checkmate",
    user: "white",
    line: "",
    reply: "Crossing bishops",
    beats: [
      { id: "cross-intro", say: "A famous mate, and your bishop on f4 is already half of it." },
      ...quick("d2d4 d7d5 b1c3 g8f6 c1f4 c7c6 e2e3 c8g4 g1f3 b8d7 h2h3 g4f3 d1f3 e7e6 e1c1 f8b4"),
      { id: "cross-long", say: "Black gave up a bishop for your knight, so you have both bishops. Remember that.", look: ["f4", "f1"] },
      ...quick("e3e4 d5e4 c3e4 f6e4 f3e4"),
      { id: "cross-open", say: "The middle is open now, and your queen looks at c6.", arrows: ["e4c6"], look: ["c6"] },
      { keep: true },
      { move: "d8e7" }, { move: "f1d3" },
      { id: "cross-ready", say: "Bishop to d3. Your two bishops point at the squares around c8.", arrows: ["f4b8", "d3a6"] },
      { move: "e8c8" },
      { id: "cross-castle", say: "Black castles long. It looks safe. But where could that king run to?", look: ["c8"], arrows: ["f4b8"] },
      { ask: {
        id: "jobava-cross-c6", say: "Your move. It's mate in two. Be brave!", best: "queen takes c6", look: ["c6", "c8"],
        hint: "The pawn on b7 guards a6. Make it move, whatever it costs.",
        wrong: { d3a6: { why: "The right square, but too soon. First the pawn on b7 has to go." } },
      } },
      { move: "e4c6" },
      { id: "cross-qc6", say: "Check! The pawn on b7 has to take your queen. It's Black's only legal move.", arrows: ["c6c8", "b7c6"] },
      { move: "b7c6" },
      { ask: {
        id: "jobava-cross-a6", say: "One move to go.", best: "bishop to a6", look: ["c8"],
        hint: "The pawn has left b7. Which bishop can check from the side?",
        wrong: {},
      } },
      { move: "d3a6" },
      { id: "cross-mate", say: "**Checkmate.** One bishop checks, the other covers b8 and c7. They cross like scissors.", arrows: ["a6c8", "f4b8"] },
      { back: true },
      { move: "d8a5" },
      { id: "cross-qa5", say: "One warning. If Black's queen is on a5, she guards **a6**, and the trick is off.", arrows: ["a5a6"], look: ["a6"] },
      { id: "cross-rule", say: "The rule: when Black castles long, check the two diagonals to b8 and a6. If both are yours, look for it." },
    ],
  },
  {
    id: "jobava-greedy",
    opening: "Jobava",
    title: "Traps to avoid",
    about: "Look before you take",
    user: "white",
    line: "",
    reply: "Traps",
    beats: [
      { id: "greedy-intro", say: "Now the other side: two moments when the natural move costs you." },
      ...quick("d2d4 d7d5 b1c3"),
      { keep: true },
      ...quick("b8c6 c1f4 c8f5 c3b5 a8c8"),
      { id: "greedy-rc8", say: "Rook to c8. Two of your pieces hit c7. Now count Black's guards.", arrows: ["b5c7", "f4c7", "d8c7", "c8c7"], look: ["c7"] },
      { ask: {
        id: "jobava-greedy-wait", say: "Your move. Do you take on **c7**?", best: "pawn to e3", look: ["c7"],
        hint: "Two attackers, two guards: taking doesn't win. Make a building move.",
        wrong: {
          b5c7: { why: "Check, but the rook takes. Two of your pieces go, for a rook and a pawn.", see: [
            { move: "c8c7" }, { move: "f4c7" }, { move: "d8c7" },
            { id: "greedy-count", say: "Knight and bishop gone, for a rook and a pawn. And your attack is over.", look: ["c7"] },
          ] },
          f4c7: { why: "The rook takes back. You end up giving two pieces for a rook and a pawn." },
          b5a7: { why: "It wins a pawn, but the other knight takes yours." },
        },
      } },
      { move: "e2e3" }, { move: "a7a6" },
      { ask: {
        id: "jobava-greedy-home", say: "The pawn hits your knight. Take, or go home?", best: "knight to c3", look: ["b5"],
        hint: "Taking on c7 still doesn't work. Go back to the middle.",
        wrong: {
          b5c7: { why: "Still two guards on c7, so it still loses two pieces for a rook." },
          b5a3: { why: "Safe for a moment, but Black's bishop takes it there and breaks up your pawns." },
        },
      } },
      { move: "b5c3" },
      { id: "greedy-fine", say: "Nothing lost. You made Black put a rook on c8, and you carry on building.", look: ["c3"] },
      { back: true },
      ...quick("g8f6 c1f4 e7e6 e2e3 f8d6 f4d6 d8d6 g1f3 e8g8 f1d3 b8c6 e1g1 e6e5"),
      { id: "greedy-e5", say: "The second one. Black pushes pawn to e5. Always ask: what does it want next?", arrows: ["e5e4"] },
      { ask: {
        id: "jobava-greedy-e5", say: "Your move. Stop the threat.", best: "pawn takes e5", look: ["d3", "f3", "e4"],
        hint: "If that pawn reaches e4, it hits your bishop and your knight at once. Don't let it.",
        wrong: {
          h2h3: { why: "A quiet move, but now the pawn steps to e4.", see: [
            { move: "e5e4" },
            { id: "greedy-fork", say: "One pawn hits your bishop and your knight. That's a fork, and one of them is lost.", arrows: ["e4d3", "e4f3"], bad: ["d3", "f3"] },
          ] },
          f3e5: { why: "Just as good: the pawn is gone, so there's no fork. We'll carry on with the pawn taking." },
        },
      } },
      { move: "d4e5" }, { move: "c6e5" }, { move: "f3e5" }, { move: "d6e5" }, { move: "d1f3" },
      { id: "greedy-safe", say: "The fork is gone, and your queen has a good square. The game is level.", look: ["f3"] },
      { id: "greedy-rule", say: "The rule: count the guards before you take. And with pieces on d3 and f3, watch for a pawn to e4." },
    ],
  },
  // -- Chapter 5: the middlegame (the structures the owner's games reach) --
  {
    id: "jobava-break",
    opening: "Jobava",
    title: "The pawn break",
    about: "Pawn to e4, once your pieces are ready",
    user: "white",
    line: "",
    reply: "Pawn break",
    beats: [
      { id: "break-intro", say: "The opening is over and nothing is hanging. What now? Look at the pawns first." },
      ...quick("d2d4 d7d5 b1c3 g8f6 c1f4 c7c6 e2e3 e7e6 g1f3 b8d7 f1d3 f8e7"),
      { id: "break-shape", say: "Black's pawns on c6, d5 and e6 are solid. But they shut in the bishop on c8.", look: ["c6", "d5", "e6", "c8"] },
      { id: "break-yours", say: "Your bishops are both outside your pawns, looking at Black's king. You want lines to open.", arrows: ["d3h7", "f4b8"] },
      { keep: true },
      { ask: {
        id: "jobava-break-e4", say: "Your move. Which pawn push opens the middle?", best: "pawn to e4", look: ["e4", "d5"],
        hint: "Your knight on c3 and your bishop on d3 both back up the same square.",
        wrong: {
          f3e5: { why: "A fine square, but Black just swaps the knight off. The middle is ready to open now." },
          e1g1: { why: "Safe, and you can push next move. But you're ready now, so push." },
        },
      } },
      { move: "e3e4" },
      { id: "break-e4", say: "Pawn to e4. This is called a pawn break: a push that opens lines for your pieces.", arrows: ["e4d5"], look: ["e4"] },
      { move: "d5e4" }, { move: "c3e4" }, { move: "f6e4" }, { move: "d3e4" },
      { id: "break-open", say: "Black took, and everything came off on e4. Your pieces stand free. The bishop on c8 still can't move.", look: ["c8"], arrows: ["e4h7"] },
      { move: "d7f6" },
      { ask: {
        id: "jobava-break-d3", say: "The knight hits your bishop. What do you do with it?", best: "bishop to d3", look: ["e4"],
        hint: "Keep that bishop. Where can it stay on the line to h7?",
        wrong: {
          d1d3: { why: "This guards the bishop, but Black swaps it off. It's the piece that aims at h7, so keep it." },
          d1e2: { why: "This guards the bishop, but Black swaps it off. It's the piece that aims at h7, so keep it." },
        },
      } },
      { move: "e4d3" },
      { id: "break-bd3", say: "Back to d3, still pointing at h7. Castle next, and you have the easier game.", arrows: ["d3h7"], plan: ["e1g1"] },
      { back: true },
      { move: "e3e4" }, { move: "e8g8" },
      { id: "break-castle", say: "But what if Black leaves your pawn alone, and castles?", look: ["e4", "f6"] },
      { ask: {
        id: "jobava-break-e5", say: "Your move. What can that pawn do now?", best: "pawn to e5", look: ["f6"],
        hint: "It can step forward and hit something.",
        wrong: { e4d5: { why: "This swaps pawns and sets the bishop on c8 free. You can push and hit the knight instead." } },
      } },
      { move: "e4e5" },
      { id: "break-e5", say: "The pawn hits the knight on f6. That's the piece that was guarding h7.", arrows: ["e5f6"], look: ["h7"] },
      { move: "f6e8" },
      { id: "break-rule", say: "The rule: pieces first, then pawn to e4. If they take, lines open. If they don't, push on.", look: ["e5"] },
    ],
  },
  {
    id: "jobava-gift",
    opening: "Jobava",
    title: "The bishop sacrifice",
    about: "When it works, and when it doesn't",
    user: "white",
    line: "",
    reply: "The sacrifice",
    beats: [
      { id: "gift-intro", say: "A famous sacrifice: your bishop takes the pawn on h7. It wins games, and it loses them too." },
      ...quick("d2d4 d7d5 b1c3 g8f6 c1f4 c7c6 e2e3 e7e6 g1f3 b8d7 f1d3 f8e7 e3e4 e8g8 e4e5 f6e8"),
      { id: "gift-aim", say: "You pushed to e5 and the knight went home. Nothing guards h7 now except the king.", arrows: ["d3h7"], look: ["h7"] },
      { id: "gift-g5", say: "The idea: take on h7, then jump to **g5** with check. So who controls g5?", plan: ["f3g5"], look: ["g5"] },
      { keep: true },
      { move: "d3h7" }, { move: "g8h7" }, { move: "f3g5" }, { move: "e7g5" },
      { id: "gift-early", say: "Rush it, and Black's bishop just takes the knight. You get a bishop back, but you're a piece down.", bad: ["g5"] },
      { back: true },
      { id: "gift-ready", say: "So get ready first. Which helper is still missing? Your rook on h1.", look: ["h1", "g5"] },
      { move: "h2h4" },
      { id: "gift-h4", say: "Pawn to h4. If Black ever takes on g5, your pawn takes back and your rook sees all the way to h7.", arrows: ["h4g5", "h1h4"], look: ["g5"] },
      { move: "f7f6" },
      { id: "gift-f6", say: "Black hits your pawn on e5. A natural move, and it's too late.", arrows: ["f6e5"] },
      { ask: {
        id: "jobava-gift-h7", say: "Your move. Is it time?", best: "bishop takes h7", look: ["h7", "g5"],
        hint: "Now g5 has two of your pieces behind it, and your rook is ready.",
        wrong: { e5f6: { why: "A calm swap, and it lets Black breathe. Everything is ready now, so go." } },
      } },
      { move: "d3h7" }, { move: "g8h7" },
      { ask: {
        id: "jobava-gift-g5", say: "The king took. Keep the checks coming.", best: "knight to g5", look: ["g5", "h7"],
        hint: "The jump you got ready for.",
        wrong: { d1d3: { why: "Check, but the king goes home. The knight opens the way for your queen to reach h5." } },
      } },
      { move: "f3g5" }, { move: "f6g5" }, { move: "d1h5" },
      { id: "gift-qh5", say: "Black took the knight, and your queen comes in with check.", arrows: ["h5h7"] },
      { move: "h7g8" },
      { ask: {
        id: "jobava-gift-open", say: "You've given two pieces. How do you open the road to the king?", best: "taking on g5 with the h-pawn", look: ["h1", "g5"],
        hint: "A pawn is standing in front of your rook on h1. It has something to take.",
        wrong: { f4g5: { why: "You win a piece back, but the h-pawn should take. That opens the road for your rook." } },
      } },
      { move: "h4g5" },
      { id: "gift-file", say: "Your rook now backs up the queen. Queen to h7 comes next, and Black must give back a lot to survive.", arrows: ["h1h5"], plan: ["h5h7"] },
      { id: "gift-rule", say: "The rule: before you sacrifice on h7, ask who controls g5. If it's Black, play pawn to h4 first.", look: ["g5"] },
    ],
  },
  {
    id: "jobava-ne5",
    opening: "Jobava",
    title: "The knight on e5",
    about: "Your best square, and the attack behind it",
    user: "white",
    line: "",
    reply: "Knight on e5",
    beats: [
      { id: "ne5-intro", say: "Every setup has one dream square. In yours, it's e5, and a knight loves it there." },
      ...quick("d2d4 d7d5 b1c3 g8f6 c1f4 a7a6 e2e3 e7e6 g1f3 f8e7 f1d3 e8g8"),
      { move: "f3e5" },
      { id: "ne5-why", say: "Your pawn on d4 and your bishop on f4 both hold it there.", arrows: ["d4e5", "f4e5"], look: ["e5"] },
      { move: "b7b6" }, { move: "d1f3" }, { move: "c8b7" },
      { id: "ne5-look", say: "Look who's aiming at Black's king: queen, bishop and knight. Black's pieces are on the other side.", arrows: ["d3h7", "f3f7", "e5f7"] },
      { ask: {
        id: "jobava-ne5-g4", say: "Your move. The knight on **f6** guards the king. How do you chase it?", best: "pawn to g4", look: ["f6"],
        hint: "You haven't castled, so the pawns on that side are free to run.",
        wrong: {
          e1g1: { why: "Too slow. The pawns in front of your king then have to stay home, and you need them to attack." },
          e1c1: { why: "A good move too. But the pawn can go at once, and Black isn't ready for it." },
        },
      } },
      { move: "g2g4" },
      { id: "ne5-g4", say: "Pawn to g4. Next it goes to g5 and the knight has to leave.", plan: ["g4g5"], look: ["f6"] },
      { move: "c7c5" },
      { ask: {
        id: "jobava-ne5-g5", say: "Black plays in the middle. Your move.", best: "pawn to g5", look: ["f6"],
        hint: "Carry on with your plan.",
        wrong: { d4c5: { why: "That pulls away the pawn that holds your knight on e5. You have something much better." } },
      } },
      { move: "g4g5" }, { move: "f6d7" },
      { id: "ne5-gone", say: "The guard is gone. Count who hits h7 now, and who still guards it.", arrows: ["d3h7"], look: ["h7"] },
      { ask: {
        id: "jobava-ne5-h7", say: "Your move. Only the king guards **h7** now. So?", best: "bishop takes h7", look: ["h7"],
        hint: "You know this sacrifice from the last lesson.",
        wrong: { e5d7: { why: "You swap off your best piece, right when it's needed. The king is wide open." } },
      } },
      { move: "d3h7" }, { move: "g8h7" }, { move: "f3h5" }, { move: "h7g8" },
      { ask: {
        id: "jobava-ne5-f7", say: "The king steps back. Where does your star knight go?", best: "knight takes f7", look: ["f7"],
        hint: "It can take a pawn right next to the king, and hit the queen too.",
        wrong: { g5g6: { why: "The right idea, but the f-pawn takes it. First let the knight take that pawn." } },
      } },
      { move: "e5f7" },
      { id: "ne5-f7", say: "It hits the queen on d8. If the rook takes it, pawn to g6 comes next.", arrows: ["f7d8"], plan: ["g5g6"] },
      { move: "f8f7" }, { move: "g5g6" },
      { id: "ne5-g6", say: "The pawn hits the rook and covers the king's way out. Your queen is coming to h7.", arrows: ["g6f7"], plan: ["h5h7"] },
      { id: "ne5-rule", say: "The rule: knight to e5, queen to f3, then the g-pawn. Chase the knight on f6 and h7 falls.", look: ["f6", "h7"] },
    ],
  },
  {
    id: "jobava-hfile",
    opening: "Jobava",
    title: "The open h-file",
    about: "When Black takes your bishop on g3",
    user: "white",
    line: "",
    reply: "Open h-file",
    beats: [
      { id: "hfile-intro", say: "Black often swaps your bishop off on g3. Don't be sad about it. It's a present for your rook." },
      ...quick("d2d4 d7d5 b1c3 e7e6 c1f4 f8d6 e2e3 g8f6 f4g3"),
      { id: "hfile-bg3", say: "The bishop steps back to g3 and waits for Black to take it.", arrows: ["g3d6"], look: ["g3"] },
      { move: "d6g3" },
      { ask: {
        id: "jobava-hfile-g3", say: "Your move. Two pawns can take back. Which one?", best: "taking with the h-pawn", look: ["g3", "h1"],
        hint: "Which pawn is standing in front of a rook?",
        wrong: { f2g3: { why: "This leaves your pawn on e3 weak, and your rook on h1 stays shut in. Take with the h-pawn." } },
      } },
      { move: "h2g3" },
      { id: "hfile-open", say: "Now your rook sees all the way to h7. If Black castles, that's exactly where the king is going.", arrows: ["h1h7"], look: ["h7"] },
      { move: "e8g8" }, { move: "f1d3" },
      { id: "hfile-two", say: "Bishop and rook both hit h7. Black must be careful from here.", arrows: ["d3h7", "h1h7"] },
      { keep: true },
      { move: "c7c5" },
      { ask: {
        id: "jobava-hfile-h7", say: "Black isn't careful, and plays in the middle. Your move!", best: "bishop takes h7", look: ["h7"],
        hint: "Two of your pieces hit h7, and only the knight and the king guard it.",
        wrong: { d4c5: { why: "That wins a pawn for a moment, but there's a bigger one on h7, right next to the king." } },
      } },
      { move: "d3h7" }, { move: "f6h7" },
      { ask: {
        id: "jobava-hfile-qh5", say: "The knight takes. What makes it worth it?", best: "queen to h5", look: ["h7", "h1"],
        hint: "Put a second big piece on the open line.",
        wrong: { h1h7: { why: "The king just takes the rook. Bring the queen up first, so the two work together." } },
      } },
      { move: "d1h5" },
      { id: "hfile-pin", say: "Queen and rook on one line. The knight is lost, and queen takes h7 is coming with check.", arrows: ["h5h7", "h1h5"] },
      { back: true },
      { move: "h7h6" },
      { id: "hfile-h6", say: "A careful player steps out of it with pawn to h6. Now there's a target.", look: ["h6"] },
      { ask: {
        id: "jobava-hfile-g4", say: "Your move. How do you crack that pawn open?", best: "pawn to g4", look: ["h6", "g5"],
        hint: "You have two pawns on the g-file. One of them can run.",
        wrong: { g1f3: { why: "A natural move, but slow. The g-pawn can be at Black's h-pawn in two moves." } },
      } },
      { move: "g3g4" }, { move: "b8c6" }, { move: "g4g5" },
      { id: "hfile-g5", say: "If Black takes, the line to the king opens. If not, you take. Either way your rook gets in.", arrows: ["g5h6", "g5f6"], look: ["h1"] },
      { id: "hfile-rule", say: "The rule: take back with the h-pawn, aim the bishop at h7, and castle later, if at all.", arrows: ["h1h6"] },
    ],
  },
  {
    id: "jobava-hit-d4",
    opening: "Jobava",
    title: "When they hit d4",
    about: "Black's pawn to c5, once you've developed",
    user: "white",
    line: "",
    reply: "They hit d4",
    beats: [
      { id: "hitd4-intro", say: "Black gets a pawn break too: pawn to c5. It has a second point that catches people out." },
      ...quick("d2d4 d7d5 b1c3 g8f6 c1f4 a7a6 e2e3 e7e6 g1f3 f8e7 f1d3"),
      { move: "c7c5" },
      { id: "hitd4-c5", say: "It hits d4. But look further: if it steps to c4, it hits your bishop too.", arrows: ["c5d4"], plan: ["c5c4"], look: ["d3"] },
      { ask: {
        id: "jobava-hitd4-c5", say: "Your move. How do you answer?", best: "pawn takes c5", look: ["c5", "d3"],
        hint: "Don't let that pawn reach c4.",
        wrong: {
          e1g1: { why: "This lets the pawn run on, and your best bishop gets chased away from h7.", see: [
            { move: "c5c4" }, { id: "hitd4-c4", say: "Now the bishop has to back off, and Black grows on that side with pawn to b5.", bad: ["d3"] },
          ] },
          f3e5: { why: "Your favourite square, but the pawn steps to c4 and your bishop has to leave d3." },
        },
      } },
      { move: "d4c5" }, { move: "e7c5" },
      { id: "hitd4-twice", say: "Black's bishop has moved twice to take one pawn. You castle and you're ahead.", plan: ["e1g1"], look: ["c5"] },
      { move: "e1g1" }, { move: "e8g8" },
      { ask: {
        id: "jobava-hitd4-e4", say: "Your move. How do you open the middle for your two bishops?", best: "pawn to e4", look: ["e4", "d5"],
        hint: "The same pawn break as before.",
        wrong: {},
      } },
      { move: "e3e4" }, { keep: true },
      { move: "d5e4" }, { move: "c3e4" }, { move: "f6e4" }, { move: "d3e4" },
      { id: "hitd4-take", say: "If Black takes, both your bishops stand in the middle, and the one on c8 is still at home.", arrows: ["e4b7", "e4h7"], look: ["c8"] },
      { back: true },
      { move: "d5d4" },
      { ask: {
        id: "jobava-hitd4-e2", say: "Or it pushes on and hits your knight. Where does it go?", best: "knight to e2", look: ["c3", "d4"],
        hint: "Find a square where the knight hits the pawn that chased it.",
        wrong: { c3b1: { why: "Safe, but asleep. There's a square where it hits the pawn on d4." } },
      } },
      { move: "c3e2" },
      { id: "hitd4-e2", say: "Now both your knights hit d4. That proud pawn is a weakness.", arrows: ["e2d4", "f3d4"], look: ["d4"] },
      { id: "hitd4-rule", say: "The rule: bishop on d3, pawn on c5? Take it before it reaches c4. Then break with pawn to e4.", look: ["d3"] },
    ],
  },
  {
    id: "jobava-quiet",
    opening: "Jobava",
    title: "When nothing's there",
    about: "How to get better without a tactic",
    user: "white",
    line: "",
    reply: "Quiet moves",
    beats: [
      { id: "quiet-intro", say: "Most moves aren't tactics. When nothing is there, ask one question: which piece is doing least?" },
      ...quick("d2d4 d7d5 b1c3 g8f6 c1f4 c7c6 e2e3 c8f5 f1d3 f5d3 d1d3 e7e6 g1f3 b8d7 e1g1 f8e7"),
      { id: "quiet-swap", say: "Black swapped off your good bishop. So h7 is harder to attack, but the pawn break is still there." , look: ["e4"] },
      { move: "e3e4" }, { move: "d5e4" }, { move: "c3e4" }, { move: "f6e4" }, { move: "d3e4" }, { move: "d7f6" },
      { ask: {
        id: "jobava-quiet-qe2", say: "The knight hits your queen. Where does she belong?", best: "queen to e2", look: ["e4"],
        hint: "Somewhere safe, out of the way of your rooks.",
        wrong: { e4e5: { why: "It works, but out there she can be chased again. At home she's safe and joins up the rooks." } },
      } },
      { move: "e4e2" }, { move: "e8g8" }, { move: "c2c4" },
      { id: "quiet-c4", say: "Pawn to c4 takes the d5 square away from Black's knight.", arrows: ["c4d5"], look: ["d5"] },
      { move: "d8b6" },
      { id: "quiet-look", say: "No checks, nothing loose. So look at your pieces: queen, bishop and knight are all fine.", look: ["e2", "f4", "f3"] },
      { ask: {
        id: "jobava-quiet-rook", say: "Your move. Which piece is doing least, and where should it go?", best: "rook from a1 to d1", look: ["a1", "f1"],
        hint: "Your rooks haven't done a thing yet. Which file do your d-pawn's battles happen on?",
        wrong: { f1d1: { why: "Just as good. Either rook is happy there, behind your d-pawn." } },
      } },
      { move: "a1d1" },
      { id: "quiet-rd1", say: "Rook behind the d-pawn. When pawns come off in the middle, the rook is already there.", arrows: ["d1d4"] },
      { move: "a8d8" },
      { ask: {
        id: "jobava-quiet-rd3", say: "Now that rook can do even more. Can you find its next step?", best: "rook to d3", look: ["d1", "b6"],
        hint: "One small step up, and it can swing along the row, towards Black's queen.",
        wrong: {},
      } },
      { move: "d1d3" },
      { id: "quiet-rd3", say: "It can swing to b3 and hit the queen, and it leaves d1 free for your other rook.", plan: ["d3b3", "f1d1"] },
      { move: "f8e8" }, { move: "f1d1" },
      { id: "quiet-done", say: "Every piece has a job now. That's how you get better without a tactic.", look: ["d1", "d3", "e2", "f3", "f4"] },
      { id: "quiet-rule", say: "The rule: checks and loose pieces first. Nothing there? Move the piece that's doing least." },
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
export function gradeAnswer(ask: string, uci: string): { grade: StoryGrade; missed: boolean; then: string[] } | undefined {
  const all = STORY_ANSWERS[ask].map((line) => line.split(" "));
  // (castling can also come as the king onto its rook)
  const castled = uci.replace(/^(e[18])h([18])$/, "$1g$2").replace(/^(e[18])a([18])$/, "$1c$2");
  const mine = all.find(([move]) => move === uci) ?? all.find(([move]) => move.slice(0, 4) === uci.slice(0, 4)) ?? all.find(([move]) => move === castled);
  if (!mine) return undefined;
  const drop = Math.max(...all.map(([, score]) => Number(score))) - Number(mine[1]);
  const missed = Number(mine[1]) >= -30; // you're still fine: a chance missed, not a game lost
  const sameWin = Number(mine[1]) >= 500 && drop <= 30; // both win easily
  const grade = drop <= 10 || sameWin ? "best" : drop <= 40 ? "good" : drop <= 90 ? "inaccuracy" : drop <= 180 || missed ? "mistake" : "blunder";
  return { grade, missed, then: mine.slice(2) };
}

/** What the coach says about a move that isn't the best. */
export function answerWords(ask: Ask, uci: string, grade: StoryGrade, missed = false): string {
  if (grade === "best") return ask.wrong[uci]?.why ?? `Just as good. The lesson goes on with ${ask.best}.`;
  if (grade === "good") return ask.wrong[uci]?.why ?? `That works too, but ${ask.best} is a little more accurate, so we'll carry on with that.`;
  return ask.wrong[uci]?.why
    ?? `${grade === "inaccuracy" ? "There's a better move here." : missed ? "You're still fine, but there was much more here." : grade === "mistake" ? "This costs you." : "This loses a lot."} ${ask.hint}`;
}

/** The first moves of a game, read straight from its PGN: quick enough for hundreds at once.
 *  None for a game that didn't start from the usual position. */
export function firstMoves(pgn: string, count = 4): string[] {
  if (/^\[FEN /m.test(pgn)) return [];
  let text = pgn.replace(/^\[.*\]\s*$/gm, "").replace(/\{[^}]*\}/g, " ");
  while (/\([^()]*\)/.test(text)) text = text.replace(/\([^()]*\)/g, " ");
  return text.replace(/\$\d+|\d+\.+/g, " ").split(/\s+/)
    .filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t)).slice(0, count).map((t) => t.replace(/[!?]+$/, ""));
}

/** Your own games that reached the lesson's position, as your side. */
export function storyRecord(story: Story, games: { colour: string; result: string; sans: string[] }[]): { win: number; loss: number; draw: number } {
  const record = { win: 0, loss: 0, draw: 0 };
  if (!story.line) return record;
  return tally(games.filter((g) => g.colour === story.user && story.line.split(" ").every((san, i) => g.sans[i] === san)));
}

export interface Record3 { win: number; loss: number; draw: number }
function tally(games: { result: string }[]): Record3 {
  const count = (result: string) => games.filter((g) => g.result === result).length;
  return { win: count("win"), loss: count("loss"), draw: count("draw") };
}
export const played = (r: Record3) => r.win + r.loss + r.draw;
/** A win 1, a draw a half, as a percentage (as My openings counts it). */
export const scoreOf = (r: Record3) => (played(r) ? Math.round((100 * (r.win + r.draw / 2)) / played(r)) : 0);

// -- Courses: one opening from its idea to the middlegame, in chapters ------------------

export interface Chapter {
  title: string;
  sub: string;
  stories: string[];
  play?: boolean; // the last one: games against the coach (src/coursePlay.ts)
}
export interface Course {
  id: string;
  title: string;
  user: "white" | "black";
  opening: string; // its name in your stats
  yours: (sans: string[]) => boolean; // is this one of your games with it?
  board: { fen: string; arrows: string[] };
  chapters: Chapter[];
  middles?: string[]; // the lessons whose middlegames you can play from
}

export const COURSES: Course[] = [
  {
    id: "jobava",
    title: "Jobava London",
    user: "white",
    opening: "Jobava",
    yours: (sans) => sans[0] === "d4" && sans[2] === "Nc3",
    board: { fen: "rnbqkbnr/ppp1pppp/8/3p4/3P1B2/2N5/PPP1PPPP/R2QKBNR", arrows: ["c3b5", "f4c7"] },
    chapters: [
      { title: "The idea", sub: "The setup, and why c7", stories: ["jobava-idea"] },
      { title: "The main lines", sub: "Your score against each reply", stories: ["jobava-nf6", "jobava-nc6", "jobava-e6", "jobava-c6"] },
      { title: "When they won't let you", sub: "Early moves that stop the setup", stories: ["jobava-bf5", "jobava-c5", "jobava-no-d5", "jobava-f5"] },
      { title: "Tactics", sub: "The patterns that keep coming up", stories: ["jobava-fork", "jobava-h5", "jobava-mate", "jobava-d4", "jobava-cross", "jobava-greedy"] },
      { title: "The middlegame", sub: "Your structure, and where pieces belong", stories: ["jobava-break", "jobava-gift", "jobava-ne5", "jobava-hfile", "jobava-hit-d4", "jobava-quiet"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["jobava-break", "jobava-ne5", "jobava-hfile", "jobava-hit-d4"],
  },
];

export const storyById = (id: string) => STORIES.find((s) => s.id === id)!;
/** The course's lessons, in order. */
export const courseStories = (course: Course) => course.chapters.flatMap((c) => c.stories.map(storyById));
/** Black's reply a lesson is about: "2…Nf6". */
export const replyOf = (story: Story) => story.reply ?? `${story.line.split(" ").length / 2}…${story.line.split(" ").pop()}`;
/** What to do next: the first lesson not done yet; undefined once all are. */
export const nextStory = (course: Course, done: (id: string) => boolean) => courseStories(course).find((s) => !done(s.id));

/** Your games with the course's opening, all together. */
export function courseRecord(course: Course, games: { colour: string; result: string; sans: string[] }[]): Record3 {
  return tally(games.filter((g) => g.colour === course.user && course.yours(g.sans)));
}
