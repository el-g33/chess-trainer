// Home: a greeting, one button for what's next, and your accuracy at each time
// control (tap one: src/app/howPlay.ts); and the questions about your play, with
// your weekly test. Your games are checked in the background while these are open.

import {
  type DoingGame, type Speed, type SpeedReport, basicsFirst, coachSays, howYouDo, speedOf, toCheck,
} from "../howYouDo";
import { GROUP_WORDS, type Group, type TestKind, lastTest, secondsFor, testPlan, weeklyDue, groupsFor } from "../weakTests";
import { element, loadHistory } from "./coach";
import { $ } from "./dom";
import { checkGames, loadChecks } from "./gameChecks";
import { openImport } from "./onlineGames";
import { showMenu } from "./startMenu";
import { pickGreeting, showScreen } from "./startScreens";
import { icon } from "../icons";
import { clearFresh, freshResult, loadTests, ownCount, startTest } from "./tests";
import { drawStats, statsFor } from "./statsScreen";
import { phaseReport } from "../phaseStats";
import { drawHow, drawSpeed, screenOpen } from "./howPlay";
import { greeting, set } from "./state";
import { courseWaiting } from "./storyLesson";
import { dueMistakes } from "../mistakes";

const SPEED_KEY = "chess-trainer-doing-speed";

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

// -- Home ---------------------------------------------------------------------------------------


// The time controls, as pictures. Home has room for four: those you play, untimed games last
const MODES: { speed: Speed; ico: string }[] = [
  { speed: "Bullet", ico: "bullet" }, { speed: "Blitz", ico: "blitz" }, { speed: "Rapid", ico: "rapid" },
  { speed: "Daily", ico: "sunrise" }, { speed: "Classical", ico: "hourglass" }, { speed: "Untimed", ico: "infinity" },
];
const ROOM = 4;

// (made once and updated: a tap would be lost if they were replaced while games are checked)
let tiles: { speed: Speed; button: HTMLButtonElement; figure: HTMLElement }[] | null = null;
let caption: HTMLElement;

/** Home: your accuracy at each time control you play; tap one for your games at it. */
function drawAccuracy(reports: SpeedReport[], checking: boolean) {
  const box = $("home-accuracy");
  if (!tiles) {
    caption = element("small", "ha-caption");
    const row = element("div", "ha-tiles");
    tiles = MODES.map(({ speed, ico }) => {
      const button = document.createElement("button");
      button.type = "button";
      const picture = element("span", "ha-ico");
      picture.innerHTML = icon(ico, 22);
      const figure = element("b");
      button.append(picture, figure, element("small", "", speed));
      button.addEventListener("click", () => {
        localStorage.setItem(SPEED_KEY, speed);
        showScreen("speed");
      });
      row.append(button);
      return { speed, button, figure };
    });
    box.append(caption, row);
  }
  box.hidden = !reports.length;
  caption.textContent = checking ? "Your accuracy · still checking your games" : "Your accuracy";
  let shown = 0;
  for (const { speed, button, figure } of tiles) {
    const has = reports.some((r) => r.speed === speed) && shown < ROOM;
    button.hidden = !has;
    if (!has) continue;
    shown++;
    const accuracy = phaseReport(statsFor(speed).games).accuracy;
    figure.textContent = accuracy === undefined ? "–" : `${accuracy}%`;
    button.setAttribute("aria-label", accuracy === undefined ? `${speed}: not checked yet` : `${speed}: ${accuracy}% accuracy`);
  }
}

/** Home's one button: your opening course, then your mistakes that are due, else a game. */
function drawNext(any: boolean) {
  const button = $<HTMLButtonElement>("home-go");
  const course = courseWaiting();
  const [label, run] = !any ? ["Bring in your games", openImport] as const
    : course ? [`${course.started ? "Carry on" : "Start"}: ${course.title}`, course.open] as const
      : dueMistakes().length ? ["Practise your mistakes", () => $("train-mistakes").click()] as const
        : ["Play a game", () => showScreen("play")] as const;
  button.textContent = label;
  button.onclick = run;
  $("home-import").hidden = !any; // (it's the button itself until there are some)
}

// The screens that show your figures, and drawing each again as games are checked
const SHOWS: [string, () => void][] = [
  ["welcome", () => drawHomeCoach(false)], ["speed", () => drawSpeed(false)], ["how", () => drawHow(false)], ["doing", () => drawDoing(false)],
];
const showing = () => SHOWS.find(([name]) => screenOpen(name));
let checking: { first: Speed | undefined } | null = null;

/** Check your games (the chosen time control's latest first, then the others')
 *  while Home or How you're doing is open. */
