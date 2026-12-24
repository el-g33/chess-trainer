// Your games at one time control, a tap from Home's accuracy figures:
//   - your accuracy over your latest games, then the games themselves, each with its own;
//   - "How you play": results, each phase, and your slips a game, one figure to a line.
// The nine questions, the weekly test and your progress are one tap further.

import type { Speed } from "../howYouDo";
import { PHASE_WORDS, type SlipKind, accuracyLine, gameAccuracy, phaseNote, phaseReport, slipRefs } from "../phaseStats";
import type { SavedGame } from "./coach";
import { element, loadHistory } from "./coach";
import { $, menu } from "./dom";
import { comeBackToSpeed, keepCheckingFor, speedShown } from "./howDoing";
import { showHistory } from "./onlineGames";
import { openPhase } from "./phaseScreen";
import { showScreen } from "./startScreens";
import { ENOUGH, type Stats, openGameAt, openGameList, statsFor } from "./statsScreen";
import { speedOf } from "../howYouDo";

const LATEST = 5; // games listed

const SVG = "http://www.w3.org/2000/svg";
function svg(name: string, attributes: Record<string, string | number>, text = ""): SVGElement {
  const made = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) made.setAttribute(key, String(value));
  made.textContent = text;
  return made;
}

/** Your accuracy, oldest to newest: one line, its top and bottom marked. Point at (or hold) a dot for its figure. */
function chart(points: number[], each: number): SVGElement {
  const [low, high] = [Math.min(...points), Math.max(...points)];
  const span = Math.max(4, high - low); // (a level line stays level)
  const x = (i: number) => 6 + (i * 280) / Math.max(1, points.length - 1);
  const y = (v: number) => 12 + ((low + span - v) * 84) / span;
  const box = svg("svg", { viewBox: "0 0 330 108", class: "sp-chart", role: "img",
    "aria-label": `Your accuracy, oldest to newest: ${points.map((p) => `${Math.round(p)}%`).join(", ")}` });
  const marks = high - low >= 2 ? [high, low] : [high];
  for (const v of marks) {
    box.append(svg("line", { x1: 6, x2: 286, y1: y(v), y2: y(v), class: "sp-grid" }),
      svg("text", { x: 297, y: y(v) + 4 }, `${Math.round(v)}%`));
  }
  box.append(svg("polyline", { points: points.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" "), class: "sp-line" }));
  points.forEach((v, i) => {
    const last = i === points.length - 1;
    if (last) box.append(svg("circle", { cx: x(i), cy: y(v), r: 5, class: "sp-end" }));
    const hit = svg("circle", { cx: x(i), cy: y(v), r: 12, class: "sp-hit" });
    hit.append(svg("title", {}, `${Math.round(v)}%${each > 1 ? `, the average of ${each} games` : ""}`));
    box.append(hit);
  });
  return box;
}

function button(className: string, onClick: () => void): HTMLButtonElement {
  const made = document.createElement("button");
  made.type = "button";
  made.className = className;
  made.addEventListener("click", onClick);
  return made;
}

/** A line of a list: its words, its figure, and the way on. */
function line(title: string, note: string, value: string, onClick: (() => void) | null): HTMLElement {
  const row = onClick ? button("sp-row", onClick) : element("div", "sp-row");
  const words = element("span", "sp-words");
  words.append(element("b", "", title));
  if (note) words.append(element("small", "", note));
  row.append(words);
  if (value) row.append(element("span", "sp-value", value));
  if (onClick) row.append(element("span", "ys-chev", "›"));
  return row;
}

function card(title: string, ...rows: HTMLElement[]): HTMLElement {
  const box = element("div", "sp-card");
  if (title) box.append(element("h3", "", title));
  box.append(...rows);
  return box;
}

const RESULTS: Record<string, [string, string]> = { win: ["W", "Won"], loss: ["L", "Lost"], draw: ["D", "Drew"] };

function gameRow(saved: SavedGame, stats: Stats): HTMLElement {
  const known = stats.games.find((g) => g.id === saved.id);
  const accuracy = known && gameAccuracy(known);
  const [letter, said] = RESULTS[saved.result ?? ""] ?? ["–", "Not finished"];
  const moves = known ? Math.ceil((known.chances.length - 1) / 2) : 0;
  const row = button("sp-row", () => {
    openGameAt(saved, { id: saved.id });
    comeBackToSpeed(); // (opening a game forgets where it came from)
  });
  const words = element("span", "sp-words");
  const opening = (known?.opening ?? saved.opening ?? "").replace(/ \((White|Black)\)$/, "");
  words.append(element("b", "", opening || `As ${saved.user === "white" ? "White" : "Black"}`),
    element("small", "", moves ? `${said} in ${moves} move${moves === 1 ? "" : "s"}` : said));
  row.append(element("span", `sp-result ${saved.result ?? ""}`, letter), words,
    accuracy !== undefined ? element("span", "sp-value", `${accuracy}%`) : element("small", "sp-wait", known ? "–" : "Not checked yet"));
  return row;
}

