// How you're doing: your checked games, one time control at a time (bullet
// slips and rapid slips have different causes), your latest games against the
// ones before. Blunders, mistakes and tactics missed a game, where in the game
// the slips come, and what keeps happening. Made from the background checks
// (src/app/gameChecks.ts), so nothing here runs Stockfish.

import type { GameCheck } from "./openingStory";
import type { Phase, Theme } from "./plan";

export type Speed = "Bullet" | "Blitz" | "Rapid" | "Classical" | "Daily" | "Untimed";
export const SPEEDS: Speed[] = ["Bullet", "Blitz", "Rapid", "Classical", "Daily", "Untimed"];

export const RECENT = 30; // your latest games, the ones the coach talks about
export const EARLIER = 10; // games before those needed to compare with
const BLUNDER = 20; // a slip that drops your winning chance more than this is a blunder (as in the review)

const OWN: ReadonlySet<Theme> = new Set(["hung", "fork", "pawn", "mated", "lost-other"]);
const BASICS: ReadonlySet<Theme> = new Set(["hung", "fork", "pawn", "mated", "missed-mate", "missed-free", "missed-fork"]);
const TACTICS: ReadonlySet<Theme> = new Set(["missed-free", "missed-fork", "missed-tactic", "missed-mate"]);

/** What keeps happening, as the coach says it. */
export const HABIT_WORDS: Record<Theme, string> = {
  hung: "a piece left where it could be taken",
  fork: "walking into a fork",
  pawn: "a pawn left to be taken",
  mated: "walking into a checkmate",
  "missed-mate": "a checkmate missed",
  "lost-other": "a quieter slip",
  "missed-free": "a loose piece of theirs not taken",
  "missed-fork": "a fork missed",
  "missed-tactic": "a tactic missed that won material",
  "missed-other": "a quieter chance missed",
};

/** The time controls as pictures (Home's tiles, Game history's filter), untimed games last. */
export const SPEED_PICTURES: { speed: Speed; ico: string }[] = [
  { speed: "Bullet", ico: "bullet" }, { speed: "Blitz", ico: "blitz" }, { speed: "Rapid", ico: "rapid" },
  { speed: "Daily", ico: "sunrise" }, { speed: "Classical", ico: "hourglass" }, { speed: "Untimed", ico: "infinity" },
];

export interface DoingGame {
  id: string;
  date: string; // ISO
  speed: Speed;
  result: "win" | "draw" | "loss";
}

/** A game's time control, from how it was played: its source's word, else the
 *  clock (kept with the game, or in its PGN, for games brought in before the word was kept). */
export function speedOf(game: { speed?: string; timeControl?: string; source?: string; pgn?: string }): Speed {
  const said = (game.speed ?? "").toLowerCase();
  if (said === "correspondence" || said === "daily") return "Daily";
  const named = SPEEDS.find((s) => s.toLowerCase() === said);
  if (named) return named;
  const kept = /^\d+(\+\d+)?$/.test(game.timeControl ?? "") ? game.timeControl! : /\[TimeControl "([^"]*)"\]/.exec(game.pgn ?? "")?.[1] ?? "";
  if (/^\d+\/\d+$/.test(kept)) return "Daily"; // a move every so many seconds
  const clock = /^(\d+)(?:\+(\d+))?$/.exec(kept);
  if (!clock) return "Untimed";
  const estimate = Number(clock[1]) + 40 * Number(clock[2] ?? 0);
  if (estimate < 180) return "Bullet";
  if (game.source === "chesscom") return estimate < 600 ? "Blitz" : "Rapid";
  return estimate < 480 ? "Blitz" : estimate < 1500 ? "Rapid" : "Classical";
}

export interface Figures {
  games: number; // checked games these are from
  score: number; // % of the points
  blunders: number; // a game
  mistakes: number; // a game
  tactics: number; // tactics missed, a game
  phases: Record<Phase, { reached: number; slips: number }>; // slips a game, in the games that got there
  habits: { theme: Theme; games: number }[]; // most games first
  basics: number; // games with a basic slip: a piece or pawn left, a fork or mate walked into or missed, a loose piece not taken
}

export interface SpeedReport {
  speed: Speed;
  total: number; // your games at this speed
  checked: number; // of those, checked
  latest: string; // the newest game's date
  recent?: Figures; // your latest checked games (up to RECENT)
  earlier?: Figures; // the checked games before those (when there are enough)
}

/** A check that says where the middlegame and endgame start (older ones don't). */
export const checkedFully = (check: GameCheck | undefined) => !!check && (check.len === 0 || check.v === 2);

