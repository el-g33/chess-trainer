// Your games from Lichess and chess.com: brought into Game history with the
// Get my games button, and reviewed from there (or from the Analyse a game screen)

import { OnlineError, SOURCE_NAMES, type OnlineGame, type Source, type Wanted, chesscomMonthUrl, fetchChesscom, fetchLichess, fromPgnFile, youIn } from "../online";
import { type PgnGame, readPgn } from "../pgn";

import { type SavedGame, drawDataCounts, historyRow, loadHistory, saveHistory, setHistoryFrom, filterHistory } from "./coach";
import { syncDropdowns } from "../dropdown";
import { checkNewGames } from "./newGames";
import { $, chesscomUserBox, lichessUserBox, menu, profileDialog } from "./dom";
import { refresh } from "./draw";
import { startPreparing } from "./matches";
import { pgnStatus, pickSide } from "./pgnScreens";
import { saveSettings } from "./settings";
import { playerName } from "./playerBars";
import type { Speed } from "../howYouDo";
import { showMenu } from "./startMenu";
import { type HomeScreen, hideMenu, resetBoard, showScreen } from "./startScreens";
import { freshViewTrail, menuOpen, pgnGames, set } from "./state";

// chess.com's import is switched off until chess.com gives its written OK: its
// data API invites it, but its User Agreement (section 4D) asks for written
// permission for tools built on its content. Games from chess.com can still be
// pasted in (a PGN copied or downloaded there). Lichess's terms allow it.
export const CHESSCOM_IMPORT = false;

const FIRST_IMPORT = 50; // games per site the first time (and per "Get older games")
const NEWER_MAX = 200; // the most new games per site in one go

export let importing = false;
export let importNote = ""; // what the last import found (or what went wrong)
export const clearImportNote = () => (importNote = "");

const usernames = (): Partial<Record<Source, string>> => ({
  ...(lichessUserBox.value.trim() ? { lichess: lichessUserBox.value.trim() } : {}),
  ...(CHESSCOM_IMPORT && chesscomUserBox.value.trim() ? { chesscom: chesscomUserBox.value.trim() } : {}),
});

/** Get my games: what's new since the last import (or, with `older`, the 50
 *  before the oldest you have). No usernames yet: Settings, to add them. */
export async function importGames(older = false) {
  const names = usernames();
  if (!Object.keys(names).length) {
    openAccounts();
    return;
  }
  if (importing) return;
  importing = true;
  importNote = older ? "Getting older games..." : "Getting your games...";
  drawYourGames();
  refresh();
  const history = loadHistory();
  const counts: string[] = [];
  const problems: string[] = [];
  const fresh: SavedGame[] = [];
  for (const [source, name] of Object.entries(names) as [Source, string][]) {
    const dates = history.filter((g) => g.source === source).map((g) => Date.parse(g.date));
    const wanted: Wanted = !dates.length ? { max: FIRST_IMPORT }
      : older ? { max: FIRST_IMPORT, before: Math.min(...dates) }
        : { max: NEWER_MAX, since: Math.max(...dates) };
    try {
      const games = source === "lichess" ? await fetchLichess(name, wanted) : await fetchChesscom(name, wanted);
      const added = addToHistory(games);
      fresh.push(...added);
      counts.push(`${added.length} from ${SOURCE_NAMES[source]}`);
    } catch (error) {
      problems.push(error instanceof OnlineError ? error.message : `Something went wrong with ${SOURCE_NAMES[source]}.`);
    }
  }
  importing = false;
  const total = counts.reduce((sum, c) => sum + parseInt(c, 10), 0);
  importNote = [
    counts.length ? (total ? `${older ? "Older games" : "New games"}: ${counts.join(", ")}.` : older ? "No older games found." : "No new games since last time.") : "",
    ...problems,
  ].filter(Boolean).join(" ");
  drawYourGames();
  refresh();
  await checkNewGames(fresh);
}

/** Into the history, leaving out games already there. Returns the new ones. */
function addToHistory(games: OnlineGame[]): SavedGame[] {
  const history = loadHistory();
  const have = new Set(history.map((g) => g.id));
  const fresh: SavedGame[] = games.filter((g) => !have.has(g.id)).map((g) => ({
    id: g.id, date: g.date, pgn: g.pgn, user: g.user, level: 0, opening: g.opening, timeControl: g.timeControl,
    result: g.result, mode: "practice", source: g.source, opponent: g.opponent, opponentRating: g.opponentRating, speed: g.speed,
  }));
  if (fresh.length) saveHistory([...fresh, ...history]);
  return fresh;
}

