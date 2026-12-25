// Home: a greeting, one button for what's next, and your accuracy at each time
// control (tap one: src/app/howPlay.ts); and the questions about your play, with
// your weekly test. Your games are checked in the background while these are open.

import {
  type DoingGame, SPEED_PICTURES, type Speed, type SpeedReport, basicsFirst, coachSays, howYouDo, speedOf, toCheck,
} from "../howYouDo";
import { GROUP_WORDS, type Group, type TestKind, lastTest, secondsFor, testPlan, weeklyDue, groupsFor } from "../weakTests";
import { element, loadHistory } from "./coach";
import { $ } from "./dom";
import { checkGames, loadChecks } from "./gameChecks";
import { openImport } from "./onlineGames";
import { showMenu } from "./startMenu";
import { pickGreeting, showScreen } from "./startScreens";
import { icon } from "../icons";
import { clearFresh, freshResult, loadTests, loadTrains, ownCount, startTest } from "./tests";
import { type Stats, drawStats, readAhead, statsFor, trainIt } from "./statsScreen";
import { chanceRows } from "../chances";
import { endgameTrain, middlegameTrain, phaseReport } from "../phaseStats";
import { SKILL_WORDS, choiceTurn, loadWorkingOn, sinceStart } from "../workingOn";
import { drawHow, drawSpeed, screenOpen } from "./howPlay";
import { greeting, set } from "./state";
import { courseFor, openingWork } from "./storyLesson";
import { dueMistakes } from "../mistakes";
import { nextUp } from "../nextUp";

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


// Home has room for four time controls: those you play, untimed games last
const ROOM = 4;

// (made once and updated: a tap would be lost if they were replaced while games are checked)
let tiles: { speed: Speed; button: HTMLButtonElement; figure: HTMLElement }[] | null = null;
let caption: HTMLElement;

