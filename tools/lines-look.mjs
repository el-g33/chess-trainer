// Stockfish's four best lines around every saved slip, for tools/lines-check.mjs: after it (`replies`),
// after their best reply (`defences`) and after the better move (`answers`).
//
//   node tools/lines-look.mjs                    (every slip at depth 12, half an hour; it carries on where it stopped)
//   node tools/lines-look.mjs 16 300 deep.jsonl  (a second opinion: a deeper look at a sample of them)
//
// The second line of each, and your best defences to their reply, also go into batch/slips.json, where the
// app's own looks would have put them.
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";

const root = new URL("../", import.meta.url).pathname;
const [depth, most, name] = [Number(process.argv[2] ?? 12), Number(process.argv[3] ?? Infinity), process.argv[4] ?? "lines.jsonl"];
const out = `${root}batch/${name}`;
const slips = JSON.parse(readFileSync(`${root}batch/${process.env.FROM ?? "slips.json"}`, "utf-8"));
const uci = (m) => (typeof m === "string" ? m : "abcdefgh"[m.from & 7] + ((m.from >> 3) + 1) + "abcdefgh"[m.to & 7] + ((m.to >> 3) + 1) + (m.promotion ? { queen: "q", rook: "r", bishop: "b", knight: "n" }[m.promotion] : ""));
// (castling is saved as the king taking its rook; Stockfish wants the square the king lands on, and stops at anything else)
const standard = (fen, move) => {
  const at = (sq) => {
    const row = fen.split(" ")[0].split("/")[8 - +sq[1]].replace(/\d/g, (d) => " ".repeat(+d));
    return row["abcdefgh".indexOf(sq[0])];
  };
  const [from, to] = [move.slice(0, 2), move.slice(2, 4)];
  const pair = at(from) + at(to);
  return pair === "KR" || pair === "kr" ? `${from}${to > from ? "g" : "c"}${from[1]}` : move;
};
const done = new Set(existsSync(out) ? readFileSync(out, "utf-8").split("\n").filter(Boolean).map((l) => JSON.parse(l).slip) : []);
// (spread out, so a part of them is a fair sample)
const only = process.env.SLIPS?.split(",").map(Number); // (or just these)
const queue = (only ?? slips.map((_, i) => (i * 1777) % slips.length)).slice(0, most).filter((i) => !done.has(i));

function engine() {
  const child = spawn("node", [`${root}node_modules/stockfish/bin/stockfish-19-lite-single.js`], { stdio: ["pipe", "pipe", "ignore"] });
  let rest = "", lines = {}, end, last;
  child.stdout.on("data", (d) => {
    rest += d;
    for (let i; (i = rest.indexOf("\n")) >= 0; rest = rest.slice(i + 1)) {
      const line = rest.slice(0, i);
      const m = / depth (\d+) .*multipv (\d+) score (cp|mate) (-?\d+) .*? pv (.*)/.exec(line);
      if (m && !/bound/.test(line)) lines[m[2]] = { score: { [m[3]]: +m[4] }, line: m[5].trim().split(" ").slice(0, 12).join(" ") };
      if (line.startsWith("bestmove")) end(Object.values(lines));
    }
  });
  child.on("exit", (code) => code && (console.log(`Stockfish stopped: ${last}`), process.exit(1)));
  child.stdin.write(`setoption name MultiPV value ${process.env.WIDE ?? 4}\nsetoption name Hash value 32\n`);
  return { look: (fen, moves) => new Promise((ok) => {
    [lines, end, last] = [{}, ok, `${fen} ${moves.join(" ")}`];
    child.stdin.write(`position fen ${fen}${moves.length ? ` moves ${moves.join(" ")}` : ""}\ngo depth ${depth}\n`);
  }), stop: () => child.kill() };
}

await Promise.all(Array.from({ length: Math.max(1, availableParallelism() - 1) }, async () => {
  const e = engine();
  for (let i; (i = queue.shift()) !== undefined; ) {
    const { fen } = slips[i];
    const [played, best] = [slips[i].played, uci(slips[i].best)].map((m) => standard(fen, m));
    const it = { slip: i, replies: await e.look(fen, [played]), answers: await e.look(fen, [best]) };
    // (the answer the coach talks about: the one in the saved look)
    it.reply = ((process.env.WIDE === "2" ? undefined : slips[i].looks.played?.line) ?? it.replies[0]?.line ?? "").split(" ")[0];
    it.defences = it.reply ? await e.look(fen, [played, it.reply]) : [];
    appendFileSync(out, `${JSON.stringify(it)}\n`);
  }
  e.stop();
}));

// (the app asks for these itself; the scores there are White's, Stockfish's are for the side to move)
if (name === "lines.jsonl") {
  for (const l of readFileSync(out, "utf-8").split("\n").filter(Boolean).map((l) => JSON.parse(l))) {
    const { fen, looks } = slips[l.slip];
    const white = fen.split(" ")[1] === "w";
    const seen = (it, mover) => it && { score: Object.fromEntries(Object.entries(it.score).map(([k, v]) => [k, mover ? v : -v])), line: it.line };
    if (looks.played) looks.played.second = seen(l.replies[1], !white);
    if (looks.better) looks.better.second = seen(l.answers[1], !white);
    if (l.defences[0] && looks.played?.line.split(" ")[0] === l.reply) looks.defend = { ...seen(l.defences[0], white), second: seen(l.defences[1], white) };
  }
  writeFileSync(`${root}batch/slips.json`, JSON.stringify(slips));
}
