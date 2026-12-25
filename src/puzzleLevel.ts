// How hard the puzzles in a training set are: around the players you meet, then
// nudged by how your sets go. The puzzles carry Lichess ratings, which run
// higher than chess.com's, so a chess.com rating is moved onto that scale first.

export interface Met { rating: number; chesscom: boolean } // an opponent of yours
export interface SetResult { puzzles: [number, number] } // right, of how many

const USUAL = 1050; // (no opponents to go by)
const STEP = 50; // a set that went very well or badly moves the next one this much...
const MOST = 300; // ...and this far at most

/** A chess.com rating as Lichess would put it, roughly: the gap is widest for newer players and closes higher up. */
export const onLichess = (rating: number) => rating + Math.max(0, 350 - Math.max(0, rating - 1000) / 5);

/** The puzzle rating to aim for. `met`: your latest opponents; `sets`: your training sets, oldest first. */
export function puzzleTarget(met: Met[], sets: SetResult[]): number {
  const ratings = met.map((m) => (m.chesscom ? onLichess(m.rating) : m.rating)).sort((a, b) => a - b);
  let nudge = 0;
  for (const { puzzles: [right, total] } of sets) {
    if (total < 4) continue;
    if (right / total >= 0.8) nudge += STEP;
    else if (right / total <= 0.4) nudge -= STEP;
    nudge = Math.max(-MOST, Math.min(MOST, nudge));
  }
  return Math.max(500, Math.min(1950, Math.round((ratings[ratings.length >> 1] ?? USUAL) + nudge)));
}

/** The puzzles nearest that rating: those within 150 of it, or the nearest `least` when there are few. */
export function nearRating<T>(rows: T[], ratingOf: (row: T) => number, target: number, least: number): T[] {
  const away = (row: T) => Math.abs(ratingOf(row) - target);
  const sorted = [...rows].sort((a, b) => away(a) - away(b));
  return sorted.filter((row, i) => i < least || away(row) <= 150);
}
