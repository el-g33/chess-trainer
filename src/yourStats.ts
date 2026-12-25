// Your stats: nine questions about your latest games at one time control, each
// answered in a few words, with the figures behind it and one thing to do.
// Made from the background checks (src/app/gameChecks.ts) and the games
// themselves (who took what on the very next move, the clock, the ratings in
// the PGN), so nothing here runs Stockfish.
//
// How a piece that fell is counted: if their very next move simply took it, it
// was left loose; if a fork, a pin, a discovered attack or a back-rank mate was
// on the board when it fell, it counts as that tactic.

import { attacks } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import type { Color, NormalMove, Role } from "chessops/types";
import { opposite, parseUci } from "chessops/util";

import { type Chance, chancesOf } from "./chances";
import { afterMove } from "./coach";
import type { ClockFigures } from "./clockStats";
import type { GameCheck } from "./openingStory";
import type { Phase, Theme } from "./plan";
import { exchangeGain, forkOf, freeTake, pinWins } from "./tactics";

const VALUE: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 100 };
const SLIDERS = new Set<Role>(["bishop", "rook", "queen"]);
export const STATS_GAMES = 50; // your latest checked games at one time control

// -- One game -----------------------------------------------------------------------------

/** How one of your slips cost you: a piece left loose, a tactic, or neither. */
export type Kind = "loose" | "fork" | "pin" | "discovered" | "backrank" | "mate" | "other";
export const TACTIC_KINDS: Kind[] = ["fork", "pin", "discovered", "backrank", "mate"];

export interface StatSlip {
  ply: number; // after your move (1 = the game's first move)
  theme: Theme;
  drop: number;
  kind: Kind;
  role?: Role; // the piece that fell (loose, pin)
  by?: Role; // the piece that forked
  phase?: Phase;
}

export interface StatGame {
  id: string;
  date: string; // ISO
  colour: Color;
  result: "win" | "draw" | "loss";
  onTime: boolean; // decided on time
  rating?: number; // yours, then theirs, from the PGN
  theirs?: number;
  opening?: string; // as My openings names it
  chances: number[]; // your winning chance at each ply (-1: unknown)
  slips: StatSlip[];
  taken: number[]; // plies where you took a free piece (and it held)
  missed: number[]; // plies where you left one (it cost you)
  chancesGiven?: Chance[]; // what their slips gave you, and whether you took it
  mid?: number; // the ply the middlegame starts (none: it never did)
  end?: number; // the ply the endgame starts
}

/** The phase a position (by ply) is in, in this game. */
export function phaseAt(game: Pick<StatGame, "mid" | "end">, ply: number): Phase {
  if (game.end !== undefined && ply >= game.end) return "endgame";
  return ply < (game.mid ?? game.end ?? Infinity) ? "opening" : "middlegame";
}

const OWN = new Set<Theme>(["hung", "fork", "pawn", "mated", "lost-other"]);

/** Your pieces pinned to your king, in a position where it's their move. */
function pinnedOf(after: Chess, user: Color) {
  const turned = after.clone();
  turned.turn = user;
  return turned.ctx().blockers.intersect(after.board[user]);
}

/** Their reply uncovers an attack: a bishop, rook or queen behind the piece that
 *  moved now hits your king (and the moved piece hits something), or wins a piece. */
function discovers(after: Chess, reply: NormalMove, user: Color): boolean {
  const then = afterMove(after, reply);
  const moved = then.board.get(reply.to);
  for (const square of then.board[opposite(user)]) {
    if (square === reply.to) continue;
    const piece = then.board.get(square)!;
    if (!SLIDERS.has(piece.role)) continue;
    const opened = attacks(piece, square, then.board.occupied).diff(attacks(piece, square, after.board.occupied));
    for (const target of opened.intersect(then.board[user])) {
      const hit = then.board.get(target)!;
      if (hit.role === "king") {
        if (moved && attacks(moved, reply.to, then.board.occupied).intersect(then.board[user]).without(target)
          .intersect(then.board.knight.union(then.board.bishop).union(then.board.rook).union(then.board.queen)).nonEmpty()) return true;
        continue;
      }
      if (hit.role !== "pawn" && (VALUE[hit.role] > VALUE[piece.role] || exchangeGain(then, { from: square, to: target }) >= VALUE[hit.role])) return true;
    }
  }
  return false;
}

/** Your king mated on its back rank, behind its own pawns or pieces. */
function backRank(position: Chess, user: Color): boolean {
  const king = position.board.kingOf(user);
  if (king === undefined) return false;
  const rank = king >> 3;
  if (rank !== (user === "white" ? 0 : 7)) return false;
  const ahead = (user === "white" ? 1 : -1) * 8;
  const file = king & 7;
  const front = [file - 1, file, file + 1].filter((f) => f >= 0 && f < 8).map((f) => (rank << 3) + ahead + f);
  return front.every((square) => position.board[user].has(square) || position.board[opposite(user)].has(square));
}

