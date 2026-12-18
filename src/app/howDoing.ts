// Home, coach first: what the coach says about your games, today's session,
// How you're doing (one time control at a time), and its own screen with the
// figures. Your games are checked in the background while Home is open.

import {
  type DoingGame, type Figures, type Speed, type SpeedReport, HABIT_WORDS, RECENT, basicsFirst, coachSays, howYouDo, perGame, speedOf, toCheck, worstPhase,
} from "../howYouDo";
import { clockFigures, clockSays, mmss, round, timeWords } from "../clockStats";
import { GROUP_OF, GROUP_WORDS, type Group, type TestKind, lastTest, secondsFor, testPlan, weeklyDue, groupsFor } from "../weakTests";
import type { Phase } from "../plan";
import { element, loadHistory } from "./coach";
import { $, menu } from "./dom";
import { checkGames, loadChecks } from "./gameChecks";
import { openImport } from "./onlineGames";
import { showScreen } from "./startScreens";
import { needsReady, readyNext, startToday, swapGame, todayMeta, todayPlan } from "./todayGame";
import { type PlanTheme, THEME_SHORT, THEME_WORDS } from "../todayPlan";
import { icon } from "../icons";
import { enhanceSelects, syncDropdowns } from "../dropdown";
import { clearFresh, freshResult, loadTests, ownCount, startTest } from "./tests";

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

function phaseTiles(figures: Figures, short = false): HTMLElement {
  const worst = worstPhase(figures);
  const tiles = element("div", "hd-phases");
  for (const [phase, name] of PHASES) {
    const { reached, slips } = figures.phases[phase];
    const tile = element("div", `hd-phase${phase === worst ? " worst" : ""}`);
    tile.append(element("small", "", short && phase === "middlegame" ? "Middle" : short && phase === "endgame" ? "End" : name), element("b", "", reached ? perGame(slips) : "–"));
    tiles.append(tile);
  }
  return tiles;
}

// -- Home ---------------------------------------------------------------------------------------

/** Icons for Home (the long words are said in the walk-through). */
const THEME_ICON: Record<PlanTheme, string> = {
  hung: "hazard", fork: "knight", pawn: "target", mated: "flag", opening: "book", clock: "bullet",
};

function goButton(label: string, run: () => void, kind = "accent") {
  const button = element("button", `hd-go ${kind}`, label);
  button.type = "button";
  button.addEventListener("click", run);
  return button;
}

function linkButton(label: string, run: () => void, extra = "") {
  const button = element("button", `hd-more ${extra}`.trim(), label);
  button.type = "button";
  button.addEventListener("click", run);
  return button;
}

/** Today: your plan, one of your games for each theme that costs you most, worst first.
 *  Returns what the coach says about it on Home (nothing: no plan yet).
 *  (Your mistakes and the 4-week plan are in Training.) */
function drawToday(speed: Speed | undefined, checking: boolean): string | undefined {
  const box = $("home-today");
  const plan = todayPlan(loadChecks(), speed);
  if (!plan || !speed) {
    const head = element("div", "hd-head");
    head.append(element("b", "", "Today"));
    box.replaceChildren(head, element("p", "hd-note", checking ? "Checking your games…" : "Nothing to work on yet."));
    if (!checking) box.append(goButton("Bring in my games", openImport, "soft"));
    return undefined;
  }
  const head = element("div", "hd-head");
  head.append(element("b", "", "Today"));
  const dots = element("span", "hd-dots");
  dots.setAttribute("aria-label", `${plan.doneCount} of ${plan.rows.length} done`);
  for (const row of plan.rows) dots.append(element("i", row.done ? "done" : row === plan.next ? "now" : ""));
  head.append(dots);
  const parts: HTMLElement[] = [head];
  const next = plan.next;
  if (next && !(plan.lastToday && plan.doneCount)) {
    const theme = element("div", "hd-theme");
    const ico = element("span", "hd-theme-ico");
    ico.innerHTML = icon(THEME_ICON[next.item.theme], 24);
    const text = element("span", "hd-theme-text");
    text.append(element("b", "", THEME_SHORT[next.item.theme]));
    if (next.saved) text.append(element("small", "", todayMeta(next.saved)));
    theme.append(ico, text);
    parts.push(theme, goButton("Start", () => startToday(plan, next)));
  } else {
    parts.push(element("p", "hd-done", next ? `Done for today ✓ · Next: ${THEME_SHORT[next.item.theme]}` : `All ${plan.rows.length} done ✓ · New set tomorrow`));
  }
  const links = element("div", "hd-links");
  links.append(linkButton(`All ${plan.rows.length} ›`, () => openPlanSheet(speed)));
  if (next && next.others > 0 && !(plan.lastToday && plan.doneCount)) {
    links.append(linkButton("Another game ⟳", () => {
      swapGame(speed, next.item.theme);
      drawHomeCoach(false);
    }));
  }
  parts.push(links);
  box.replaceChildren(...parts);
  // What the coach says: one short line
  if (!next) return "All done. Well done!";
  if (plan.lastToday && plan.doneCount) return "Done for today. Well done!";
  return `Today: ${THEME_WORDS[next.item.theme]}.`;
}

