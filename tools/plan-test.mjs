// Lesson plan stress test on a player's reviewed games:
//   node tools/plan-test.mjs <name>
// Prints the diagnosis over all the games and over rolling windows of 30, and
// keeps every slip with its theme in batch/<name>-plan-samples.json.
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
const { diagnose, buildPlan, FOCUS_WORDS, THEME_WORDS } = await runner.import("/src/plan.ts");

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
  if (g) games.push({ ...g, end: raw.end_time, speed: raw.time_class });
}
games.sort((a, b) => b.end - a.end); // newest first

const fmt = (d) => {
  const lines = [`${d.games} games: ${d.results.win} won, ${d.results.draw} drawn, ${d.results.loss} lost`];
  lines.push("Per game: " + Object.entries(d.perGame).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(", "));
  lines.push(`Clearly winning in ${d.winning}, didn't win ${d.thrown}: ` + Object.entries(d.thrownHow).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", "));
  if (d.timeTroubleGames !== undefined) lines.push(`Time trouble in ${d.timeTroubleGames} games`);
  lines.push("Openings: " + d.openings.filter((o) => o.games >= 5).map((o) => `${o.name} ${o.games}g ${(o.score * 100).toFixed(0)}% chance@10 ${o.chance?.toFixed(0)}`).join(" | "));
  lines.push((d.close ? "[CLOSE] " : "") + "Priorities: " + d.priorities.map((p) => `${p.focus}${p.detail ? ` (${p.detail})` : ""} ${p.cost.toFixed(3)} [${p.metric}: ${p.value.toFixed(2)}]`).join(" > "));
  return lines.join("\n");
};

console.log("== ALL GAMES\n" + fmt(diagnose(games)));
for (const speed of ["daily", "rapid", "blitz", "bullet"]) {
  const some = games.filter((g) => g.speed === speed);
  if (some.length >= 20) console.log(`\n== ${speed.toUpperCase()} only\n` + fmt(diagnose(some)));
}
console.log("\n== ROLLING 30 (newest first, step 10): top three");
for (let i = 0; i + 30 <= games.length; i += 10) {
  const d = diagnose(games.slice(i, i + 30));
  const date = new Date(games[i].end * 1000).toISOString().slice(0, 10);
  console.log(`${date}  ${d.close ? "~" : " "}` + d.priorities.slice(0, 3).map((p) => `${p.focus}${p.detail ? `(${p.detail})` : ""} ${p.cost.toFixed(2)}`).join("  >  "));
}
{
  const last = games.slice(0, 30);
  const d = diagnose(last);
  const quiet = d.perGame["missed-other"] ?? 0;
  const plan = buildPlan(d, "first", undefined, quiet);
  console.log("== PLAN FROM THE LAST 30");
  console.log(JSON.stringify({ weeks: plan.weeks, next: plan.next }, null, 1));
}
await writeFile(path(`batch/${name}-plan-samples.json`), JSON.stringify(samples));
console.log(`\n${samples.length} slips kept in batch/${name}-plan-samples.json`);
await runner.close();
await server.close();
process.exit(0);
