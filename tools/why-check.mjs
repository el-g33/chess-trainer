// Runs the coach's reasons over saved slips and counts the ones that aren't reasons.
//
//   node tools/why-check.mjs [file]     (default batch/slips.json; everything it found goes to batch/why-check.json)
import { readFile, writeFile } from "node:fs/promises";
import { createServer, createServerModuleRunner } from "vite";

const root = new URL("../", import.meta.url).pathname;
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const server = await createServer({ root, appType: "custom", logLevel: "error", server: { middlewareMode: true, hmr: false, ws: false } });
const runner = createServerModuleRunner(server.environments.ssr, { hmr: false });
const { check } = await runner.import("/tools/whyCheck.ts");

const slips = JSON.parse(await readFile(process.argv[2] ?? `${root}batch/slips.json`, "utf-8"));
const all = [];
const broken = [];
for (const slip of slips) {
  try {
    all.push(...check(slip));
  } catch (error) {
    broken.push(`${slip.fen} ${slip.played}: ${error.message}`);
  }
}
const LIMIT = 1; // (per cent: more silent answers than this, and the check fails)
let silent = false;
const share = (n, of) => `${n} of ${of} (${((100 * n) / Math.max(of, 1)).toFixed(1)}%)`;
for (const asked of ["why", "bestWhy"]) {
  const list = all.filter((c) => c.asked === asked);
  console.log(`\n== ${asked === "why" ? "Why? on the move played" : "Show best, Why?"}: ${list.length}`);
  console.log(`  says nothing: ${share(list.filter((c) => c.empty).length, list.length)}`);
  if (list.filter((c) => c.empty).length > (LIMIT / 100) * list.length) silent = true;
  console.log(`  words but no drawing: ${share(list.filter((c) => !c.empty && !c.drawn).length, list.length)}`);
  console.log(`  about their reply, when the reason is in the better move: ${share(list.filter((c) => c.wrong).length, list.length)}`);
  console.log(`  says nothing when it's their slip: ${share(list.filter((c) => c.theirsEmpty).length, list.length)}`);
  console.log(`  a second tap that adds nothing: ${share(list.filter((c) => c.again).length, list.length)}`);
  if (list.some((c) => c.again)) silent = true;
  console.log(`  formula complete: ${share(list.filter((c) => !c.formula.missing.length && !c.formula.soft).length, list.length)}; true of many moves: ${list.filter((c) => c.formula.soft && !c.formula.missing.length).length}`);
  const blanks = {};
  for (const c of list) for (const b of c.formula.missing) blanks[b] = (blanks[b] ?? 0) + 1;
  console.log(`  blanks left: ${Object.entries(blanks).map(([b, n]) => `${b} ${n}`).join(", ") || "none"}`);
  const ideas = {};
  for (const c of list) {
    const i = (ideas[c.id] ??= { n: 0, empty: 0, undrawn: 0, blank: 0 });
    i.n++;
    if (c.empty) i.empty++;
    else if (!c.drawn) i.undrawn++;
    if (c.formula.missing.length) i.blank++;
  }
  console.log("  by idea: (how many / says nothing / no drawing / formula has a blank)");
  for (const [id, i] of Object.entries(ideas).sort((a, b) => b[1].empty + b[1].blank - a[1].empty - a[1].blank).slice(0, 16)) console.log(`    ${id.padEnd(12)} ${i.n} / ${i.empty} / ${i.undrawn} / ${i.blank}`);
}
// Why? is about the move played, Show best about the better one: they mustn't say the same.
const plain = (words) => words.replace(/^(Only a small difference|The game turned here)\. |^Prophylaxis: /, "").toLowerCase();
const pairs = {};
for (const c of all) (pairs[`${c.fen} ${c.played}`] ??= {})[c.asked] = c.shows.map(plain);
const twice = Object.values(pairs).filter((p) => p.why && p.bestWhy && p.why.includes(p.bestWhy[0])).length;
console.log(`\nWhy? and Show best say the same: ${share(twice, Object.keys(pairs).length)}`);
if (twice > 0.02 * Object.keys(pairs).length) silent = true;
if (broken.length) console.log(`\n${broken.length} broke:\n${broken.slice(0, 5).join("\n")}`);
await writeFile(`${root}batch/why-check.json`, JSON.stringify(all));
await server.close();
if (silent) console.log(`\nFAILED: more than ${LIMIT}% say nothing, a second tap says the same again, or Why? says what Show best does.`);
process.exit(broken.length || silent ? 1 : 0);
