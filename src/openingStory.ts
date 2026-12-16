// What your games in one opening say once Stockfish has checked them: the
// positions where a move cost you points (a practice set), how your games go
// (setup in, still level at move 20, where they fell apart), and where you kept
// to your setup when the position asked for something else. Pure: the app
// checks the games (see app/gameChecks.ts) and draws the results.

import type { Chess } from "chessops/chess";
import { makeFen } from "chessops/fen";
import { parseSan } from "chessops/san";
import type { NormalMove } from "chessops/types";
import { makeUci, parseUci } from "chessops/util";

import { type Opening, setupMoves, setupProgress, systemFor } from "./openings";
import { type OpeningCard, type SummaryGame, moveWords, positionKey } from "./openingSummary";
import type { Phase, Theme } from "./plan";
import { OPENING_PLIES, checkOpening, groupOf } from "./repertoire";

/** One of your games, checked by Stockfish (light): kept per game in your history. */
export interface GameCheck {
  len: number; // plies
  chances: number[]; // your winning chance (0-100) at each ply, 0 = the start; -1 unknown
  best: Record<number, string>; // ply → Stockfish's move (UCI), where you were to move (the opening, and before each slip)
  slips: { ply: number; theme: Theme; phase: Phase; drop: number }[]; // ply: after your move (1 = the game's first move)
  v?: 2; // checks made since the middlegame and endgame starts were kept
  mid?: number; // the ply the middlegame starts (none: it never did)
  end?: number; // the ply the endgame starts
}

export const COST = 8; // a move that drops your winning chance this much cost you points
const BIG = 12; // a drop this big is where a game turns
const LEVEL = 40;
const OWN: ReadonlySet<Theme> = new Set(["hung", "fork", "pawn", "mated", "lost-other"]); // a move that made things worse (not a chance missed) // a winning chance from here up is level (or better), give or take
const LEVEL_PLY = 40; // move 20
const OPENING_END = 20; // the opening: moves 1 to 10
export const MIN_CHECKED = 5; // games checked before the story is told
const SET_SIZE = 6;

export interface SetPosition {
  key: string;
  fen: string;
  start: string; // FEN the line starts from
  moves: string[]; // UCI, from the start to the position
  best: string; // UCI
  bestWords: string; // "castling"
  played: string; // SAN: the move that cost you points here (the most common)
  playedWords: string;
  after?: string; // their move just before, in words ("bishop to c4")
  move: number; // the move number
  reached: number; // games that got here
  lost: number; // games where your move here cost you points
  score: number; // your score in those games (%)
  setup: boolean; // the move that cost you was one of your opening's setup moves
  drop: number; // what it cost, on average (winning chance, 0-100)
  then: string[]; // UCI: how that game went on after your move (as far as it's kept)
}

const owner = (game: SummaryGame, ply: number) => (ply % 2 === 0) === (game.colour === "white");
const points = (games: SummaryGame[]) =>
  Math.round((100 * games.reduce((sum, g) => sum + (g.result === "win" ? 1 : g.result === "draw" ? 0.5 : 0), 0)) / Math.max(1, games.length));
const firstMoves = (game: SummaryGame) => game.sans.slice(0, 2).join(" ") || null;
const setupOf = (opening: Opening | undefined, game: SummaryGame) => (opening ? systemFor(opening, firstMoves(game)).setup : undefined);

/** The positions in this opening where your move cost you points, in the games
 *  checked so far: the most often, most costly first. */
