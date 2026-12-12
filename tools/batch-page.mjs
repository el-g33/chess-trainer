// The batch reviewer's page data: your moves that open a coach card, from
// batch/<name>-review*.json, into <out>/moments.json for the Coach Check page.
//   node tools/batch-page.mjs <name> <out folder> [one review file]
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";

const name = (process.argv[2] ?? "").toLowerCase();
const out = process.argv[3];
if (!name || !out) throw new Error("Usage: node tools/batch-page.mjs <name> <out folder>");
const folder = new URL("../batch/", import.meta.url);
// (the newest file first: a game reviewed again keeps its latest words)
const { statSync } = await import("node:fs");
const only = process.argv[4]; // just this one file, e.g. "<name>-review.json"
const files = (await readdir(folder)).filter((f) => (only ? f === only : f.startsWith(`${name}-review`) && f.endsWith(".json")))
  .sort((a, b) => statSync(new URL(b, folder)).mtimeMs - statSync(new URL(a, folder)).mtimeMs);
const games = [];
const seen = new Set();
for (const file of files) {
  for (const game of JSON.parse(await readFile(new URL(file, folder), "utf-8"))) {
    if (!seen.has(game.id)) games.push(game); // (a game reviewed in two runs counts once)
    seen.add(game.id);
  }
}
games.sort((a, b) => b.date.localeCompare(a.date));
const moments = [];
games.forEach((game, g) => {
  for (const m of game.moments) {
    if (m.mover !== game.user || !m.card) continue;
    moments.push({
      id: `${game.id}-${m.ply}`, g, move: m.move, rating: m.rating, best: m.best, second: m.second,
      sb: m.scoreBefore, sa: m.scoreAfter, ss: m.secondScore, cb: m.chanceBefore, ca: m.chanceAfter,
      bubble: m.bubble, card: m.card, fen: m.fenBefore, uci: m.uci, bestUci: m.bestUci, reply: m.reply,
      ...(m.better ? { better: m.better, tier: m.tier } : {}),
    });
  }
});
const slim = games.map(({ id, url, white, black, user, result, date, speed, opening }) => ({ id, url, white, black, user, result, date, speed, opening }));
await mkdir(out, { recursive: true });
await writeFile(`${out}/moments.json`, JSON.stringify({ name, made: new Date().toISOString(), games: slim, moments }));
console.log(`${moments.length} moments from ${games.length} games`);