/** Home: your accuracy at each time control you play; tap one for your games at it. */
function drawAccuracy(reports: SpeedReport[], checking: boolean, kept?: Kept) {
  const box = $("home-accuracy");
  if (!tiles) {
    caption = element("small", "ha-caption");
    const row = element("div", "ha-tiles");
    tiles = SPEED_PICTURES.map(({ speed, ico }) => {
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
  const figures: Kept["accuracy"] = {};
  for (const { speed, button, figure } of tiles) {
    const has = reports.some((r) => r.speed === speed) && shown < ROOM;
    button.hidden = !has;
    if (!has) continue;
    shown++;
    const accuracy = kept ? kept.accuracy[speed] : phaseReport(statsFor(speed).games).accuracy;
    if (!kept) figures[speed] = accuracy;
    figure.textContent = accuracy === undefined ? "–" : `${accuracy}%`;
    button.setAttribute("aria-label", accuracy === undefined ? `${speed}: not checked yet` : `${speed}: ${accuracy}% accuracy`);
  }
  return figures;
}

// Home as it was last drawn, shown at once when the app opens while your games are read again
const HOME_KEY = "chess-trainer-home";
interface Kept {
  accuracy: Partial<Record<Speed, number | undefined>>;
  label: string;
  why: string;
}

function keptHome(): Kept {
  const none = { accuracy: {}, label: "Today's training", why: "" };
  try {
    return { ...none, ...JSON.parse(localStorage.getItem(HOME_KEY) ?? "{}") as Partial<Kept> };
  } catch {
    return none;
  }
}

function keepHome(home: Kept) {
  try {
    localStorage.setItem(HOME_KEY, JSON.stringify(home));
  } catch {
    // (not kept: Home fills in a moment after opening)
  }
}

/** The button's words (they can change as games are checked; the button itself stays put). */
function sayNext(label: string, why: string) {
  const button = $("home-go");
  if (button.dataset.words === label + why) return;
  button.dataset.words = label + why;
  button.replaceChildren(element("b", "", label), ...(why ? [element("small", "", why)] : []));
}

interface Todays { label: string; why: string; run: () => void; from: "games" | "choice" | "mistakes" | "none" }

type From = "welcome" | "train" | "how";
const BACK: Record<From, string> = { welcome: "Back to Home", train: "Back to Training", how: "Back to How you play" };
const backTo = (screen: From) => () => { showMenu(); showScreen(screen); };

/** What you've chosen to work on: what's next, how it's going, and the way into it. */
export function yourChoice(screen: From, stats: Stats | undefined) {
  const on = loadWorkingOn();
  if (!on) return undefined;
  if ("opening" in on) return openingWork(on, backTo(screen), screen);
  const { skill } = on;
  const name = SKILL_WORDS[skill];
  const sets = loadTrains().filter((t) => t.key === skill && t.date >= on.since).length;
  const parts = sinceStart(stats?.games ?? [], on.since);
  const accuracy = (games: Stats["games"]) => {
    const phase = phaseReport(games).phases.find((p) => p.phase === skill);
    return phase && phase.games >= 3 ? phase.accuracy : undefined;
  };
  const [now, before] = [accuracy(parts.since), accuracy(parts.before)];
  return {
    title: name,
    why: `You're working on your ${name.toLowerCase()}: ten positions to train`,
    progress: [`${sets || "No"} training set${sets === 1 ? "" : "s"} done`,
      now === undefined ? "Your accuracy since you started shows after 3 games" : `${now}% accurate since you started${before === undefined ? "" : `, before ${before}%`}`],
    run: () => {
      if (!stats) return backTo("train")();
      const train = (skill === "endgame" ? endgameTrain : middlegameTrain)(stats.games);
      trainIt({ key: "tactics", train }, stats, backTo(screen), BACK[screen]);
    },
  };
}

/** What your games at these time controls say costs you most. `rest`: leaving what you've trained lately. */
export function fromGames(stats: Stats[], screen: From, rest = true) {
  const next = nextUp(stats.map((s) => ({ speed: s.speed, games: s.games.length, rows: s.rows.length ? [...s.rows, ...chanceRows(s.games)] : [] })),
    rest ? loadTrains() : [], Date.now(), (o) => !!courseFor(o));
  if (!next) return undefined;
  return { ...next, run: () => {
    const course = next.row.train ? undefined : courseFor(next.row.answer, screen);
    if (course) course();
    else trainIt(next.row, stats.find((s) => s.speed === next.speed)!, backTo(screen), BACK[screen]);
  } };
}

/** What you've chosen to work on and what your games say to train, turn about; else your mistakes that are due, else a game. `screen`: where you come back to. */
function todays(speeds: Speed[], any: boolean, screen: "welcome" | "train"): Todays {
  if (!any) {
    const choice = yourChoice(screen, undefined);
    if (choice) return { label: "Today's training", why: choice.why, from: "choice", run: choice.run };
    return { label: "Bring in your games", why: "", run: openImport, from: "none" };
  }
  const stats = speeds.map(statsFor);
  const next = fromGames(stats, screen);
  const on = loadWorkingOn();
  const speed = localStorage.getItem(SPEED_KEY);
  const choice = yourChoice(screen, stats.find((s) => s.speed === speed) ?? [...stats].sort((a, b) => b.games.length - a.games.length)[0]);
  if (choice && (!next || choiceTurn(on!, loadTrains(), Date.now()))) return { label: "Today's training", why: choice.why, from: "choice", run: choice.run };
  if (next) return { label: "Today's training", why: next.why, from: "games", run: next.run };
  const due = dueMistakes().length;
  if (due) {
    return { label: "Today's training", why: due === 1 ? "A mistake of yours, due for another go" : `${due} of your mistakes, due for another go`,
      run: () => $("train-mistakes").click(), from: "mistakes" };
  }
  return { label: "Play a game", why: "", run: () => showScreen("play"), from: "none" };
}

/** Home's one button. */
function drawNext(reports: SpeedReport[], any: boolean) {
  const { label, why, run } = todays(reports.map((r) => r.speed), any, "welcome");
  $<HTMLButtonElement>("home-go").onclick = run;
  sayNext(label, why);
  $("home-import").hidden = !any; // (it's the button itself until there are some)
  return { label, why };
}

/** The same suggestion on the Training screen, beside your mistakes due (which stand alone when nothing else is waiting). */
export function drawTodayTile() {
  const tile = $<HTMLButtonElement>("train-now");
  const say = (why: string, shown: boolean) => {
    $("train-now-why").textContent = why;
    tile.hidden = !shown;
    $("train-today").hidden = !shown && $("train-mistakes").hidden;
  };
  const kept = keptHome();
  if (!tile.onclick) say(kept.label === "Today's training" ? kept.why : "", kept.label === "Today's training");
  // (your games are read after the screen has drawn)
  setTimeout(async () => {
    const games = doingGames();
    const speeds = howYouDo(games, loadChecks()).map((r) => r.speed);
    await readAhead(speeds);
    const now = todays(speeds, games.length > 0, "train");
    tile.onclick = now.run;
    say(now.why, now.from === "games" || now.from === "choice");
  });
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
  const checking = toCheck(games, loadChecks(), on?.speed).length > 0;
  const draw = () => keepHome({ accuracy: drawAccuracy(reports, checking), ...drawNext(reports, games.length > 0) });
  const reading = readAhead(reports.map((r) => r.speed));
  if (reading) {
    // The app has just opened: your last figures now, today's once your games have been read
    const kept = keptHome();
    drawAccuracy(reports, checking, kept);
    sayNext(kept.label, kept.why);
    $("home-import").hidden = false;
    $("home-go").onclick = () => { draw(); $("home-go").click(); };
    void reading.then(() => { if (screenOpen("welcome")) drawHomeCoach(check); });
    return;
  }
  draw();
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