/** Games from Lichess or chess.com in a PGN (an opened .pgn file, or pasted),
 *  into Game history. You're found by name (your usernames, or the one player
 *  in every game); otherwise you say which side you are in the first game.
 *  Returns what happened, in a line (nothing when you cancelled). */
async function addGamesFromPgn(found: PgnGame[]): Promise<{ text: string; problem: boolean; fresh?: SavedGame[] } | null> {
  if (!found.length) return { text: "No games found in that file.", problem: true };
  let you = youIn(found.map((g) => g.headers), [playerName(), lichessUserBox.value, chesscomUserBox.value]);
  if (!you) {
    const side = await pickSide(found[0].headers);
    if (side === "cancel" || side === null) return null;
    you = (side === "white" ? found[0].headers.White : found[0].headers.Black) ?? "";
    if (!you || you === "?") return null;
  }
  const { games, skipped } = fromPgnFile(found, you);
  const fresh = addToHistory(games);
  const added = fresh.length;
  const already = games.length - added;
  if (!games.length) {
    return { text: "None of these games could be added: only finished, standard games of yours from Lichess or chess.com can go into Game history.", problem: true };
  }
  return {
    text: [
      added ? `Added ${added} ${added === 1 ? "game" : "games"} to Game history.` : "",
      already ? `${already} ${already === 1 ? "was" : "were"} already there.` : "",
      skipped ? `${skipped} left out (not finished, not standard chess, or not yours).` : "",
    ].filter(Boolean).join(" "),
    problem: false,
    fresh,
  };
}

/** Analyse a game's Add to Game history: the games in the box. */
export async function addPgnToHistory() {
  if (!pgnGames.length) return;
  const done = await addGamesFromPgn(pgnGames);
  if (!done) return;
  pgnStatus.classList.toggle("problem", done.problem);
  pgnStatus.textContent = done.text;
  drawYourGames();
  refresh();
  void checkNewGames(done.fresh ?? []);
}

/** Game history's Import PGN: a .pgn file from this
 *  device, its games into Game history, then the history to see them. */
export function chooseHistoryFile() {
  $<HTMLInputElement>("history-file").click();
}

// -- Import PGN: a month of chess.com games, by a link your browser opens ----------
// (The app only builds the address of chess.com's public monthly download, the one
// you could type yourself; your browser fetches it, one month at a time, and you
// open the file it saves. Nothing is fetched from chess.com by the app.)

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function drawImportLink() {
  const months = $<HTMLSelectElement>("cc-month");
  const year = Number($<HTMLSelectElement>("cc-year").value);
  // (no month that hasn't happened yet)
  const now = new Date();
  for (const option of months.options) {
    option.disabled = year === now.getFullYear() && Number(option.value) > now.getMonth() + 1;
  }
  if (months.selectedOptions[0]?.disabled) months.value = String(now.getMonth() + 1);
  const month = Number(months.value);
  syncDropdowns();
  const url = chesscomMonthUrl($<HTMLInputElement>("cc-user").value, year, month);
  const link = $<HTMLAnchorElement>("cc-link");
  if (url) link.href = url;
  else link.removeAttribute("href");
  link.classList.toggle("off", !url);
  link.setAttribute("aria-disabled", String(!url));
  $("cc-link-text").textContent = url ? `Download ${MONTHS[month - 1]} ${year}` : "Add your username first";
}

/** Import PGN: the dialog (a chess.com month to download, then the file to open). */
export function openImport() {
  const user = $<HTMLInputElement>("cc-user");
  user.value = chesscomUserBox.value;
  const now = new Date();
  const years = $<HTMLSelectElement>("cc-year");
  if (!years.options.length) {
    for (let y = now.getFullYear(); y >= 2007; y--) years.append(new Option(String(y), String(y)));
    $<HTMLSelectElement>("cc-month").append(...MONTHS.map((m, i) => new Option(m, String(i + 1))));
    years.value = String(now.getFullYear());
    $<HTMLSelectElement>("cc-month").value = String(now.getMonth() + 1);
  }
  drawImportLink();
  $<HTMLDialogElement>("import-dialog").showModal();
}

async function importHistoryFile(file: File) {
  const found = readPgn(await file.text()).filter((g) => g.load().game.length > 0);
  const done = await addGamesFromPgn(found);
  if (!done) return;
  importNote = done.text;
  if (profileDialog.open) profileDialog.close();
  showHistory();
  void checkNewGames(done.fresh ?? []);
}

