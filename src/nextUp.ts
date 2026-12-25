// Home's "Today's training": of everything your checked games show, the thing
// that costs you most often, at whichever time control it does. What you've
// trained in the last few days waits, so the next one gets its turn.

import type { StatRow } from "./yourStats";

export interface Shown {
  speed: string; // "Blitz"
  games: number; // checked games behind the rows
  rows: StatRow[];
  missed?: number; // games where they slipped and you gave the chance back
}

export interface NextUp {
  speed: string;
  row?: StatRow; // (none: Did they slip?)
  why: string; // "Forks caught you out in 9 of your last 50 blitz games"
}

const SLIPS = "slips"; // Did they slip?, as its sets are kept
const REST_DAYS = 3; // trained this lately: the others first
const LEAST = 3; // games it has to show up in
const PIECE: Record<string, string> = { queen: "your queen", rook: "a rook", bishop: "a bishop", knight: "a knight" };
const CAUGHT: Record<string, string> = {
  fork: "Forks", pin: "Pins", discovered: "Discovered attacks", backrank: "Back-rank mates", mate: "Checkmates",
};

function whyOf(row: StatRow, count: number, shown: Shown): string | undefined {
  const where = `in ${count} of your last ${shown.games} ${shown.speed.toLowerCase()} games`;
  const key = row.train?.key ?? "";
  if (row.key === "tactics") return CAUGHT[key] && `${CAUGHT[key]} caught you out ${where}`;
  if (row.key === "loose") return PIECE[key.slice(6)] && `You left ${PIECE[key.slice(6)]} loose ${where}`;
  if (row.key === "free") return `You missed something free ${where}`;
  if (row.key === "won") return `You were winning, but didn't win, ${where}`;
  if (row.key === "opening") return `${row.answer.replace(/ \((White|Black)\): you score /, ": you score ")} in ${shown.speed.toLowerCase()}`;
  return undefined;
}

/** What to train next, or nothing when your games show nothing to work on (or it's all
 *  been trained lately). `course`: is there a course, with lessons to do, for this opening? */
export function nextUp(all: Shown[], trains: { date: string; key: string }[], now: number, course: (opening: string) => boolean = () => false): NextUp | undefined {
  const lately = new Set(trains.filter((t) => now - Date.parse(t.date) < REST_DAYS * 86_400_000).map((t) => t.key));
  const found: (NextUp & { key: string; share: number })[] = [];
  const openings: NextUp[] = [];
  for (const shown of all) {
    if (shown.missed && shown.missed >= LEAST && !lately.has(SLIPS)) {
      found.push({ speed: shown.speed, key: SLIPS, share: shown.missed / shown.games,
        why: `They slipped, and you missed the chance, in ${shown.missed} of your last ${shown.games} ${shown.speed.toLowerCase()} games` });
    }
    for (const row of shown.rows) {
      if (row.tone !== "bad" && row.tone !== "mid") continue;
      const count = new Set(row.games.map((g) => g.id)).size;
      const why = whyOf(row, count, shown);
      if (!why || count < LEAST) continue;
      const next = { speed: shown.speed, row, why };
      if (row.key === "opening") {
        if (course(row.answer)) openings.push(next);
      } else if (row.train && !lately.has(row.train.key)) found.push({ ...next, key: row.train.key, share: count / shown.games });
    }
  }
  // (your slips first; once they've been trained, a course for the opening that lets you down)
  const best = found.sort((a, b) => b.share - a.share)[0];
  return best ? { speed: best.speed, ...(best.row ? { row: best.row } : {}), why: best.why } : openings[0];
}
