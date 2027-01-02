// My openings: how each opening goes across all your games. Which opening a
// game was (your repertoire's when the game fits it), your score in it, where
// your opponents' replies or your own choices cost points, whether you kept
// to its setup, and a position you keep meeting. Nothing here needs
// Stockfish; the screen asks it about the position you meet often.

import type { Chess } from "chessops/chess";
import { makeFen } from "chessops/fen";
import { parseSan } from "chessops/san";
import type { Color, NormalMove } from "chessops/types";
import { makeSquare } from "chessops/util";

import {
  type Goal, type Opening, REPERTOIRE, goalMet, goalWords, openingNamed, setupMoves, systemFor,
} from "./openings";
import {
  type GroupKind, type MyRepertoire, checkOpening, closest, groupOf, monthOf,
  setupFit, slotOf, whiteOpeningOf,
} from "./repertoire";

export type Result = "win" | "draw" | "loss";

/** One of your games, as the summary needs it: its first moves and positions. */
export interface SummaryGame {
  id?: string; // in your game history
  colour: Color;
  result: Result;
  date?: string;
  sans: string[]; // the first moves (up to OPENING_PLIES)
  positions: Chess[]; // the positions before and after each of them
  plan?: string; // the opening you said this game was ("": none)
}

export type Section = "white" | "e4" | "d4" | "other";

export const SECTION_TITLES: Record<Section, string> = {
  white: "As White",
  e4: "As Black against 1.e4",
  d4: "As Black against 1.d4",
  other: "As Black against other first moves",
};

export interface Tally {
  games: number;
  won: number;
  drawn: number;
  lost: number;
  score: number; // a win 1, a draw a half, as a percentage
}

export interface OpeningCard extends Tally {
  section: Section;
  name: string;
  opening?: Opening; // none: named by your first move ("Pawn to d5")
  mine: boolean; // in your repertoire
  list: SummaryGame[];
}

export interface Summary {
  cards: OpeningCard[]; // by section, then most games first
  unsettled: number; // White games that didn't settle into one opening by move 12
  total: number;
  from?: string; // "2026-03"
  to?: string;
}

const MIN_CARD = 3; // games for an opening to get a card of its own
const MIN_ROW = 3; // games for a move to get a row
const MIN_NOTE = 5; // games before a table or a position is shown
const MIN_SAY = 7; // games in each of two rows before the coach compares them
const GAP = 10; // points between two rows before the coach calls one better

