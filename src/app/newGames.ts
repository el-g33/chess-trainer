// Games you've just brought in: a loading screen while Stockfish takes a quick
// look at each (your accuracy, your opening, your slips), then what it found.
// And, if you've switched it on (Settings › Gameplay › Game reviews), a full
// review of your latest ones in the background, so they open straight away.

import { startLoadAnimation } from "../loading";
import { readPgn } from "../pgn";
import { gameAccuracy } from "../phaseStats";
import { type SavedGame, element, loadHistory } from "./coach";
import { $, autoReviewBox } from "./dom";
import { refresh } from "./draw";
import { checkGames, goFirst, prepareReview } from "./gameChecks";
import { analysisKeyOf, keepAnalysisOf, savedAnalyses, wantedDepth } from "./matches";
import { checkedGame } from "./statsScreen";
import { currentView, menuOpen, preparing } from "./state";

const CHECK_NOW = 20; // the most games checked while you wait (the rest while Home is open)
const REVIEW_NEW = 5; // the most reviewed ahead of time
const WAITING_KEY = "chess-trainer-to-review"; // ids of games to review, newest first

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Time left, said loosely. */
function timeLeft(seconds: number): string {
  if (seconds < 4) return "nearly done";
  if (seconds < 55) return `about ${Math.ceil(seconds / 10) * 10} seconds left`;
  const minutes = Math.max(1, Math.round(seconds / 60));
  return `about ${plural(minutes, "minute")} left`;
}

/** What the games just checked say: your accuracy, and the openings you played. */
function drawFound(games: SavedGame[], total: number) {
  const read = games.flatMap((g) => checkedGame(g) ?? []);
  const accuracies = read.map(gameAccuracy).filter((a): a is number => a !== undefined);
  const parts: HTMLElement[] = [];
  if (accuracies.length) {
    const figure = element("p", "ng-accuracy");
    figure.append(element("b", "", `${Math.round(accuracies.reduce((a, b) => a + b, 0) / accuracies.length)}%`),
      element("small", "", accuracies.length === 1 ? "Your accuracy" : "Your average accuracy"));
    parts.push(figure);
  }
  const openings = new Map<string, number>();
  for (const { opening } of read) if (opening) openings.set(opening, (openings.get(opening) ?? 0) + 1);
  if (openings.size) {
    const list = element("ul", "ng-openings");
    const rows = [...openings].sort((a, b) => b[1] - a[1]);
    for (const [name, count] of rows.slice(0, 4)) {
      const row = element("li");
      row.append(element("span", "", name), element("b", "", String(count)));
      list.append(row);
    }
    parts.push(element("h4", "", "Openings you played"), list);
    if (rows.length > 4) parts.push(element("small", "ng-note", `and ${plural(rows.length - 4, "other")}`));
  }
  const notes: string[] = [];
  if (!read.length) notes.push("These games were too short to check.");
  if (total > games.length) notes.push(`The other ${total - games.length} are checked while you're on Home.`);
  if (autoReviewBox.checked) notes.push(games.length === 1 ? "It's being reviewed now, so it will open straight away." : `Your latest ${Math.min(REVIEW_NEW, games.length)} are being reviewed now, so they open straight away.`);
  if (notes.length) parts.push(element("p", "ng-note", notes.join(" ")));
  $("ng-found").replaceChildren(...parts);
}

/** The loading screen: a quick check of the games just brought in, newest first. */
export async function checkNewGames(fresh: SavedGame[]) {
  if (!fresh.length) return;
  const newest = [...fresh].sort((a, b) => b.date.localeCompare(a.date));
  wait(newest.slice(0, REVIEW_NEW));
  const games = newest.slice(0, CHECK_NOW);
  const box = $("new-games");
  const close = $<HTMLButtonElement>("ng-close");
  let open = true;
  let done = 0;
  $("ng-title").textContent = `${plural(fresh.length, "new game")}`;
  $("ng-checking").hidden = false;
  $("ng-found").hidden = true;
  const say = (text: string) => {
    $("ng-progress").textContent = text;
    $("ng-fill").style.width = `${(done / games.length) * 100}%`;
  };
  say(games.length < fresh.length ? `Checking your latest ${games.length}` : "Checking how you played");
  close.textContent = "Skip";
  close.classList.remove("accent");
  const stopAnimation = startLoadAnimation($("ng-stage"), $("ng-caption"));
  const shut = () => {
    open = false;
    stopAnimation();
    box.hidden = true;
    refresh();
  };
  close.onclick = shut;
  box.hidden = false;
  $("ng-card").focus({ preventScroll: true });
  const start = performance.now();
  await goFirst(() => checkGames(games, () => open, () => {
    done++;
    const each = (performance.now() - start) / 1000 / done;
    say(`Checked ${done} of ${games.length}${done < games.length ? ` · ${timeLeft(each * (games.length - done))}` : ""}`);
  }, true));
  if (!open) return;
  stopAnimation();
  $("ng-checking").hidden = true;
  drawFound(games, fresh.length);
  $("ng-found").hidden = false;
  close.textContent = "Done";
  close.classList.add("accent");
  $("ng-card").focus({ preventScroll: true });
  refresh();
}

// -- Full reviews ahead of time ---------------------------------------------------------------

function waiting(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(WAITING_KEY) ?? "[]");
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function keepWaiting(ids: string[]) {
  try {
    if (ids.length) localStorage.setItem(WAITING_KEY, JSON.stringify(ids));
    else localStorage.removeItem(WAITING_KEY);
  } catch {
    // (storage full: they're reviewed when you open them)
  }
}

function wait(games: SavedGame[]) {
  if (!autoReviewBox.checked) return;
  const ids = games.map((g) => g.id);
  keepWaiting([...ids, ...waiting().filter((id) => !ids.includes(id))].slice(0, REVIEW_NEW));
}

/** Not while Stockfish has something of yours to look at (a board, a review being prepared, new games being checked). */
const free = () => autoReviewBox.checked && !document.hidden && !preparing && (menuOpen || currentView === "history") && !!$("new-games").hidden;

let reviewingAhead = false;

async function reviewWaiting() {
  if (reviewingAhead || !free()) return;
  const [id] = waiting();
  if (!id) return;
  reviewingAhead = true;
  try {
    const saved = loadHistory().find((g) => g.id === id);
    const [parsed] = saved ? readPgn(saved.pgn) : [];
    if (parsed) {
      const { game } = parsed.load();
      const depth = wantedDepth();
      const key = analysisKeyOf(game, depth);
      if (game.length && !savedAnalyses()[key]) {
        const done = await goFirst(() => prepareReview(game, depth, free, (found) => keepAnalysisOf(game, found, key), saved?.user));
        if (!done) return; // (stopped: again when there's a quiet moment)
      }
    }
    keepWaiting(waiting().filter((other) => other !== id));
  } finally {
    reviewingAhead = false;
  }
}

/** The switch, and a look now and then for a game to review. */
export function setupNewGames() {
  autoReviewBox.addEventListener("change", () => {
    if (!autoReviewBox.checked) keepWaiting([]);
  });
  window.setInterval(() => void reviewWaiting(), 2000);
}
