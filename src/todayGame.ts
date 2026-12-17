// Today: one of your games, walked through (the screen is src/app/todayGame.ts).
// Which game (a recent loss that one move of yours turned), what to say about its
// opening, why the turning move happened (only when the board shows it: an earlier
// move of yours took a guard off the square the piece was lost on), and the one
// rule to take into your next game. Pure: no screen, no engine.

import { attacks } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import type { Color, NormalMove, Square } from "chessops/types";
import { makeSquare } from "chessops/util";

import type { GameCheck } from "./openingStory";
import type { Theme } from "./plan";

const OWN: ReadonlySet<Theme> = new Set(["hung", "fork", "pawn", "mated", "lost-other"]); // a move that made things worse
const CLEAR: ReadonlySet<Theme> = new Set(["hung", "fork", "pawn", "mated"]); // ...with a name to it
const BIG = 12; // as openingStory: a drop this big is where a game turns
const LEVEL = 40; // a winning chance from here up is level, give or take
const LOST = 35; // at the end, your chance this low or under: lost on the board
export const OPENING_END = 20; // plies: the opening is moves 1 to 10
const CHOOSE_FROM = 5; // the newest losses the coach chooses among
const HABIT_GAMES = 10;

export interface TodayGame {
  id: string;
  date: string;
  speed: string;
  result: "win" | "draw" | "loss";
}

export interface TodayPick {
  id: string;
  ply: number; // your move that turned it (1 = the game's first move)
  theme: Theme;
  habit: number; // games of the last 10 at this speed with this kind of slip (this one included)
  of: number; // ...of how many
}

/** The move of yours that turned a lost game (none: it wasn't one move, or not lost on the board). */
export function turnOf(check: GameCheck): GameCheck["slips"][number] | undefined {
  const end = check.chances[Math.min(check.len, check.chances.length - 1)] ?? -1;
  if (end < 0 || end > LOST) return undefined;
  // (the biggest swing, as the review's own "where it turned")
  return check.slips.filter((s) => OWN.has(s.theme) && s.drop >= BIG && (check.chances[s.ply - 1] ?? -1) >= LEVEL)
    .reduce<GameCheck["slips"][number] | undefined>((big, s) => (!big || s.drop > big.drop ? s : big), undefined);
}

/** The games to go through, best first: lost at your time control (else any), newest
 *  first, the one with your most common kind of slip chosen from the newest few. Games
 *  already done (or passed over today) go to the end. */
export function todayPicks(games: TodayGame[], checks: Record<string, GameCheck>, speed: string | undefined, done: ReadonlySet<string>): TodayPick[] {
  const newest = [...games].sort((a, b) => b.date.localeCompare(a.date));
  const habitCount = (theme: Theme, at: string) => {
    const recent = newest.filter((g) => g.speed === at && checks[g.id]).slice(0, HABIT_GAMES);
    return { habit: recent.filter((g) => checks[g.id].slips.some((s) => s.theme === theme)).length, of: recent.length };
  };
  const picks = (list: TodayGame[]) => list.flatMap((g) => {
    const check = checks[g.id];
    const turn = g.result === "loss" && check ? turnOf(check) : undefined;
    return turn ? [{ id: g.id, ply: turn.ply, theme: turn.theme, ...habitCount(turn.theme, g.speed) }] : [];
  });
  const mine = picks(newest.filter((g) => !speed || g.speed === speed));
  const rest = picks(newest.filter((g) => speed && g.speed !== speed));
  const fresh = mine.filter((p) => !done.has(p.id));
  // (of the newest few, the most common kind of slip first; the newest of those)
  // (a slip with a name - a piece left loose, a fork - before a quieter one)
  const few = fresh.slice(0, CHOOSE_FROM);
  const rank = (p: TodayPick) => (CLEAR.has(p.theme) ? 100 : 0) + p.habit;
  const first = few.reduce<TodayPick | undefined>((best, p) => (!best || rank(p) > rank(best) ? p : best), undefined);
  const order = [...(first ? [first] : []), ...fresh.filter((p) => p !== first), ...rest.filter((p) => !done.has(p.id)),
    ...[...mine, ...rest].filter((p) => done.has(p.id))];
  return order;
}

/** "a piece left loose at move 19" */
export const SLIP_WORDS: Record<Theme, string> = {
  hung: "a piece left loose",
  fork: "a fork walked into",
  pawn: "a pawn left loose",
  mated: "a checkmate walked into",
  "lost-other": "it turned",
  "missed-free": "a free piece not taken",
  "missed-fork": "a fork missed",
  "missed-tactic": "a tactic missed",
  "missed-mate": "a checkmate missed",
  "missed-other": "a chance missed",
};

/** How it stood: "about even", "you were better", "you were worse" (your winning chance). */
export function standingWords(chance: number): string {
  if (chance >= 70) return "you were clearly better";
  if (chance >= 58) return "you were a little better";
  if (chance > 42) return "it was about even";
  if (chance > 30) return "you were a little worse";
  return "you were clearly worse";
}

const ROLE: Record<string, string> = { pawn: "pawn", knight: "knight", bishop: "bishop", rook: "rook", queen: "queen", king: "king" };