function keepChecking(games: DoingGame[], first: Speed | undefined) {
  if (checking && checking.first === first) return;
  const mine = { first };
  checking = mine; // (a new run stops the one before)
  const mineOn = () => checking === mine;
  // (after the screen has drawn)
  setTimeout(async () => {
    if (!mineOn()) return;
    const list = toCheck(games, loadChecks(), first);
    if (!list.length) {
      checking = null;
      return;
    }
    const byId = new Map(loadHistory().map((g) => [g.id, g]));
    const saved = list.flatMap((g) => byId.get(g.id) ?? []);
    await checkGames(saved, () => mineOn() && !!showing(), () => showing()?.[1]());
    if (!mineOn()) return;
    checking = null;
  }, 600);
}

/** Home: the coach's hello, what's next, and your accuracy. */
export function drawHomeCoach(check = true) {
  const games = doingGames();
  const reports = howYouDo(games, loadChecks());
  const on = chosen(reports);
  if (!greeting) set.greeting(pickGreeting());
  $("home-bubble").textContent = greeting;
  drawAccuracy(reports, toCheck(games, loadChecks(), on?.speed).length > 0);
  drawNext(games.length > 0);
  if (check) keepChecking(games, on?.speed);
}

/** The time control whose games are shown. */
export const speedShown = () => chosen(howYouDo(doingGames(), loadChecks()))?.speed;
export const keepCheckingFor = (speed: Speed) => keepChecking(doingGames(), speed);
/** A game opened from its list comes back to it. */
export const comeBackToSpeed = () => set.comeBack({ label: "Back to your games", run: () => { showMenu(); showScreen("speed"); } });

// -- How you're doing ---------------------------------------------------------------------------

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
  const stats = element("div", "ys-list doing-wide");
  drawStats(stats, statsFor(on.speed));
  const parts: HTMLElement[] = [];
  const fresh = freshResult;
  if (fresh && fresh.result.speed === on.speed) parts.push(resultCard(fresh.result, fresh.words));
  parts.push(stats);
  if (on.recent) parts.push(weeklyCard(on.speed, on.recent.habits));
  box.replaceChildren(...parts);
  if (check) keepChecking(games, on.speed);
}

/** Your weekly test: what's in it, and the way in. */
function weeklyCard(speed: Speed, habits: Parameters<typeof groupsFor>[0]): HTMLElement {
  const box = element("div", "mo-box");
  const results = loadTests();
  const due = weeklyDue(results, speed);
  box.append(element("h3", "", due ? "Your weekly test" : "Your weekly test · done this week"));
  const own = ownCount();
  const plan = testPlan("weekly", groupsFor(habits, lastTest(results, speed, "weekly")), own);
  const seconds = secondsFor(speed);
  const total = plan.reduce((n, [, count]) => n + count, 0);
  box.append(element("p", "mo-say", `${total} positions on your weak spots${seconds ? `, at ${words(speed)} speed` : ""}: spot the danger before you move.${own ? " Some are from your own games." : ""}`));
  const counts = element("div", "test-counts");
  for (const [group, count] of plan) {
    const row = element("div");
    row.append(element("span", "", group === "loose" ? "Loose pieces (yours, and theirs)" : GROUP_WORDS[group as Group]), element("b", "", String(count)));
    counts.append(row);
  }
  box.append(counts);
  const last = lastTest(results, speed, "weekly");
  if (seconds) box.append(element("p", "hd-note", `Each position: ${seconds} seconds (your ${words(speed)} pace).${last ? ` Last time: ${last.right} of ${last.total}.` : ""}`));
  const begin = (kind: TestKind, timed: boolean) => startTest(speed, kind, habits, timed);
  const buttons = element("div", "test-buttons");
  const go = element("button", "hd-go accent", due ? "Start the test" : "Take it again");
  go.type = "button";
  go.addEventListener("click", () => void begin("weekly", true));
  buttons.append(go);
  if (seconds) {
    const untimed = element("button", "hd-go soft", "Untimed");
    untimed.type = "button";
    untimed.addEventListener("click", () => void begin("weekly", false));
    buttons.append(untimed);
  }
  box.append(buttons);
  return box;
}

/** After a test: how you did, by idea. */
function resultCard(result: ReturnType<typeof loadTests>[number], said: string): HTMLElement {
  const box = element("div", "mo-box doing-wide");
  const head = element("div", "hd-head");
  head.append(element("b", "", "After your test"));
  const close = element("button", "hd-more", "Done");
  close.type = "button";
  close.addEventListener("click", () => {
    clearFresh();
    drawDoing(false);
  });
  head.append(close);
  box.append(head, element("p", "test-score", `${result.right} / ${result.total}`), element("p", "mo-say", said));
  const counts = element("div", "test-counts");
  for (const [group, [right, total]] of Object.entries(result.groups) as [Group, [number, number]][]) {
    const row = element("div");
    row.append(element("span", "", GROUP_WORDS[group]), element("b", right === total ? "good" : right * 2 < total ? "bad" : "", `${right} of ${total}`));
    counts.append(row);
  }
  box.append(counts);
  return box;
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
