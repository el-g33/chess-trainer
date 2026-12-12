// Batch reviewer: every game of a player, reviewed as the app does it, and
// what the coach says on each move worth a word, in batch/<name>-review.json.
// Stockfish's results are kept in batch/evals/, so a second run (after
// changing the coach's words) only redoes the words.
//
//   node tools/fetch-chesscom.mjs <name>          (once: the games)
//   node tools/batch-review.mjs <name> [games] [k/n]   (the latest [games], default all; share k of n)
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { Worker as Thread } from "node:worker_threads";
import { createServer, createServerModuleRunner } from "vite";

const root = new URL("../", import.meta.url);
const path = (p) => new URL(p, root).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const name = (process.argv[2] ?? "").toLowerCase();
const limit = Number(process.argv[3] ?? Infinity);
// (a share of the games, "1/2" and "2/2", to run in two processes side by side)
const [part, parts] = (process.argv[4] ?? "1/1").split("/").map(Number);
const suffix = parts > 1 ? `-${part}of${parts}` : "";
if (!name) throw new Error("Usage: node tools/batch-review.mjs <name> [games]");

// The browser things the app's code touches
globalThis.window = globalThis;
class Worker {
  constructor() {
    this.thread = new Thread(path("tools/sf-thread.cjs"));
    this.thread.on("message", (line) => this.onmessage?.({ data: line }));
    this.thread.unref();
  }
  postMessage(command) {
    this.thread.postMessage(command);
  }
  terminate() {
    void this.thread.terminate();
  }
}
globalThis.Worker = Worker;
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), clear: () => store.clear(), key: () => null, length: 0 };

const server = await createServer({ root: path("."), appType: "custom", logLevel: "error", server: { middlewareMode: true, hmr: false, ws: false } });
const runner = createServerModuleRunner(server.environments.ssr, { hmr: false });
const { reviewGame } = await runner.import("/tools/batchReview.ts");
const { Analyser } = await runner.import("/src/analyser.ts");

const games = JSON.parse(await readFile(path(`batch/${name}.json`), "utf-8")).sort((a, b) => b.end_time - a.end_time).slice(0, limit)
  .filter((_, i) => i % parts === part - 1);
await mkdir(path("batch/evals"), { recursive: true });
const analyser = new Analyser(() => {});
const reviewed = [];
const started = Date.now();
for (const [i, raw] of games.entries()) {
  const id = raw.url.split("/").pop();
  const file = path(`batch/evals/${id}.json`);
  const saved = existsSync(file) ? JSON.parse(await readFile(file, "utf-8")) : undefined;
  const t = Date.now();
  const done = await reviewGame(raw, name, analyser, saved);
  if (!done) continue;
  reviewed.push(done.reviewed);
  await writeFile(file, JSON.stringify(done.saved));
  console.log(`${i + 1}/${games.length} ${done.reviewed.date} ${done.reviewed.white} - ${done.reviewed.black} (${((Date.now() - t) / 1000).toFixed(0)}s${saved ? ", kept" : ""})`);
  await writeFile(path(`batch/${name}-review${suffix}.json`), JSON.stringify(reviewed));
}
console.log(`Done: ${reviewed.length} games in ${((Date.now() - started) / 60000).toFixed(1)} min.`);
await runner.close();
await server.close();
process.exit(0);
