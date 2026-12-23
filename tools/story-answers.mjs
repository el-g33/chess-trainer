// Grades every legal move at each "Your move" of the story lessons with Stockfish,
// into src/storyAnswers.ts (kept for the ones already there: --all does them again).
//   node tools/story-answers.mjs
import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { Chess } from "chessops/chess";
import { makeFen } from "chessops/fen";
import { parseUci } from "chessops/util";
import { createServer, createServerModuleRunner } from "vite";

const DEPTH = 16;
const REPLIES = 3;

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
  const { STORIES } = await runner.import("/src/storyLessons.ts");
  const { STORY_ANSWERS } = await runner.import("/src/storyAnswers.ts");
  const jobs = [];
  for (const story of STORIES) {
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
        jobs.push({ id: beat.ask.id, fen: makeFen(position.toSetup()), count });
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
    }
  };
  await Promise.all([1, 2, 3, 4].map(work));
  const old = await readFile("src/storyAnswers.ts", "utf-8");
  const head = old.slice(0, old.indexOf("export const"));
  await writeFile("src/storyAnswers.ts", `${head}export const STORY_ANSWERS: Record<string, string[]> = {\n${jobs.map(({ id }) => `  ${JSON.stringify(id)}: [\n${answers[id].map((l) => `    ${JSON.stringify(l)},\n`).join("")}  ],\n`).join("")}};\n`);
  process.exit(0);
}
