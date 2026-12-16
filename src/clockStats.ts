// Your clock: what the clock times kept in your games' PGNs say, one time
// control at a time. How many losses were on time, how much of your time the
// first 10 moves take, how often you get down to the last seconds, the time
// left as the game goes, and (once the games are checked) how your slips
// change when the clock is low. Pure: nothing here runs Stockfish.

import type { Color } from "chessops/types";

import type { GameCheck } from "./openingStory";
import type { Theme } from "./plan";

export interface ClockGame {
  id: string;
  date: string; // ISO
  pgn: string;
  user: Color;
  result: "win" | "draw" | "loss";
}

export interface ClockFigures {
  control: string; // "2+1": the time control most of these games were played at
  base: number; // seconds
  inc: number; // seconds a move
  games: number; // games with clocks, at that control
  losses: number;
  lostOnTime: number;
  openingShare?: number; // 0-1: the time your first 10 moves take (games that got that far)
  low: number; // "low" means under this many seconds
  lowGames: number; // games you got under it
  left: { move: number; seconds: number; games: number }[]; // your time left after your move 10, 20...
  slips?: { games: number; spare: number; lowSlips: number; lowGames: number }; // checked games: slips a game with time to spare, in the low time
}

const CLOCK = /%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)/;

/** The clock after each move (seconds; index 0 = after White's first move), from the PGN's comments. */
export function clocksOf(pgn: string): (number | undefined)[] {
  const moves = pgn.replace(/^\s*\[[^\]]*\]\s*$/gm, "");
  const out: (number | undefined)[] = [];
  // each move, then its comment (if any): "1. e4 {[%clk 0:02:00]} 1... e5 {[%clk 0:01:59.1]}"
  const tokens = moves.match(/\{[^}]*\}|[^\s{}]+/g) ?? [];
  for (const token of tokens) {
    if (token.startsWith("{")) {
      const clock = CLOCK.exec(token);
      if (clock && out.length) out[out.length - 1] = Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3]);
    } else if (!/^\d+\.+$/.test(token) && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(token) && !/^\$\d+$/.test(token)) {
      out.push(undefined);
    }
  }
  return out;
}

/** "120+1" → base and increment (seconds); undefined for daily or untimed games. */
export function controlOf(pgn: string): { base: number; inc: number } | undefined {
  const tc = /\[TimeControl "(\d+)(?:\+(\d+))?"\]/.exec(pgn);
  return tc ? { base: Number(tc[1]), inc: Number(tc[2] ?? 0) } : undefined;
}

const onTime = (pgn: string) => /\[Termination "[^"]*(on time|time forfeit)[^"]*"\]/i.test(pgn);

/** "Low" on the clock: the last 15 seconds in bullet, 30 in blitz, a minute when slower. */
export const lowFor = (base: number) => (base < 180 ? 15 : base < 600 ? 30 : 60);

export const timeWords = (seconds: number) => (seconds >= 60 && seconds % 60 === 0
  ? `the last ${seconds === 60 ? "minute" : `${seconds / 60} minutes`}` : `the last ${seconds} seconds`);

export const mmss = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;

// the slips that count (as in How you're doing: the quieter ones say nothing)
const COUNTED: ReadonlySet<Theme> = new Set(["hung", "fork", "pawn", "mated", "missed-mate", "missed-free", "missed-fork", "missed-tactic"]);

