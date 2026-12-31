// Asks of every sentence the coach says about the saved slips whether it holds on the board (tools/factCheck.ts): is it
// possible, is it this move that does it, was it so already, does the move played do it too, has it been said?
//
//   node tools/fact-check.mjs [file]     (default batch/slips.json; everything it found goes to batch/fact-check.json)
import { fork } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url).pathname;
const file = process.argv[2] ?? `${root}batch/slips.json`;
if (!existsSync(file)) {
  console.log(`No saved slips at ${file}.`);
  process.exit(1);
}
const LIMIT = 0.3; // (per cent of slips with a sentence that doesn't hold: more, and the check fails)
const READ = 88; // (per cent of the sentences it has to be able to read)

if (process.send) {
  // one part of the slips
  const [k, n] = process.argv[3].split("/").map(Number);
  const { createServer, createServerModuleRunner } = await import("vite");
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  const server = await createServer({ root, appType: "custom", logLevel: "error", server: { middlewareMode: true, hmr: false, ws: false } });
  const runner = createServerModuleRunner(server.environments.ssr, { hmr: false });
  const { checkFacts } = await runner.import("/tools/factCheckSlips.ts");
  const it = { found: [], unread: [], broken: [], read: 0, idle: 0 };
  JSON.parse(await readFile(file, "utf-8")).forEach((slip, i) => {
    if (i % n !== k) return;
    try {
      const { found, read, unread, idle } = checkFacts(slip);
      it.found.push(...found.map((f) => ({ slip: i, fen: slip.fen, played: slip.played, better: slip.best, ...f })));
      it.unread.push(...unread);
      it.read += read;
      it.idle += idle;
    } catch (error) {
      it.broken.push(`${slip.fen} ${slip.played}: ${error.message}`);
    }
  });
  await server.close();
  process.send(it, () => process.exit(0));
} else {
  const parts = Math.min(4, availableParallelism());
  const all = await Promise.all(Array.from({ length: parts }, (_, k) => new Promise((done, failed) => {
    const child = fork(fileURLToPath(import.meta.url), [file, `${k}/${parts}`]);
    let it;
    child.on("message", (m) => (it = m));
    child.on("exit", () => (it ? done(it) : failed(new Error(`part ${k} stopped early`))));
  })));
  const [found, unread, broken] = ["found", "unread", "broken"].map((key) => all.flatMap((p) => p[key]));
  const [read, idle] = ["read", "idle"].map((key) => all.reduce((sum, p) => sum + p[key], 0));
  const slips = JSON.parse(await readFile(file, "utf-8")).length;
  const share = (n, of) => `${n} of ${of} (${((100 * n) / Math.max(of, 1)).toFixed(1)}%)`;
  const wrong = new Set(found.map((f) => f.slip)).size;
  console.log(`${slips} slips. Sentences that claim something: ${read + unread.length}, read ${share(read, read + unread.length)}; ${idle} more claim nothing.`);
  console.log(`Slips with a sentence that doesn't hold: ${share(wrong, slips)}`);
  const kinds = {};
  for (const f of found) (kinds[`${f.problem}: ${f.claim}`] ??= []).push(f);
  for (const [kind, list] of Object.entries(kinds).sort((a, b) => b[1].length - a[1].length)) {
    console.log(`  ${kind} (${list.length})`);
    for (const f of list.slice(0, 3)) console.log(`    slip ${f.slip}: "${f.text}" ${f.why}`);
  }
  if (broken.length) console.log(`\n${broken.length} broke:\n${broken.slice(0, 5).join("\n")}`);
  await writeFile(`${root}batch/fact-check.json`, JSON.stringify({ found, unread }));
  const failed = wrong > (LIMIT / 100) * slips || read < (READ / 100) * (read + unread.length) || broken.length;
  if (failed) console.log("\nFAILED");
  process.exit(failed ? 1 : 0);
}
