// The opening lessons: every line plays legally, every note and arrow is on
// a move that's really in its line (a typo would silently drop it), arrows
// point between real squares, each lesson belongs to an opening in the
// repertoire, and its intro setup plays legally too.
import { Chess } from "chessops/chess";
import { parseSan } from "chessops/san";
import { makeSquare, parseSquare } from "chessops/util";

import { DEMOS, demoSteps, introMoves } from "../../src/demos";
import { REPERTOIRE } from "../../src/openings";
import { COURSES, STORIES, type Beat, answerWords, courseRecord, courseStories, firstMoves, nextStory, replyOf, scoreOf, gradeAnswer, storyMove, storyRecord } from "../../src/storyLessons";
import { STORY_ANSWERS } from "../../src/storyAnswers";

export default async function run() {
  const failures: string[] = [];
  let checks = 0;
  for (const demo of DEMOS) {
    checks++;
    if (!REPERTOIRE.some((o) => o.name === demo.opening)) failures.push(`${demo.opening}: no opening of that name in the repertoire`);
    const setup = Chess.default();
    for (const san of demo.setup.split(" ")) {
      const move = parseSan(setup, san);
      if (!move) {
        failures.push(`${demo.opening}: setup move ${san} isn't legal`);
        break;
      }
      setup.play(move);
    }
    demo.lines.forEach((line, index) => {
      checks++;
      let labels: string[] = [];
      try {
        labels = demoSteps(demo, index).map((step) => step.label);
        introMoves(demo, index);
      } catch (error) {
        failures.push(`${demo.opening}, ${line.title}: ${error}`);
        return;
      }
      for (const label of Object.keys(line.notes)) {
        checks++;
        if (!labels.includes(label)) failures.push(`${demo.opening}, ${line.title}: note on ${label}, which isn't a move of the line`);
      }
      for (const [label, arrows] of Object.entries(line.arrows ?? {})) {
        checks++;
        if (!labels.includes(label)) failures.push(`${demo.opening}, ${line.title}: arrows on ${label}, which isn't a move of the line`);
        for (const arrow of arrows) {
          const bare = arrow.replace(/!$/, "");
          const squares = bare.startsWith("@") ? [bare.slice(1)] : [bare.slice(0, 2), bare.slice(2, 4)];
          if (squares.some((s) => parseSquare(s) === undefined) || (!bare.startsWith("@") && bare.length !== 4)) {
            failures.push(`${demo.opening}, ${line.title}: arrow "${arrow}" on ${label} isn't two squares`);
          }
        }
      }
    });
  }
  // Story lessons: every move is legal, every line has its own name and fits the
  // bubble, and every legal move at a "Your move" has an answer
  const names = new Set<string>();
  const fail = (what: string) => failures.push(`Story lessons: ${what}`);
  for (const story of STORIES) {
    checks++;
    if (!REPERTOIRE.some((o) => o.name === story.opening)) fail(`${story.id}: no opening ${story.opening}`);
    const walk = (start: Chess, beats: Beat[]) => {
      let position = start.clone();
      let kept: Chess | null = null;
      for (const beat of beats) {
        checks++;
        if ("move" in beat) {
          const move = storyMove(position, beat.move);
          if (!move) return fail(`${beat.move} isn't legal`);
          position.play(move);
        } else if ("say" in beat) {
          if (names.has(beat.id)) fail(`two lines called ${beat.id}`);
          names.add(beat.id);
          if (beat.say.length > 118) fail(`"${beat.say}" is too long for the bubble`);
          if (/\b[NBRQK][a-h]?x?[a-h][1-8]\b|\d/.test(beat.say.replace(/\b[a-h][1-8]\b/g, ""))) fail(`"${beat.say}" has notation or figures in it`);
        } else if ("keep" in beat) kept = position.clone();
        else if ("back" in beat) {
          if (!kept) return fail("goes back to a position it didn't keep");
          position = kept.clone();
        } else {
          const answers = new Set(STORY_ANSWERS[beat.ask.id]?.map((l) => l.split(" ")[0]));
          let legal = 0;
          for (const [from, dests] of position.allDests()) for (const to of dests) {
            legal++;
            const uci = makeSquare(from) + makeSquare(to);
            const graded = gradeAnswer(beat.ask.id, uci);
            if (!graded) { fail(`${beat.ask.id}: no answer for ${uci}`); continue; }
            const after = position.clone();
            after.play({ from, to });
            for (const next of graded.then) {
              const move = storyMove(after, next);
              if (!move) { fail(`${beat.ask.id}: ${next} after ${uci} isn't legal`); break; }
              after.play(move);
            }
          }
          if (legal !== answers.size) fail(`${beat.ask.id}: ${answers.size} answers for ${legal} moves`);
          const next = beats[beats.indexOf(beat) + 1];
          if (!next || !("move" in next) || gradeAnswer(beat.ask.id, next.move)?.grade !== "best") fail(`${beat.ask.id}: the lesson doesn't go on with the best move`);
          for (const [uci, { see }] of Object.entries(beat.ask.wrong)) {
            const move = storyMove(position, uci);
            if (!move) { fail(`${uci} isn't legal`); continue; }
            const after = position.clone();
            after.play(move);
            if (see) walk(after, see);
          }
        }
      }
    };
    walk(Chess.default(), story.beats);
  }
  const jobava = STORIES.find((s) => s.id === "jobava-nc6")!;
  const question = jobava.beats.flatMap((b) => ("ask" in b ? [b.ask] : []));
  const same = (what: string, got: unknown, want: unknown) => {
    checks++;
    if (JSON.stringify(got) !== JSON.stringify(want)) fail(`${what}: ${JSON.stringify(got)}`);
  };
  same("grades", [["c3b5", 0], ["e2e3", 0], ["d4e5", 1], ["b5d4", 2], ["b2c3", 3]].map(([m, i]) => gradeAnswer(question[i as number].id, m as string)?.grade),
    ["best", "inaccuracy", "good", "mistake", "blunder"]);
  same("a good move's words", answerWords(question[1], "d4e5", "good").startsWith("That works too"), true);
  const sans = jobava.line.split(" ");
  same("your record", storyRecord(jobava, [
    { colour: "white", result: "win", sans: [...sans, "Bf4"] }, { colour: "black", result: "win", sans }, { colour: "white", result: "loss", sans }, { colour: "white", result: "loss", sans: ["d4", "d5", "Nf3"] },
  ]), { win: 1, loss: 1, draw: 0 });
  // The course: every story is in it once, and "what's next" follows its order
  const course = COURSES[0];
  same("the course's lessons", courseStories(course).map((s) => s?.id), ["jobava-idea", "jobava-nf6", "jobava-nc6", "jobava-e6", "jobava-c6",
    "jobava-bf5", "jobava-c5", "jobava-no-d5", "jobava-f5", "jobava-fork", "jobava-h5", "jobava-mate", "jobava-d4", "jobava-cross", "jobava-greedy", "jobava-break", "jobava-gift", "jobava-ne5", "jobava-hfile", "jobava-hit-d4", "jobava-quiet"]);
  same("replies", ["jobava-nf6", "jobava-c5", "jobava-no-d5"].map((id) => replyOf(STORIES.find((s) => s.id === id)!)), ["2…Nf6", "3…c5", "1…Nf6"]);
  same("stories without a course", STORIES.filter((s) => !COURSES.some((c) => courseStories(c).includes(s))).length, 0);
  same("next", ["jobava-idea", "jobava-nf6"].map((_, i, all) => nextStory(course, (id) => all.slice(0, i + 1).includes(id))?.id), ["jobava-nf6", "jobava-nc6"]);
  same("all done", nextStory(course, () => true), undefined);
  const record = courseRecord(course, [
    { colour: "white", result: "win", sans }, { colour: "white", result: "draw", sans: ["d4", "Nf6", "Nc3"] },
    { colour: "white", result: "loss", sans: ["d4", "d5", "c4"] }, { colour: "black", result: "loss", sans },
  ]);
  same("first moves", firstMoves('[Event "x"]\n[Site "y"]\n\n1. d4 {[%clk 0:02:01]} 1... d5 $1 (1... Nf6 2. c4 (2. Nf3)) 2. Nc3! Nc6?! 3. Bf4 1-0'), ["d4", "d5", "Nc3", "Nc6"]);
  same("first moves from another position", firstMoves('[FEN "8/8/8/8/8/8/8/K1k5 w - - 0 1"]\n\n1. Ka2 *'), []);
  same("the course's score", [record, scoreOf(record)], [{ win: 1, loss: 0, draw: 1 }, 75]);
  return { name: "Opening lessons", checks, failures };
}
