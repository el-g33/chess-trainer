// Home, coach first: what the coach says about your games, today's session,
// How you're doing (one time control at a time), and its own screen with the
// figures. Your games are checked in the background while Home is open.

import {
  type DoingGame, type Figures, type Speed, type SpeedReport, HABIT_WORDS, RECENT, basicsFirst, coachSays, howYouDo, perGame, speedOf, toCheck, worstPhase,
} from "../howYouDo";
import { dueMistakes } from "../mistakes";
import type { Phase } from "../plan";
import { element, loadHistory } from "./coach";
import { $, menu } from "./dom";
import { checkGames, loadChecks } from "./gameChecks";
import { planToday, openPlan } from "./lessonPlan";
import { openImport } from "./onlineGames";
import { startPractice } from "./openingDemos";
import { showScreen } from "./startScreens";

const SPEED_KEY = "chess-trainer-doing-speed";
const PHASES: [Phase, string][] = [["opening", "Opening"], ["middlegame", "Middlegame"], ["endgame", "Endgame"]];

/** Your games the coach looks at: from Lichess or chess.com, and your games against the coach. */
function doingGames(): DoingGame[] {
  return loadHistory().filter((g) => g.source || g.mode === "play")
    .map((g) => ({ id: g.id, date: g.date, speed: speedOf(g), result: g.result }));
}

/** The time control shown: the one you chose, else the one you played last. */
function chosen(reports: SpeedReport[]): SpeedReport | undefined {
  const kept = localStorage.getItem(SPEED_KEY);
  return reports.find((r) => r.speed === kept) ?? [...reports].sort((a, b) => b.latest.localeCompare(a.latest))[0];
}

const words = (speed: Speed) => speed.toLowerCase();

function speedChips(reports: SpeedReport[], on: SpeedReport | undefined, redraw: () => void): HTMLElement | null {
  if (reports.length < 2) return null;
  const chips = element("div", "hd-speeds");
  chips.setAttribute("role", "group");
  chips.setAttribute("aria-label", "Time control");
  for (const report of reports) {
    const chip = element("button", report === on ? "on" : "", report.speed);
    chip.type = "button";
    chip.setAttribute("aria-pressed", String(report === on));
    chip.addEventListener("click", () => {
      localStorage.setItem(SPEED_KEY, report.speed);
      redraw();
    });
    chips.append(chip);
  }
  return chips;
}

function phaseTiles(figures: Figures): HTMLElement {
  const worst = worstPhase(figures);
  const tiles = element("div", "hd-phases");
  for (const [phase, name] of PHASES) {
    const { reached, slips } = figures.phases[phase];
    const tile = element("div", `hd-phase${phase === worst ? " worst" : ""}`);
    tile.append(element("small", "", name), element("b", "", reached ? perGame(slips) : "–"));
    tiles.append(tile);
  }
  return tiles;
}

// -- Home ---------------------------------------------------------------------------------------

/** Today's session: your plan's, or your mistakes due, or a plan to make. */
function drawToday() {
  const box = $("home-today");
  const head = element("div", "hd-head");
  head.append(element("b", "", "Today's session"));
  const plan = planToday();
  const due = dueMistakes();
  let note: string;
  let go: HTMLButtonElement;
  if (plan) {
    head.append(element("small", "", plan.line));
    note = plan.focus;
    go = element("button", "hd-go accent", plan.go);
    go.addEventListener("click", plan.start);
  } else if (due.length) {
    const now = due.slice(0, 10);
    note = `${now.length} of your mistakes${due.length > now.length ? ` (${due.length} due in all)` : ""}, each one from your games.`;
    go = element("button", "hd-go accent", "Start today's session");
    go.addEventListener("click", () => startPractice(now));
  } else {
    head.replaceChildren(element("b", "", "Your lesson plan"));
    note = "Four weeks of sessions, made from what your games show.";
    go = element("button", "hd-go accent", "Make my plan");
    go.addEventListener("click", openPlan);
  }
  go.type = "button";
  box.replaceChildren(head, element("p", "hd-note", note), go);
}

