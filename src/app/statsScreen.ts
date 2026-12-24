// Your stats, on screen: nine questions about your latest games at one time
// control (src/yourStats.ts works them out), one line each. Tap one and it opens
// in place: the picture, one thing to do, and the games behind it. Home's card
// shows the one most worth working on.

import type { NormalMove } from "chessops/types";
import { makeFen } from "chessops/fen";
import { makeUci } from "chessops/util";

import { clockFigures, clockSays } from "../clockStats";
import { type Speed, checkedFully, speedOf } from "../howYouDo";
import { isStartPosition } from "../openings";
import { openingOfGame, sanWords } from "../openingSummary";
import { readPgn } from "../pgn";
import { OPENING_PLIES, loadGamePlans, loadRepertoire } from "../repertoire";
import {
  type GameRef, type Group, GROUP_WORDS, STATS_GAMES, type StatGame, type StatRow, type StatsInput, TRAIN_OWN, TRAIN_SIZE, type Train,
  statGameOf, topRow, trainRow, yourStats,
} from "../yourStats";
import { type SavedGame, applyView, element, loadHistory } from "./coach";
import { refresh } from "./draw";
import { loadChecks } from "./gameChecks";
import { keyOfGame, prepHooks } from "./matches";
import { goTo } from "./moves";
import { reviewImported } from "./onlineGames";
import { slipsHooks } from "./openingDemos";
import { currentGameId, preparing, set } from "./state";
import { showMenu } from "./startMenu";
import { showScreen } from "./startScreens";
import { type OwnPosition, startTrain } from "./tests";

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

// Each game, read once (again only when its check changes)
const read = new Map<string, { stamp: string; game: StatGame | null }>();

function statGame(saved: SavedGame): StatGame | null {
  const check = loadChecks()[saved.id];
  const stamp = `${check.len}:${check.slips.length}`;
  const known = read.get(saved.id);
  if (known?.stamp === stamp) return known.game;
  let found: StatGame | null = null;
  const [parsed] = readPgn(saved.pgn);
  if (parsed) {
    const { game } = parsed.load();
    const positions = Array.from({ length: game.length + 1 }, (_, i) => game.positionAt(i));
    const moves = game.moves.map((m) => m.move as NormalMove);
    let opening: string | undefined;
    if (game.length >= 4 && isStartPosition(positions[0])) {
      const plies = Math.min(game.length, OPENING_PLIES);
      const sans = game.moves.slice(0, plies).map((m) => m.san);
      const plan = loadGamePlans()[keyOfGame(game)];
      const named = openingOfGame({ colour: saved.user, result: saved.result, date: saved.date, sans, positions: positions.slice(0, plies + 1), plan }, loadRepertoire());
      const name = named?.name ?? (saved.user === "black" ? capital(sanWords(positions[1], sans[1])) : undefined);
      const colour = saved.user === "white" ? "White" : "Black";
      if (name) opening = name.includes(colour) ? name : `${name} (${colour})`;
    }
    found = statGameOf({ id: saved.id, date: saved.date, colour: saved.user, result: saved.result, pgn: saved.pgn, positions, moves, opening }, check);
  }
  read.set(saved.id, { stamp, game: found });
  return found;
}

/** One checked game's figures (null: not checked, or it can't be read). */
export const checkedGame = (saved: SavedGame): StatGame | null => {
  const check = loadChecks()[saved.id];
  return checkedFully(check) && check.len > 0 ? statGame(saved) : null;
};

export interface Stats {
  speed: Speed;
  games: StatGame[];
  wanted: number; // games there are to check (up to STATS_GAMES)
  rows: StatRow[];
  byId: Map<string, SavedGame>;
  input?: StatsInput; // what the rows were made from (for a phase's own rows)
}

export const ENOUGH = 10; // checked games before the questions are answered

/** The checked games behind the figures at one time control, newest first. */
function checkedAt(mine: SavedGame[]): SavedGame[] {
  const checks = loadChecks();
  return mine.filter((g) => checkedFully(checks[g.id]) && checks[g.id].len > 0).slice(0, STATS_GAMES);
}

