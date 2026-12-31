// Puts every reason the coach gives for the saved slips to Stockfish's four best lines (tools/linesCheck.ts), and
// counts the reasons that only hold in its first line, or in none.
//
//   node tools/lines-check.mjs [deep.jsonl]     (needs batch/lines.jsonl: node tools/lines-look.mjs; details in batch/lines-check.json)
//
// Fails when more than 10% of the headlines don't hold in at least half of the lines, or are true whichever move you play.
import { fork } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url).pathname;
const lines = (await readFile(`${root}batch/${process.argv[2]?.endsWith("jsonl") ? process.argv[2] : process.env.LINES ?? "lines.jsonl"}`, "utf-8")).split("\n").filter((l) => l.endsWith("}")).map((l) => JSON.parse(l));

if (process.send) {
  const [k, n] = process.argv[2].split("/").map(Number);
  const { createServer, createServerModuleRunner } = await import("vite");
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  const server = await createServer({ root, appType: "custom", logLevel: "error", server: { middlewareMode: true, hmr: false, ws: false } });
  const { holds } = await createServerModuleRunner(server.environments.ssr, { hmr: false }).import("/tools/linesCheck.ts");
  const slips = JSON.parse(await readFile(`${root}batch/${process.env.FROM ?? "slips.json"}`, "utf-8"));
  const found = lines.filter((_, i) => i % n === k).flatMap((l) => holds(slips[l.slip], l).map((h) => ({ slip: l.slip, rating: slips[l.slip].rating, ...h })));
  await server.close();
  process.send(found, () => process.exit(0));
} else {
  const parts = Math.min(4, availableParallelism());
  const all = (await Promise.all(Array.from({ length: parts }, (_, k) => new Promise((done, failed) => {
    const child = fork(fileURLToPath(import.meta.url), [`${k}/${parts}`], { env: { ...process.env, LINES: process.argv[2] ?? "lines.jsonl" } });
    let it;
    child.on("message", (m) => (it = m));
    child.on("exit", () => (it ? done(it) : failed(new Error(`part ${k} stopped early`))));
  })))).flat();
  const kinds = {};
  for (const h of all) ((kinds[`${h.asked} ${h.claim}`] ??= {})[h.verdict] ??= []).push(h);
  console.log(`${lines.length} slips, ${all.length} reasons put to Stockfish's level lines`);
  for (const [kind, by] of Object.entries(kinds).sort((x, y) => Object.values(y[1]).flat().length - Object.values(x[1]).flat().length))
    console.log(`  ${kind.padEnd(44)} ${["holds", "most", "few", "none", "anyway"].map((v) => `${v} ${by[v]?.length ?? 0}`).join("  ")}`);
  const heads = all.filter((h) => h.asked === "why");
  const wrong = heads.filter((h) => !["holds", "most"].includes(h.verdict)).length;
  console.log(`Headlines that don't hold: ${wrong} of ${heads.length} (${((100 * wrong) / heads.length).toFixed(1)}%)`);
  if (wrong > heads.length * 0.1) process.exitCode = 1;
  await writeFile(`${root}batch/lines-check.json`, JSON.stringify(all));
}
