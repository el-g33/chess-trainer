// The opening lessons: every line plays legally, every note and arrow is on
// a move that's really in its line (a typo would silently drop it), arrows
// point between real squares, each lesson belongs to an opening in the
// repertoire, and its intro setup plays legally too.
import { readFileSync } from "node:fs";

import { Chess } from "chessops/chess";
import { makeBoardFen } from "chessops/fen";
import { parseSan } from "chessops/san";
import { makeSquare, parseSquare } from "chessops/util";

import { DEMOS, demoSteps, introMoves } from "../../src/demos";
import { REPERTOIRE } from "../../src/openings";
import { LINE_NAMES, TEACHES } from "../../src/lineNames";
import { LESSONS } from "../../src/lessons";
import { COURSES, PLANS, STORIES, courseOf, type Beat, answerWords, courseRecord, courseStories, firstMoves, nextStory, replyOf, scoreOf, gradeAnswer, storyById, storyMove, storyRecord } from "../../src/storyLessons";
import { courseBook, ideaOf, judgeKnown, judgeMove, lookBack, playMiddles, playReplies, positionKey, startOf } from "../../src/coursePlay";
import { STORY_ANSWERS, loadAnswers } from "../../src/storyAnswers";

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
  for (const course of [...COURSES, PLANS]) await loadAnswers(course.id);
  for (const story of STORIES) {
    checks++;
    if (courseOf(story) !== PLANS && !REPERTOIRE.some((o) => o.name === story.opening)) fail(`${story.id}: no opening ${story.opening}`);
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
          if (!next || !("move" in next) || !["best", "good"].includes(gradeAnswer(beat.ask.id, next.move)?.grade ?? "")) fail(`${beat.ask.id}: the lesson doesn't go on with the best move`);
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
  // Playing the course (its last chapter): ideas, nudges and the look back
  const at = (sans: string) => {
    const p = Chess.default();
    for (const san of sans.split(" ")) p.play(parseSan(p, san)!);
    return p;
  };
  const uci = (p: Chess, move: string) => storyMove(p, move)!;
  const course = COURSES[0];
  const hit = at("d4 d5 Nc3 Nf6 Bf4 a6 e3 e6 Nf3 Be7 Bd3 c5");
  same("a course idea found", judgeKnown(course, hit, uci(hit, "d4c5"))?.status, "found");
  same("a course idea missed", [judgeKnown(course, hit, uci(hit, "e1g1"))?.status, judgeKnown(course, hit, uci(hit, "e1g1"))?.idea.id], ["missed", "c5"]);
  same("not one of the course's positions", judgeKnown(course, at("d4 d5 Nc3 Nf6 Bf4 a6 e3 e6 Nf3 Be7 Bd3 c5 O-O c4"), uci(hit, "e1g1")), undefined);
  same("where the game starts", startOf(storyById("jobava-hit-d4")).join(" "), "d4 d5 Nc3 Nf6 Bf4 a6 e3 e6 Nf3 Be7 Bd3 c5");
  const free = at("d4 d5 Nc3 e6 Bf4 Nf6");
  const b5 = uci(free, "c3b5"), e3 = uci(free, "e2e3");
  same("an idea Stockfish likes, played", judgeMove(course, free, b5, { score: { cp: 60 }, best: b5 }, undefined)?.status, "found");
  same("...missed, at a cost", judgeMove(course, free, e3, { score: { cp: 60 }, best: b5 }, { cp: -5 })?.status, "missed");
  same("...a small difference is let go", judgeMove(course, free, e3, { score: { cp: 60 }, best: b5 }, { cp: 20 }), null);
  same("...an idea Stockfish doesn't like is never pushed", judgeMove(course, free, uci(free, "g1f3"), { score: { cp: 60 }, best: e3 }, { cp: -200 }), null);
  const idea = ideaOf(course, free, b5)!;
  const open = COURSES.find((c) => c.id === "open-game")!;
  const fork = at("e4 e5 Nf3 Nc6 Nc3 Nf6 Bc4 Nxe4 Nxe4");
  same("the fork trick, not just any push to d5", [ideaOf(open, fork, uci(fork, "d7d5"))?.id, ideaOf(open, at("e4 e5 Nf3 Nc6 d3 Nf6 Be2"), uci(fork, "d7d5"))?.id], ["og-fork", "og-d5"]);
  const later = lookBack([{ idea, ply: 6, status: "missed" }, { idea, ply: 10, status: "found" }]);
  same("missed, then found", [later.length, later[0].status, later[0].words], [1, "later", "Missed on move 4, found later"]);
  for (const each of COURSES) {
    // (a line can end with your move: then the coach goes first, with a move from the lessons)
    for (const story of [...playReplies(each), ...playMiddles(each)]) {
      const start = at(startOf(story).join(" "));
      if (start.turn !== each.user && !courseBook(each).replies[positionKey(start)]) fail(`${story.id}: a course game starts with no reply from the lessons`);
      if (story.user !== each.user || story.opening !== each.opening) fail(`${story.id}: not the course's colour or opening`);
    }
    for (const { idea: known } of courseBook(each).asks.values()) {
      if (known.hint.length > 118 || /\b[KQRBN]?x?[a-h]?x[a-h][1-8]|O-O/.test(known.hint)) fail(`${known.id}: its hint is too long or has notation`);
      if (!courseStories(each).some((s) => s.id === known.story)) fail(`${known.id}: no lesson ${known.story} in ${each.id}`);
    }
    const labels = each.chapters.flatMap((c) => (c.stories.length > 1 ? [c.stories.map((id) => replyOf(storyById(id)))] : []));
    if (labels.some((l) => new Set(l).size !== l.length)) fail(`${each.id}: two lessons in a chapter with the same name`);
  }
  same("White's moves", ["lion-nf3", "lion-e5", "cat-c5", "og-qh5"].map((id) => replyOf(storyById(id))), ["2.Nf3", "3.e5", "4…c5", "2.Qh5"]);
  same("the same position by another order", storyRecord(storyById("lion-f3"), [{ colour: "black", result: "win", sans: "d4 d6 e4 Nf6 f3 e5".split(" ") }]).win, 1);

  // The course: every story is in it once, and "what's next" follows its order
  same("the course's lessons", courseStories(course).map((s) => s?.id), ["jobava-idea", "jobava-nf6", "jobava-nf6-bf5", "jobava-a6", "jobava-g6", "jobava-e6", "jobava-bb4", "jobava-nc6", "jobava-c6",
    "jobava-bf5", "jobava-c5", "jobava-2c5", "jobava-no-d5", "jobava-ind-e6", "jobava-d6", "jobava-e5", "jobava-f5", "jobava-fork", "jobava-h5", "jobava-mate", "jobava-d4", "jobava-cross", "jobava-greedy", "jobava-break", "jobava-gift", "jobava-ne5", "jobava-hfile", "jobava-hit-d4", "jobava-quiet"]);
  same("replies", ["jobava-nf6", "jobava-c5", "jobava-no-d5"].map((id) => replyOf(STORIES.find((s) => s.id === id)!)), ["2…Nf6", "3…c5", "1…Nf6"]);
  same("stories without a course", STORIES.filter((s) => !courseOf(s)).length, 0);
  same("the middlegame lessons you play", LESSONS.middlegame.flatMap((l) => l.story ?? []), courseStories(PLANS).map((s) => s.id));
  same("a reading lesson has its steps", Object.values(LESSONS).flat().filter((l) => !l.story && !l.steps.length).length, 0);
  same("next", ["jobava-idea", "jobava-nf6"].map((_, i, all) => nextStory(course, (id) => all.slice(0, i + 1).includes(id))?.id), ["jobava-nf6", "jobava-nf6-bf5"]);
  same("all done", nextStory(course, () => true), undefined);
  const record = courseRecord(course, [
    { result: "win", opening: "Jobava", section: "white" }, { result: "draw", opening: "Jobava", section: "white" },
    { result: "loss", opening: "Catalan", section: "white" }, { result: "loss", section: "e4" },
  ]);
  same("first moves", firstMoves('[Event "x"]\n[Site "y"]\n\n1. d4 {[%clk 0:02:01]} 1... d5 $1 (1... Nf6 2. c4 (2. Nf3)) 2. Nc3! Nc6?! 3. Bf4 1-0', 4), ["d4", "d5", "Nc3", "Nc6"]);
  same("first moves from another position", firstMoves('[FEN "8/8/8/8/8/8/8/K1k5 w - - 0 1"]\n\n1. Ka2 *'), []);
  const lion = COURSES.find((c) => c.id === "lion")!;
  const lions: Parameters<typeof courseRecord>[1] = [{ result: "win", opening: "Black Lion", section: "e4" }, { result: "loss", opening: "Black Lion", section: "d4" }];
  same("a Black course's score is against its first move", [scoreOf(courseRecord(lion, lions)), scoreOf(courseRecord(lion, lions, "d4"))], [100, 0]);
  same("the course's score", [record, scoreOf(record)], [{ win: 1, loss: 0, draw: 1 }, 75]);
  // Every course says which variation it teaches, and a lesson's name is what the opening list calls its line
  const book = new Map<string, string>();
  for (const file of "abcde") for (const row of readFileSync(`public/openings/${file}.tsv`, "utf-8").split("\n").slice(1)) {
    const [, name, pgn] = row.split("\t");
    if (!pgn) continue;
    const at = Chess.default();
    for (const san of pgn.trim().split(/\s+/).filter((t) => !/^\d+\./.test(t))) at.play(parseSan(at, san)!);
    book.set(makeBoardFen(at.board) + at.turn, name);
  }
  same("every course says what it teaches", COURSES.filter((c) => !TEACHES[c.id]).map((c) => c.id), []);
  const OTHER_WORDS = ["og-c3", "ae-8a3"]; // (the list calls 4.c3 the Classical; 8.a3 comes from the Reversed Dragon)
  const named = new Map(COURSES.flatMap(courseStories).map((s) => [s.id, s]));
  for (const [id, name] of Object.entries(LINE_NAMES)) {
    checks++;
    const line = named.get(id)?.line;
    if (!line) {
      failures.push(`${id}: "${name}" names no lesson with a line`);
      continue;
    }
    const at = Chess.default();
    let known = "";
    for (const san of line.split(" ")) {
      at.play(parseSan(at, san)!);
      known = book.get(makeBoardFen(at.board) + at.turn) ?? known;
    }
    const list = known.toLowerCase().replace(/defense/g, "defence").replace("petrov", "petroff");
    const missing = name.toLowerCase().split(/[ ,]+/).filter((w) => !["variation", "setup"].includes(w) && !list.includes(w));
    if (missing.length && !OTHER_WORDS.includes(id)) failures.push(`${id}: "${name}", but the list says "${known}"`);
  }
  return { name: "Opening lessons", checks, failures };
}