export function tally(list: { result: Result }[]): Tally {
  const won = list.filter((g) => g.result === "win").length;
  const drawn = list.filter((g) => g.result === "draw").length;
  const lost = list.length - won - drawn;
  return { games: list.length, won, drawn, lost, score: list.length ? Math.round((100 * (won + drawn / 2)) / list.length) : 0 };
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const ROLE_WORDS: Record<string, string> = { pawn: "pawn", knight: "knight", bishop: "bishop", rook: "rook", queen: "queen", king: "king" };

/** "knight to c3", "castling" */
export function moveWords(before: Chess, move: NormalMove): string {
  const piece = before.board.get(move.from);
  if (piece?.role === "king") {
    const target = before.board.get(move.to);
    if (Math.abs((move.from % 8) - (move.to % 8)) > 1 || (target?.role === "rook" && target.color === piece.color)) return "castling";
  }
  return `${ROLE_WORDS[piece?.role ?? "pawn"]} to ${makeSquare(move.to)}`;
}

export function sanWords(before: Chess, san: string): string {
  const move = parseSan(before, san) as NormalMove | undefined;
  return move ? moveWords(before, move) : san;
}

/** "1.d4 d5 2.Nc3" */
export function lineText(sans: string[]): string {
  return sans.map((san, i) => (i % 2 === 0 ? `${i / 2 + 1}.${san}` : san)).join(" ");
}

const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
const ordinal = (n: number) => ORDINALS[n - 1] ?? `${n}th`;

// -- Which opening a game was --------------------------------------------------------

const PAWN_REPLIES = ["e5", "c5", "e6", "c6", "d6"]; // Black's answers to 1.e4 that name an opening
const usual = new WeakMap<SummaryGame, SummaryGame>();

/** The game with its first moves in their usual order: a French that began 1.d4 e6 2.e4 d5 is
 *  read as 1.e4 e6 2.d4 d5. Only when that order is legal and reaches the very same position. */
export function usualOrder(game: SummaryGame): SummaryGame {
  let found = usual.get(game);
  if (!found) usual.set(game, (found = reordered(game) ?? game));
  return found;
}

/** As its opening's tables read a game: as Black in the usual order (so 1.d4 d6 2.e4 sits with 1.e4 d6), as White as you played it. */
const asListed = (game: SummaryGame) => (game.colour === "white" ? game : usualOrder(game));

function reordered(game: SummaryGame): SummaryGame | undefined {
  const side = (n: number) => game.sans.slice(0, 8).filter((_, i) => i % 2 === n);
  const [white, black] = [side(0), side(1)];
  if (white[0] === "e4") return undefined;
  const e4 = white.indexOf("e4");
  const d4 = white.indexOf("d4");
  const c4 = white.indexOf("c4");
  const lead = e4 > 0 && (c4 < 0 || c4 > e4) ? e4 : white[0] !== "d4" && d4 > 0 ? d4 : -1;
  if (lead < 0) return undefined;
  const before = black.slice(0, lead); // (what Black had played by then)
  let reply = 0;
  if (lead === e4) {
    // (their pawn move first, as against 1.e4; a pawn on d5 with nothing behind it stays what it was)
    reply = black.slice(0, lead + 1).findIndex((san) => PAWN_REPLIES.includes(san));
    if (reply < 0) {
      if (before.includes("d5") && white[0] === "d4") return undefined;
      reply = 0;
    }
  } else if (before.includes("e5") || (white[0] === "c4" && before.includes("c5"))) return undefined; // (an English, or nothing with a name)
  const first = <T>(list: T[], i: number) => [list[i], ...list.slice(0, i), ...list.slice(i + 1)];
  const length = 2 * (Math.max(lead, reply) + 1);
  if (game.sans.length < length || game.positions.length <= length) return undefined;
  const [w, b] = [first(white, lead), first(black, reply)];
  const sans: string[] = [];
  const positions: Chess[] = [game.positions[0]];
  for (let ply = 0; ply < length; ply++) {
    const position = positions[ply].clone();
    const san = (ply % 2 ? b : w)[ply >> 1];
    const move = parseSan(position, san);
    if (!move) return undefined;
    position.play(move);
    sans.push(san);
    positions.push(position);
  }
  const board = (p: Chess) => makeFen(p.toSetup()).split(" ").slice(0, 3).join(" ");
  if (board(positions[length]) !== board(game.positions[length])) return undefined;
  return { ...game, sans: [...sans, ...game.sans.slice(length)], positions: [...positions, ...game.positions.slice(length + 1)] };
}

export function sectionOf(played: SummaryGame): Section {
  const game = usualOrder(played);
  if (game.colour === "white") return "white";
  const first = game.sans[0];
  return first === "e4" ? "e4" : first === "d4" ? "d4" : "other";
}

/** Your first move is the setup's first (for your own openings, one of its
 *  first two: the Lion's knight to f6 or pawn to d6): the opening starts as it should. */
function startsLike(game: SummaryGame, opening: Opening, within = 1): boolean {
  const ply = game.colour === "white" ? 1 : 2;
  const position = game.positions[ply];
  if (!position) return false;
  const system = systemFor(opening, firstMove(game));
  return system.setup.slice(0, within).some((goal) => goalMet(position, game.colour, goal));
}

/** Its first two setup moves both on the board by move 5 (a game that starts 1.e4 Nf6 and never
 *  plays the d-pawn isn't a Pirc). */
function bothFirst(game: SummaryGame, opening: Opening): boolean {
  const goals = systemFor(opening, firstMove(game)).setup.slice(0, 2);
  return game.positions.slice(0, 11).some((p) => goals.every((goal) => goalMet(p, game.colour, goal)));
}

const firstMove = (game: SummaryGame) => game.sans.slice(0, 2).join(" ") || null;

/** A Black opening for this first move of White's. */
function answers(opening: Opening, whiteFirst: string | undefined): boolean {
  if (opening.colour !== "black") return false;
  if (!opening.against) return true;
  const against = opening.against.split(" ");
  return whiteFirst ? against.includes(whiteFirst) : false;
}

/** The repertoire's openings for this game (that it was played on or after you took them up). */
function repertoireFor(game: SummaryGame, repertoire: MyRepertoire): Opening[] {
  const month = monthOf(game.date);
  const found: Opening[] = [];
  for (const choice of repertoire[slotOf(game.colour, firstMove(game))] ?? []) {
    if ((choice.since && month && month < choice.since)) continue;
    const opening = openingNamed(choice.opening);
    if (opening && opening.colour === game.colour && !found.includes(opening)) found.push(opening);
  }
  return found;
}

/** Against 1.d4: the pawn that first backed up the one on d5 makes it a Slav (the c-pawn) or a
 *  Queen's Gambit Declined (the e-pawn). With neither, it's no more than a pawn on d5. */
function d5Opening(game: SummaryGame): string | undefined {
  const pawn = (p: Chess, square: string) => goalMet(p, "black", ["P", [square]]);
  const i = game.positions.findIndex((p) => pawn(p, "d5") && (pawn(p, "c6") || pawn(p, "e6")));
  if (i < 0) return undefined;
  // When the d-pawn came later, it may be another opening by then: a Nimzo-Indian, a King's Indian, a Dutch
  const other = goalMet(game.positions[i], "black", ["B", ["b4"]]) || pawn(game.positions[i], "g6") || pawn(game.positions[i], "f5");
  if (game.sans[1] !== "d5" && other) return undefined;
  const [c, e] = ["c6", "e6"].map((square) => pawn(game.positions[i], square));
  if (c && e) { // both before the d-pawn: the one that came first
    const first = game.positions.find((p) => pawn(p, "c6") || pawn(p, "e6"))!;
    return pawn(first, "c6") ? "Slav" : "Queen's Gambit Declined";
  }
  return c ? "Slav" : "Queen's Gambit Declined";
}

/** The opening a game was, if any: the one you said, else your repertoire's when
 *  the game starts like it, else the one whose setup it shows best. */
export function openingOfGame(played: SummaryGame, repertoire: MyRepertoire): Opening | undefined {
  const game = usualOrder(played);
  if (game.plan) {
    const said = openingNamed(game.plan);
    if (said?.colour === game.colour) return said;
  }
  const first = firstMove(game);
  // As White, the opening the game shows (its first move and signature moves)
  // ...in the order you played it, else in the usual one: a Jobava that plays its e-pawn soon after is still a Jobava
  if (game.colour === "white") return whiteOpeningOf(played.positions, firstMove(played)) ?? whiteOpeningOf(game.positions, first);
  // 1...d5 against 1.e4 is the Scandinavian, whatever comes next
  if (game.sans[0] === "e4" && game.sans[1] === "d5") return openingNamed("Scandinavian");
  // 2...d6 after 1.e4 e5 2.Nf3 is the Philidor; with a knight on d7 behind the pawn on e5, it's the Black Lion's setup
  const lion = () => game.positions.slice(0, 18).some((p) => goalMet(p, "black", ["N", ["d7"]]) && goalMet(p, "black", ["P", ["e5"]]));
  if (game.sans.slice(0, 4).join(" ") === "e4 e5 Nf3 d6") return openingNamed(lion() ? "Black Lion" : "Philidor");
  // 2...Nf6 there is the Petroff, unless it goes on as a Stafford Gambit or a Four Knights (a knight to c6 next)
  if (game.sans.slice(0, 4).join(" ") === "e4 e5 Nf3 Nf6" && !(game.sans[5] === "Nc6" && ["Nxe5", "Nc3"].includes(game.sans[4]))) return openingNamed("Petroff");
  // The Sicilian with pawns on e6 and a6 before anything else comes out on that side: the Kan
  if (game.sans[0] === "e4" && game.sans[1] === "c5") {
    const mine = game.sans.filter((_, i) => i % 2 === 1).slice(0, 5);
    const [e6, a6] = [mine.indexOf("e6"), mine.indexOf("a6")];
    if (e6 > 0 && a6 > e6 && !mine.slice(0, a6).some((san) => ["Nc6", "d6", "g6", "Nf6", "d5"].includes(san))) return openingNamed("Kan Sicilian");
  }
  // ...and against 1.d4, the f-pawn's two steps in the first two moves make it a Dutch
  if (game.sans[0] === "d4" && (game.sans[1] === "f5" || game.sans[3] === "f5")) return openingNamed("Dutch");
  // The d-pawn taking on c4 before a pawn backs it up: the Queen's Gambit Accepted
  const taken = game.sans.indexOf("dxc4");
  if (game.sans[0] === "d4" && taken > 0 && taken < 8 && taken % 2 === 1 && ["c7", "e7", "g7"].every((square) => goalMet(game.positions[taken], "black", ["P", [square]])))
    return openingNamed("Queen's Gambit Accepted");
  // An early c-pawn that White pushes past, then the e-pawn hitting it: the Benoni
  const benoni = (from: number, to: number, black: string[]) => game.positions.slice(from, to).some((p) => goalMet(p, "white", ["P", ["d5"]]) && black.every((square) => goalMet(p, "black", ["P", [square]])));
  if (game.sans[0] === "d4" && game.sans.slice(0, 4).includes("c5") && benoni(0, 9, ["c5"]) && benoni(0, 13, ["c5", "e6"])) return openingNamed("Benoni");
  const d5 = game.sans[0] === "d4" ? d5Opening(game) : undefined;
  const isD5 = (o: Opening) => o.name === "Slav" || o.name === "Queen's Gambit Declined";
  const fits = (o: Opening) => game.sans[0] !== "d4" || !isD5(o) || o.name === d5;
  // Yours (from before you took it up too, if the game clearly shows it)
  const all = (repertoire[slotOf("black", first)] ?? []).map((c) => openingNamed(c.opening)).filter((o): o is Opening => o?.colour === "black");
  const mine = all.filter((o) => fits(o) && startsLike(game, o, 2) && bothFirst(game, o));
  if (mine.length) {
    const shown = closest(game.positions, "black", mine, first);
    if (repertoireFor(game, repertoire).includes(shown) || setupFit(game.positions, "black", shown, first) >= 0.3) return shown;
  }
  if (game.sans[0] === "d4" && (d5 || game.sans[1] === "d5")) return d5 ? openingNamed(d5) : undefined;
  const bestOf = (starts: (o: Opening) => boolean, least: number) => {
    let best: { opening: Opening; fit: number } | undefined;
    for (const opening of REPERTOIRE) {
      if (opening.gambit || !answers(opening, game.sans[0]) || !fits(opening) || !starts(opening)) continue;
      const fit = setupFit(game.positions, "black", opening, first);
      if (fit >= least && (!best || fit > best.fit)) best = { opening, fit };
    }
    return best?.opening;
  };
  // By its first move; else, against 1.d4, where the order often changes (1...d6 can be a King's Indian), by most of its setup
  return bestOf((o) => startsLike(game, o), 0.3) ?? (game.sans[0] === "d4" ? bestOf((o) => startsLike(game, o, 99), 0.6) : undefined);
}

/** Every opening you've played, with your score in each. */
export function summarise(games: SummaryGame[], repertoire: MyRepertoire): Summary {
  const groups = new Map<string, OpeningCard>();
  let unsettled = 0;
  for (const game of games) {
    if (game.sans.length < 4) continue;
    const section = sectionOf(game);
    const opening = openingOfGame(game, repertoire);
    let name = opening?.name;
    if (!name) {
      if (game.colour === "white") {
        unsettled++;
        continue;
      }
      name = capital(sanWords(game.positions[1], game.sans[1])); // "Pawn to d5"
    }
    const id = `${section}|${name}`;
    let card = groups.get(id);
    if (!card) {
      const mine = !!repertoire[slotOf(game.colour, firstMove(game))]?.some((c) => c.opening === name);
      card = { section, name, opening, mine, list: [], ...tally([]) };
      groups.set(id, card);
    }
    card.list.push(game);
  }
  const order: Section[] = ["white", "e4", "d4", "other"];
  const cards = [...groups.values()]
    .map((card) => ({ ...card, ...tally(card.list) }))
    .filter((card) => card.games >= MIN_CARD || card.mine)
    .sort((a, b) => order.indexOf(a.section) - order.indexOf(b.section) || Number(b.mine) - Number(a.mine) || b.games - a.games);
  const months = games.map((g) => monthOf(g.date)).filter((m): m is string => !!m).sort();
  return { cards, unsettled, total: games.length, from: months[0], to: months[months.length - 1] };
}

/** The coach's two sentences over the whole summary. */
export function summaryWords(summary: Summary): string {
  if (!summary.cards.length) return "Play or bring in a few games, and I'll show you how each of your openings goes.";
  const big = summary.cards.filter((c) => c.games >= 10);
  const mine = big.filter((c) => c.mine).sort((a, b) => b.games - a.games);
  const lines: string[] = [];
  const lead = mine[0] ?? big.sort((a, b) => b.games - a.games)[0];
  if (lead) {
    lines.push(lead.score >= 50
      ? `Your ${lead.name} is working well: ${lead.score}% from ${lead.games} games.`
      : `Your ${lead.name} is at ${lead.score}% from ${lead.games} games. Let's see where it slips.`);
  }
  // As Black: is your repertoire's answer your best one?
  for (const section of ["e4", "d4"] as Section[]) {
    const answers = big.filter((c) => c.section === section);
    const yours = answers.find((c) => c.mine && c !== lead);
    const others = answers.filter((c) => c !== yours);
    if (!yours || !others.length) continue;
    if (others.every((c) => c.score + GAP / 2 <= yours.score)) {
      lines.push(`As Black, the ${yours.name} scores better than your other answers to 1.${section}.`);
      break;
    }
  }
  if (!lines.length) return "Here's how each of your openings is going.";
  return lines.join(" ");
}

// -- One opening, closer ---------------------------------------------------------------

export interface MoveRow extends Tally {
  san: string;
  name: string; // "Knight to c3"
}

export interface MoveTable {
  whose: "yours" | "theirs";
  title: string; // "White's second move, after 1.e4 d6"
  line: string[];
  rows: MoveRow[]; // best score first
}

export interface KeptRow extends Tally {
  kind: GroupKind;
  into?: string;
  name: string;
}

export interface OftenPosition {
  position: Chess;
  fen: string;
  line: string[]; // how it came about, in your first game with it
  games: number;
  played: { san: string; name: string; games: number }[]; // most played first
  setupMove?: NormalMove; // your opening's move here, if it has one
}

export interface OpeningDetail {
  tables: MoveTable[];
  kept?: KeptRow[];
  keptNote?: string;
  often?: OftenPosition;
  words: string;
}

interface Node {
  games: SummaryGame[];
  children: Map<string, Node>;
}

function treeOf(list: SummaryGame[], depth: number): Node {
  const root: Node = { games: [], children: new Map() };
  for (const game of list) {
    let node = root;
    node.games.push(game);
    for (const san of game.sans.slice(0, depth)) {
      let child = node.children.get(san);
      if (!child) node.children.set(san, (child = { games: [], children: new Map() }));
      child.games.push(game);
      node = child;
    }
  }
  return root;
}

/** Down the most played line: the first place your opponents' choices split,
 *  and the first place your own did. */
function moveTables(card: OpeningCard): MoveTable[] {
  const colour = card.list[0].colour;
  const theirs = colour === "white" ? "Black" : "White";
  const tables: MoveTable[] = [];
  const found = { yours: false, theirs: false };
  let node = treeOf(card.list.map(asListed), 12);
  const line: string[] = [];
  for (let ply = 0; ply < 12 && !(found.yours && found.theirs); ply++) {
    const toMove: Color = ply % 2 === 0 ? "white" : "black";
    const whose = toMove === colour ? "yours" : "theirs";
    const children = [...node.children.entries()].sort((a, b) => b[1].games.length - a[1].games.length);
    if (!children.length) break;
    const rows = children.filter(([, child]) => child.games.length >= MIN_ROW);
    if (!found[whose] && rows.length >= 2 && node.games.length >= MIN_NOTE) {
      found[whose] = true;
      const before = node.games[0].positions[ply];
      const moveNumber = Math.floor(ply / 2) + 1;
      const who = whose === "yours" ? "Your" : `${theirs}'s`;
      tables.push({
        whose, line: [...line],
        title: `${who} ${ordinal(moveNumber)} move${line.length ? `, after ${lineText(line)}` : ""}`,
        rows: rows
          .map(([san, child]) => ({ san, name: capital(sanWords(before, san)), ...tally(child.games) }))
          .sort((a, b) => b.score - a.score || b.games - a.games)
          .slice(0, 5),
      });
    }
    const [san, next] = children[0];
    line.push(san);
    node = next;
  }
  // yours first (as on the screen), then theirs
  return tables.sort((a, b) => (a.whose === b.whose ? 0 : a.whose === "yours" ? -1 : 1));
}

const GROUP_ORDER: GroupKind[] = ["kept", "mixed", "drift", "unclear"];

function keptRows(card: OpeningCard): { rows: KeptRow[]; note?: string } | undefined {
  const opening = card.opening;
  if (!opening) return undefined;
  const label = opening.name;
  const groups = new Map<string, { kind: GroupKind; into?: string; list: SummaryGame[]; goals: Map<string, [Goal, number]> }>();
  for (const game of card.list) {
    const check = checkOpening(game.positions, game.colour, opening, firstMove(asListed(game)));
    const { kind, into } = groupOf(check);
    const id = `${kind}|${into ?? ""}`;
    let group = groups.get(id);
    if (!group) groups.set(id, (group = { kind, into, list: [], goals: new Map() }));
    group.list.push(game);
    if (check.drift) {
      const key = JSON.stringify(check.drift.goal);
      const seen = group.goals.get(key);
      group.goals.set(key, [check.drift.goal, (seen?.[1] ?? 0) + 1]);
    }
  }
  const words = (kind: GroupKind, into?: string) => kind === "kept" ? `Kept to the ${label}`
    : kind === "mixed" ? `Mixed in ${into} moves`
      : kind === "drift" ? `Turned into a ${into}`
        : "Not clear by move 12";
  const rows = [...groups.values()]
    .sort((a, b) => GROUP_ORDER.indexOf(a.kind) - GROUP_ORDER.indexOf(b.kind) || b.list.length - a.list.length)
    .map((g) => ({ kind: g.kind, into: g.into, name: words(g.kind, g.into), ...tally(g.list) }));
  if (rows.length < 2 && rows[0]?.kind !== "kept") return undefined;
  // A note when the other opening's moves cost you: the most common of them, by name
  const kept = rows.find((r) => r.kind === "kept");
  let note: string | undefined;
  if (kept && kept.games >= MIN_NOTE) {
    const worst = [...groups.values()]
      .filter((g) => (g.kind === "mixed" || g.kind === "drift") && g.list.length >= MIN_NOTE)
      .map((g) => ({ g, t: tally(g.list) }))
      .filter(({ t }) => t.score <= kept.score - GAP)
      .sort((a, b) => b.g.list.length - a.g.list.length)[0];
    if (worst) {
      const [goal] = [...worst.g.goals.values()].sort((a, b) => b[1] - a[1])[0];
      note = `In games where you also played the ${worst.g.into}'s ${goalWords(goal)}, you scored ${worst.t.score}%.`;
    }
  }
  return { rows, note };
}

const positionKey = (position: Chess) => makeFen(position.toSetup()).split(" ").slice(0, 4).join(" ");

/** The position (your move, after the first two) you've had most often and
 *  answered in different ways. */
function oftenPosition(card: OpeningCard): OftenPosition | undefined {
  const seen = new Map<string, { position: Chess; line: string[]; games: number; moves: Map<string, number> }>();
  for (const game of card.list) {
    const start = game.colour === "white" ? 4 : 5;
    for (let ply = start; ply < Math.min(game.sans.length, 18); ply += 2) {
      const position = game.positions[ply];
      if (!position) break;
      const key = positionKey(position);
      let entry = seen.get(key);
      if (!entry) seen.set(key, (entry = { position, line: game.sans.slice(0, ply), games: 0, moves: new Map() }));
      entry.games++;
      entry.moves.set(game.sans[ply], (entry.moves.get(game.sans[ply]) ?? 0) + 1);
    }
  }
  const best = [...seen.values()]
    // (one you answer the same way nearly every time has nothing to teach)
    .filter((e) => e.games >= MIN_NOTE && Math.max(...e.moves.values()) <= e.games * 0.75)
    .sort((a, b) => b.games - a.games || a.line.length - b.line.length)[0];
  if (!best) return undefined;
  const played = [...best.moves.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([san, games]) => ({ san, name: capital(sanWords(best.position, san)), games }));
  const system = card.opening ? systemFor(card.opening, firstMove(asListed(card.list[0]))) : undefined;
  const setupMove = system ? setupMoves(best.position, system.setup)[0] : undefined;
  return { position: best.position, fen: makeFen(best.position.toSetup()), line: best.line, games: best.games, played, setupMove };
}

/** The coach's line for one opening. */
function detailWords(card: OpeningCard, tables: MoveTable[]): string {
  const yours = tables.find((t) => t.whose === "yours");
  if (yours) {
    const sure = yours.rows.filter((r) => r.games >= MIN_SAY);
    const best = sure[0];
    const worst = sure[sure.length - 1];
    if (sure.length >= 2 && best.score - worst.score >= GAP) {
      const move = Math.floor(yours.line.length / 2) + 1;
      return `${best.name} on move ${move} scores ${best.score}%. With ${worst.name.toLowerCase()} it's ${worst.score}%, so that's where points slip.`;
    }
  }
  const theirs = tables.find((t) => t.whose === "theirs");
  if (theirs) {
    const sure = theirs.rows.filter((r) => r.games >= MIN_SAY);
    const best = sure[0];
    const worst = sure[sure.length - 1];
    const who = card.list[0].colour === "white" ? "Black" : "White";
    if (sure.length >= 2 && best.score - worst.score >= GAP) {
      return `You're at your best when ${who} goes ${best.name.toLowerCase()} (${best.score}%). ${worst.name} (${worst.score}%) is the one to work on.`;
    }
  }
  const what = card.opening ? `with the ${card.name}` : `answering with ${card.name.toLowerCase()}`;
  return `You score ${card.score}% in ${card.games} games ${what}.`;
}

export function openingDetail(card: OpeningCard): OpeningDetail {
  const tables = moveTables(card);
  const kept = keptRows(card);
  return { tables, kept: kept?.rows, keptNote: kept?.note, often: oftenPosition(card), words: detailWords(card, tables) };
}


// -- Sparring against a problem line -------------------------------------------------------

const SPAR_PLIES = 16; // your opponents' moves are followed for the first 8 moves

/** The reply in a table of your opponents' moves that you do worst against
 *  (enough games, under half the points): the one to spar against. */
export function sparTarget(table: MoveTable): MoveRow | undefined {
  if (table.whose !== "theirs") return undefined;
  return [...table.rows]
    .filter((r) => r.games >= MIN_NOTE && r.score < 50)
    .sort((a, b) => a.score - b.score || b.games - a.games)[0];
}

/** What your opponents played, by position, in your games of this opening
 *  that went down the line: the moves the coach plays while sparring. */
export function sparReplies(card: OpeningCard, line: string[], plies = SPAR_PLIES): Record<string, Record<string, number>> {
  const replies: Record<string, Record<string, number>> = {};
  for (const game of card.list.map(asListed)) {
    if (line.some((san, i) => game.sans[i] !== san)) continue;
    for (let ply = 0; ply < Math.min(game.sans.length, plies); ply++) {
      const toMove: Color = ply % 2 === 0 ? "white" : "black";
      if (toMove === game.colour) continue;
      const key = positionKey(game.positions[ply]);
      const moves = (replies[key] ??= {});
      moves[game.sans[ply]] = (moves[game.sans[ply]] ?? 0) + 1;
    }
  }
  return replies;
}

export { positionKey };
