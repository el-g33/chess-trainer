// Lesson plan: does the light check (shallower, fewer second looks, as the
// app's "Check my games" runs it) say the same as a full review?
//   node tools/plan-light.mjs <name> [games] [rounds]
import { readFile } from "node:fs/promises";
import { Worker as Thread } from "node:worker_threads";
import { createServer, createServerModuleRunner } from "vite";

const root = new URL("../", import.meta.url);
const path = (p) => new URL(p, root).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const [name, count = "30", rounds = "0"] = process.argv.slice(2);
globalThis.window = globalThis;
class Worker {
  constructor() {
    this.thread = new Thread(path("tools/sf-thread.cjs"));
    this.thread.on("message", (line) => this.onmessage?.({ data: line }));
    this.thread.unref();
  }
  postMessage(c) { this.thread.postMessage(c); }
  terminate() { void this.thread.terminate(); }
}
globalThis.Worker = Worker;
globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {}, key: () => null, length: 0 };
const server = await createServer({ root: path("."), appType: "custom", logLevel: "error", server: { middlewareMode: true, hmr: false, ws: false } });
const runner = createServerModuleRunner(server.environments.ssr, { hmr: false });
const { Analyser } = await runner.import("/src/analyser.ts");
const { rateGame } = await runner.import("/src/rateGame.ts");
const { readPgn } = await runner.import("/src/pgn.ts");
const { divide } = await runner.import("/src/accuracy.ts");
const { planGameOf, diagnose } = await runner.import("/src/plan.ts");
const { planGame } = await runner.import("/tools/planTest.ts");

const raws = JSON.parse(await readFile(path(`batch/${name}.json`), "utf-8")).sort((a, b) => b.end_time - a.end_time).slice(0, Number(count));
const reviewed = [];
for (const part of ["-1of4", "-2of4", "-3of4", "-4of4"]) reviewed.push(...JSON.parse(await readFile(path(`batch/${name}-review${part}.json`), "utf-8")));
const byId = new Map(reviewed.map((r) => [r.id, r]));

const analyser = new Analyser(() => {});
analyser.depth = "light";
const light = [];
const full = [];
const started = Date.now();
for (const raw of raws) {
  const id = raw.url.split("/").pop();
  const r = byId.get(id);
  if (!r) continue;
  // full: from the batch review (depth 12-16, up to four second looks)
  const g = planGame(raw, r, JSON.parse(await readFile(path(`batch/evals/${id}.json`), "utf-8")), []);
  if (g) full.push(g);
  // light: checked now, as the app does
  const [parsed] = readPgn(raw.pgn);
  const { game } = parsed.load();
  analyser.forget();
  const t = Date.now();
  const ratings = await rateGame(game, analyser, Number(rounds));
  const positions = Array.from({ length: game.length + 1 }, (_, i) => game.positionAt(i));
  const division = divide(positions);
  const phaseOf = (ply) => (division.middle === undefined || ply < division.middle ? "opening" : division.end !== undefined && division.end <= ply ? "endgame" : "middlegame");
  const result = r.result === "1/2-1/2" ? "draw" : (r.result === "1-0") === (r.user === "white") ? "win" : "loss";
  const { game: lg } = planGameOf(id, r.user, result, positions, game.moves.map((m) => m.move), game.moves.map((m) => m.san), analyser.evals, ratings, phaseOf, /on time/i.test(parsed.headers.Termination ?? ""));
  light.push(lg);
  process.stdout.write(`${light.length}:${((Date.now() - t) / 1000).toFixed(1)}s `);
}
const show = (label, d) => console.log(`\n${label}: ` + d.priorities.map((p) => `${p.focus} ${p.cost.toFixed(2)} (${p.value.toFixed(2)})`).join(" > ") + (d.close ? "  [close]" : ""));
show("FULL ", diagnose(full));
show("LIGHT", diagnose(light));
// per game: the focus counts
const count2 = (g, themes) => g.slips.filter((s) => themes.includes(s.theme)).length;
let same = 0;
for (let i = 0; i < light.length; i++) {
  const a = [count2(full[i], ["hung", "fork", "mated"]), count2(full[i], ["missed-free", "missed-fork", "missed-tactic", "missed-mate"])];
  const b = [count2(light[i], ["hung", "fork", "mated"]), count2(light[i], ["missed-free", "missed-fork", "missed-tactic", "missed-mate"])];
  if (Math.abs(a[0] - b[0]) <= 1 && Math.abs(a[1] - b[1]) <= 1) same++;
}
console.log(`Per game, safety and tactics counts within 1 of the full review: ${same} of ${light.length}. Total ${((Date.now() - started) / 60000).toFixed(1)} min.`);
await runner.close();
await server.close();
process.exit(0);
