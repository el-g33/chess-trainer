// Your games phase by phase: the opening, the middlegame and the endgame. How
// accurate you are in each, the blunders, mistakes and misses a game there, which
// phase decided each loss, and how you come out of the opening. Home shows this;
// each phase opens its own screen with Your stats' questions about that phase.
// Made from the same checked games as Your stats (src/yourStats.ts). Pure.

import type { Phase, Theme } from "./plan";
import { type GameRef, type StatGame, type StatsInput, type Tone, type Train, causeOf, phaseAt } from "./yourStats";

export const PHASES: Phase[] = ["opening", "middlegame", "endgame"];
export const PHASE_WORDS: Record<Phase, string> = { opening: "Opening", middlegame: "Middlegame", endgame: "Endgame" };
export const PHASE_TITLES: Record<Phase, string> = { opening: "The opening", middlegame: "The middlegame", endgame: "The endgame" };

const OWN = new Set<Theme>(["hung", "fork", "pawn", "mated", "lost-other"]);
const MISSES = new Set<Theme>(["missed-free", "missed-fork", "missed-tactic", "missed-mate", "missed-other"]);
const BLUNDER = 20; // a slip that drops your winning chance more than this (as in the review)
export const AHEAD = 60; // your winning chance coming out of the opening: ahead from here up
export const BEHIND = 40; // ...behind from here down

/** A move's accuracy (0-100) from your winning chance before and after it (the usual curve: small drops cost little). */
export const moveAccuracy = (before: number, after: number) =>
  Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * Math.max(0, before - after)) - 3.1669));

const len = (game: StatGame) => game.chances.length - 1;

/** Did the game get to this phase (a move of yours played in it)? */
export function reached(game: StatGame, phase: Phase): boolean {
  if (phase === "opening") return true;
  const start = phase === "middlegame" ? game.mid ?? game.end : game.end;
  return start !== undefined && start < len(game);
}

/** Your winning chance as you came out of the opening (where the middlegame starts, else after move 10). */
export function outOfOpening(game: StatGame): number | undefined {
  const at = Math.min(game.mid ?? game.end ?? 20, len(game));
  for (let i = at; i >= 0; i--) if (game.chances[i] >= 0) return game.chances[i];
  return undefined;
}

/** Which phase decided a loss (none: on time, or outplayed a little at a time). */
export function decidedIn(game: StatGame): Phase | undefined {
  const { cause, ply } = causeOf(game);
  if (cause === "opening") return "opening";
  if ((cause === "loose" || cause === "tactic") && ply) return phaseAt(game, ply - 1);
  return undefined;
}

export interface PhaseFigures {
  phase: Phase;
  games: number; // games that got there
  accuracy?: number; // your moves in it (0-100)
  blunders: number; // a game, in the games that got there
  mistakes: number;
  misses: number;
  decided: GameRef[]; // losses decided in it
  tone: Tone;
  say: string; // one line for Home
  out?: { ahead: GameRef[]; level: GameRef[]; behind: GameRef[] }; // the opening: how you come out of it
}