/** Your games at a time control, newest first. */
const gamesAt = (speed: Speed) => loadHistory().filter((g) => (g.source || g.mode === "play") && speedOf(g) === speed)
  .sort((a, b) => b.date.localeCompare(a.date));

// Drawn again only when something in it changed: a tap would be lost if the
// rows were replaced under it while your games are being checked
const drawn = new Map<string, string>();
const same = (screen: string, key: unknown) => {
  const now = JSON.stringify(key);
  if (drawn.get(screen) === now) return true;
  drawn.set(screen, now);
  return false;
};

/** One time control: your accuracy, the way into how you play, and your latest games. */
export function drawSpeed(check = true) {
  const speed = speedShown();
  if (!speed) return showScreen("welcome");
  const stats = statsFor(speed);
  const mine = gamesAt(speed);
  if (check) keepCheckingFor(speed);
  $("speed-title").textContent = speed;
  if (same("speed", [speed, stats.games.map((g) => [g.id, g.slips.length, g.opening]), stats.wanted, mine.slice(0, LATEST).map((g) => g.id), mine.length]) && !check) return;
  const report = phaseReport(stats.games);
  const parts: HTMLElement[] = [];
  const top = element("div", "sp-card sp-top");
  if (report.accuracy === undefined) top.append(element("p", "hd-note", "Your accuracy shows here once your games are checked. Keep this screen open."));
  else {
    const head = element("div", "sp-big");
    const { points, each, lately } = accuracyLine(stats.games);
    head.append(element("b", "", `${report.accuracy}%`), element("small", "", `accuracy${lately !== undefined ? ` · ${lately}% in your last ten` : ""}`));
    top.append(head);
    if (points.length >= 4) top.append(chart(points, each));
    const n = stats.games.length;
    top.append(element("small", "", `Your last ${n === 1 ? "game" : `${n} games`}${points.length >= 4 && each > 1 ? `, ${each === 5 ? "five" : each} to a point` : ""}`));
  }
  if (stats.games.length < stats.wanted) top.append(element("small", "", `Checking your games: ${stats.games.length} of ${stats.wanted} so far`));
  parts.push(top);
  if (stats.games.length) parts.push(card("", line("How you play", "Phase by phase, and your slips", "", () => showScreen("how"))));
  if (mine.length) {
    const list = card("Your games", ...mine.slice(0, LATEST).map((g) => gameRow(g, stats)));
    if (mine.length > LATEST) list.append(button("sp-all", () => showHistory(speed)));
    const all = list.querySelector(".sp-all");
    if (all) all.textContent = speed === "Untimed" ? "See all your untimed games" : `See all your ${speed.toLowerCase()} games`;
    parts.push(list);
  }
  $("speed").replaceChildren(...parts);
}

const SLIPS: [SlipKind, string][] = [["blunders", "Blunders"], ["mistakes", "Mistakes"], ["misses", "Missed chances"]];
const one = (n: number) => (Math.round(n * 10) / 10).toString();

/** How you play at it: results, each phase, slips a game; then the ways further in. */
export function drawHow(check = true) {
  const speed = speedShown();
  if (!speed) return showScreen("welcome");
  const stats = statsFor(speed);
  if (check) keepCheckingFor(speed);
  if (same("how", [speed, stats.games.map((g) => [g.id, g.slips.length])]) && !check) return;
  const n = stats.games.length;
  $("how-sub").textContent = `Your last ${n === 1 ? "" : `${n} `}${speed.toLowerCase()} game${n === 1 ? "" : "s"}`;
  const report = phaseReport(stats.games);
  const results = element("div", "sp-card sp-results");
  for (const [kind, word] of [["win", "won"], ["draw", "drew"], ["loss", "lost"]] as const) {
    const part = element("div");
    part.append(element("b", "", String(report.results[kind])), element("small", "", word));
    results.append(part);
  }
  const phases = card("Accuracy in each phase", ...report.phases.map((f) =>
    line(PHASE_WORDS[f.phase], phaseNote(report, f), f.accuracy === undefined ? "–" : `${f.accuracy}%`, f.games ? () => openPhase(f.phase, stats) : null)));
  const slips = card("In each game, on average", ...SLIPS.map(([kind, word]) => {
    const refs = slipRefs(stats.games, kind);
    return line(word, "", one(report[kind]), refs.length ? () => openGameList(word, refs, stats) : null);
  }));
  const more = card("Go deeper", ...(n >= ENOUGH ? [line("Your play, question by question", "And your weekly test", "", () => showScreen("doing"))] : []),
    line("Your progress over time", "", "", () => showScreen("progress")));
  $("how").replaceChildren(results, phases, slips, more);
}

export const screenOpen = (name: string) => !menu.hidden && !menu.querySelector<HTMLElement>(`.screen[data-screen="${name}"]`)!.hidden;

export function setupHowPlay() {
  for (const [id, to] of [["speed-back", "welcome"], ["how-back", "speed"], ["doing-back", "how"], ["phase-back", "how"], ["progress-back", "how"]] as const) {
    $(id).addEventListener("click", () => showScreen(to));
  }
}