export function practiceSet(card: OpeningCard, checks: Record<string, GameCheck>, size = SET_SIZE): SetPosition[] {
  const reached = new Map<string, Set<SummaryGame>>();
  const costly = new Map<string, { game: SummaryGame; ply: number; best: string; san: string; setup: boolean; drop: number }[]>();
  for (const game of card.list) {
    const check = game.id ? checks[game.id] : undefined;
    for (let ply = 0; ply < Math.min(game.sans.length, OPENING_PLIES); ply++) {
      if (!owner(game, ply)) continue;
      const position = game.positions[ply];
      const key = positionKey(position);
      if (!reached.has(key)) reached.set(key, new Set());
      reached.get(key)!.add(game);
      if (!check) continue;
      const [before, after] = [check.chances[ply], check.chances[ply + 1]];
      const best = check.best[ply];
      const move = parseSan(position, game.sans[ply]) as NormalMove | undefined;
      if (before === undefined || after === undefined || before < 0 || after < 0 || !best || !move) continue;
      if (before - after < COST || makeUci(move) === best) continue;
      const setup = setupOf(card.opening, game);
      const isSetup = !!setup && setupMoves(position, setup).some((m) => makeUci(m) === makeUci(move));
      if (!costly.has(key)) costly.set(key, []);
      costly.get(key)!.push({ game, ply, best, san: game.sans[ply], setup: isSetup, drop: before - after });
    }
  }
  const found: SetPosition[] = [];
  for (const [key, list] of costly) {
    const games = [...new Set(list.map((c) => c.game))];
    const most = <T>(values: T[]) => {
      const counts = new Map<T, number>();
      for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
      return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    };
    const played = most(list.map((c) => c.san));
    const best = most(list.map((c) => c.best));
    const sample = list.find((c) => c.san === played)!;
    const position = sample.game.positions[sample.ply];
    const bestMove = parseUci(best) as NormalMove | undefined;
    if (!bestMove || !position.isLegal(bestMove)) continue;
    const playedMove = parseSan(position, played) as NormalMove;
    const moves: string[] = [];
    for (let ply = 0; ply < sample.ply; ply++) {
      const move = parseSan(sample.game.positions[ply], sample.game.sans[ply]);
      if (!move) break;
      moves.push(makeUci(move));
    }
    const then: string[] = [];
    for (let ply = sample.ply + 1; ply < Math.min(sample.game.sans.length, sample.ply + 11); ply++) {
      const move = parseSan(sample.game.positions[ply], sample.game.sans[ply]);
      if (!move) break;
      then.push(makeUci(move));
    }
    const previous = sample.ply > 0 ? parseSan(sample.game.positions[sample.ply - 1], sample.game.sans[sample.ply - 1]) as NormalMove | undefined : undefined;
    found.push({
      key, fen: makeFen(position.toSetup()), start: makeFen(sample.game.positions[0].toSetup()), moves, best,
      bestWords: moveWords(position, bestMove), played, playedWords: moveWords(position, playedMove),
      after: previous ? moveWords(sample.game.positions[sample.ply - 1], previous) : undefined,
      move: (sample.ply >> 1) + 1, reached: reached.get(key)?.size ?? games.length, lost: games.length,
      score: points(games), setup: list.filter((c) => c.san === played).every((c) => c.setup),
      drop: Math.round(list.reduce((sum, c) => sum + c.drop, 0) / list.length), then,
    });
  }
  return found
    .sort((a, b) => b.lost - a.lost || b.reached - a.reached || b.drop - a.drop || a.move - b.move)
    .slice(0, size);
}

export interface FellApart {
  games: number; // the games that went from level (or better) to worse
  opening: number; // by move 10
  middlegame: number;
  themes: [Theme, number][]; // the middlegame's, most common first
  endgame: number;
  slowly: number; // no one move: it drifted
}

export interface OpeningStory {
  checked: number;
  setupIn: number; // games where you kept to your setup (as My openings' "Kept to the ..."), of setupOf
  setupOf: number;
  level: number; // still level (or better) at move 20
  fell: FellApart;
  kept: SetPosition[]; // you kept to the setup when you shouldn't have
}

