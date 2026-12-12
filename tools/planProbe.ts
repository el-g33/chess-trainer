// Probes for the lesson plan stress test: what the unexplained misses are.
import { Chess } from "chessops/chess";
import { parseFen } from "chessops/fen";
import { makeSan } from "chessops/san";
import type { NormalMove } from "chessops/types";
import { parseUci } from "chessops/util";

import { forkOf, freeTake, playLine } from "../src/tactics";

export interface Probe { capture: boolean; check: boolean; take?: string; free?: boolean; net?: number; mate?: boolean; san?: string; fork: boolean; lineSan: string }

export function probe(fen: string, best: string, line?: string): Probe | null {
  const setup = parseFen(fen);
  if (setup.isErr) return null;
  const pos = Chess.fromSetup(setup.value);
  if (pos.isErr) return null;
  const before = pos.value;
  const move = parseUci(best) as NormalMove | undefined;
  if (!move || !before.isLegal(move)) return null;
  const san = makeSan(before, move);
  const take = freeTake(before, move);
  const outcome = playLine(before, line, before.turn, 8);
  // the line in SAN, to read
  const words: string[] = [];
  const walk = before.clone();
  for (const uci of (line ?? "").split(" ").slice(0, 8)) {
    const m = parseUci(uci) as NormalMove | undefined;
    if (!m || !walk.isLegal(m)) break;
    words.push(makeSan(walk, m));
    walk.play(m);
  }
  return {
    capture: !!before.board.get(move.to), check: san.includes("+"), san,
    take: take?.victim, free: take?.free, net: outcome?.net, mate: outcome?.mate, fork: !!forkOf(before, move), lineSan: words.join(" "),
  };
}
