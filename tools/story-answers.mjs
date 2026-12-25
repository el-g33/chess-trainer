// Grades every legal move at each "Your move" of the story lessons with Stockfish,
// into src/stories/answers/, a file for each course (kept for the ones already there:
// --all does them again).
//   node tools/story-answers.mjs
// Set by hand from a deeper search (depth 20), so put back after --all: c6a5 is -145 in
// si-fischer-q1 and si-bc4-q2 (White pushes to e5; depth 16 misses it).
import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { Chess } from "chessops/chess";
import { makeFen } from "chessops/fen";
import { parseUci } from "chessops/util";
import { createServer, createServerModuleRunner } from "vite";

const DEPTH = 16;
const REPLIES = 3;
const HEAD = `// Story lessons: every legal move at each "Your move", as Stockfish 19 rates it
// (depth 16; hundredths of a pawn for the side to move), with how play goes on
// after it. Made by a script: one string a move, "uci score reply reply ...".
`;

if (process.argv[2] === "--one") {
  // one position: "fen" -> its answers, best first
  const fen = process.argv[3];
  const count = process.argv[4];
  const last = new Map();
  const engine = createRequire(import.meta.url)("stockfish")("lite-single", (line) => {
    const m = line.match(/ depth (\d+) .*multipv (\d+) score (cp|mate) (-?\d+).* pv (.*)/);
    if (m && Number(m[1]) === DEPTH) {
      const score = m[3] === "mate" ? Math.sign(Number(m[4])) * 10000 : Number(m[4]);
      last.set(Number(m[2]), [...m[5].split(" ").slice(0, 1), score, ...m[5].split(" ").slice(1, 1 + REPLIES)].join(" "));
    }
    if (line.startsWith("bestmove")) {
      console.log(JSON.stringify([...last.entries()].sort((a, b) => a[0] - b[0]).map(([, l]) => l)));
      process.exit(0);
    }
  });
  engine.processCommand(`setoption name MultiPV value ${count}`);
  engine.processCommand(`position fen ${fen}`);
  engine.processCommand(`go depth ${DEPTH}`);
} else {
  const server = await createServer({ appType: "custom", logLevel: "error", server: { middlewareMode: true, hmr: false, ws: false } });
  const runner = createServerModuleRunner(server.environments.ssr, { hmr: false });
  const { COURSES: OPENINGS, PLANS, courseStories } = await runner.import("/src/storyLessons.ts");
  const COURSES = [...OPENINGS, PLANS];
  const { STORY_ANSWERS, loadAnswers } = await runner.import("/src/storyAnswers.ts");
  for (const course of COURSES) await loadAnswers(course.id);
  const jobs = [];
  for (const course of COURSES) for (const story of courseStories(course)) {
    let position = Chess.default();
    let kept = position;
    for (const beat of story.beats) {
      if ("move" in beat) {
        const move = parseUci(beat.move);
        if (!position.isLegal(move)) throw new Error(`${story.id}: ${beat.move} isn't legal`);
        position.play(move);
      } else if ("keep" in beat) kept = position.clone();
      else if ("back" in beat) position = kept.clone();
      else if ("ask" in beat) {
        const count = [...position.allDests()].reduce((n, [, d]) => n + d.size(), 0);
        jobs.push({ course: course.id, id: beat.ask.id, fen: makeFen(position.toSetup()), count });
      }
    }
  }
  await runner.close();
  await server.close();
  const answers = {};
  const todo = jobs.filter((j) => {
    if (process.argv.includes("--all") || !STORY_ANSWERS[j.id]) return true;
    answers[j.id] = STORY_ANSWERS[j.id];
    return false;
  });
  // only the courses with something new, saved as it goes: a run that stops can be started again
  const changed = new Set(todo.map((j) => j.course));
  const save = async () => {
    for (const course of changed) {
      const mine = jobs.filter((j) => j.course === course && answers[j.id]);
      await writeFile(`src/stories/answers/${course}.ts`, `${HEAD}export const ANSWERS: Record<string, string[]> = {\n${mine.map(({ id }) => `  ${JSON.stringify(id)}: [\n${answers[id].map((l) => `    ${JSON.stringify(l)},\n`).join("")}  ],\n`).join("")}};\n`);
    }
  };
  let done = 0;
  const work = async () => {
    for (let job = todo.shift(); job; job = todo.shift()) {
      const { id, fen, count } = job;
      answers[id] = await new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [process.argv[1], "--one", fen, String(count)]);
        let out = "";
        child.stdout.on("data", (d) => (out += d));
        child.on("close", () => { try { resolve(JSON.parse(out.trim().split("\n").pop())); } catch (e) { reject(e); } });
      });
      console.log(id, answers[id].length, "moves:", answers[id].slice(0, 5).map((l) => l.split(" ").slice(0, 2).join(" ")).join(", "));
      if (++done % 20 === 0 && todo.length) await save();
    }
  };
  await Promise.all([1, 2, 3, 4].map(work));
  await save();
  process.exit(0);
}