/** The whole set, in a sheet over Home. */
function openPlanSheet(speed: Speed) {
  const plan = todayPlan(loadChecks(), speed);
  if (!plan) return;
  let sheet = document.getElementById("plan-sheet") as HTMLDialogElement | null;
  if (!sheet) {
    sheet = document.createElement("dialog");
    sheet.id = "plan-sheet";
    sheet.className = "settings-dialog plan-sheet";
    sheet.addEventListener("click", (event) => {
      if (event.target === sheet) sheet!.close();
    });
    document.body.append(sheet);
  }
  const dialog = sheet;
  const head = element("div", "hd-head");
  head.append(element("b", "", `Your ${plan.rows.length} for ${words(speed)}`), linkButton("Close", () => dialog.close()));
  const list = element("ol", "hd-plan");
  plan.rows.forEach((row, i) => {
    const item = element("li", row.done ? "done" : row === plan.next ? "now" : "");
    const text = element("span", "hd-plan-text");
    text.append(element("b", "", THEME_SHORT[row.item.theme]));
    item.append(element("span", "hd-plan-n", row.done ? "✓" : String(i + 1)), text, element("span", "hd-plan-games", `${row.item.games}`));
    list.append(item);
  });
  const parts: HTMLElement[] = [head, list, element("p", "hd-note", `From your last ${plan.rows[0].item.of} ${words(speed)} games.`)];
  if (plan.rules.length) parts.push(element("p", "hd-note", `Your rules: ${plan.rules.map((r) => `"${r}"`).join(" · ")}`));
  const next = plan.next;
  if (next) {
    parts.push(goButton(`Start game ${plan.rows.indexOf(next) + 1}`, () => {
      dialog.close();
      startToday(plan, next);
    }));
  }
  dialog.replaceChildren(...parts);
  if (!dialog.open) dialog.showModal();
}

/** What the coach says on Home when there's no plan yet: one short line. */
function shortSays(on: SpeedReport | undefined, checking: boolean): string {
  if (!on) return "Bring in your games and I'll find what costs you.";
  if (checking) return `Checking your ${words(on.speed)} games: ${on.recent?.games ?? 0} so far.`;
  return "Bring in your latest games.";
}

/** How you're doing, on Home: three numbers; tap for the details.
 *  (Its heading, with the time-control dropdown, is made once and kept: the card is
 *  drawn again as games are checked, and a new dropdown would close one that's open.) */
let doingHead: { head: HTMLElement; pick: HTMLSelectElement; one: HTMLElement; speeds: string } | null = null;

