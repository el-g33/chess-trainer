// node tools/plan-probe.mjs <name> <theme> [minDrop] [show]
import { readFile } from "node:fs/promises";
import { createServer, createServerModuleRunner } from "vite";

const root = new URL("../", import.meta.url);
const path = (p) => new URL(p, root).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const [name, theme, minDrop = "20", show = "0"] = process.argv.slice(2);
globalThis.window = globalThis;
globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {}, key: () => null, length: 0 };
const server = await createServer({ root: path("."), appType: "custom", logLevel: "error", server: { middlewareMode: true, hmr: false, ws: false } });
const runner = createServerModuleRunner(server.environments.ssr, { hmr: false });
const { probe } = await runner.import("/tools/planProbe.ts");
const samples = JSON.parse(await readFile(path(`batch/${name}-plan-samples.json`), "utf-8"))
  .filter((s) => s.theme === theme && s.drop >= Number(minDrop) && s.best);
const tally = {};
const bump = (k) => (tally[k] = (tally[k] ?? 0) + 1);
const shown = [];
for (const s of samples) {
  const p = probe(s.fen, s.best, s.line);
  if (!p) continue;
  bump(p.mate ? "line mates" : p.capture ? (p.take ? `takes a ${p.take}${p.free ? " (free)" : " (guarded)"}` : "takes (trade/pawn)") : p.check ? "check" : "quiet");
  bump(`net ${p.net === undefined ? "?" : p.net >= 3 ? "3+" : p.net >= 1 ? "1-2" : p.net <= -1 ? "<0" : "0"}`);
  if (shown.length < Number(show)) shown.push(`${s.fen} | played ${s.played} | best ${p.san} | line ${p.lineSan} | drop ${s.drop.toFixed(0)} net ${p.net}`);
}
console.log(theme, samples.length, JSON.stringify(Object.fromEntries(Object.entries(tally).sort((a, b) => b[1] - a[1]))));
for (const line of shown) console.log(line);
await runner.close();
await server.close();
process.exit(0);