/** Does a piece of this side guard the square (in this position)? */
function guards(position: Chess, from: Square, square: Square): boolean {
  const piece = position.board.get(from);
  return !!piece && attacks(piece, from, position.board.occupied).has(square);
}

function guardedBy(position: Chess, side: Color, square: Square): boolean {
  for (const from of position.board[side]) if (from !== square && guards(position, from, square)) return true;
  return false;
}

export interface Why {
  ply: number; // your move that took the guard away
  move: string; // "pawn to f4"
  square: string; // "e5"
  guard: string; // "pawn"
  piece: string; // the piece that was lost: "rook"
  onto?: boolean; // the turning move put it there (nothing guarded the square), rather than taking a guard away
}

/** Why it happened: their reply took a piece of yours that was left with no guard, and
 *  one of your last few moves (the turning move included) moved the piece that had been
 *  guarding it. `positions[i]` is the position after i plies; `reply` their move after
 *  the turning move. Undefined unless the board shows exactly that. */
export function whyItHappened(positions: Chess[], moves: NormalMove[], user: Color, turn: number, reply: NormalMove | undefined): Why | undefined {
  const after = positions[turn];
  if (!reply || !after) return undefined;
  const taken = after.board.get(reply.to);
  if (!taken || taken.color !== user || taken.role === "king") return undefined;
  if (guardedBy(after, user, reply.to)) return undefined; // (still guarded: it wasn't a loose piece)
  for (let ply = turn; ply >= Math.max(1, turn - 6); ply -= 2) {
    const before = positions[ply - 1], move = moves[ply - 1];
    if (!before || !move || before.turn !== user) continue;
    const piece = before.board.get(move.from);
    if (!piece || move.from === reply.to || move.to === reply.to) continue; // (the guard itself: not the piece lost)
    if (!guards(before, move.from, reply.to)) continue;
    // (the piece lost stood there all along, from before that move to the turn: it was guarding that piece)
    let stood = true;
    for (let k = ply - 1; k <= turn; k++) {
      const there = positions[k]?.board.get(reply.to);
      if (!there || there.color !== user || there.role !== taken.role) stood = false;
    }
    if (!stood) continue;
    if (guards(positions[ply], move.to, reply.to)) continue; // (it still guards it from its new square)
    const castle = piece.role === "king" && Math.abs((move.from % 8) - (move.to % 8)) > 1;
    return { ply, move: castle ? "castling" : `${ROLE[piece.role]} to ${makeSquare(move.to)}`, square: makeSquare(reply.to), guard: ROLE[piece.role], piece: ROLE[taken.role] };
  }
  // The turning move itself put the piece on a square nothing guarded
  const last = moves[turn - 1];
  if (last && last.to === reply.to && positions[turn - 1]?.board.get(last.from)?.role === taken.role) {
    return { ply: turn, move: `${ROLE[taken.role]} to ${makeSquare(last.to)}`, square: makeSquare(reply.to), guard: "", piece: ROLE[taken.role], onto: true };
  }
  return undefined;
}

/** The piece their reply took, when it was left with no guard ("pawn", "knight"...). */
export function loosePiece(positions: Chess[], user: Color, turn: number, reply: NormalMove | undefined): string | undefined {
  const after = positions[turn];
  if (!reply || !after) return undefined;
  const taken = after.board.get(reply.to);
  if (!taken || taken.color !== user || taken.role === "king" || guardedBy(after, user, reply.to)) return undefined;
  return ROLE[taken.role];
}

/** The one rule to take into your next game, for this kind of slip. */
export function ruleFor(theme: Theme | undefined, why?: Why): string {
  if (why?.onto) return "Before a piece moves: will anything guard it on its new square?";
  if (why) return why.guard === "pawn" ? "Before a pawn moves: what was it guarding?" : `Before a piece moves: what was it guarding?`;
  switch (theme) {
    case "hung": return "Before each move: is every piece still guarded?";
    case "pawn": return "Before each move: is every pawn still guarded?";
    case "fork": return "Before each move: can their knight or queen hit two of your pieces at once?";
    case "mated": return "Before each move: what checks can they give?";
    default: return "Before each move: what is their best reply?";
  }
}

/** "It's the 4th time in your last 10 bullet games." (nothing under 2) */
export function habitWords(pick: TodayPick, speed: string): string {
  if (pick.habit < 2 || !CLEAR.has(pick.theme)) return "";
  const nth = pick.habit === 2 ? "2nd" : pick.habit === 3 ? "3rd" : `${pick.habit}th`;
  return `It's the ${nth} time in your last ${pick.of} ${speed.toLowerCase()} games.`;
}

/** The opening's name from a game's PGN (its Opening header, else the name in its ECOUrl). */
export function pgnOpening(pgn: string): string | undefined {
  const named = /\[Opening "([^"]+)"\]/.exec(pgn)?.[1];
  if (named && named !== "?") return named;
  const slug = /\[ECOUrl "[^"]*\/openings\/([^"]+)"\]/.exec(pgn)?.[1];
  if (!slug) return undefined;
  const name = slug.split(/-\d/)[0].replace(/-/g, " ").trim();
  return name || undefined;
}