function figuresOf(games: DoingGame[], checks: Record<string, GameCheck>): Figures {
  const phases: Figures["phases"] = { opening: { reached: 0, slips: 0 }, middlegame: { reached: 0, slips: 0 }, endgame: { reached: 0, slips: 0 } };
  const habits = new Map<Theme, number>();
  let blunders = 0;
  let mistakes = 0;
  let tactics = 0;
  let points = 0;
  let basics = 0;
  for (const game of games) {
    const check = checks[game.id];
    points += game.result === "win" ? 1 : game.result === "draw" ? 0.5 : 0;
    phases.opening.reached++;
    if (check.mid !== undefined && check.mid < check.len) phases.middlegame.reached++;
    if (check.end !== undefined && check.end < check.len) phases.endgame.reached++;
    const seen = new Set<Theme>();
    if (check.slips.some((s) => BASICS.has(s.theme))) basics++;
    for (const slip of check.slips) {
      if (OWN.has(slip.theme)) {
        if (slip.drop > BLUNDER) blunders++;
        else mistakes++;
      } else if (TACTICS.has(slip.theme)) tactics++;
      phases[slip.phase].slips++;
      seen.add(slip.theme);
    }
    for (const theme of seen) habits.set(theme, (habits.get(theme) ?? 0) + 1);
  }
  const n = Math.max(1, games.length);
  for (const phase of Object.values(phases)) phase.slips = phase.reached ? phase.slips / phase.reached : 0;
  return {
    games: games.length, score: Math.round((100 * points) / n),
    blunders: blunders / n, mistakes: mistakes / n, tactics: tactics / n, phases, basics,
    // (the concrete ones: "a quieter slip" says nothing to work on)
    habits: [...habits].filter(([theme]) => theme !== "lost-other" && theme !== "missed-other")
      .map(([theme, count]) => ({ theme, games: count })).sort((a, b) => b.games - a.games),
  };
}

/** Each time control you play (bullet first, then the slower ones): your latest checked games and the ones before. */
export function howYouDo(games: DoingGame[], checks: Record<string, GameCheck>): SpeedReport[] {
  const reports: SpeedReport[] = [];
  for (const speed of SPEEDS) {
    const mine = games.filter((g) => g.speed === speed).sort((a, b) => b.date.localeCompare(a.date));
    if (!mine.length) continue;
    const done = mine.filter((g) => checkedFully(checks[g.id]) && checks[g.id].len > 0);
    const recent = done.slice(0, RECENT);
    const earlier = done.slice(RECENT);
    reports.push({
      speed, total: mine.length, checked: mine.filter((g) => checkedFully(checks[g.id])).length, latest: mine[0].date,
      recent: recent.length ? figuresOf(recent, checks) : undefined,
      earlier: earlier.length >= EARLIER ? figuresOf(earlier, checks) : undefined,
    });
  }
  return reports;
}

/** The games to check next: each time control's latest first, then the ones before. */
export function toCheck(games: DoingGame[], checks: Record<string, GameCheck>, first?: Speed, upTo = Infinity): DoingGame[] {
  const order = [...SPEEDS].sort((a, b) => Number(b === first) - Number(a === first));
  const bySpeed = order.map((speed) => games.filter((g) => g.speed === speed).sort((a, b) => b.date.localeCompare(a.date)).slice(0, upTo));
  const wanted = (list: DoingGame[]) => list.filter((g) => !checkedFully(checks[g.id]));
  return [...bySpeed.flatMap((list) => wanted(list.slice(0, RECENT))), ...bySpeed.flatMap((list) => wanted(list.slice(RECENT)))];
}

export const perGame = (n: number) => (n >= 10 ? Math.round(n) : Math.round(n * 10) / 10).toString();

/** The phase most slips come in (a game, in the games that got there), if any. */
export function worstPhase(figures: Figures): Phase | undefined {
  const [phase, { slips }] = (Object.entries(figures.phases) as [Phase, { slips: number }][]).sort((a, b) => b[1].slips - a[1].slips)[0];
  return slips > 0 ? phase : undefined;
}

/** The habit to work on: one in at least a fifth of your latest games (3 or more). */
export function mainHabit(figures: Figures): { theme: Theme; games: number } | undefined {
  const top = figures.habits[0];
  return top && top.games >= 3 && top.games >= figures.games / 5 ? top : undefined;
}

/** What the coach says first, about one time control. */
export function coachSays(report: SpeedReport | undefined): string {
  if (!report) return "Bring in your games from Lichess or chess.com, and I'll find what's costing you points.";
  const speed = report.speed.toLowerCase();
  const recent = report.recent;
  const wanted = Math.min(RECENT, report.total);
  if (!recent || recent.games < Math.min(5, wanted)) {
    return `I'm going through your ${speed} games: ${recent?.games ?? 0} of ${wanted} checked so far. Keep this screen open and I'll tell you what I find.`;
  }
  const parts: string[] = [];
  const earlier = report.earlier;
  if (earlier && earlier.blunders - recent.blunders >= 0.3 && recent.blunders <= earlier.blunders * 0.85) {
    parts.push(`Your blunders are down, from ${perGame(earlier.blunders)} to ${perGame(recent.blunders)} a game.`);
  }
  const habit = mainHabit(recent);
  if (habit) {
    parts.push(`In ${habit.games} of your last ${recent.games} ${speed} games: ${HABIT_WORDS[habit.theme]}. That's the one to work on first.`);
  } else {
    const phase = worstPhase(recent);
    parts.push(phase ? `In your last ${recent.games} ${speed} games, most of your slips come in the ${phase}.`
      : `Your last ${recent.games} ${speed} games are clean: no slips that cost you points.`);
  }
  if (recent.games < wanted) parts.push("I'm still checking the rest.");
  return parts.join(" ");
}

/** Coach me on, Auto: the basics while they still decide a quarter of your
 *  latest games or more (undefined: not enough games checked to say). */
export function basicsFirst(report: SpeedReport | undefined): boolean | undefined {
  const recent = report?.recent;
  if (!recent || recent.games < 10) return undefined;
  return recent.basics >= recent.games / 4;
}