/** How you're doing, on Home. */
function drawDoingCard(reports: SpeedReport[], on: SpeedReport | undefined) {
  const box = $("home-doing");
  if (!on) {
    box.replaceChildren();
    return;
  }
  const head = element("div", "hd-head");
  head.append(element("b", "", "How you're doing"));
  const more = element("button", "hd-more", "Details ›");
  more.type = "button";
  more.addEventListener("click", () => showScreen("doing"));
  head.append(more);
  const parts: HTMLElement[] = [head];
  const chips = speedChips(reports, on, drawHomeCoach);
  if (chips) parts.push(chips);
  if (on.recent) {
    const older = on.checked < on.total ? ` · ${on.checked} of ${on.total} checked so far` : "";
    parts.push(phaseTiles(on.recent), element("p", "hd-note", `Slips a game, in your last ${on.recent.games} ${words(on.speed)} game${on.recent.games === 1 ? "" : "s"}${older}`));
  } else {
    parts.push(element("p", "hd-note", `Checking your ${words(on.speed)} games…`));
  }
  box.replaceChildren(...parts);
}

const homeOpen = () => !menu.hidden && !menu.querySelector<HTMLElement>('.screen[data-screen="welcome"]')!.hidden;
const doingOpen = () => !menu.hidden && !menu.querySelector<HTMLElement>('.screen[data-screen="doing"]')!.hidden;
let checking: { first: Speed | undefined } | null = null;

/** Check your games (the chosen time control's latest first, then the others')
 *  while Home or How you're doing is open. */
function keepChecking(games: DoingGame[], first: Speed | undefined) {
  if (checking && checking.first === first) return;
  const list = toCheck(games, loadChecks(), first);
  if (!list.length) return;
  const byId = new Map(loadHistory().map((g) => [g.id, g]));
  const saved = list.flatMap((g) => byId.get(g.id) ?? []);
  const mine = { first };
  checking = mine; // (a new run stops the one before)
  // (after the screen has drawn)
  setTimeout(() => {
    if (checking !== mine) return;
    void checkGames(saved, () => checking === mine && (homeOpen() || doingOpen()), () => {
      if (homeOpen()) drawHomeCoach(false);
      else if (doingOpen()) drawDoing(false);
    }).finally(() => {
      if (checking === mine) checking = null;
    });
  }, 600);
}

/** Home: what the coach says, today's session, and how you're doing. */
export function drawHomeCoach(check = true) {
  const games = doingGames();
  const reports = howYouDo(games, loadChecks());
  const on = chosen(reports);
  $("home-bubble").textContent = coachSays(on);
  drawToday();
  drawDoingCard(reports, on);
  if (check) keepChecking(games, on?.speed);
}

// -- How you're doing ---------------------------------------------------------------------------

function tile(value: string, label: string, change?: { text: string; better: boolean }): HTMLElement {
  const box = element("div", "doing-tile");
  box.append(element("b", "", value), element("span", "", label));
  if (change) box.append(element("small", change.better ? "better" : "worse", change.text));
  return box;
}

/** Against your earlier games: "▼ from 2.1" (lower is better, except your score). */
function compare(now: number, before: number | undefined, show: (n: number) => string, higherIsBetter = false) {
  if (before === undefined || show(now) === show(before)) return undefined;
  const up = now > before;
  return { text: `${up ? "▲" : "▼"} from ${show(before)}`, better: up === higherIsBetter };
}

function meterRow(label: string, value: string, share: number, low = false): HTMLElement {
  const line = element("div", "mo-row");
  const top = element("div", "mo-row-head");
  top.append(element("span", "", label), element("b", low ? "mo-low" : "", value));
  const bar = element("div", "mo-meter");
  const fill = element("span", low ? "low" : "");
  fill.style.width = `${Math.max(0, Math.min(100, share))}%`;
  bar.append(fill);
  line.append(top, bar);
  return line;
}

