// Learns what each thing in src/ledger.ts is worth from Stockfish's own scores
// (batch/evals, not committed): the quiet positions of every reviewed game, and
// a straight-line fit. A fifth of the games are kept back to check it on.
// Run it as tools/batchReview.ts is run, from the project folder.

import { readFileSync, readdirSync } from "node:fs";
import { Chess } from "chessops/chess";
import { parseFen } from "chessops/fen";
import { opposite } from "chessops/util";

import { TERMS, totals } from "../src/ledger";

const FOLDER = "batch/evals/";
const rows: { game: number; cp: number; x: number[] }[] = [];
readdirSync(FOLDER).forEach((file, game) => {
  for (const [fen, look] of JSON.parse(readFileSync(FOLDER + file, "utf8")).evals) {
    if (look.score.cp === undefined || Math.abs(look.score.cp) > 700 || !look.best) continue;
    const position = Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
    if (position.isCheck() || position.board.get(look.best.to)?.color === opposite(position.turn)) continue;
    const sum = totals(position, "white");
    rows.push({ game, cp: look.score.cp, x: [position.turn === "white" ? 1 : -1, ...TERMS.map((t) => sum[t])] });
  }
});
const names = ["toMove", ...TERMS];
const n = names.length;
const learn = rows.filter((r) => r.game % 5 !== 0);
const held = rows.filter((r) => r.game % 5 === 0);
const spread = names.map((_, i) => Math.sqrt(learn.reduce((s, r) => s + r.x[i] ** 2, 0) / learn.length) || 1);
// ridge regression, by elimination
const a = names.map((_, i) => [...names.map((__, j) => learn.reduce((s, r) => s + (r.x[i] * r.x[j]) / (spread[i] * spread[j]), 0) + (i === j ? 30 : 0)), learn.reduce((s, r) => s + (r.x[i] * r.cp) / spread[i], 0)]);
for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (j !== i) { const f = a[j][i] / a[i][i]; for (let k = i; k <= n; k++) a[j][k] -= f * a[i][k]; }
const weights = names.map((_, i) => a[i][n] / a[i][i] / spread[i]);
const mean = held.reduce((s, r) => s + r.cp, 0) / held.length;
const off = held.reduce((s, r) => s + (r.cp - r.x.reduce((t, v, i) => t + v * weights[i], 0)) ** 2, 0);
console.log(`${rows.length} positions; explains ${Math.round(100 * (1 - off / held.reduce((s, r) => s + (r.cp - mean) ** 2, 0)))}% of the score in games it hasn't seen`);
names.forEach((name, i) => console.log(name.padEnd(12), weights[i].toFixed(1)));
