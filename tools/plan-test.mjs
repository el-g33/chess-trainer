// The slips in a player's reviewed games, each with its theme:
//   node tools/plan-test.mjs <name>
// Prints how often each theme comes up, and keeps every slip in
// batch/<name>-plan-samples.json (for plan-probe.mjs and plan-deep.mjs).
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createServer, createServerModuleRunner } from "vite";

const root = new URL("../", import.meta.url);
const path = (p) => new URL(p, root).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const name = (process.argv[2] ?? "").toLowerCase();
globalThis.window = globalThis;
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), clear: () => store.clear(), key: () => null, length: 0 };

const server = await createServer({ root: path("."), appType: "custom", logLevel: "error", server: { middlewareMode: true, hmr: false, ws: false } });
const runner = createServerModuleRunner(server.environments.ssr, { hmr: false });
const { planGame } = await runner.import("/tools/planTest.ts");

const raws = new Map(JSON.parse(await readFile(path(`batch/${name}.json`), "utf-8")).map((g) => [g.url.split("/").pop(), g]));
const reviewed = [];
for (const part of ["", "-1of4", "-2of4", "-3of4", "-4of4"]) {
  const file = path(`batch/${name}-review${part}.json`);
  if (part === "" && existsSync(path(`batch/${name}-review-1of4.json`))) continue;
  if (existsSync(file)) reviewed.push(...JSON.parse(await readFile(file, "utf-8")));
}
const samples = [];
const games = [];
for (const r of reviewed) {
  const raw = raws.get(r.id);
  const evalFile = path(`batch/evals/${r.id}.json`);
  if (!raw || !existsSync(evalFile)) continue;
  const g = planGame(raw, r, JSON.parse(await readFile(evalFile, "utf-8")), samples);
  if (g) games.push(g);
}
const counts = {};
for (const g of games) for (const slip of g.slips) counts[slip.theme] = (counts[slip.theme] ?? 0) + 1;
console.log(`${games.length} games. A game: ` + Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${(v / games.length).toFixed(2)}`).join(", "));
await writeFile(path(`batch/${name}-plan-samples.json`), JSON.stringify(samples));
console.log(`\n${samples.length} slips kept in batch/${name}-plan-samples.json`);
await runner.close();
await server.close();
process.exit(0);
