// A phase of your games on its own screen (from Home): the opening, the middlegame
// or the endgame. Its figures, how you come out of it (the opening), the losses it
// decided, Your stats' questions about it, and a Train set for it.

import type { Phase } from "../plan";
import { PHASE_TITLES, type PhaseFigures, endgameTrain, phaseInput, phaseReport } from "../phaseStats";
import { type StatRow, type Train, yourStats } from "../yourStats";
import { element } from "./coach";
import { $, menu } from "./dom";
import { openMyOpenings } from "./myOpenings";
import { showScreen } from "./startScreens";
import { type Stats, openGameList, rowElement, trainIt, trainWords } from "./statsScreen";

const PHASE_ROWS: Record<Phase, StatRow["key"][]> = {
  opening: ["opening", "loose", "tactics", "free"],
  middlegame: ["tactics", "loose", "free"],
  endgame: ["tactics", "loose", "free", "won"],
};
const MOVES: Record<Phase, string> = {
  opening: "Moves 1 to about 12",
  middlegame: "From the opening to the endgame",
  endgame: "With few pieces left",
};

let shown: { phase: Phase; stats: Stats } | null = null;
const opened: { key: StatRow["key"] | null } = { key: null };

const a = (n: number) => (Math.round(n * 10) / 10).toString();

export function openPhase(phase: Phase, stats: Stats) {
  if (shown?.phase !== phase) opened.key = null;
  shown = { phase, stats };
  showScreen("phase");
  drawPhase();
}

export function tile(value: string, label: string, bad = false): HTMLElement {
  const box = element("div", `hp-tile${bad ? " bad" : ""}`);
  box.append(element("b", "", value), element("small", "", label));
  return box;
}

function back() {
  return () => {
    showScreen("phase");
    drawPhase();
  };
}

function outBars(f: PhaseFigures, total: number, stats: Stats): HTMLElement {
  const box = element("div", "ys-row hp-box");
  const bars = element("div", "ys-bars");
  const out = f.out!;
  const most = Math.max(1, out.ahead.length, out.level.length, out.behind.length);
  for (const [label, refs, colour] of [["Ahead", out.ahead, "#5fd07a"], ["Level", out.level, "#d8ab3e"], ["Behind", out.behind, "#f18a59"]] as const) {
    const bar = element("button", "ys-bar hp-bar");
    (bar as HTMLButtonElement).type = "button";
    const track = element("span", "ys-track");
    const fill = element("i");
    fill.style.width = `${(refs.length / most) * 100}%`;
    fill.style.background = colour;
    track.append(fill);
    bar.append(element("span", "ys-label", label), track, element("b", "", String(refs.length)));
    bar.title = `See these ${refs.length} games`;
    bar.addEventListener("click", () => refs.length && openGameList(`${label} after the opening`, refs, stats));
    bars.append(bar);
  }
  box.append(bars, element("small", "hp-note", `Out of ${total}: your winning chance where the opening ends. Tap one to see those games.`));
  return box;
}

export function drawPhase() {
  if (!shown) return;
  const { phase, stats } = shown;
  $("phase-title").textContent = PHASE_TITLES[phase];
  const box = $("phase");
  const report = phaseReport(stats.games);
  const f = report.phases.find((p) => p.phase === phase)!;
  const speed = stats.speed.toLowerCase();
  const parts: HTMLElement[] = [];
  parts.push(element("p", "ys-sub hp-sub", phase === "opening" ? `${MOVES[phase]} · your last ${stats.games.length} ${speed} games`
    : `${MOVES[phase]} · ${f.games} of your last ${stats.games.length} ${speed} games got there`));
  if (!f.games) {
    parts.push(element("p", "hd-note", "None of these games got this far."));
    box.replaceChildren(...parts);
    return;
  }
  const tiles = element("div", "hp-tiles");
  tiles.append(
    tile(f.accuracy !== undefined ? `${f.accuracy}%` : "–", "accuracy"),
    tile(a(f.blunders), "blunders a game", f.blunders >= 0.4),
    tile(a(f.mistakes), "mistakes", f.mistakes >= 0.6),
    tile(a(f.misses), "misses", f.misses >= 1),
  );
  parts.push(tiles);
  if (f.out) {
    parts.push(element("h4", "ys-group", "How you come out of it"), outBars(f, stats.games.length, stats));
  }
  // the losses it decided
  const losses = report.results.loss;
  if (losses) {
    const decided = element("div", "ys-row hp-box hp-decided");
    const words = element("span", "ys-qa");
    words.append(
      element("b", "", `${f.decided.length} of your ${losses} losses decided here`),
      element("small", "", !f.decided.length ? "No loss turned on one move here."
        : phase === "opening" ? "A move that lost a piece or walked into a tactic, or you came out of the opening well behind."
          : "One move that lost a piece or walked into a tactic."),
    );
    decided.append(words);
    if (f.decided.length) {
      const see = element("button", "ys-see", `See the ${f.decided.length === 1 ? "game" : `${f.decided.length} games`}`);
      (see as HTMLButtonElement).type = "button";
      see.addEventListener("click", () => openGameList(`Losses decided in the ${phase}`, f.decided, stats));
      decided.append(see);
    }
    parts.push(decided);
  }
  // Your stats' questions, about this phase's moves only
  const input = stats.input ? phaseInput(stats.input, phase) : undefined;
  const rows = input && input.games.length ? yourStats(input).filter((r) => PHASE_ROWS[phase].includes(r.key)) : [];
  rows.sort((x, y) => PHASE_ROWS[phase].indexOf(x.key) - PHASE_ROWS[phase].indexOf(y.key));
  if (rows.length) {
    const own: Stats = { ...stats, rows, input, games: input!.games };
    parts.push(element("h4", "ys-group", `Your ${phase}, question by question`));
    const list = element("div", "ys-list");
    for (const row of rows) list.append(rowElement(row, own, drawPhase, back(), opened));
    parts.push(list);
  }
  // what to do
  const buttons = element("div", "ys-buttons hp-buttons");
  let train: Train | undefined;
  if (phase === "endgame") train = endgameTrain(stats.games);
  else {
    const order = ["tactics", "loose", "free"];
    const trainable = rows.filter((r) => r.train && order.includes(r.key));
    train = (trainable.find((r) => r.tone === "bad") ?? trainable.find((r) => r.tone === "mid") ?? trainable[0])?.train;
  }
  if (phase === "opening") {
    const practise = element("button", "hd-go soft", "Practise in My openings");
    (practise as HTMLButtonElement).type = "button";
    practise.addEventListener("click", () => openMyOpenings("home"));
    buttons.append(practise);
  }
  if (train) {
    const go = element("button", "ys-train hd-go", `Train the ${phase}`);
    (go as HTMLButtonElement).type = "button";
    go.title = trainWords(train);
    const t = train;
    go.addEventListener("click", () => trainIt({ key: rows[0]?.key ?? "tactics", train: t }, stats, back()));
    buttons.append(go);
  }
  if (buttons.childElementCount) {
    parts.push(buttons);
    if (train) parts.push(element("small", "hp-note hp-train-words", `${train.name}: ${trainWords(train)}.`));
  }
  box.replaceChildren(...parts);
}

export const phaseOpen = () => !menu.hidden && !menu.querySelector<HTMLElement>('.screen[data-screen="phase"]')!.hidden;
