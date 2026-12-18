// Today's plan: the themes that cost you most at your time control, one of your
// games picked as the clearest example of each, and what links a game's slip to
// your other games with the same slip (only where the boards show the same thing).
// Pure: the screen is src/app/todayGame.ts; a single game's words are in src/todayGame.ts.

import { attacks } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import type { Color, NormalMove, Role, Square } from "chessops/types";

import type { GameCheck } from "./openingStory";
import type { Theme } from "./plan";
import { OPENING_END, type Why, whyItHappened } from "./todayGame";

export type PlanTheme = "hung" | "fork" | "pawn" | "mated" | "opening" | "clock";

export const PLAN_SIZE = 6;
export const RECENT_GAMES = 30; // as How you're doing: your latest checked games at this time control
const MIN_GAMES = 2; // a theme seen in fewer of your games isn't one
const BIG = 12; // as openingStory: a drop this big is where a game turns
const LEVEL = 40;
const LOST = 35;
const WORSE = 40; // your chance at move 10 under this: worse out of the opening
const CLEARLY_WORSE = 35;
const OPENING_COST = 8; // an opening move that cost this much
const CHOOSE_FROM = 5; // the newest examples, the clearest of them first
const SLIP_THEMES = ["hung", "fork", "pawn", "mated"] as const;
const COUNTED: ReadonlySet<Theme> = new Set(["hung", "fork", "pawn", "mated", "missed-free", "missed-fork", "missed-tactic", "missed-mate"]);
const OWN: ReadonlySet<Theme> = new Set(["hung", "fork", "pawn", "mated", "lost-other"]);

export const THEME_TITLE: Record<PlanTheme, string> = {
  hung: "A piece left loose",
  fork: "Walking into a fork",
  pawn: "A pawn left loose",
  mated: "Walking into a checkmate",
  opening: "The opening: worse by move 10",
  clock: "Slips when your clock is low",
};

/** Short names, for Home and the walk-through's heading. */
export const THEME_SHORT: Record<PlanTheme, string> = {
  hung: "Loose pieces", fork: "Forks", pawn: "Loose pawns", mated: "Checkmates", opening: "The opening", clock: "Low clock",
};

export const THEME_WORDS: Record<PlanTheme, string> = {
  hung: "a piece left loose",
  fork: "walking into a fork",
  pawn: "a pawn left loose",
  mated: "walking into a checkmate",
  opening: "going wrong in the opening",
  clock: "slips when your clock is low",
};

export interface PlanGame {
  id: string;
  date: string;
  result: "win" | "draw" | "loss";
  clocks?: (number | undefined)[]; // after each ply, seconds (from the PGN)
  base?: number; // the time control's starting seconds
}

export interface PlanPick {
  id: string;
  ply: number; // your move that turned it (opening: the costliest move of the opening)
  drop: number;
  clock?: number; // seconds you had when you played it (the clock theme)
}

export interface PlanItem {
  theme: PlanTheme;
  games: number; // of your recent games where it happened
  of: number;
  picks: PlanPick[]; // examples, clearest first
  low?: number; // the clock theme: under this many seconds
}

const chanceAt = (check: GameCheck, ply: number) => check.chances[Math.min(ply, check.chances.length - 1)] ?? -1;
const lostOnBoard = (check: GameCheck) => {
  const end = chanceAt(check, check.len);
  return end >= 0 && end <= LOST;
};

/** The low clock for a time control: as Your clock. */
export const lowFor = (base: number) => (base < 180 ? 15 : base < 600 ? 30 : 60);

/** The seconds you had before your move at this ply (your clock after your move before). */
export function clockBefore(game: PlanGame, ply: number): number | undefined {
  if (!game.clocks) return undefined;
  return ply <= 2 ? game.base : game.clocks[ply - 3];
}

/** The move of yours, by move 10, that cost the most (a lost game that was worse by move 10). */
export function openingSlip(check: GameCheck, firstPly: 1 | 2): { ply: number; drop: number } | undefined {
  const atTen = chanceAt(check, OPENING_END);
  if (atTen < 0 || atTen >= CLEARLY_WORSE || chanceAt(check, 0) < LEVEL) return undefined;
  let found: { ply: number; drop: number } | undefined;
  for (let ply = firstPly; ply <= Math.min(OPENING_END, check.len); ply += 2) {
    const [before, after] = [check.chances[ply - 1], check.chances[ply]];
    if (before === undefined || after === undefined || before < 0 || after < 0) continue;
    if (before - after >= OPENING_COST && (!found || before - after > found.drop)) found = { ply, drop: before - after };
  }
  return found;
}