/** Your clock, in your latest `upTo` games of one time control (newest first; at its most played control). */
export function clockFigures(games: ClockGame[], checks: Record<string, GameCheck> = {}, upTo = 30): ClockFigures | undefined {
  const timed = games.map((game) => ({ game, control: controlOf(game.pgn), clocks: clocksOf(game.pgn) }))
    .filter((g) => g.control && g.clocks.some((c) => c !== undefined));
  if (!timed.length) return undefined;
  // the control you play most
  const counts = new Map<string, number>();
  for (const g of timed) counts.set(`${g.control!.base}+${g.control!.inc}`, (counts.get(`${g.control!.base}+${g.control!.inc}`) ?? 0) + 1);
  const control = [...counts].sort((a, b) => b[1] - a[1])[0][0];
  const [base, inc] = control.split("+").map(Number);
  const mine = timed.filter((g) => `${g.control!.base}+${g.control!.inc}` === control)
    .sort((a, b) => b.game.date.localeCompare(a.game.date)).slice(0, upTo);
  const low = lowFor(base);
  let losses = 0, lostOnTime = 0, lowGames = 0;
  const shares: number[] = [];
  const left = new Map<number, number[]>();
  let slipGames = 0, spare = 0, lowSlips = 0, slipLowGames = 0;
  for (const { game, clocks } of mine) {
    const first = game.user === "white" ? 0 : 1;
    const yours: (number | undefined)[] = clocks.filter((_, i) => i % 2 === first); // after your move 1, 2...
    if (game.result === "loss") {
      losses++;
      if (onTime(game.pgn)) lostOnTime++;
    }
    const wentLow = yours.some((c) => c !== undefined && c < low);
    if (wentLow) lowGames++;
    if (yours[9] !== undefined) shares.push(Math.max(0, base + 10 * inc - yours[9]) / (base + 10 * inc));
    for (const move of [10, 20, 30, 40]) {
      const at = yours[move - 1];
      if (at !== undefined) left.set(move, [...(left.get(move) ?? []), at]);
    }
    const check = checks[game.id];
    if (check && check.len > 0) {
      slipGames++;
      if (wentLow) slipLowGames++;
      for (const slip of check.slips) {
        if (!COUNTED.has(slip.theme)) continue;
        // your clock as you thought about it: after your move before
        const before = slip.ply > 2 ? clocks[slip.ply - 3] : base;
        if (before === undefined) continue;
        if (before < low) lowSlips++;
        else spare++;
      }
    }
  }
  const average = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
  return {
    control, base, inc, games: mine.length, losses, lostOnTime, low, lowGames,
    openingShare: shares.length >= 3 ? average(shares) : undefined,
    left: [...left].filter(([, list]) => list.length >= 3).map(([move, list]) => ({ move, seconds: average(list), games: list.length })),
    slips: slipGames >= 5 ? { games: slipGames, spare: spare / slipGames, lowSlips: slipLowGames ? lowSlips / slipLowGames : 0, lowGames: slipLowGames } : undefined,
  };
}

/** What the coach says about your clock (undefined: too few games to say). */
export function clockSays(figures: ClockFigures | undefined, speed: string): string | undefined {
  if (!figures || figures.games < 5) return undefined;
  const parts: string[] = [];
  const share = figures.openingShare;
  const slow = share !== undefined && share >= 0.2;
  if (figures.lostOnTime >= 2 && figures.lostOnTime >= figures.losses / 4) {
    parts.push(`Your clock is losing you ${speed} games: ${figures.lostOnTime} of your ${figures.losses} losses were on time.`);
    if (slow) parts.push(`Your first 10 moves take ${Math.round(share! * 100)}% of your time: know your openings well and those moves come fast.`);
  } else if (figures.slips && figures.slips.lowGames >= 3 && figures.slips.lowSlips >= 2 * figures.slips.spare && figures.slips.lowSlips >= 1) {
    parts.push(`Your slips pile up when the clock is low: ${round(figures.slips.lowSlips)} a game in ${timeWords(figures.low)}, against ${round(figures.slips.spare)} with time to spare.`);
  } else if (slow) {
    parts.push(`Your first 10 moves take ${Math.round(share! * 100)}% of your time, so the rest of the game is played in a hurry. Know your openings well and those moves come fast.`);
  } else {
    parts.push(figures.lostOnTime === 0 ? `Your clock is in good shape in ${speed}: none of your ${figures.losses} losses were on time.`
      : `Your clock is in good shape in ${speed}: only ${figures.lostOnTime} of your ${figures.losses} losses ${figures.lostOnTime === 1 ? "was" : "were"} on time.`);
  }
  return parts.join(" ");
}

export const round = (n: number) => (Math.round(n * 10) / 10).toString();