/** Your most valuable piece they can win where it stands (for a slip their reply didn't punish). */
function looseRole(after: Chess, user: Color): Role | undefined {
  let best: Role | undefined;
  for (const square of after.board[user]) {
    const piece = after.board.get(square)!;
    if (piece.role === "king") continue;
    for (const from of after.board[opposite(user)]) {
      const by = after.board.get(from)!;
      if (!attacks(by, from, after.board.occupied).has(square)) continue;
      if (exchangeGain(after, { from, to: square }) >= Math.min(VALUE[piece.role], 3) && (!best || VALUE[piece.role] > VALUE[best])) best = piece.role;
    }
  }
  return best;
}

/** How a slip of yours cost you (see the top of this file). `after`: the position
 *  after your move; `reply`: their next move in the game; `last`: the game's final position. */
export function slipKind(after: Chess, reply: NormalMove | undefined, theme: Theme, user: Color, last?: Chess): Pick<StatSlip, "kind" | "role" | "by"> {
  if (theme === "mated") return { kind: last?.isCheckmate() && last.turn === user && backRank(last, user) ? "backrank" : "mate" };
  if (!OWN.has(theme) || theme === "lost-other") return { kind: "other" };
  if (reply && after.isLegal(reply)) {
    const victim = after.board.get(reply.to);
    if (victim && victim.color === user) {
      if (exchangeGain(after, reply) >= Math.min(VALUE[victim.role], 1)) {
        if (pinnedOf(after, user).has(reply.to)) return { kind: "pin", role: victim.role };
        return { kind: "loose", role: victim.role };
      }
    } else {
      const fork = forkOf(after, reply);
      if (fork) return { kind: "fork", by: fork.piece };
      const pin = pinWins(after, reply);
      if (pin) return { kind: "pin", role: pin.role };
      if (discovers(after, reply, user)) return { kind: "discovered" };
    }
  }
  if (theme === "fork") return { kind: "fork" };
  const role = theme === "pawn" ? "pawn" : looseRole(after, user);
  return role ? { kind: "loose", role } : { kind: "other" };
}

/** Taking a piece for nothing (not taking back after a capture of theirs). */
function freePiece(before: Chess, move: NormalMove, previous: NormalMove | undefined, prior: Chess | undefined): boolean {
  if (previous && prior?.board.get(previous.to) && previous.to === move.to) return false; // (taking back)
  const take = freeTake(before, move);
  return !!take && take.free && take.victim !== "pawn";
}

export interface GameInput {
  id: string;
  date: string;
  colour: Color;
  result: "win" | "draw" | "loss";
  pgn: string;
  positions: Chess[]; // 0 = the start
  moves: NormalMove[];
  opening?: string;
}

const TAG = (pgn: string, name: string) => new RegExp(`\\[${name} "([^"]*)"\\]`).exec(pgn)?.[1];
export const decidedOnTime = (pgn: string) => /\[Termination "[^"]*(on time|time forfeit)[^"]*"\]/i.test(pgn);

/** One of your games, as the stats need it. */
export function statGameOf(input: GameInput, check: GameCheck): StatGame {
  const { positions, moves, colour } = input;
  const last = positions[positions.length - 1];
  const slips: StatSlip[] = check.slips.map((slip) => ({
    ply: slip.ply, theme: slip.theme, drop: slip.drop, phase: slip.phase,
    ...(positions[slip.ply] ? slipKind(positions[slip.ply], moves[slip.ply], slip.theme, colour, last) : { kind: "other" as Kind }),
  }));
  const taken: number[] = [];
  const missed: number[] = [];
  const slipAt = new Map(check.slips.map((s) => [s.ply - 1, s]));
  for (let i = 0; i < moves.length; i++) {
    const before = positions[i];
    if (!before || before.turn !== colour) continue;
    const [now, next] = [check.chances[i], check.chances[i + 1]];
    if (freePiece(before, moves[i], moves[i - 1], positions[i - 1])) {
      // (it held: taking it didn't walk into something worse)
      if (now === undefined || next === undefined || now < 0 || next < 0 || now - next < 15) taken.push(i + 1);
      continue;
    }
    const slip = slipAt.get(i);
    const best = check.best[i] ? parseUci(check.best[i]) as NormalMove | undefined : undefined;
    if (slip && slip.drop >= 10 && best && before.isLegal(best) && freePiece(before, best, moves[i - 1], positions[i - 1])) missed.push(i + 1);
  }
  const white = Number(TAG(input.pgn, "WhiteElo"));
  const black = Number(TAG(input.pgn, "BlackElo"));
  const [mine, theirs] = colour === "white" ? [white, black] : [black, white];
  return {
    id: input.id, date: input.date, colour, result: input.result, onTime: decidedOnTime(input.pgn),
    ...(mine > 0 && theirs > 0 ? { rating: mine, theirs } : {}),
    ...(input.opening ? { opening: input.opening } : {}),
    chances: check.chances, slips, taken, missed, chancesGiven: chancesOf(positions, moves, colour, check),
    ...(check.mid !== undefined ? { mid: check.mid } : {}), ...(check.end !== undefined ? { end: check.end } : {}),
  };
}