/** The slip that turned a lost game, of this theme (the biggest swing). */
function turnOfTheme(check: GameCheck, theme: Theme | null): GameCheck["slips"][number] | undefined {
  return check.slips.filter((s) => (theme ? s.theme === theme : OWN.has(s.theme)) && s.drop >= BIG && chanceAt(check, s.ply - 1) >= LEVEL)
    .reduce<GameCheck["slips"][number] | undefined>((big, s) => (!big || s.drop > big.drop ? s : big), undefined);
}

/** The newest few first, clearest (biggest swing) of those first, then the rest newest first. */
function clearestFirst(picks: PlanPick[]): PlanPick[] {
  const few = picks.slice(0, CHOOSE_FROM).sort((a, b) => b.drop - a.drop);
  return [...few, ...picks.slice(CHOOSE_FROM)];
}

/** The plan: up to 6 themes, most often first, each with its example games. `games` are
 *  your games at this time control; `colours` your side in each. */
export function buildPlan(games: PlanGame[], checks: Record<string, GameCheck>, colours: Record<string, Color>): PlanItem[] {
  const newest = [...games].filter((g) => checks[g.id]).sort((a, b) => b.date.localeCompare(a.date));
  const recent = newest.slice(0, RECENT_GAMES);
  const of = recent.length;
  const lost = newest.filter((g) => g.result === "loss" && lostOnBoard(checks[g.id]));
  const firstPly = (g: PlanGame) => (colours[g.id] === "black" ? 2 : 1);
  const items: PlanItem[] = [];
  for (const theme of SLIP_THEMES) {
    const seen = recent.filter((g) => checks[g.id].slips.some((s) => s.theme === theme)).length;
    const picks = lost.flatMap((g) => {
      const turn = turnOfTheme(checks[g.id], theme);
      // (the biggest turn in that game is this theme's: it's what lost it)
      const biggest = turnOfTheme(checks[g.id], null);
      return turn && biggest && biggest.ply === turn.ply ? [{ id: g.id, ply: turn.ply, drop: turn.drop }] : [];
    });
    if (seen >= MIN_GAMES && picks.length) items.push({ theme, games: seen, of, picks: clearestFirst(picks) });
  }
  // The opening: worse by move 10
  const worse = recent.filter((g) => {
    const atTen = chanceAt(checks[g.id], OPENING_END);
    return checks[g.id].len > OPENING_END && atTen >= 0 && atTen < WORSE && chanceAt(checks[g.id], 0) >= LEVEL;
  }).length;
  const openingPicks = lost.flatMap((g) => {
    const slip = openingSlip(checks[g.id], firstPly(g));
    return slip ? [{ id: g.id, ...slip }] : [];
  });
  if (worse >= MIN_GAMES && openingPicks.length) items.push({ theme: "opening", games: worse, of, picks: clearestFirst(openingPicks) });
  // Slips when the clock is low
  const timed = recent.filter((g) => g.clocks?.some((c) => c !== undefined) && g.base);
  if (timed.length) {
    const low = lowFor(timed[0].base!);
    const lowSlip = (g: PlanGame, s: GameCheck["slips"][number]) => COUNTED.has(s.theme) && (clockBefore(g, s.ply) ?? Infinity) <= low;
    const seen = timed.filter((g) => checks[g.id].slips.some((s) => lowSlip(g, s))).length;
    const picks = lost.flatMap((g) => {
      const turn = turnOfTheme(checks[g.id], null);
      const clock = turn ? clockBefore(g, turn.ply) : undefined;
      return turn && clock !== undefined && clock <= low ? [{ id: g.id, ply: turn.ply, drop: turn.drop, clock }] : [];
    });
    if (seen >= MIN_GAMES && picks.length) items.push({ theme: "clock", games: seen, of, picks: clearestFirst(picks), low });
  }
  return items.sort((a, b) => b.games - a.games).slice(0, PLAN_SIZE);
}

// -- What links a slip to your other games ---------------------------------------------------

const VALUE: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 100 };
const NAME: Record<Role, string> = { pawn: "pawn", knight: "knight", bishop: "bishop", rook: "rook", queen: "queen", king: "king" };

export interface Shape {
  key: string; // the same key: the same shape
  broad: string; // a looser match
  words: string; // "their knight hitting your queen and rook"
  broadWords: string; // "their knight forking two of your pieces"
}

function guardedBy(position: Chess, side: Color, square: Square): boolean {
  for (const from of position.board[side]) {
    if (from === square) continue;
    const piece = position.board.get(from)!;
    if (attacks(piece, from, position.board.occupied).has(square)) return true;
  }
  return false;
}

/** The pieces of yours a piece of theirs on this square would hit: worth more than it, or not guarded. */
function forkTargets(position: Chess, square: Square, role: Role, user: Color, them: Color): Role[] {
  const hits: Role[] = [];
  for (const target of attacks({ role, color: them }, square, position.board.occupied)) {
    const piece = position.board.get(target);
    if (!piece || piece.color !== user) continue;
    if (VALUE[piece.role] > VALUE[role] || !guardedBy(position, user, target)) hits.push(piece.role);
  }
  return hits;
}

