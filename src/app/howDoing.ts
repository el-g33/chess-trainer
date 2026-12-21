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
import { enhanceSelects, syncDropdowns } from "../dropdown";
import { clearFresh, freshResult, loadTests, ownCount, startTest } from "./tests";
import { type Stats, drawStats, openRow, statsFor, statsLine } from "./statsScreen";
import { PHASE_WORDS, phaseReport } from "../phaseStats";
import { openPhase, tile } from "./phaseScreen";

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


function linkButton(label: string, run: () => void, extra = "") {
  const button = element("button", `hd-more ${extra}`.trim(), label);
  button.type = "button";
  button.addEventListener("click", run);
  return button;
}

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

function drawDoingCard(reports: SpeedReport[], on: SpeedReport | undefined, known?: Stats) {
  const box = $("home-doing");
  if (!on) {
    box.replaceChildren();
    return;
  }
  const head = headFor(reports, on);
  const stats = known ?? statsFor(on.speed);
  const body: HTMLElement[] = [];
  if (!stats.rows.length) body.push(element("p", "hd-note", statsLine(stats)));
  else {
    const report = phaseReport(stats.games);
    const { win, loss, draw } = report.results;
    body.push(element("p", "hd-note hp-line", `Last ${report.games} · won ${win}, lost ${loss}, drew ${draw}`));
    const tiles = element("div", "hp-tiles");
    tiles.append(
      tile(report.accuracy !== undefined ? `${report.accuracy}%` : "–", "accuracy"),
      tile(a1(report.blunders), "blunders a game"),
      tile(a1(report.mistakes), "mistakes"),
      tile(a1(report.misses), "misses"),
    );
    body.push(tiles);
  }
  head.querySelector<HTMLElement>(".hd-title")!.textContent = `Your ${words(on.speed)} games ›`;
  if (box.firstElementChild !== head) box.replaceChildren(head);
  while (head.nextSibling) head.nextSibling.remove();
  box.append(...body);
  drawPhases(stats);
}

const a1 = (n: number) => (Math.round(n * 10) / 10).toString();

/** Home's three phases, on a numbered rail: tap one for its screen. */
function drawPhases(stats: Stats | undefined) {
  const box = $("home-phases");
  if (!stats?.rows.length) {
    box.replaceChildren();
    return;
  }
  const report = phaseReport(stats.games);
  box.replaceChildren(...report.phases.map((f, i) => {
    const item = element("div", "hp-phase");
    const rail = element("span", "hp-rail");
    rail.append(element("span", `hp-n ${f.tone}`, String(i + 1)));
    if (i < 2) rail.append(element("i", "hp-ln"));
    const card = element("button", "hp-card");
    (card as HTMLButtonElement).type = "button";
    const top = element("span", "hp-top");
    const right = f.accuracy === undefined ? "" : i > 0 ? `${f.accuracy}% accuracy · ${f.games} games` : `${f.accuracy}% accuracy`;
    top.append(element("b", "", PHASE_WORDS[f.phase]), element("small", "", right));
    const text = element("span", "hp-text");
    text.append(top);
    if (f.games) {
      // the figures only: the coach above says what they mean
      const losses = report.results.loss;
      const figures = element("span", "hp-figs");
      for (const [value, label, bad] of [
        [a1(f.blunders), "blunders", f.blunders >= 0.4],
        [a1(f.mistakes), "mistakes", f.mistakes >= 0.6],
        [a1(f.misses), "misses", f.misses >= 1],
        [String(f.decided.length), f.decided.length === 1 ? "loss decided" : "losses decided", losses > 0 && f.decided.length >= Math.max(2, losses * 0.3)],
      ] as const) {
        const fig = element("span", `hp-fig${bad ? " bad" : ""}`);
        fig.append(element("b", "", value), element("small", "", label));
        figures.append(fig);
      }
      text.append(figures);
    } else text.append(element("small", "hp-counts", "None of these games got there"));
    if (f.out && stats.games.length) {
      const stack = element("span", "ys-stack hp-stack");
      const key = element("span", "ys-key");
      for (const [label, refs, colour] of [["ahead", f.out.ahead, "#5fd07a"], ["level", f.out.level, "#d8ab3e"], ["behind", f.out.behind, "#f18a59"]] as const) {
        const bit = element("i");
        bit.style.flex = String(refs.length);
        bit.style.background = colour;
        stack.append(bit);
        const k = element("span");
        const sw = element("i");
        sw.style.background = colour;
        k.append(sw, `${refs.length} ${label}`);
        key.append(k);
      }
      text.append(stack, key);
    }
    card.append(text, element("span", "ys-chev", "›"));
    card.addEventListener("click", () => openPhase(f.phase, stats));
    item.append(rail, card);
    return item;
  }));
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
    const list = toCheck(games, loadChecks(), first);
    if (!list.length) {
      checking = null;
      return;
    }
    const byId = new Map(loadHistory().map((g) => [g.id, g]));
    const saved = list.flatMap((g) => byId.get(g.id) ?? []);
    await checkGames(saved, () => mineOn() && (homeOpen() || doingOpen()), () => {
      if (homeOpen()) drawHomeCoach(false);
      else if (doingOpen()) drawDoing(false);
    });
    if (!mineOn()) return;
    checking = null;
  }, 600);
}

/** Home: what the coach says, today's session, and how you're doing. */
export function drawHomeCoach(check = true) {
  const games = doingGames();
  const reports = howYouDo(games, loadChecks());
  const on = chosen(reports);
  const checking = toCheck(games, loadChecks(), on?.speed).length > 0;
  const stats = on ? statsFor(on.speed) : undefined;
  const says = stats?.rows.length ? phaseReport(stats.games).coach : undefined;
  $("home-bubble").textContent = says ?? shortSays(on, checking);
  drawDoingCard(reports, on, stats);
  if (!on) drawPhases(undefined);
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
