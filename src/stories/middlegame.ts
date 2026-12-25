// Middlegame plans: story lessons about what to do when nothing is happening.
import { type Story, quick } from "./beats";

export const MIDDLEGAME: Story[] = [
  {
    id: "mid-worst", opening: "Ruy Lopez", user: "white",
    title: "Improve your worst piece",
    about: "What to do when nothing is happening",
    line: "",
    beats: [
      ...quick("e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8 h2h3"),
      { move: "c6b8" },
      { id: "mid-worst-1", say: "Black sends a knight home! It was blocking the c-pawn, and it has a better square in mind.", plan: ["b8d7"], look: ["c7"] },
      { move: "d2d4" }, { move: "b8d7" },
      { id: "mid-worst-2", say: "Now it's quiet. Nothing to win, nothing to save. So ask: **which of my pieces does the least?**" },
      { ask: {
        id: "mid-worst-q1", say: "Find your sleepiest piece, and wake it up.", best: "knight to d2", look: [],
        hint: "Your other knight is already out.",
        wrong: {
          b3c2: { why: "A good move too, but that bishop was already working. One of your pieces hasn't started." },
          a2a4: { why: "A good move too, but your knight is still asleep on b1." },
          b1a3: { why: "The right piece, but on the edge it has less to do. Bring it towards the middle." },
        },
      } },
      { move: "b1d2" }, { move: "c8b7" },
      { id: "mid-worst-3", say: "Is d2 its best square? No, it's in your bishop's way. It's only a stop on the trip.", bad: ["d2"], look: ["c1"] },
      { move: "b3c2" },
      { id: "mid-worst-4", say: "Your bishop takes over guarding e4, so the knight is free to go.", arrows: ["c2e4"], look: ["e4"] },
      { move: "f8e8" },
      { ask: {
        id: "mid-worst-q2", say: "Your knight wants g3. How does it get there?", best: "knight to f1", look: ["d2", "g3"],
        hint: "Sometimes a piece goes back to go forward.",
        wrong: {
          d2b3: { why: "It's out of the bishop's way, but it's going the wrong way for g3." },
          a2a4: { why: "A good move too, but finish what you started: the knight is still in the way." },
        },
      } },
      { move: "d2f1" },
      { id: "mid-worst-5", say: "Back to go forward. Your bishop can see out again, and g3 is next.", plan: ["f1g3"], arrows: ["c1g5"] },
      { move: "e7f8" },
      { ask: {
        id: "mid-worst-q3", say: "Finish the trip.", best: "knight to g3", look: ["g3"],
        hint: "One more jump.",
        wrong: { c1g5: { why: "A good idea for later. Finish the knight's trip first." } },
      } },
      { move: "f1g3" },
      { id: "mid-worst-6", say: "What a change! From b1 it did nothing. Now it guards e4 and looks at f5, near Black's king.", arrows: ["g3e4", "g3f5"] },
      { move: "g7g6" },
      { id: "mid-worst-7", say: "Black covers f5. That's fine. It's quiet again, so ask the same question again.", look: ["f5"] },
      { ask: {
        id: "mid-worst-q4", say: "Who's the sleepiest now?", best: "bishop to g5", look: [],
        hint: "The knight was in its way. Now its road is open.",
        wrong: {
          c1d2: { why: "Yes, the bishop! This works just as well. We'll carry on with bishop to g5." },
          a2a4: { why: "Just as good: that wakes up your rook. We'll carry on with bishop to g5." },
        },
      } },
      { move: "c1g5" },
      { id: "mid-worst-8", say: "That's the habit. When nothing is happening, **find the piece doing least, and give it a job.**" },
    ],
  },
];