/** Read the games behind these time controls' figures, a few at a time so the screen never
 *  waits (reading them all takes a phone a second or two). Null: they're all read already. */
export function readAhead(speeds: Speed[]): Promise<void> | null {
  const all = loadHistory().filter((g) => g.source || g.mode === "play").sort((a, b) => b.date.localeCompare(a.date));
  const left = speeds.flatMap((speed) => checkedAt(all.filter((g) => speedOf(g) === speed))).filter((g) => !read.has(g.id));
  if (left.length < 5) return null;
  return (async () => {
    while (left.length) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      const start = performance.now();
      while (left.length && performance.now() - start < 12) statGame(left.shift()!);
    }
  })();
}

/** Your stats at one time control. */
export function statsFor(speed: Speed): Stats {
  const mine = loadHistory().filter((g) => (g.source || g.mode === "play") && speedOf(g) === speed)
    .sort((a, b) => b.date.localeCompare(a.date));
  const checks = loadChecks();
  const games = checkedAt(mine).flatMap((g) => statGame(g) ?? []);
  const clock = clockFigures(mine, checks, STATS_GAMES);
  const input: StatsInput = {
    speed: speed.toLowerCase(), games, all: mine.map((g) => ({ date: g.date, result: g.result })),
    clock, clockSays: clockSays(clock, speed.toLowerCase()),
  };
  const rows = games.length >= ENOUGH ? yourStats(input) : [];
  return { speed, games, wanted: Math.min(STATS_GAMES, mine.length), rows, byId: new Map(mine.map((g) => [g.id, g])), input };
}

export { topRow, trainRow };

/** Your positions for a Train set: the position before each slip, with Stockfish's move there. */
function ownPositions(train: Train, stats: Stats): OwnPosition[] {
  const checks = loadChecks();
  const out: OwnPosition[] = [];
  for (const ref of train.positions) {
    const saved = stats.byId.get(ref.id);
    const best = checks[ref.id]?.best[(ref.ply ?? 0) - 1];
    if (!saved || !ref.ply || !best) continue;
    const [parsed] = readPgn(saved.pgn);
    if (!parsed) continue;
    const { game } = parsed.load();
    const at = ref.ply - 1;
    const before = game.positionAt(at);
    if (before.turn !== saved.user || !game.moves[at]) continue;
    const fen = makeFen(before.toSetup());
    if (out.some((o) => o.fen === fen)) continue;
    out.push({
      fen, best, played: makeUci(game.moves[at].move),
      line: { start: makeFen(game.positionAt(0).toSetup()), moves: game.moves.slice(0, at).map((m) => makeUci(m.move)) },
      phase: at < 20 ? "opening" : "middlegame",
    });
  }
  return out;
}

/** "10 positions: 4 from your games, 6 puzzles" */
export function trainWords(train: Train): string {
  const own = Math.min(TRAIN_OWN, new Set(train.positions.map((p) => `${p.id}:${p.ply}`)).size);
  return own ? `${TRAIN_SIZE} positions: ${own} from your games, ${TRAIN_SIZE - own} puzzles` : `${TRAIN_SIZE} puzzles`;
}

/** Start a question's Train set; afterwards, back to Your stats. */
export function trainIt(row: Pick<StatRow, "key" | "train">, stats: Stats, back: () => void = () => {
  showMenu();
  showScreen("doing");
}, label?: string) {
  if (!row.train) return;
  openKey = row.key;
  void startTrain(stats.speed, row.train, ownPositions(row.train, stats), TRAIN_SIZE, TRAIN_OWN, back, label);
}

/** "Last 50 bullet games · won 22, lost 26, drew 2" */
export function statsLine(stats: Stats): string {
  const n = stats.games.length;
  const speed = stats.speed.toLowerCase();
  if (n < ENOUGH) return `Checking your ${speed} games: ${n} of ${stats.wanted}…`;
  const count = (r: string) => stats.games.filter((g) => g.result === r).length;
  const more = n < stats.wanted ? ` · checking ${stats.wanted - n} more…` : "";
  return `Last ${n} ${speed} games · won ${count("win")}, lost ${count("loss")}, drew ${count("draw")}${more}`;
}