/** Their fork after your move: the reply given, else the move of theirs that hits the most. */
export function forkShape(after: Chess, user: Color, reply?: NormalMove): Shape | undefined {
  const them: Color = user === "white" ? "black" : "white";
  const tryMove = (move: NormalMove): { role: Role; hits: Role[] } | undefined => {
    const piece = after.board.get(move.from);
    if (!piece || piece.color !== them || !after.isLegal(move)) return undefined;
    const next = after.clone();
    next.play(move);
    const hits = forkTargets(next, move.to, piece.role, user, them);
    return hits.length >= 2 ? { role: piece.role, hits } : undefined;
  };
  let found = reply ? tryMove(reply) : undefined;
  if (!found) {
    for (const [from, dests] of after.allDests()) {
      for (const to of dests) {
        const tried = tryMove({ from, to });
        const worth = (f: { hits: Role[] }) => f.hits.reduce((sum, r) => sum + Math.min(VALUE[r], 20), 0);
        if (tried && (!found || worth(tried) > worth(found))) found = tried;
      }
    }
  }
  if (!found) return undefined;
  const hits = [...found.hits].sort((a, b) => VALUE[b] - VALUE[a]).slice(0, 2);
  const roleName = NAME[found.role];
  return {
    key: `fork:${found.role}:${hits.join("+")}`,
    broad: `fork:${found.role}`,
    words: `their ${roleName} hitting your ${NAME[hits[0]]} and ${NAME[hits[1]]}`,
    broadWords: `their ${roleName} forking two of your pieces`,
  };
}

/** A piece of yours they can take for free after your move: the reply given, else the most valuable. */
export function freeCapture(after: Chess, user: Color): NormalMove | undefined {
  const them: Color = user === "white" ? "black" : "white";
  let best: { move: NormalMove; value: number } | undefined;
  for (const [from, dests] of after.allDests()) {
    if (after.board.get(from)?.color !== them) continue;
    for (const to of dests) {
      const taken = after.board.get(to);
      if (!taken || taken.color !== user || taken.role === "king" || guardedBy(after, user, to)) continue;
      if (!best || VALUE[taken.role] > best.value) best = { move: { from, to }, value: VALUE[taken.role] };
    }
  }
  return best?.move;
}

/** A loose piece: how it came to be loose (moved to a square nothing guarded, or a guard moved off). */
export function looseShape(why: Why | undefined): Shape | undefined {
  if (!why) return undefined;
  if (why.onto) {
    return { key: "loose:onto", broad: "loose:onto", words: "a piece moved to a square nothing guarded", broadWords: "a piece moved to a square nothing guarded" };
  }
  const guard = why.guard === "pawn" ? "a pawn" : "a piece";
  return { key: `loose:guard:${why.guard === "pawn" ? "pawn" : "piece"}`, broad: "loose:guard", words: `${guard} moving off the square it guarded`,
    broadWords: "a guard moving off the piece it guarded" };
}

/** A game's slip shape, from its positions (`positions[i]` after i plies), the slip's ply, and their reply (if known). */
export function shapeOf(theme: PlanTheme, positions: Chess[], moves: NormalMove[], user: Color, ply: number, reply?: NormalMove): Shape | undefined {
  const after = positions[ply];
  if (!after) return undefined;
  if (theme === "fork") return forkShape(after, user, reply);
  if (theme === "hung" || theme === "pawn") {
    const take = reply ?? freeCapture(after, user);
    return looseShape(whyItHappened(positions, moves, user, ply, take));
  }
  return undefined;
}

/** "It's the same shape as 4 of your other 6 fork games: ..." (nothing under 2). */
export function linkWords(theme: PlanTheme, mine: Shape | undefined, others: (Shape | undefined)[]): string {
  if (!mine || others.length < 2) return "";
  const kind = theme === "fork" ? "fork" : theme === "pawn" ? "loose-pawn" : "loose-piece";
  const same = others.filter((s) => s?.key === mine.key).length;
  if (same >= 2) return `It's the same shape as ${same} of your other ${others.length} ${kind} games: ${mine.words}.`;
  const broad = others.filter((s) => s?.broad === mine.broad).length;
  if (broad >= 2 && mine.broad !== mine.key) return `It's the same shape as ${broad} of your other ${others.length} ${kind} games: ${mine.broadWords}.`;
  return "";
}

/** "By move 10, keep at least 1:30 on the clock." */
export function clockRule(base: number, inc: number): string {
  void inc;
  const keep = Math.max(15, Math.round((base * 0.75) / 15) * 15);
  const words = keep >= 60 ? `${Math.floor(keep / 60)}:${String(keep % 60).padStart(2, "0")}` : `${keep} seconds`;
  return `By move 10, keep at least ${words} on the clock.`;
}
