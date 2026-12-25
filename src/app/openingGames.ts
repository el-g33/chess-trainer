// Your games' first moves, and which opening each one was: one reading, and one rule
// (openingOfGame), for the courses' scores and for How yours are going.
import { Chess } from "chessops/chess";
import { makeSan, parseSan } from "chessops/san";

import { type Section, type SummaryGame, openingOfGame, sectionOf } from "../openingSummary";
import { readPgn } from "../pgn";
import { OPENING_PLIES, loadGamePlans, loadRepertoire } from "../repertoire";
import { firstMoves } from "../storyLessons";
import { type SavedGame, loadHistory } from "./coach";
import { keyOfGame } from "./matches";

export interface NamedGame {
  colour: string;
  result: string;
  date: string;
  sans: string[];
  opening?: string;
  section: Section;
}

const read = new Map<string, SummaryGame>(); // by history id
const keys = new Map<string, string>(); // and each game's key, for the openings you said yourself

function readGame(saved: SavedGame): SummaryGame {
  let game = read.get(saved.id);
  if (!game) {
    const position = Chess.default();
    const positions = [position.clone()];
    const sans: string[] = [];
    for (const san of firstMoves(saved.pgn, OPENING_PLIES)) {
      const move = parseSan(position, san);
      if (!move) break;
      sans.push(makeSan(position, move));
      position.play(move);
      positions.push(position.clone());
    }
    game = { id: saved.id, colour: saved.user, result: saved.result, date: saved.date, sans, positions };
    read.set(saved.id, game);
  }
  return game;
}

function planOf(saved: SavedGame, plans: Record<string, string>): string | undefined {
  if (!keys.has(saved.id)) {
    const [parsed] = readPgn(saved.pgn);
    keys.set(saved.id, parsed ? keyOfGame(parsed.load().game) : "");
  }
  return plans[keys.get(saved.id)!];
}

/** Your finished games from the start position (not sparring: those lines were chosen for you). */
export function openingGames(): SummaryGame[] {
  const plans = loadGamePlans();
  const said = Object.keys(plans).length > 0; // (a game's key takes the whole game: only when there's something to look up)
  return loadHistory().filter((g) => g.result && !g.pgn.includes('[Event "Sparring:'))
    .map((saved) => ({ ...readGame(saved), plan: said ? planOf(saved, plans) : undefined }))
    .filter((g) => g.sans.length);
}

/** Changes when your games, your repertoire or what you said about a game do. */
export function openingStamp(): string {
  const history = loadHistory();
  return JSON.stringify([history.length, history[0]?.id, loadRepertoire(), loadGamePlans()]);
}

let named: NamedGame[] = [];
let namedFor = "";
/** Each game with its opening's name, and whether it was as White or as Black against 1.e4, 1.d4 or something else. */
export function namedGames(): NamedGame[] {
  const stamp = openingStamp();
  if (stamp !== namedFor) {
    const repertoire = loadRepertoire();
    named = openingGames().map((g) => ({
      colour: g.colour, result: String(g.result), date: g.date ?? "", sans: g.sans, section: sectionOf(g),
      opening: g.sans.length < 4 ? undefined : openingOfGame(g, repertoire)?.name,
    }));
    namedFor = stamp;
  }
  return named;
}
