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
  line: string; // the moves that lead to it (SAN), for your own games with it ("" when it's about them all)
  beats: Beat[];
}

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
  const grade = drop <= 10 ? "best" : drop <= 40 ? "good" : drop <= 90 ? "inaccuracy" : drop <= 180 || missed ? "mistake" : "blunder";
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
  stories: string[]; // none yet: "Coming soon"
}
export interface Course {
  id: string;
  title: string;
  user: "white" | "black";
  opening: string; // its name in your stats
  yours: (sans: string[]) => boolean; // is this one of your games with it?
  board: { fen: string; arrows: string[] };
  chapters: Chapter[];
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
      { title: "When they won't let you", sub: "Early moves that stop the setup", stories: [] },
      { title: "Tactics", sub: "The patterns that keep coming up", stories: [] },
      { title: "The middlegame", sub: "Your structure, and where pieces belong", stories: [] },
      { title: "Play it", sub: "Games against the coach from here", stories: [] },
    ],
  },
];

export const storyById = (id: string) => STORIES.find((s) => s.id === id)!;
/** The course's lessons, in order. */
export const courseStories = (course: Course) => course.chapters.flatMap((c) => c.stories.map(storyById));
/** Black's (or White's) reply a lesson is about: "…Nf6". */
export const replyOf = (story: Story) => `…${story.line.split(" ").pop()}`;
/** What to do next: the first lesson not done yet; undefined once all are. */
export const nextStory = (course: Course, done: (id: string) => boolean) => courseStories(course).find((s) => !done(s.id));

/** Your games with the course's opening, all together. */
export function courseRecord(course: Course, games: { colour: string; result: string; sans: string[] }[]): Record3 {
  return tally(games.filter((g) => g.colour === course.user && course.yours(g.sans)));
}