// -- The questions ------------------------------------------------------------------------

export type Tone = "bad" | "mid" | "good" | "none";
export type Group = "board" | "clock" | "you";
export const GROUP_WORDS: Record<Group, string> = { board: "On the board", clock: "Clock and openings", you: "You as a player" };

export interface Bar { label: string; value: number; text: string; bad?: boolean; colour?: string }
export interface Squares { label: string; filled: number; text: string; bad?: boolean }
export interface GameRef { id: string; ply?: number }

/** A Train set for a question: your own positions (the move before it went wrong, or a
 *  free piece you didn't take) and Lichess puzzles on the same idea. */
export interface Train {
  key: string; // "loose:bishop", "fork", "free"
  name: string; // "Loose bishops"
  themes: string[]; // Lichess puzzle themes
  cue: string; // what the coach says over your own positions
  puzzleCue: string; // ...and over the puzzles
  take: boolean; // your positions: take what's there (else: find a safe move before they punish it)
  positions: GameRef[]; // your slips (the position is the one before your move)
}

export const TRAIN_SIZE = 10;
export const TRAIN_OWN = 4; // your own positions in a set, at most

const KIND_TRAIN: Partial<Record<Kind, Omit<Train, "positions" | "key" | "take">>> = {
  fork: { name: "Forks", themes: ["fork"], cue: "Their next move could fork you here. Find a safe move.", puzzleCue: "Look for a fork: one piece hitting two things." },
  pin: { name: "Pins", themes: ["pin", "skewer"], cue: "Look along the lines to your king and queen before you move. Find a safe move.", puzzleCue: "Look for a pin or a skewer." },
  discovered: { name: "Discovered attacks", themes: ["discoveredAttack"], cue: "Watch their pieces lined up behind another of theirs. Find a safe move.", puzzleCue: "Look for a discovered attack." },
  backrank: { name: "Back-rank mates", themes: ["backRankMate"], cue: "Watch your back rank. Find a safe move.", puzzleCue: "There's a checkmate on the back rank." },
  mate: { name: "Checkmates", themes: ["mateIn1", "mateIn2"], cue: "Watch for their checks. Find a safe move.", puzzleCue: "There's a checkmate here." },
};

export interface StatRow {
  key: "lose" | "tactics" | "loose" | "free" | "won" | "clock" | "opening" | "tilt" | "rivals" | "chance";
  group: Group;
  question: string;
  answer: string;
  tone: Tone;
  short?: string; // Home's card: "Forks, in 9 games"
  bars?: Bar[]; // the picture: bars (out of the largest, or of `of`)
  stack?: Bar[]; // or one stacked bar
  squares?: Squares[]; // or rows of 10 squares
  table?: { head: string[]; rows: string[][]; bad?: number };
  todo?: string; // what to do: from your own figures
  games: GameRef[]; // the games behind it
  train?: Train;
}