function headFor(reports: SpeedReport[], on: SpeedReport): HTMLElement {
  if (!doingHead) {
    const head = element("div", "hd-head");
    const pick = document.createElement("select");
    pick.className = "hd-speed-pick";
    pick.setAttribute("aria-label", "Time control");
    pick.addEventListener("change", () => {
      localStorage.setItem(SPEED_KEY, pick.value);
      drawHomeCoach();
    });
    const one = element("span", "hd-speed-one");
    head.append(linkButton("Slips a game ›", () => showScreen("doing"), "hd-title"), pick, one);
    enhanceSelects(head);
    doingHead = { head, pick, one, speeds: "" };
  }
  const { pick, one } = doingHead;
  const speeds = reports.map((r) => r.speed).join(",");
  if (speeds !== doingHead.speeds) {
    doingHead.speeds = speeds;
    pick.replaceChildren(...reports.map((r) => {
      const option = document.createElement("option");
      option.value = r.speed;
      option.textContent = r.speed;
      return option;
    }));
  }
  pick.value = on.speed;
  pick.hidden = reports.length < 2;
  one.hidden = reports.length >= 2;
  one.textContent = on.speed;
  syncDropdowns();
  return doingHead.head;
}

function drawDoingCard(reports: SpeedReport[], on: SpeedReport | undefined) {
  const box = $("home-doing");
  if (!on) {
    box.replaceChildren();
    return;
  }
  const head = headFor(reports, on);
  const parts: HTMLElement[] = [];
  if (on.recent) {
    const tiles = phaseTiles(on.recent, true);
    tiles.addEventListener("click", () => showScreen("doing"));
    parts.push(tiles);
  } else {
    parts.push(element("p", "hd-note", "Checking…"));
  }
  if (box.firstElementChild !== head) box.replaceChildren(head);
  while (head.nextSibling) head.nextSibling.remove();
  box.append(...parts);
}

const homeOpen = () => !menu.hidden && !menu.querySelector<HTMLElement>('.screen[data-screen="welcome"]')!.hidden;
const doingOpen = () => !menu.hidden && !menu.querySelector<HTMLElement>('.screen[data-screen="doing"]')!.hidden;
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
    // Today's next game first, looked at ahead of time (once there's a plan), so Start opens it at once
    if (homeOpen()) await readyNext(first, () => mineOn() && homeOpen());
    if (!mineOn()) return;
    const list = toCheck(games, loadChecks(), first);
    if (!list.length) {
      checking = null;
      return;
    }
    const byId = new Map(loadHistory().map((g) => [g.id, g]));
    const saved = list.flatMap((g) => byId.get(g.id) ?? []);
    let readyFirst = false; // (a plan has appeared, or moved on: its game first)
    await checkGames(saved, () => mineOn() && !readyFirst && (homeOpen() || doingOpen()), () => {
      if (homeOpen()) drawHomeCoach(false);
      else if (doingOpen()) drawDoing(false);
      if (homeOpen() && needsReady(first)) readyFirst = true;
    });
    if (!mineOn()) return;
    checking = null;
    if (readyFirst && homeOpen()) keepChecking(games, first);
  }, 600);
}

/** Home: what the coach says, today's session, and how you're doing. */
export function drawHomeCoach(check = true) {
  const games = doingGames();
  const reports = howYouDo(games, loadChecks());
  const on = chosen(reports);
  const checking = toCheck(games, loadChecks(), on?.speed).length > 0;
  const planSays = drawToday(on?.speed, checking);
  $("home-bubble").textContent = planSays ?? shortSays(on, checking);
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
  const clock = clockFigures(loadHistory().filter((g) => (g.source || g.mode === "play") && speedOf(g) === on.speed), loadChecks());
  const fresh = freshResult;
  if (fresh && fresh.result.speed === on.speed) parts.push(resultCard(fresh.result, fresh.words));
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
      const tested = new Set<string>(); // (one test for each idea, on its first row)
      for (const habit of habits) {
        const name = HABIT_WORDS[habit.theme];
        const row = meterRow(name.charAt(0).toUpperCase() + name.slice(1), `${habit.games} of ${recent.games} games`, (100 * habit.games) / recent.games, habit === habits[0]);
        const group = GROUP_OF[habit.theme];
        const first = group && !tested.has(group);
        if (group) tested.add(group);
        keeps.append(first ? testRow(row, `A test on ${GROUP_WORDS[group].toLowerCase()}`, () => void startTest(on.speed, group, recent.habits)) : row);
      }
      if (clock?.slips && clock.slips.lowGames >= 3 && clock.slips.lowSlips > 0) {
        const row = meterRow(`Slips in ${timeWords(clock.low)}`, `${round(clock.slips.lowSlips)} a game`, Math.min(100, 50 * clock.slips.lowSlips), clock.slips.lowSlips >= 2 * clock.slips.spare);
        keeps.append(testRow(row, "A quick-fire test", () => void startTest(on.speed, "quick", recent.habits)));
      }
      parts.push(keeps);
    }
  }
  const clockBox = clockCard(clock, on.speed);
  if (clockBox) parts.push(clockBox);
  if (recent) parts.push(weeklyCard(on.speed, recent.habits));
  const say = element("p", "mo-say doing-wide", coachSays(on));
  const progress = element("button", "hd-more doing-wide", "Your progress over time ›");
  progress.type = "button";
  progress.addEventListener("click", () => showScreen("progress"));
  parts.push(say, progress);
  box.replaceChildren(...parts);
  if (check) keepChecking(games, on.speed);
}

