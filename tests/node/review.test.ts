// Move ratings: every move of the recorded games (tests/review-cases.json,
// with Stockfish's results stored) rated by src/review.ts, compared with the
// known-good ratings and texts in tests/golden/review.json.
import { readFile, writeFile } from "node:fs/promises";

import { normalizeMove } from "chessops/chess";
import type { NormalMove } from "chessops/types";
import { parseUci } from "chessops/util";

import type { Score } from "../../src/coach";
import { Analyser, type DeepMove } from "../../src/analyser";
import { Game } from "../../src/game";
import { addMisses, fenOf, reviewMove, type Evaluation } from "../../src/review";
import cases from "../review-cases.json";

interface CaseEval {
  score: Score;
  best?: string;
  second?: string;
  secondScore?: Score;
}

const GOLDEN = new URL("../golden/review.json", import.meta.url);

export default async function run({ update }: { update: boolean }) {
  const now: string[][] = [];
  for (const data of cases.games) {
    const game = new Game();
    for (const uci of data.moves) game.play(parseUci(uci) as NormalMove);
    const evals = new Map<string, Evaluation>();
    for (let ply = 0; ply <= game.length; ply++) {
      const position = game.positionAt(ply);
      const fen = game.fenAt(ply);
      const raw = (cases.evals as Record<string, CaseEval>)[fen];
      if (!raw) continue;
      const move = (uci?: string) => (uci ? (normalizeMove(position, parseUci(uci)!) as NormalMove) : undefined);
      evals.set(fen, { score: raw.score, best: move(raw.best), second: move(raw.second), secondScore: raw.secondScore });
    }
    const reviews = addMisses(game.moves.map((played, i) => reviewMove(game.positionAt(i), played.move, evals)));
    now.push(reviews.map((r, i) => `${game.moves[i].san}: ${r ? `[${r.rating}] ${r.text}` : "none"}`));
  }
  if (update) await writeFile(GOLDEN, JSON.stringify(now, null, 1));
  const golden: string[][] = JSON.parse(await readFile(GOLDEN, "utf-8"));
  const failures: string[] = [];
  let checks = 0;
  now.forEach((moves, g) => moves.forEach((line, m) => {
    checks++;
    const want = golden[g]?.[m];
    if (line !== want) failures.push(`Game ${g + 1}, move ${m + 1}:\nWANT: ${want}\nGOT:  ${line}`);
  }));
  // Two suspicious moves in a row share a position: the same results whichever has its closer look first
  const looked = await Promise.all([[0, 1, 2], [2, 1, 0], [1, 2, 0]].map(closerLooks));
  looked.forEach((result, i) => {
    checks++;
    if (result !== looked[0]) failures.push(`Closer looks in another order (${i}):\nWANT: ${looked[0]}\nGOT:  ${result}`);
  });
  return { name: "Move ratings (known-good)", checks, failures };
}

/** Three moves' closer looks in this order, by a made-up Stockfish: what's kept, and the ratings. */
async function closerLooks(order: number[]): Promise<string> {
  const game = new Game();
  for (const uci of ["g2g4", "f7f6", "a2a3"]) game.play(parseUci(uci) as NormalMove);
  // (a quick look, a closer one and the look at the move that led there never quite agree)
  const quick = [30, 60, 150, 40], own = [30, 150, 260, 90], played = [-160, 210, 20];
  const best = ["d2d4", "d7d5", "e2e4", "e7e5"], first = ["e2e4", "e7e5", "d2d4", "d7d5"];
  const ply = (fen: string) => [0, 1, 2, 3].findIndex((p) => fenOf(game.positionAt(p)) === fen);
  const engine = {
    newGame: async () => {},
    analyse: async (fen: string, _time: number, _lines: number, only?: string[], depth = 0) => {
      const p = ply(fen);
      return [{ cp: only ? played[p] : depth < 16 ? quick[p] : own[p], pv: [only ? only[0] : depth < 16 ? first[p] : best[p]] }];
    },
  };
  const analyser = new Analyser(() => {});
  const work = (job: object) => (analyser as unknown as { do(engine: object, job: object): Promise<void> }).do(engine, job);
  for (let p = 0; p <= 3; p++) await work({ kind: "eval", position: game.positionAt(p), fens: [fenOf(game.positionAt(p))] });
  for (const i of order) {
    const move: DeepMove = { before: game.positionAt(i), move: game.moves[i].move as NormalMove, after: game.positionAt(i + 1) };
    const own = () => work({ kind: "deep", position: move.before, fens: [fenOf(move.before)] });
    if (i % 2) await own();
    await work({ kind: "move", move, fens: [] });
    if (!(i % 2)) await own();
  }
  const kept = [0, 1, 2, 3].map((p) => analyser.evals.get(fenOf(game.positionAt(p))));
  const rated = game.moves.map((m, i) => reviewMove(game.positionAt(i), m.move as NormalMove, analyser.evals));
  return JSON.stringify([kept, rated.map((r) => [r?.rating, r?.loss])]);
}