export interface PhaseReport {
  games: number;
  results: { win: number; loss: number; draw: number };
  accuracy?: number;
  blunders: number; // a game
  mistakes: number;
  misses: number;
  phases: PhaseFigures[];
  coach: string; // what the coach says on Home
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function figuresFor(games: StatGame[], phase: Phase): Omit<PhaseFigures, "tone" | "say"> {
  const there = games.filter((g) => reached(g, phase));
  let sum = 0;
  let moves = 0;
  let blunders = 0;
  let mistakes = 0;
  let misses = 0;
  for (const game of there) {
    const first = game.colour === "white" ? 0 : 1;
    for (let i = first; i < len(game); i += 2) {
      const [before, after] = [game.chances[i], game.chances[i + 1]];
      if (before === undefined || after === undefined || before < 0 || after < 0 || phaseAt(game, i) !== phase) continue;
      sum += moveAccuracy(before, after);
      moves++;
    }
    for (const slip of game.slips) {
      if ((slip.phase ?? phaseAt(game, slip.ply - 1)) !== phase) continue;
      const kind = kindOf(slip);
      if (kind === "blunders") blunders++;
      else if (kind === "mistakes") mistakes++;
      else if (kind === "misses") misses++;
    }
  }
  const n = Math.max(1, there.length);
  const decided = games.filter((g) => g.result === "loss" && decidedIn(g) === phase).map((g) => ({ id: g.id, ply: causeOf(g).ply }));
  const figures: Omit<PhaseFigures, "tone" | "say"> = {
    phase, games: there.length, ...(moves ? { accuracy: Math.round(sum / moves) } : {}),
    blunders: blunders / n, mistakes: mistakes / n, misses: misses / n, decided,
  };
  if (phase === "opening") {
    const out = { ahead: [] as GameRef[], level: [] as GameRef[], behind: [] as GameRef[] };
    for (const game of games) {
      const chance = outOfOpening(game);
      if (chance === undefined) continue;
      const ref = { id: game.id, ply: Math.min(game.mid ?? 20, len(game)) };
      (chance >= AHEAD ? out.ahead : chance <= BEHIND ? out.behind : out.level).push(ref);
    }
    figures.out = out;
  }
  return figures;
}

/** Your games, phase by phase. */
export function phaseReport(games: StatGame[]): PhaseReport {
  const n = Math.max(1, games.length);
  const results = { win: 0, loss: 0, draw: 0 };
  for (const game of games) results[game.result]++;
  const base = PHASES.map((phase) => figuresFor(games, phase));
  const losses = results.loss;
  const slipsOf = (f: (typeof base)[number]) => f.blunders + f.mistakes + f.misses;
  const mostSlips = [...base].filter((f) => f.games).sort((a, b) => slipsOf(b) - slipsOf(a))[0];
  const best = [...base].filter((f) => f.games >= 5 && f.accuracy !== undefined).sort((a, b) => b.accuracy! - a.accuracy!)[0];
  const worst = [...base].filter((f) => f.games >= 5 && f.accuracy !== undefined).sort((a, b) => a.accuracy! - b.accuracy!)[0];
  const phases: PhaseFigures[] = base.map((f) => {
    const decided = f.decided.length;
    const behind = f.out?.behind.length ?? 0;
    const tone: Tone = !f.games ? "none"
      : (losses && decided >= Math.max(2, losses * 0.3)) || behind >= games.length * 0.3 ? "bad"
        : (losses && decided >= losses * 0.15) || f === worst ? "mid" : "good";
    const tail = losses ? ` · ${plural(decided, "loss", "losses")} decided here` : "";
    let say: string;
    if (!f.games) say = "None of these games got there";
    else if (f.phase === "opening") say = `You come out behind in ${behind} of ${games.length}${tail}`;
    else if (f === mostSlips && slipsOf(f) > 0) say = `Where most slips come${tail}`;
    else if (f === best) say = `Your strongest phase${tail}`;
    else say = `${round1(slipsOf(f))} slips a game${tail}`;
    return { ...f, tone, say };
  });
  // the coach: where your games turn
  const turn = [...phases].sort((a, b) => b.decided.length - a.decided.length)[0];
  const opening = phases[0];
  let coach: string;
  if (!games.length) coach = "Bring in your games, and I'll show you where they turn.";
  else if (!losses) coach = `You haven't lost any of your last ${games.length}. Well played!`;
  else if (!turn.decided.length) coach = `Your losses come a little at a time, not from one move: your last ${games.length} at a glance.`;
  else if (turn.phase === "opening") {
    coach = (opening.out?.behind.length ?? 0) >= games.length * 0.2
      ? `Your games turn early: you're behind after the opening in ${opening.out!.behind.length} of your last ${games.length}.`
      : `Your games turn early: ${turn.decided.length} of your ${losses} losses are decided in the opening.`;
  } else coach = `Your games turn in the ${turn.phase}: ${turn.decided.length} of your ${losses} losses are decided there.`;
  const total = (key: "blunders" | "mistakes" | "misses") => base.reduce((s, f) => s + f[key] * f.games, 0) / n;
  let sum = 0;
  let count = 0;
  for (const f of phases) if (f.accuracy !== undefined) {
    // (weighted by the moves in each phase: roughly, the games that got there)
    sum += f.accuracy * f.games;
    count += f.games;
  }
  return {
    games: games.length, results, ...(count ? { accuracy: Math.round(sum / count) } : {}),
    blunders: total("blunders"), mistakes: total("mistakes"), misses: total("misses"), phases, coach,
  };
}

/** One game's accuracy: your moves in it (0-100); undefined when none could be measured. */
export function gameAccuracy(game: StatGame): number | undefined {
  let sum = 0;
  let moves = 0;
  for (let i = game.colour === "white" ? 0 : 1; i < len(game); i += 2) {
    const [before, after] = [game.chances[i], game.chances[i + 1]];
    if (before === undefined || after === undefined || before < 0 || after < 0) continue;
    sum += moveAccuracy(before, after);
    moves++;
  }
  return moves ? Math.round(sum / moves) : undefined;
}

const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;

/** Your accuracy over your games (newest first), as a line from the oldest: single games jump
 *  about, so with plenty of them each point is five. `lately`: your last ten, when there are more. */
export function accuracyLine(games: StatGame[]): { points: number[]; each: number; lately?: number } {
  const all = games.map(gameAccuracy).filter((a): a is number => a !== undefined);
  const each = all.length >= 20 ? 5 : 1;
  const points: number[] = [];
  for (let i = 0; i + each <= all.length; i += each) points.unshift(mean(all.slice(i, i + each)));
  return { points, each, ...(all.length >= 20 ? { lately: Math.round(mean(all.slice(0, 10))) } : {}) };
}

export type SlipKind = "blunders" | "mistakes" | "misses";
const kindOf = (slip: StatGame["slips"][number]): SlipKind | undefined =>
  OWN.has(slip.theme) ? (slip.drop > BLUNDER ? "blunders" : "mistakes") : MISSES.has(slip.theme) ? "misses" : undefined;

/** The games with a slip of this kind, each at its first one. */
export const slipRefs = (games: StatGame[], kind: SlipKind): GameRef[] => games.flatMap((g) => {
  const first = g.slips.filter((s) => kindOf(s) === kind).sort((a, b) => a.ply - b.ply)[0];
  return first ? [{ id: g.id, ply: first.ply }] : [];
});

/** What to know about a phase, in a few words. */
export function phaseNote(report: PhaseReport, f: PhaseFigures): string {
  if (!f.games) return "None of these games got there";
  const slips = (p: PhaseFigures) => (p.blunders + p.mistakes + p.misses) * p.games;
  const behind = f.out?.behind.length ?? 0;
  if (behind >= 2 && behind >= report.games * 0.2) return `Behind after it in ${behind} of ${report.games}`;
  if (slips(f) > 0 && report.phases.every((p) => p === f || slips(p) < slips(f))) return "Where most of your slips happen";
  const rivals = report.phases.filter((p) => p.games >= 5 && p.accuracy !== undefined);
  if (rivals.length > 1 && f.games >= 5 && f.accuracy !== undefined && rivals.every((p) => p === f || p.accuracy! < f.accuracy!)) return "Your strongest phase";
  return f.phase === "opening" ? "" : `${plural(f.games, "game")} got there`;
}

/** Your stats' input for one phase: the games that got there, with only that phase's slips and free pieces. */
export function phaseInput(input: StatsInput, phase: Phase): StatsInput {
  const games = input.games.filter((g) => reached(g, phase)).map((g) => ({
    ...g,
    slips: g.slips.filter((s) => (s.phase ?? phaseAt(g, s.ply - 1)) === phase),
    taken: g.taken.filter((ply) => phaseAt(g, ply - 1) === phase),
    missed: g.missed.filter((ply) => phaseAt(g, ply - 1) === phase),
  }));
  return { ...input, games };
}

const ENDGAME_THEMES = ["rookEndgame", "pawnEndgame", "queenEndgame", "bishopEndgame", "knightEndgame"];
const CONCRETE = new Set<Theme>(["hung", "fork", "pawn", "mated", "missed-free", "missed-fork", "missed-tactic", "missed-mate"]);

/** The middlegame's: your middlegame slips with a clear reason, and puzzles on the ideas behind most of them. */
export function middlegameTrain(games: StatGame[]): Train {
  return {
    key: "middlegame", name: "Middlegames", themes: ["hangingPiece", "fork", "pin", "discoveredAttack", "defensiveMove", "quietMove"], take: false,
    cue: "This went wrong in your game. Find a better move.", puzzleCue: "Find the best move.",
    positions: games.flatMap((g) => g.slips.filter((s) => (s.phase ?? phaseAt(g, s.ply - 1)) === "middlegame" && CONCRETE.has(s.theme))
      .map((s) => ({ id: g.id, ply: s.ply }))),
  };
}

/** The endgame's own Train set: your endgame slips with a clear reason, and endgame puzzles. */
export function endgameTrain(games: StatGame[]): Train {
  return {
    key: "endgame", name: "Endgames", themes: ENDGAME_THEMES, take: false,
    cue: "This endgame went wrong in your game. Find a better move.", puzzleCue: "An endgame: find the best move.",
    positions: games.flatMap((g) => g.slips.filter((s) => (s.phase ?? phaseAt(g, s.ply - 1)) === "endgame" && CONCRETE.has(s.theme))
      .map((s) => ({ id: g.id, ply: s.ply }))),
  };
}