// -- Drawing -----------------------------------------------------------------------------

let openKey: StatRow["key"] | null = null;

export function openRow(key: StatRow["key"] | null) {
  openKey = key;
}

function picture(row: StatRow): HTMLElement[] {
  const parts: HTMLElement[] = [];
  if (row.stack) {
    const total = row.stack.reduce((s, b) => s + b.value, 0);
    const bar = element("div", "ys-stack");
    const key = element("div", "ys-key");
    for (const part of row.stack) {
      const piece = element("i");
      piece.style.width = `${(100 * part.value) / total}%`;
      piece.style.background = part.colour ?? "";
      bar.append(piece);
      const item = element("span");
      const swatch = element("i");
      swatch.style.background = part.colour ?? "";
      item.append(swatch, `${part.label} `, element("b", "", part.text));
      key.append(item);
    }
    parts.push(bar, key);
  }
  if (row.bars?.length) {
    const most = Math.max(1, ...row.bars.map((b) => b.value));
    const list = element("div", "ys-bars");
    for (const bar of row.bars) {
      const line = element("div", "ys-bar");
      const track = element("span", "ys-track");
      const fill = element("i", bar.bad ? "bad" : "");
      fill.style.width = `${Math.max(2, Math.min(100, (100 * bar.value) / most))}%`;
      track.append(fill);
      line.append(element("span", "ys-label", bar.label), track, element("b", "", bar.text));
      list.append(line);
    }
    parts.push(list);
  }
  if (row.squares?.length) {
    const list = element("div", "ys-squares");
    for (const line of row.squares) {
      const item = element("div", "ys-sq-row");
      const boxes = element("span", "ys-sq");
      for (let i = 0; i < 10; i++) boxes.append(element("i", i < line.filled ? (line.bad ? "on bad" : "on") : ""));
      item.append(element("span", "ys-label", line.label), boxes, element("small", "", line.text));
      list.append(item);
    }
    parts.push(list);
  }
  if (row.table) {
    const table = element("table", "ys-table");
    const head = element("tr");
    for (const cell of row.table.head) head.append(element("th", "", cell));
    table.append(head);
    row.table.rows.forEach((cells, i) => {
      const line = element("tr", i === row.table!.bad ? "bad" : "");
      for (const cell of cells) line.append(element("td", "", cell));
      table.append(line);
    });
    parts.push(table);
  }
  return parts;
}

/** A tiny picture beside the answer (How do you lose: the stacked bar). */
function mini(row: StatRow): HTMLElement | null {
  if (!row.stack) return null;
  const total = row.stack.reduce((s, b) => s + b.value, 0);
  const bar = element("span", "ys-mini");
  for (const part of row.stack) {
    const piece = element("i");
    piece.style.width = `${(100 * part.value) / total}%`;
    piece.style.background = part.colour ?? "";
    bar.append(piece);
  }
  return bar;
}

const dateWords = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });

/** The games behind a row, in a sheet: tap one to open it at that move. */
function openGames(row: StatRow, stats: Stats) {
  openGameList(row.question, row.games, stats);
}

/** Games in a sheet: tap one to open it at the move that mattered. */
export function openGameList(title: string, refs: GameRef[], stats: Stats) {
  let sheet = document.getElementById("stats-games") as HTMLDialogElement | null;
  if (!sheet) {
    sheet = document.createElement("dialog");
    sheet.id = "stats-games";
    sheet.className = "settings-dialog plan-sheet";
    sheet.addEventListener("click", (event) => {
      if (event.target === sheet) sheet!.close();
    });
    document.body.append(sheet);
  }
  const dialog = sheet;
  const head = element("div", "hd-head");
  const close = element("button", "hd-more", "Close");
  close.type = "button";
  close.addEventListener("click", () => dialog.close());
  head.append(element("b", "", title), close);
  const list = element("ol", "hd-plan ys-games");
  for (const ref of refs) {
    const saved = stats.byId.get(ref.id);
    if (!saved) continue;
    const item = element("li");
    const go = element("button", "ys-game");
    go.type = "button";
    const result = saved.result === "win" ? "Won" : saved.result === "loss" ? "Lost" : "Drew";
    go.append(element("b", "", `${dateWords(saved.date)} · ${result} as ${saved.user === "white" ? "White" : "Black"}`),
      element("small", "", ref.ply ? `move ${Math.ceil(ref.ply / 2)}` : ""));
    go.addEventListener("click", () => {
      dialog.close();
      openGameAt(saved, ref);
    });
    item.append(go);
    list.append(item);
  }
  dialog.replaceChildren(head, list);
  if (!dialog.open) dialog.showModal();
}

