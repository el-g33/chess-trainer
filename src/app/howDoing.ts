// Home, coach first: what the coach says about your games, today's session,
// How you're doing (one time control at a time), and its own screen with the
// figures. Your games are checked in the background while Home is open.

import {
  type DoingGame, type Speed, type SpeedReport, basicsFirst, coachSays, howYouDo, speedOf, toCheck,
} from "../howYouDo";
import { GROUP_WORDS, type Group, type TestKind, lastTest, secondsFor, testPlan, weeklyDue, groupsFor } from "../weakTests";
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
import { drawStats, openRow, statsFor, statsLine, topRow } from "./statsScreen";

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
    head.append(linkButton("Your stats ›", () => openStats(null), "hd-title"), pick, one);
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
  const stats = statsFor(on.speed);
  const top = topRow(stats.rows);
  let body: HTMLElement;
  if (!stats.rows.length) {
    body = element("p", "hd-note", statsLine(stats));
  } else if (top) {
    body = element("button", "hd-stat");
    (body as HTMLButtonElement).type = "button";
    const qa = element("span", "ys-qa");
    qa.append(element("small", "", top.question), element("b", "", top.short ?? top.answer));
    body.append(element("i", `ys-dot ${top.tone}`), qa, element("span", "ys-chev", "›"));
    body.addEventListener("click", () => openStats(top.key));
  } else {
    body = element("button", "hd-stat");
    (body as HTMLButtonElement).type = "button";
    const qa = element("span", "ys-qa");
    qa.append(element("small", "", `Your last ${stats.games.length} ${words(on.speed)} games`), element("b", "", "Nothing stands out: well played"));
    body.append(element("i", "ys-dot good"), qa, element("span", "ys-chev", "›"));
    body.addEventListener("click", () => openStats(null));
  }
  if (box.firstElementChild !== head) box.replaceChildren(head);
  while (head.nextSibling) head.nextSibling.remove();
  box.append(body);
}

/** Your stats, with one question open (or none). */
function openStats(key: Parameters<typeof openRow>[0]) {
  openRow(key);
  showScreen("doing");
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
  drawStatsPick(reports, on);
  const stats = element("div", "ys-list doing-wide");
  drawStats(stats, statsFor(on.speed));
  const parts: HTMLElement[] = [];
  const fresh = freshResult;
  if (fresh && fresh.result.speed === on.speed) parts.push(resultCard(fresh.result, fresh.words));
  parts.push(stats);
  if (on.recent) parts.push(weeklyCard(on.speed, on.recent.habits));
  const progress = element("button", "hd-more doing-wide", "Your progress over time ›");
  progress.type = "button";
  progress.addEventListener("click", () => showScreen("progress"));
  parts.push(progress);
  box.replaceChildren(...parts);
  if (check) keepChecking(games, on.speed);
}

/** The time control, in the screen's head. */
let statsPick: HTMLSelectElement | null = null;
function drawStatsPick(reports: SpeedReport[], on: SpeedReport) {
  const slot = menu.querySelector<HTMLElement>('.screen[data-screen="doing"] .setup-head > span:last-child');
  if (!slot) return;
  if (!statsPick) {
    statsPick = document.createElement("select");
    statsPick.className = "hd-speed-pick";
    statsPick.setAttribute("aria-label", "Time control");
    statsPick.addEventListener("change", () => {
      localStorage.setItem(SPEED_KEY, statsPick!.value);
      openRow(null);
      drawDoing();
    });
    slot.append(statsPick);
    enhanceSelects(slot);
  }
  const speeds = reports.map((r) => r.speed).join(",");
  if (statsPick.dataset.speeds !== speeds) {
    statsPick.dataset.speeds = speeds;
    statsPick.replaceChildren(...reports.map((r) => {
      const option = document.createElement("option");
      option.value = r.speed;
      option.textContent = r.speed;
      return option;
    }));
  }
  statsPick.value = on.speed;
  slot.classList.toggle("ys-pick-one", reports.length < 2);
  syncDropdowns();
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