export function drawDoing(check = true) {
  const box = $("doing");
  const games = doingGames();
  const reports = howYouDo(games, loadChecks());
  const on = chosen(reports);
  if (!on) {
    const go = element("button", "hd-go accent", "Bring in your games");
    go.type = "button";
    go.addEventListener("click", () => document.getElementById("home-import")?.click());
    box.replaceChildren(element("p", "hd-note doing-wide", coachSays(undefined)), go);
    return;
  }
  const parts: HTMLElement[] = [];
  const chips = speedChips(reports, on, drawDoing);
  if (chips) {
    chips.classList.add("doing-wide");
    parts.push(chips);
  }
  const recent = on.recent;
  const earlier = on.earlier;
  const speed = words(on.speed);
  const about = !recent ? `Checking your ${speed} games…`
    : earlier ? `Your last ${recent.games} ${speed} games, against the ${earlier.games} before them`
      : `Your last ${recent.games} ${speed} game${recent.games === 1 ? "" : "s"}`;
  const still = Math.min(RECENT, on.total) - (recent?.games ?? 0);
  const older = on.total - on.checked;
  parts.push(element("p", "hd-note doing-wide", still > 0 ? `${about}. Checking ${still} more…`
    : older > 0 ? `${about}. Going through the rest of your history: ${on.checked} of ${on.total} ${speed} games checked…` : `${about}.`));
  if (recent) {
    const tiles = element("div", "doing-tiles doing-wide");
    tiles.append(
      tile(perGame(recent.blunders), "Blunders a game", compare(recent.blunders, earlier?.blunders, perGame)),
      tile(perGame(recent.mistakes), "Mistakes a game", compare(recent.mistakes, earlier?.mistakes, perGame)),
      tile(perGame(recent.tactics), "Tactics missed a game", compare(recent.tactics, earlier?.tactics, perGame)),
      tile(`${recent.score}%`, "Your score", compare(recent.score, earlier?.score, (n) => `${Math.round(n)}%`, true)),
    );
    parts.push(tiles);

    // Where the slips come
    const where = element("div", "mo-box");
    where.append(element("h3", "", "Where your slips come"));
    const worst = worstPhase(recent);
    const most = Math.max(0.1, ...PHASES.map(([p]) => recent.phases[p].slips));
    for (const [phase, name] of PHASES) {
      const { reached, slips } = recent.phases[phase];
      if (!reached) continue;
      where.append(meterRow(`${name} · ${reached} game${reached === 1 ? "" : "s"}`, `${perGame(slips)} a game`, (100 * slips) / most, phase === worst));
    }
    parts.push(where);

    // What keeps happening
    const habits = recent.habits.slice(0, 4);
    if (habits.length) {
      const keeps = element("div", "mo-box");
      keeps.append(element("h3", "", "What keeps happening"));
      for (const habit of habits) {
        const name = HABIT_WORDS[habit.theme];
        keeps.append(meterRow(name.charAt(0).toUpperCase() + name.slice(1), `${habit.games} of ${recent.games} games`, (100 * habit.games) / recent.games, habit === habits[0]));
      }
      parts.push(keeps);
    }
  }
  const say = element("p", "mo-say doing-wide", coachSays(on));
  const progress = element("button", "hd-more doing-wide", "Your progress over time ›");
  progress.type = "button";
  progress.addEventListener("click", () => showScreen("progress"));
  parts.push(say, progress);
  box.replaceChildren(...parts);
  if (check) keepChecking(games, on.speed);
}

export function setupDoing() {
  $("home-import").addEventListener("click", () => {
    openImport();
  });
}

// Coach me on, Auto: worked out again only when games or checks have changed
let basicsKnown: { key: string; first: boolean | undefined } | null = null;

/** Whether your games say the coach should stick to the basics (see basicsFirst). */
export function basicsFromGames(): boolean | undefined {
  const games = doingGames();
  const checks = loadChecks();
  const key = `${games.length}:${Object.keys(checks).length}:${localStorage.getItem(SPEED_KEY) ?? ""}`;
  if (basicsKnown?.key !== key) basicsKnown = { key, first: basicsFirst(chosen(howYouDo(games, checks))) };
  return basicsKnown.first;
}
