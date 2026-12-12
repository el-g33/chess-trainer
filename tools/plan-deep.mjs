// Lesson plan stress test, second opinion: re-check a sample of each slip
// theme with a deeper Stockfish search (the reviews use depth 12-16).
//   node tools/plan-deep.mjs <name> [per theme] [depth]
import { readFile, writeFile } from "node:fs/promises";
import { Worker } from "node:worker_threads";
import { Chess } from "chessops/chess";
import { parseFen, makeFen } from "chessops/fen";
import { parseSan } from "chessops/san";

const root = new URL("../", import.meta.url);
const path = (p) => new URL(p, root).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const [name, per = "30", depth = "20"] = process.argv.slice(2);

const engine = new Worker(path("tools/sf-thread.cjs"));
let waiting = null;
let last = null;
engine.on("message", (line) => {
  if (typeof line !== "string") return;
  const m = line.match(/ score (cp|mate) (-?\d+)/);
  if (m && line.startsWith("info depth")) last = { [m[1]]: Number(m[2]) };
  if (line.startsWith("bestmove") && waiting) { const w = waiting; waiting = null; w(last); }
});
const send = (c) => engine.postMessage(c);
send("uci");
send("setoption name Hash value 64");
const evaluate = (fen) => new Promise((resolve) => {
  last = null;
  waiting = resolve;
  send("ucinewgame");
  send(`position fen ${fen}`);
  send(`go depth ${depth}`);
});
// winning chance for the side to move (as the app counts it)
const chance = (score) => {
  const cp = score.mate !== undefined ? (score.mate > 0 ? 100000 - score.mate : -100000 - score.mate) : score.cp;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
};

const samples = JSON.parse(await readFile(path(`batch/${name}-plan-samples.json`), "utf-8"));
const themes = ["hung", "fork", "pawn", "mated", "missed-free", "missed-fork", "missed-tactic", "missed-mate", "missed-other", "lost-other"];
const out = {};
for (const theme of themes) {
  // the same sample each run: every k-th slip of the theme with a real drop
  const list = samples.filter((s) => s.theme === theme && s.drop >= 10);
  const step = Math.max(1, Math.floor(list.length / Number(per)));
  const picked = list.filter((_, i) => i % step === 0).slice(0, Number(per));
  let held = 0;
  const drops = [];
  for (const s of picked) {
    const before = Chess.fromSetup(parseFen(s.fen).unwrap()).unwrap();
    const move = parseSan(before, s.played);
    if (!move) continue;
    const after = before.clone();
    after.play(move);
    const a = await evaluate(s.fen);
    const b = await evaluate(makeFen(after.toSetup()));
    if (!a || !b) continue;
    // both from the mover's side: before (mover to move), after (opponent to move: flip)
    const drop = chance(a) - (100 - chance(b));
    drops.push(drop);
    if (drop >= Math.min(15, s.drop * 0.6)) held++;
  }
  drops.sort((x, y) => x - y);
  out[theme] = { checked: drops.length, held, median: drops.length ? Math.round(drops[drops.length >> 1]) : null };
  console.log(theme.padEnd(14), `${held}/${drops.length} still a real loss at depth ${depth}`, `(median drop ${out[theme].median})`);
}
await writeFile(path(`batch/${name}-plan-deep.json`), JSON.stringify(out, null, 1));
process.exit(0);