/** Game history, from Your profile (the way back is the menu, as usual). */
export function showHistory(speed: Speed | "all" = "all", review = false) {
  if (menuOpen) {
    // (Back goes to the screen it was opened from)
    const screen = menu.querySelector<HTMLElement>(".screen:not([hidden])")?.dataset.screen as HomeScreen | undefined;
    setHistoryFrom({ review, back: () => { showMenu(); showScreen(screen ?? "welcome"); } });
    filterHistory(speed);
    freshViewTrail();
    hideMenu();
  }
  set.currentView("history");
  refresh();
}

/** Your profile: your name, your online usernames and your data. */
export function openProfile() {
  drawDataCounts();
  profileDialog.showModal();
}

/** Your profile, at the username boxes. */
export function openAccounts() {
  openProfile();
  $("online-accounts").scrollIntoView({ block: "center" });
  (CHESSCOM_IMPORT && lichessUserBox.value ? chesscomUserBox : lichessUserBox).focus();
}

/** Review a game from Lichess or chess.com: your side is known, so straight in. */
export function reviewImported(saved: SavedGame) {
  const [parsed] = readPgn(saved.pgn);
  if (!parsed) return;
  const { game: loaded } = parsed.load();
  set.mode("practice");
  resetBoard(loaded, parsed.headers);
  set.currentGameId(saved.id);
  set.canReview(false);
  set.reviewing(true);
  set.reviewTitle(`Reviewing: ${parsed.title}`);
  set.reviewSide(saved.user);
  set.gameOrigin("analysis");
  set.viewPly(loaded.length ? 0 : null); // start from the first position and step through
  set.orientation(saved.user);
  set.currentView("stats");
  if (menuOpen) hideMenu();
  startPreparing();
  refresh();
}

/** See all games: the history, with the way back to Analyse a game. */
export function showAllGames() {
  showHistory("all", true);
}

export function setupOnlineGames() {
  $("your-games-get").addEventListener("click", () => void importGames());
  $("your-games-all").addEventListener("click", showAllGames);
  // Your profile: Game history; Game history's Import PGN: games from a .pgn file
  $("profile-history").addEventListener("click", () => {
    profileDialog.close();
    showHistory();
  });
  // Import PGN: the username is kept with your others (Your profile)
  $<HTMLInputElement>("cc-user").addEventListener("input", () => {
    chesscomUserBox.value = $<HTMLInputElement>("cc-user").value.trim();
    saveSettings();
    drawImportLink();
  });
  for (const id of ["cc-month", "cc-year"]) $(id).addEventListener("change", drawImportLink);
  $("cc-link").addEventListener("click", (event) => {
    if (!$<HTMLAnchorElement>("cc-link").href) {
      event.preventDefault();
      $<HTMLInputElement>("cc-user").focus();
    }
  });
  $("import-choose").addEventListener("click", () => {
    $<HTMLDialogElement>("import-dialog").close();
    chooseHistoryFile();
  });
  $<HTMLInputElement>("history-file").addEventListener("change", (event) => {
    const box = event.target as HTMLInputElement;
    const file = box.files?.[0];
    box.value = ""; // (the same file can be chosen again)
    if (file) void importHistoryFile(file);
  });
  // Your profile: the chess.com box only while its import is on
  for (const element of [chesscomUserBox, document.querySelector<HTMLElement>('label[for="chesscom-user"]')]) {
    if (element) element.hidden = !CHESSCOM_IMPORT;
  }
  const independent = " Chess Trainer is not affiliated with Chess.com or Lichess.";
  $("online-note").textContent = (CHESSCOM_IMPORT
    ? "Your usernames, to bring your games into Game history. Only your public games are read; nothing is posted."
    : "Your Lichess username, to bring your games into Game history. Only your public games are read; nothing is posted. " +
      "Games from Chess.com: use Import PGN in Game history, which makes the download link for a month of your games.") + independent;
}

/** The Analyse a game screen: your three latest games, to review with a tap. */
export function drawYourGames() {
  const box = $("your-games");
  const all = loadHistory();
  const games = all.slice(0, 3);
  const places = new Set(all.map((g) => g.source ?? "app")).size;
  const list = box.querySelector<HTMLElement>(".your-games-list")!;
  list.replaceChildren(...games.map((saved) => historyRow(saved, places > 1)));
  $("your-games-empty").hidden = games.length > 0;
  $("your-games-all").hidden = !games.length;
  const get = $<HTMLButtonElement>("your-games-get");
  get.disabled = importing;
  get.lastChild!.textContent = importing ? " Getting..." : " Get my games";
  $("your-games-note").textContent = importNote;
}
