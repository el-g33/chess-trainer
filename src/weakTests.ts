// Tests aimed at your weak spots: what keeps happening in your games, turned
// into a set of positions (Lichess puzzles on the same idea, and positions from
// your own games), timed at the pace of the time control you play. Pure: the
// screen is src/app/tests.ts.

import type { Theme } from "./plan";

export type Group = "loose" | "forks" | "mates" | "tactics" | "yours";

export const GROUP_WORDS: Record<Group, string> = {
  loose: "Loose pieces",
  forks: "Forks",
  mates: "Checkmates",
  tactics: "Pins, skewers and discoveries",
  yours: "From your own games",
};

/** What the coach says as each position comes up: the idea to look for. */
export const GROUP_CUES: Record<Group, string> = {
  loose: "Something is loose. Find it.",
  forks: "Look for a fork: one piece hitting two things.",
  mates: "There's a checkmate here.",
  tactics: "Look for a pin, a skewer or a discovered attack.",
  yours: "This one went wrong in your game. Find a better move.",
};

/** The Lichess puzzle themes for each group. */
export const GROUP_PUZZLES: Record<Exclude<Group, "yours">, string[]> = {
  loose: ["hangingPiece"],
  forks: ["fork"],
  mates: ["mateIn1", "mateIn2", "backRankMate"],
  tactics: ["pin", "skewer", "discoveredAttack"],
};

/** Which group a slip in your games belongs to (your pieces left loose, and theirs not taken, are both "loose"). */
export const GROUP_OF: Partial<Record<Theme, Exclude<Group, "yours">>> = {
  hung: "loose", pawn: "loose", "missed-free": "loose",
  fork: "forks", "missed-fork": "forks",
  mated: "mates", "missed-mate": "mates",
  "missed-tactic": "tactics",
};

/** Seconds a position, at your pace (null: untimed). The quick-fire test halves it. */
export function secondsFor(speed: string): number | null {
  return ({ Bullet: 15, Blitz: 30, Rapid: 60, Classical: 90 } as Record<string, number>)[speed] ?? null;
}

export type TestKind = "weekly" | "quick" | Exclude<Group, "yours">;

export interface TestResult {
  date: string; // ISO
  speed: string;
  kind: TestKind;
  right: number;
  total: number;
  groups: Partial<Record<Group, [right: number, total: number]>>;
}

/** The groups a test is made of, weakest first: your habits (most games first), with the
 *  group you did worst in last time moved to the front. */
export function groupsFor(habits: { theme: Theme; games: number }[], last?: TestResult): Exclude<Group, "yours">[] {
  const order: Exclude<Group, "yours">[] = [];
  for (const habit of habits) {
    const group = GROUP_OF[habit.theme];
    if (group && !order.includes(group)) order.push(group);
  }
  for (const group of ["loose", "forks", "tactics", "mates"] as const) if (!order.includes(group)) order.push(group);
  const worst = weakest(last);
  if (worst && worst !== "yours") order.sort((a, b) => Number(b === worst) - Number(a === worst));
  return order;
}

/** The group you got least of right (as a share; ties: the bigger group). */
export function weakest(result?: TestResult): Group | undefined {
  if (!result) return undefined;
  const ranked = (Object.entries(result.groups) as [Group, [number, number]][])
    .filter(([, [right, total]]) => total > 0 && right < total)
    .sort((a, b) => a[1][0] / a[1][1] - b[1][0] / b[1][1] || b[1][1] - a[1][1]);
  return ranked[0]?.[0];
}

/** How many of each go into a test of 10: the two weakest groups (4 and 3), then 3 of your own
 *  positions; with fewer of your own, the rest are puzzles. A test on one group: 6 of it. */
export function testPlan(kind: TestKind, groups: Exclude<Group, "yours">[], yours: number): [Group, number][] {
  if (kind !== "weekly" && kind !== "quick") return [[kind, 6]];
  const own = Math.min(3, yours);
  const plan: [Group, number][] = [[groups[0], 4 + (3 - own > 1 ? 1 : 0)], [groups[1], 3 + (3 - own > 0 ? 1 : 0) + (3 - own > 2 ? 1 : 0)]];
  if (own) plan.push(["yours", own]);
  return plan;
}

/** The coach's words after a test. */
export function testWords(result: TestResult, before?: TestResult): string {
  const parts = [`${result.right} of ${result.total}.`];
  if (before && before.total === result.total) {
    parts[0] = `${result.right} of ${result.total}, ${result.right > before.right ? `up from ${before.right}` : result.right < before.right ? `down from ${before.right}` : "the same as"} last time.`;
  }
  const worst = weakest(result);
  if (!worst) parts.push("Every one right. Well done!");
  else if (worst === "yours") parts.push("The positions from your own games were the hardest: they come back in Your mistakes.");
  else parts.push(`${GROUP_WORDS[worst]} come first in your next test. The ones you missed go into Your mistakes.`);
  return parts.join(" ");
}

/** Is the weekly test due: none in the last 7 days at this time control? */
export function weeklyDue(results: TestResult[], speed: string, now = Date.now()): boolean {
  const last = results.filter((r) => r.kind === "weekly" && r.speed === speed).sort((a, b) => b.date.localeCompare(a.date))[0];
  return !last || now - Date.parse(last.date) >= 7 * 86_400_000;
}

/** The last test of this kind at this time control (for "up from 5 last time"). */
export function lastTest(results: TestResult[], speed: string, kind: TestKind): TestResult | undefined {
  return results.filter((r) => r.kind === kind && r.speed === speed).sort((a, b) => b.date.localeCompare(a.date))[0];
}