/** How your games in this opening go, from the games checked so far (undefined: too few). */
export function openingStory(card: OpeningCard, checks: Record<string, GameCheck>): OpeningStory | undefined {
  const checked = card.list.filter((g) => g.id && checks[g.id]);
  if (checked.length < MIN_CHECKED) return undefined;
  let setupIn = 0;
  let setupTotal = 0;
  let level = 0;
  const fell: FellApart = { games: 0, opening: 0, middlegame: 0, themes: [], endgame: 0, slowly: 0 };
  const themes = new Map<Theme, number>();
  for (const game of checked) {
    const check = checks[game.id!];
    if (card.opening) {
      setupTotal++;
      if (groupOf(checkOpening(game.positions, game.colour, card.opening, firstMoves(game))).kind === "kept") setupIn++;
    }
    const chance = (ply: number) => check.chances[Math.min(ply, check.chances.length - 1)] ?? -1;
    const held = check.len > LEVEL_PLY ? chance(LEVEL_PLY) >= LEVEL : game.result !== "loss";
    if (held) level++;
    if (game.result === "win") continue;
    // From level to worse: where it went
    const atTen = chance(OPENING_END);
    if (atTen >= 0 && atTen < LEVEL) {
      fell.games++;
      fell.opening++;
      continue;
    }
    const turn = check.slips.find((s) => OWN.has(s.theme) && s.drop >= BIG && chance(s.ply - 1) >= LEVEL);
    const end = chance(check.len);
    if (!turn && (end < 0 || end >= LEVEL)) continue; // it never went wrong (a draw that stayed level)
    fell.games++;
    if (!turn) fell.slowly++;
    else if (turn.ply <= OPENING_END) fell.opening++;
    else if (turn.phase === "endgame") fell.endgame++;
    else {
      fell.middlegame++;
      themes.set(turn.theme, (themes.get(turn.theme) ?? 0) + 1);
    }
  }
  fell.themes = [...themes.entries()].sort((a, b) => b[1] - a[1]);
  const kept = practiceSet(card, checks, 50).filter((p) => p.setup && p.lost >= 2).slice(0, 3);
  return { checked: checked.length, setupIn, setupOf: setupTotal, level, fell, kept };
}

export interface GameStory {
  setup?: { met: number; of: number; move: number }; // the most of your setup on the board (by move 12), and the move it got there
  kept?: { ply: number; played: string; better: string; best: string }; // your setup move when another was better
  fell?: { ply: number; theme?: Theme; phase: Phase }; // where it fell apart
}

/** One game's story, from its positions, your winning chances and slips. */
export function gameStory(positions: Chess[], sans: string[], colour: "white" | "black", opening: Opening | undefined,
  chances: number[], best: Record<number, string>, slips: GameCheck["slips"]): GameStory {
  const story: GameStory = {};
  const game: SummaryGame = { colour, result: "draw", sans, positions };
  const setup = setupOf(opening, game);
  if (setup) {
    for (let ply = 1; ply < Math.min(positions.length, OPENING_PLIES + 1); ply++) {
      const [met] = setupProgress(positions[ply], colour, setup);
      if (met > (story.setup?.met ?? 0)) story.setup = { met, of: setup.length, move: (ply + 1) >> 1 };
    }
    for (let ply = 0; ply < Math.min(sans.length, OPENING_PLIES); ply++) {
      if (!owner(game, ply)) continue;
      const [before, after] = [chances[ply], chances[ply + 1]];
      const top = best[ply];
      const move = parseSan(positions[ply], sans[ply]) as NormalMove | undefined;
      if (!move || !top || before === undefined || after === undefined || before < 0 || after < 0 || before - after < COST) continue;
      if (makeUci(move) === top || !setupMoves(positions[ply], setup).some((m) => makeUci(m) === makeUci(move))) continue;
      const better = parseUci(top) as NormalMove | undefined;
      if (!better || !positions[ply].isLegal(better)) continue;
      story.kept = { ply, played: moveWords(positions[ply], move), better: moveWords(positions[ply], better), best: top };
      break;
    }
  }
  const turn = slips.find((s) => OWN.has(s.theme) && s.drop >= BIG && (chances[s.ply - 1] ?? -1) >= LEVEL);
  if (turn) story.fell = { ply: turn.ply, theme: turn.theme, phase: turn.phase };
  return story;
}