/** A row of What keeps happening, with a test on it. */
function testRow(row: HTMLElement, label: string, run: () => void): HTMLElement {
  const line = element("div", "test-row");
  const go = element("button", "test-pill", "Test");
  go.type = "button";
  go.title = label;
  go.setAttribute("aria-label", label);
  go.addEventListener("click", run);
  line.append(row, go);
  return line;
}

function smallTile(value: string, label: string, kind = ""): HTMLElement {
  const box = element("div", `doing-tile inset ${kind}`);
  box.append(element("b", "", value), element("small", "", label));
  return box;
}

/** Your clock: what the clock times in your games say. */
function clockCard(clock: ReturnType<typeof clockFigures>, speed: Speed): HTMLElement | null {
  if (!clock || clock.games < 5) return null;
  const box = element("div", "mo-box");
  const control = `${clock.base % 60 ? `${clock.base}s` : clock.base / 60}+${clock.inc}`;
  box.append(element("h3", "", `Your clock · ${control}`));
  const said = clockSays(clock, words(speed));
  if (said) box.append(element("p", "mo-say", said));
  const tiles = element("div", "doing-tiles three");
  tiles.append(
    smallTile(`${clock.lostOnTime} of ${clock.losses}`, "losses on time", clock.lostOnTime >= 2 && clock.lostOnTime >= clock.losses / 4 ? "bad" : ""),
    smallTile(clock.openingShare === undefined ? "–" : `${Math.round(clock.openingShare * 100)}%`, "of your time on your first 10 moves",
      (clock.openingShare ?? 0) >= 0.2 ? "bad" : ""),
    smallTile(`${clock.lowGames}`, `game${clock.lowGames === 1 ? "" : "s"} down to ${timeWords(clock.low)}`),
  );
  box.append(tiles);
  if (clock.left.length) {
    box.append(element("p", "hd-note", "Time left, as the game goes"));
    box.append(meterRow("Start", mmss(clock.base), 100));
    for (const at of clock.left) box.append(meterRow(`Move ${at.move}`, mmss(at.seconds), (100 * at.seconds) / clock.base, at.seconds < clock.low * 2));
  }
  if (clock.slips) {
    box.append(element("p", "hd-note", "Slips and your clock"));
    const slips = element("div", "doing-tiles");
    slips.append(
      smallTile(round(clock.slips.spare), "slips a game with time to spare", "good"),
      smallTile(clock.slips.lowGames ? round(clock.slips.lowSlips) : "–", `slips a game in ${timeWords(clock.low)} ${clock.slips.lowGames ? `(${clock.slips.lowGames} game${clock.slips.lowGames === 1 ? "" : "s"} got there)` : "(none of these games got there)"}`,
        clock.slips.lowSlips > clock.slips.spare ? "bad" : ""),
    );
    box.append(slips);
  } else {
    box.append(element("p", "hd-note", "Slips and your clock: filled in as your games are checked."));
  }
  box.append(element("p", "hd-note", `From your last ${clock.games} ${words(speed)} games at ${control}.`));
  return box;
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