export interface StatsInput {
  speed: string; // "bullet"
  games: StatGame[]; // your latest checked games, newest first
  all: { date: string; result: "win" | "draw" | "loss" }[]; // every game at this time control (for streaks), any order
  clock?: ClockFigures;
  clockSays?: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const pct = (n: number) => `${Math.round(n * 100)}%`;
const ROLE_WORDS: Record<Role, [string, string]> = {
  queen: ["queen", "Your queen"], rook: ["rook", "Rooks"], bishop: ["bishop", "Bishops"], knight: ["knight", "Knights"], pawn: ["pawn", "Pawns"], king: ["king", "King"],
};
const KIND_WORDS: Record<Kind, string> = {
  fork: "Fork", pin: "Pin", discovered: "Discovered attack", backrank: "Back-rank mate", mate: "Other checkmates", loose: "Loose piece", other: "Other",
};
const KIND_PLURAL: Partial<Record<Kind, string>> = { fork: "Forks", pin: "Pins", discovered: "Discovered attacks", backrank: "Back-rank mates", mate: "Checkmates" };

/** Your winning chance at a ply (the nearest known one before it). */
function chanceAt(game: StatGame, ply: number): number | undefined {
  for (let i = Math.min(ply, game.chances.length - 1); i >= 0; i--) if (game.chances[i] >= 0) return game.chances[i];
  return undefined;
}

// How a game was lost
export type Cause = "loose" | "tactic" | "time" | "opening" | "outplayed";
export const CAUSE_WORDS: Record<Cause, string> = {
  loose: "A piece left loose", tactic: "A tactic", time: "On time", opening: "Worse by move 10", outplayed: "Slowly outplayed",
};
export const CAUSE_COLOURS: Record<Cause, string> = { loose: "#e76624", tactic: "#338ced", time: "#00a888", opening: "#d28e05", outplayed: "#9887ef" };

/** The one-move slip that decided a game: your biggest, if it dropped your chance by 20 or more. */
function decisive(game: StatGame): StatSlip | undefined {
  return game.slips.filter((s) => OWN.has(s.theme) && s.drop >= 20).sort((a, b) => b.drop - a.drop)[0];
}

export function causeOf(game: StatGame): { cause: Cause; ply?: number } {
  const end = chanceAt(game, game.chances.length - 1);
  if (game.onTime && (end === undefined || end >= 20)) return { cause: "time", ply: game.chances.length - 1 };
  const slip = decisive(game);
  const early = (chanceAt(game, 20) ?? 50) < 25;
  if (slip && !(early && slip.ply > 20)) {
    if (slip.kind === "loose") return { cause: "loose", ply: slip.ply };
    if (TACTIC_KINDS.includes(slip.kind)) return { cause: "tactic", ply: slip.ply };
  }
  if (early) return { cause: "opening", ply: 20 };
  return { cause: "outplayed", ply: slip?.ply };
}

function loseRow(input: StatsInput): StatRow {
  const losses = input.games.filter((g) => g.result === "loss");
  const counts: Record<Cause, GameRef[]> = { loose: [], tactic: [], time: [], opening: [], outplayed: [] };
  for (const game of losses) {
    const { cause, ply } = causeOf(game);
    counts[cause].push({ id: game.id, ply });
  }
  const n = losses.length;
  const row: StatRow = { key: "lose", group: "board", question: "How do you lose?", answer: "", tone: "none", games: losses.map((g) => ({ id: g.id, ply: causeOf(g).ply })) };
  if (!n) return { ...row, answer: `You haven't lost any of these ${input.games.length}`, tone: "good" };
  const order = (Object.keys(counts) as Cause[]).sort((a, b) => counts[b].length - counts[a].length);
  row.stack = (Object.keys(counts) as Cause[]).filter((c) => counts[c].length)
    .map((c) => ({ label: CAUSE_WORDS[c], value: counts[c].length, text: String(counts[c].length), colour: CAUSE_COLOURS[c] }));
  const oneMove = counts.loose.length + counts.tactic.length;
  const top = order[0];
  if (oneMove >= n / 2) {
    row.answer = "Mostly one move: a piece or a tactic";
    row.tone = "bad";
    row.todo = `${oneMove} of your ${n} losses turned on one move: a piece left loose or a tactic. One last look at what your move leaves loose, and what their reply can attack, saves most of them.`;
  } else if (top === "time") {
    row.answer = `Mostly on time: ${counts.time.length} of ${n}`;
    row.tone = counts.time.length >= n / 4 ? "bad" : "mid";
    row.todo = `${counts.time.length} of your ${n} losses were on time, from positions you could still play. Your clock is in the next group down.`;
  } else if (top === "opening") {
    row.answer = `Mostly worse by move 10: ${counts.opening.length} of ${n}`;
    row.tone = "mid";
    row.todo = `In ${counts.opening.length} of your ${n} losses you were already clearly worse by move 10. Which opening it is, is in the next group down.`;
  } else if (top === "outplayed") {
    row.answer = "Mostly slowly, move by move";
    row.tone = "mid";
    row.todo = `${counts.outplayed.length} of your ${n} losses had no single big slip: you were outplayed a little at a time. Playing through those games in a review shows where it started.`;
  } else {
    row.answer = top === "loose" ? "Mostly a piece left loose" : "Mostly a tactic";
    row.tone = "bad";
    row.todo = `${counts[top].length} of your ${n} losses turned on ${top === "loose" ? "a piece left loose" : "a tactic"}.`;
  }
  return row;
}

/** In how many games each kind of slip happened (once a game), and the games. */
function gamesWith(games: StatGame[], test: (s: StatSlip) => boolean): GameRef[] {
  return games.flatMap((g) => {
    const slip = g.slips.find(test);
    return slip ? [{ id: g.id, ply: slip.ply }] : [];
  });
}

/** Every slip of this kind (a game can have more than one). */
function slipsOf(games: StatGame[], test: (s: StatSlip) => boolean): GameRef[] {
  return games.flatMap((g) => g.slips.filter(test).map((s) => ({ id: g.id, ply: s.ply })));
}

function tacticsRow(input: StatsInput): StatRow {
  const n = input.games.length;
  const kinds: Kind[] = ["fork", "pin", "discovered", "backrank", "mate"];
  const by = Object.fromEntries(kinds.map((k) => [k, gamesWith(input.games, (s) => s.kind === k)])) as Record<Kind, GameRef[]>;
  const all = gamesWith(input.games, (s) => TACTIC_KINDS.includes(s.kind));
  const top = [...kinds].sort((a, b) => by[b].length - by[a].length)[0];
  const row: StatRow = {
    key: "tactics", group: "board", question: "Which tactics catch you out?", answer: "", tone: "none", games: all,
    bars: kinds.filter((k) => by[k].length).map((k) => ({ label: KIND_WORDS[k], value: by[k].length, text: String(by[k].length), bad: k === top })),
  };
  if (!all.length) return { ...row, answer: `None in your last ${n} games`, tone: "good", todo: "No forks, pins or mates have cost you a piece in these games." };
  row.answer = `${KIND_PLURAL[top]}, in ${plural(by[top].length, "game")}`;
  row.games = by[top];
  row.train = { key: top, take: false, ...KIND_TRAIN[top]!, positions: slipsOf(input.games, (s) => s.kind === top) };
  row.short = row.answer;
  row.tone = all.length >= n / 5 ? "bad" : all.length >= n / 10 ? "mid" : "good";
  if (top === "fork") {
    const pieces = input.games.flatMap((g) => g.slips.filter((s) => s.kind === "fork" && s.by).map((s) => s.by!));
    const knights = pieces.filter((p) => p === "knight").length;
    row.todo = knights >= pieces.length / 2 && knights >= 2
      ? `${knights} of the forks you walked into were by a knight. Before each move, look at every square their knights can jump to.`
      : "Before each move, look at their checks and at any of their pieces that can attack two of yours at once.";
  } else if (top === "pin") {
    row.todo = "Before you move, look along the lines to your king and queen: a piece of yours standing on one can be pinned.";
  } else if (top === "discovered") {
    row.todo = "Watch their pieces lined up behind another of theirs: when the front one moves, the one behind attacks.";
  } else if (top === "backrank") {
    row.todo = "Give your king a square to breathe: one pawn move in front of your castled king stops back-rank mates.";
  } else {
    row.todo = "Before each move, look at every check they could give next.";
  }
  return row;
}

function looseRow(input: StatsInput): StatRow {
  const n = input.games.length;
  const roles: Role[] = ["queen", "rook", "bishop", "knight", "pawn"];
  const by = Object.fromEntries(roles.map((r) => [r, gamesWith(input.games, (s) => s.kind === "loose" && s.role === r)])) as Record<Role, GameRef[]>;
  const pieces = gamesWith(input.games, (s) => s.kind === "loose" && s.role !== "pawn");
  const top = roles.slice(0, 4).sort((a, b) => by[b].length - by[a].length || VALUE[b] - VALUE[a])[0];
  const row: StatRow = {
    key: "loose", group: "board", question: "What do you leave loose?", answer: "", tone: "none",
    games: gamesWith(input.games, (s) => s.kind === "loose"),
    bars: roles.filter((r) => by[r].length).map((r) => ({ label: ROLE_WORDS[r][1], value: by[r].length, text: String(by[r].length), bad: r === top })),
  };
  if (!pieces.length) return { ...row, answer: `No pieces in your last ${n} games`, tone: "good", todo: by.pawn.length ? `Only pawns: ${plural(by.pawn.length, "game")}.` : undefined };
  row.games = by[top];
  row.train = {
    key: `loose:${top}`, name: top === "queen" ? "Keeping your queen safe" : `Loose ${ROLE_WORDS[top][0]}s`, take: false, themes: ["hangingPiece"],
    cue: `Your ${ROLE_WORDS[top][0]} was left loose after your move here. Find a safe move.`, puzzleCue: "Something is loose. Find it.",
    positions: slipsOf(input.games, (s) => s.kind === "loose" && s.role === top),
  };
  row.answer = `${ROLE_WORDS[top][1]}, in ${plural(by[top].length, "game")}`;
  row.short = row.answer;
  row.tone = pieces.length >= n / 4 ? "bad" : pieces.length >= n / 8 ? "mid" : "good";
  row.todo = `${by[top].length === 1 ? "Once" : `In ${by[top].length} games`} your ${ROLE_WORDS[top][0]} was left where it could be taken. Before you move ${top === "queen" ? "your queen" : `a ${ROLE_WORDS[top][0]}`}, check every piece of theirs that can reach the square it goes to.`;
  return row;
}

function freeRow(input: StatsInput): StatRow {
  const taken = input.games.reduce((s, g) => s + g.taken.length, 0);
  const missed = input.games.reduce((s, g) => s + g.missed.length, 0);
  const total = taken + missed;
  const row: StatRow = {
    key: "free", group: "board", question: "Do you take free material?", answer: "", tone: "none",
    games: input.games.flatMap((g) => g.missed.length ? [{ id: g.id, ply: g.missed[0] }] : []),
  };
  if (!total) return { ...row, answer: "No free pieces came up yet" };
  row.bars = [
    { label: "Taken", value: taken, text: String(taken) },
    { label: "Missed", value: missed, text: String(missed), bad: missed > 0 },
  ];
  row.answer = missed ? `You missed ${missed} of ${total}` : `Yes: all ${total}`;
  if (missed) {
    row.train = {
      key: "free", name: "Free pieces", take: true, themes: ["hangingPiece", "capturingDefender"],
      cue: "They left something for nothing here. Take it.", puzzleCue: "Something is loose. Find it.",
      positions: input.games.flatMap((g) => g.missed.map((ply) => ({ id: g.id, ply }))),
    };
  }
  row.short = `Free pieces missed: ${missed} of ${total}`;
  row.tone = missed >= total * 0.4 ? "bad" : missed >= total * 0.2 ? "mid" : "good";
  row.todo = missed
    ? `They left a piece for nothing ${total} times, and you took ${taken}. Each move, look first at what their last move left unguarded.`
    : "When they leave a piece, you take it.";
  return row;
}

function wonRow(input: StatsInput): StatRow {
  const won = input.games.filter((g) => g.chances.slice(8).some((c) => c >= 85));
  const away = won.filter((g) => g.result !== "win");
  const how: Record<"loose" | "tactic" | "time" | "other", GameRef[]> = { loose: [], tactic: [], time: [], other: [] };
  for (const game of away) {
    const at = game.chances.findIndex((c, i) => i >= 8 && c >= 85);
    const slip = game.slips.filter((s) => s.ply >= at && OWN.has(s.theme) && s.drop >= 10)[0];
    const key = game.onTime && game.result === "loss" ? "time" : slip?.kind === "loose" ? "loose" : slip && TACTIC_KINDS.includes(slip.kind) ? "tactic" : "other";
    how[key].push({ id: game.id, ply: slip?.ply });
  }
  const row: StatRow = { key: "won", group: "board", question: "Do you win won games?", answer: "", tone: "none", games: Object.values(how).flat() };
  if (!won.length) return { ...row, answer: "No clearly won games yet" };
  const words = { loose: "A piece left loose", tactic: "A tactic", time: "On time", other: "Other moves" };
  row.bars = (Object.keys(how) as (keyof typeof how)[]).filter((k) => how[k].length).map((k) => ({ label: words[k], value: how[k].length, text: String(how[k].length) }));
  row.answer = away.length ? `${away.length} of ${won.length} got away` : `Yes: all ${won.length}`;
  row.short = `Won games that got away: ${away.length} of ${won.length}`;
  row.tone = away.length >= won.length * 0.3 ? "bad" : away.length >= won.length * 0.15 ? "mid" : "good";
  // (train on the move that let each one slip: the biggest drop while you were still well ahead)
  const positions = away.flatMap((g) => {
    const drop = (ply: number) => (g.chances[ply - 1] >= 70 && g.chances[ply] >= 0 ? g.chances[ply - 1] - g.chances[ply] : 0);
    const worst = g.slips.filter((s) => s.ply > 8 && drop(s.ply) >= 10).sort((a, b) => drop(b.ply) - drop(a.ply))[0];
    return worst ? [{ id: g.id, ply: worst.ply }] : [];
  });
  if (positions.length) {
    row.train = {
      key: "won", name: "Won games", take: false, themes: ["rookEndgame", "pawnEndgame", "queenEndgame", "queenRookEndgame"],
      cue: "You were winning here, and then it slipped. Find the move that keeps you winning.", puzzleCue: "An endgame: find the best move.",
      positions,
    };
  }
  const top = (Object.keys(how) as (keyof typeof how)[]).sort((a, b) => how[b].length - how[a].length)[0];
  row.todo = !away.length ? "Once you're winning, you finish the job."
    : top === "time" ? `${how.time.length} of them were lost on time. When you're winning, play simple, safe moves quickly.`
      : top === "loose" || top === "tactic" ? `${how.loose.length + how.tactic.length} of them went to a piece left loose or a tactic. When you're winning, take one extra look at what they can attack.`
        : "When you're winning, trade pieces and keep everything guarded: the fewer pieces, the fewer chances for them.";
  return row;
}

function clockRow(input: StatsInput): StatRow {
  const clock = input.clock;
  const row: StatRow = { key: "clock", group: "clock", question: "How do you use your clock?", answer: "", tone: "none", games: [] };
  if (!clock || clock.games < 5) return { ...row, answer: "No clock times in these games" };
  const share = clock.openingShare ?? 0;
  const onTime = clock.losses ? clock.lostOnTime / clock.losses : 0;
  const lowSlips = clock.slips && clock.slips.lowGames >= 3 && clock.slips.lowSlips >= 2 * clock.slips.spare && clock.slips.lowSlips >= 1;
  row.bars = [
    { label: "Losses on time", value: onTime * 100, text: `${clock.lostOnTime} of ${clock.losses}`, bad: onTime >= 0.25 },
    { label: "Moves 1–10", value: share * 100, text: pct(share), bad: share >= 0.2 },
  ];
  if (clock.slips) {
    row.bars.push(
      { label: "Slips, time to spare", value: 50 * clock.slips.spare, text: `${Math.round(clock.slips.spare * 10) / 10} a game` },
      { label: `Slips, under ${clock.low} s`, value: 50 * clock.slips.lowSlips, text: clock.slips.lowGames ? `${Math.round(clock.slips.lowSlips * 10) / 10} a game` : "–", bad: !!lowSlips },
    );
  }
  if (onTime >= 0.25 && clock.lostOnTime >= 2) {
    row.answer = `${clock.lostOnTime} of ${clock.losses} losses on time`;
    row.tone = "bad";
  } else if (share >= 0.2) {
    row.answer = `Too slow early: ${pct(share)} on moves 1–10`;
    row.tone = "bad";
  } else if (lowSlips) {
    row.answer = `Slips pile up in the last ${clock.low} seconds`;
    row.tone = "bad";
  } else {
    row.answer = "In good shape";
    row.tone = onTime >= 0.15 || share >= 0.15 ? "mid" : "good";
  }
  row.short = row.answer;
  row.todo = input.clockSays;
  return row;
}

function openingRow(input: StatsInput): StatRow {
  const groups = new Map<string, StatGame[]>();
  for (const game of input.games) if (game.opening) groups.set(game.opening, [...(groups.get(game.opening) ?? []), game]);
  const points = (g: StatGame) => (g.result === "win" ? 1 : g.result === "draw" ? 0.5 : 0);
  const rows = [...groups].map(([name, list]) => ({
    name, list, score: list.reduce((s, g) => s + points(g), 0) / list.length,
    worse: list.filter((g) => (chanceAt(g, 20) ?? 50) < 40).length,
  })).filter((r) => r.list.length >= 5).sort((a, b) => a.score - b.score);
  const row: StatRow = { key: "opening", group: "clock", question: "Which opening lets you down?", answer: "", tone: "none", games: [] };
  if (!rows.length) return { ...row, answer: "Not enough games in one opening yet" };
  const weak = rows[0];
  row.table = {
    head: ["Opening", "Games", "Score", "Worse by move 10"],
    rows: rows.map((r) => [r.name, String(r.list.length), pct(r.score), `${r.worse} of ${r.list.length}`]),
    bad: weak.score < 0.5 ? 0 : undefined,
  };
  row.games = weak.list.map((g) => ({ id: g.id, ply: 20 }));
  if (weak.score >= 0.5) {
    return { ...row, answer: "None: you score 50% or more in each", tone: "good", todo: "Your openings hold up: the points go later in the game." };
  }
  row.answer = `${weak.name}: you score ${pct(weak.score)}`;
  row.short = row.answer;
  row.tone = weak.score < 0.4 ? "bad" : "mid";
  row.todo = weak.worse >= weak.list.length / 2
    ? `You're worse by move 10 in ${weak.worse} of its ${weak.list.length} games: practise its first moves in My openings.`
    : `You come out of it fine (worse by move 10 in only ${weak.worse} of ${weak.list.length}): the points go later in those games.`;
  return row;
}

const SESSION_GAP = 60 * 60 * 1000; // games within an hour of each other are played in a row

function tiltRow(input: StatsInput): StatRow {
  const games = [...input.all].sort((a, b) => a.date.localeCompare(b.date));
  const after = { win: [0, 0], loss: [0, 0], two: [0, 0] }; // [wins, games]
  for (let i = 1; i < games.length; i++) {
    const gap = Date.parse(games[i].date) - Date.parse(games[i - 1].date);
    if (!(gap >= 0 && gap <= SESSION_GAP)) continue;
    const won = games[i].result === "win" ? 1 : 0;
    const before = games[i - 1].result;
    if (before === "win") { after.win[0] += won; after.win[1]++; }
    if (before === "loss") {
      after.loss[0] += won; after.loss[1]++;
      const gap2 = i >= 2 ? Date.parse(games[i - 1].date) - Date.parse(games[i - 2].date) : Infinity;
      if (games[i - 2]?.result === "loss" && gap2 >= 0 && gap2 <= SESSION_GAP) { after.two[0] += won; after.two[1]++; }
    }
  }
  const tens = ([w, n]: number[]) => (n ? Math.round((10 * w) / n) : 0);
  const row: StatRow = { key: "tilt", group: "you", question: "Do you play worse after losing?", answer: "", tone: "none", games: [] };
  if (after.win[1] < 5 || after.loss[1] < 5) return { ...row, answer: "Not enough games played in a row yet" };
  const useTwo = after.two[1] >= 5;
  const worst = useTwo ? after.two : after.loss;
  const drop = after.win[0] / after.win[1] - worst[0] / worst[1];
  row.squares = [
    { label: "After a win", filled: tens(after.win), text: `${tens(after.win)} in 10` },
    { label: "After a loss", filled: tens(after.loss), text: `${tens(after.loss)} in 10`, bad: !useTwo && drop >= 0.15 },
    ...(after.two[1] ? [{ label: "After 2 losses in a row", filled: tens(after.two), text: `${tens(after.two)} in 10`, bad: useTwo && drop >= 0.15 }] : []),
  ];
  const when = useTwo ? "after two losses" : "after a loss";
  if (drop >= 0.15) {
    row.answer = `Yes: ${tens(worst)} wins in 10 ${when}`;
    row.tone = "bad";
    row.todo = `You win ${tens(after.win)} in 10 after a win, but ${tens(worst)} in 10 ${when} in a row. ${useTwo ? "After two losses in a row" : "After a loss"}, take a break before the next game.`;
  } else if (drop >= 0.08) {
    row.answer = `A little: ${tens(worst)} wins in 10 ${when}`;
    row.tone = "mid";
    row.todo = `You win ${tens(after.win)} in 10 after a win and ${tens(worst)} in 10 ${when}. A short break ${when} keeps it that way.`;
  } else {
    row.answer = `No: ${tens(after.loss)} wins in 10 after a loss`;
    row.tone = "good";
    row.todo = "A loss doesn't knock you off your game.";
  }
  row.short = row.answer;
  return row;
}

function rivalsRow(input: StatsInput): StatRow {
  const rated = input.games.filter((g) => g.rating && g.theirs);
  const bands = [
    { label: "Rated 100+ above you", test: (d: number) => d >= 100, words: "players rated well above you" },
    { label: "Rated about the same", test: (d: number) => Math.abs(d) < 100, words: "players rated about the same as you" },
    { label: "Rated 100+ below you", test: (d: number) => d <= -100, words: "players rated below you" },
  ].map((band) => {
    const list = rated.filter((g) => band.test(g.theirs! - g.rating!));
    const score = list.reduce((s, g) => s + (g.result === "win" ? 1 : g.result === "draw" ? 0.5 : 0), 0);
    const expected = list.reduce((s, g) => s + 1 / (1 + 10 ** ((g.theirs! - g.rating!) / 400)), 0);
    return { ...band, list, actual: list.length ? (10 * score) / list.length : 0, expected: list.length ? (10 * expected) / list.length : 0 };
  });
  const row: StatRow = { key: "rivals", group: "you", question: "Who do you lose points to?", answer: "", tone: "none", games: [] };
  const counted = bands.filter((b) => b.list.length >= 5);
  if (!counted.length) return { ...row, answer: "Not enough rated games yet" };
  row.squares = counted.map((b) => ({
    label: b.label, filled: Math.round(b.actual), text: `you score ${Math.round(b.actual)} in 10 (expected ${Math.round(b.expected)})`,
    bad: b.expected - b.actual >= 1.5,
  }));
  const worst = [...counted].sort((a, b) => (b.expected - b.actual) - (a.expected - a.actual))[0];
  const short = worst.expected - worst.actual;
  if (short < 0.8) {
    return { ...row, answer: "No one in particular", tone: "good", todo: "You score about what your rating says against everyone." };
  }
  row.games = worst.list.filter((g) => g.result !== "win").map((g) => ({ id: g.id }));
  row.answer = `${worst.label.replace(/^Rated/, "Players rated")}: ${Math.round(worst.actual)} in 10`;
  row.short = row.answer;
  row.tone = short >= 1.5 ? "bad" : "mid";
  row.todo = `Against ${worst.words} you score ${Math.round(worst.actual)} in 10, where your rating says ${Math.round(worst.expected)}.`
    + (worst.label.includes("below") ? " Play them as carefully as anyone." : worst.label.includes("above") ? " Play solid and wait for their slips." : "");
  return row;
}

/** All nine questions, in the screen's order. */
export function yourStats(input: StatsInput): StatRow[] {
  const rows = [loseRow(input), tacticsRow(input), looseRow(input), freeRow(input), wonRow(input),
    clockRow(input), openingRow(input), tiltRow(input), rivalsRow(input)];
  // How you lose: train what decides most of them (a piece left loose, or a tactic)
  const lose = rows[0];
  const loose = lose.stack?.find((b) => b.label === CAUSE_WORDS.loose)?.value ?? 0;
  const tactic = lose.stack?.find((b) => b.label === CAUSE_WORDS.tactic)?.value ?? 0;
  if (loose || tactic) lose.train = (loose >= tactic ? rows[2] : rows[1]).train;
  return rows;
}

/** The question Home trains today: the one most worth working on that has a Train set. */
export function trainRow(rows: StatRow[]): StatRow | undefined {
  const top = topRow(rows);
  if (top?.train?.positions.length) return top;
  const order = ["tactics", "loose", "free"];
  const trainable = rows.filter((r) => r.train && order.includes(r.key)).sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  return trainable.find((r) => r.tone === "bad") ?? trainable.find((r) => r.tone === "mid") ?? trainable[0];
}

/** Home's card: the row most worth working on (the first orange one; else the first gold one). */
export function topRow(rows: StatRow[]): StatRow | undefined {
  const order = ["tactics", "loose", "free", "won", "clock", "opening", "tilt", "rivals", "lose"];
  const sorted = [...rows].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  return sorted.find((r) => r.tone === "bad" && r.short) ?? sorted.find((r) => r.tone === "mid" && r.short);
}