// A game opened from here goes straight to its move: no slips pop-up
let quietFor: string | null = null;
let quietHooked = false;

/** Open one of your games in a review, on the board at the move that mattered. */
export function openGameAt(saved: SavedGame, ref: GameRef) {
  if (!quietHooked) {
    quietHooked = true;
    const others = slipsHooks.quiet;
    slipsHooks.quiet = () => (quietFor !== null && quietFor === currentGameId) || !!others?.();
  }
  quietFor = saved.id;
  const go = () => {
    set.currentView("board");
    applyView(); // (the board shown first, so it's drawn at its size)
    if (ref.ply) goTo(ref.ply);
    setTimeout(refresh);
  };
  const token = {};
  let mine: object | null = token;
  prepHooks.done = () => {
    prepHooks.done = undefined;
    if (mine !== token) return false;
    mine = null;
    go();
    return true;
  };
  reviewImported(saved);
  if (!preparing && mine === token) {
    mine = null;
    prepHooks.done = undefined;
    go();
  }
}

/** The screen: the subline, then the questions in their three groups. */
export function drawStats(box: HTMLElement, stats: Stats) {
  const parts: HTMLElement[] = [element("p", "ys-sub", statsLine(stats))];
  if (!stats.rows.length) {
    parts.push(element("p", "hd-note", "Your stats fill in as your games are checked. Keep this screen open."));
    box.replaceChildren(...parts);
    return;
  }
  let group: Group | null = null;
  for (const row of stats.rows) {
    if (row.group !== group) {
      group = row.group;
      parts.push(element("h3", "ys-group", GROUP_WORDS[group]));
    }
    parts.push(rowElement(row, stats, () => drawStats(box, stats)));
  }
  box.replaceChildren(...parts);
}


/** One question: its line, and (open) the picture, what to do, and its buttons. */
export function rowElement(row: StatRow, stats: Stats, redraw: () => void, back?: () => void,
  state: { key: StatRow["key"] | null } = { get key() { return openKey; }, set key(k) { openKey = k; } }): HTMLElement {
    const open = state.key === row.key;
    const item = element("div", `ys-row${open ? " open" : ""}`);
    const top = element("button", "ys-head");
    top.type = "button";
    top.setAttribute("aria-expanded", String(open));
    const qa = element("span", "ys-qa");
    qa.append(element("small", "", row.question), element("b", "", row.answer));
    top.append(element("i", `ys-dot ${row.tone}`), qa);
    const tiny = mini(row);
    if (tiny) top.append(tiny);
    top.append(element("span", "ys-chev", open ? "⌄" : "›"));
    top.addEventListener("click", () => {
      state.key = open ? null : row.key;
      redraw();
    });
    item.append(top);
    if (open) {
      const detail = element("div", "ys-detail");
      detail.append(...picture(row));
      if (row.todo) detail.append(element("p", "ys-todo", row.todo));
      const buttons = element("div", "ys-buttons");
      if (row.games.length) {
        const see = element("button", "ys-see", `See the ${row.games.length === 1 ? "game" : `${row.games.length} games`}`);
        see.type = "button";
        see.addEventListener("click", () => openGames(row, stats));
        buttons.append(see);
      }
      if (row.train) {
        const train = element("button", "ys-train", `Train ${row.train.name.toLowerCase().replace("keeping your queen safe", "your queen")}`);
        train.type = "button";
        train.addEventListener("click", () => trainIt(row, stats, back));
        buttons.append(train);
      }
      if (buttons.childElementCount) detail.append(buttons);
      item.append(detail);
    }
  return item;
}
