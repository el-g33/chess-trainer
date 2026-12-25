// Tests aimed at your weak spots (the words and the choice of positions are in
// src/weakTests.ts): a practice set of puzzles on the ideas that keep costing
// you games and positions from your own games, each against a clock at your
// pace, then how you did by idea. The ones you miss go into Your mistakes.

import { type Mistake, MASTERED, addMistakes, loadMistakes, mistakeId, today } from "../mistakes";
import type { Theme } from "../plan";
import { nearRating } from "../puzzleLevel";
import {
  type Group, type TestKind, type TestResult, GROUP_CUES, GROUP_PUZZLES, groupsFor, lastTest, secondsFor, testPlan, testWords,
} from "../weakTests";

import { $ } from "./dom";
import { refresh } from "./draw";
import { puzzleMistake, puzzleRating, themed } from "./themePuzzles";
import { type Practice, practiceShow, startPractice } from "./openingDemos";
import { practiceHooks } from "./practiceHooks";
import { showMenu } from "./startMenu";
import { showScreen } from "./startScreens";
import { practice, set } from "./state";

const KEY = "chess-trainer-tests";
const SEEN_KEY = "chess-trainer-test-seen";

interface Run {
  practice: Practice | null;
  speed: string;
  kind: TestKind;
  seconds: number | null;
  groups: Group[]; // each position's group
  results: (boolean | undefined)[];
  deadline: number; // when the clock runs out for the position on the board
  timer: number;
  train?: TrainRun; // a Train set (from Your stats), not a test
}

interface TrainRun {
  key: string;
  name: string;
  own: boolean[]; // each position: from your games (else a puzzle)
  shownAt: number;
  times: number[]; // seconds each one took
}

let run: Run | null = null;

export function loadTests(): TestResult[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]") as TestResult[];
  } catch {
    return [];
  }
}

function saveTest(result: TestResult) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...loadTests(), result].slice(-100)));
  } catch {
    // (storage full: not kept)
  }
}

/** The result just finished (shown at the top of How you're doing), if any. */
export let freshResult: { result: TestResult; words: string } | null = null;
export const clearFresh = () => (freshResult = null);

/** Your own positions to test: from your games, not mastered, those due first. */
function ownPositions(): Mistake[] {
  return loadMistakes().filter((m) => m.kind !== "drill" && m.stage < MASTERED)
    .sort((a, b) => a.due - b.due || Math.random() - 0.5);
}

export const ownCount = () => ownPositions().length;

/** Start a test. `habits`: what keeps happening at this time control, most games first. */
export async function startTest(speed: string, kind: TestKind, habits: { theme: Theme; games: number }[], timed = true) {
  const results = loadTests();
  const groups = groupsFor(habits, lastTest(results, speed, kind === "quick" ? "quick" : "weekly"));
  const own = ownPositions();
  const plan = testPlan(kind, groups, own.length);
  const sets = await themed();
  const rating = puzzleRating(loadTrains());
  const seen = loadSeen();
  const list: Mistake[] = [];
  const of: Group[] = [];
  let mine = 0;
  for (const [group, count] of plan) {
    if (group === "yours") {
      for (const m of own.slice(mine, mine + count)) {
        list.push({ ...m, cue: GROUP_CUES.yours });
        of.push("yours");
      }
      mine += count;
      continue;
    }
    for (const made of pickPuzzles(GROUP_PUZZLES[group], count, sets, rating, seen)) {
      list.push({ ...made, cue: GROUP_CUES[group] });
      of.push(group);
    }
  }
  if (!list.length) return;
  keepSeen(seen);
  const pace = timed ? secondsFor(speed) : null;
  const seconds = pace && kind === "quick" ? Math.max(5, Math.round(pace / 2)) : pace;
  clearInterval(run?.timer);
  const title = kind === "weekly" ? "Your weekly test" : kind === "quick" ? "Quick-fire test" : "A test";
  run = { practice: null, speed, kind, seconds, groups: of, results: [], deadline: 0, timer: 0 };
  startPractice(list, title);
  set.comeBack({ label: "See how you did", run: () => { showMenu(); showScreen("doing"); } });
  run.timer = window.setInterval(tick, 200);
  drawHud();
}

function loadSeen() {
  return new Set<string>(JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]") as string[]);
}

function keepSeen(seen: Set<string>) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-1000)));
  } catch {
    // (not kept: the same puzzles may come again)
  }
}

/** Puzzles on these themes, at about your level: a short answer first, not seen before. */
function pickPuzzles(themes: string[], count: number, sets: Awaited<ReturnType<typeof themed>>, rating: number, seen: Set<string>, quick = true): Mistake[] {
  const mates = themes.some((t) => /mate/i.test(t));
  // (training: any length, and no checkmates unless that's the idea)
  const rows = themes.flatMap((theme) => nearRating(Object.values(sets[theme] ?? {}).flat().filter((r) => quick || mates || !/mate/i.test(r[4] ?? "")),
    (r) => r[3], rating, 20));
  const short = (r: (typeof rows)[number]) => (quick ? Math.min(r[2].split(" ").length, 4) : 0);
  const pick = [...rows].sort((a, b) => Number(seen.has(a[0])) - Number(seen.has(b[0])) || short(a) - short(b) || Math.random() - 0.5);
  const out: Mistake[] = [];
  for (const row of pick) {
    if (out.length >= count) break;
    const made = puzzleMistake(row);
    if (!made.length || out.some((m) => m.id === made[0].id)) continue;
    seen.add(row[0]);
    out.push(made[0]);
  }
  return out;
}

// -- Train sets (from Your stats) -------------------------------------------------------------

const TRAIN_KEY = "chess-trainer-train"; // [{ date, speed, key, own: [right, total], puzzles: [right, total], seconds }]

export interface TrainResult {
  date: string;
  speed: string;
  key: string;
  own: [number, number];
  puzzles: [number, number];
  seconds: number; // average a position
}

export function loadTrains(): TrainResult[] {
  try {
    return JSON.parse(localStorage.getItem(TRAIN_KEY) ?? "[]") as TrainResult[];
  } catch {
    return [];
  }
}

/** Trained today at this time control? */
export const trainedToday = (speed: string) => loadTrains().some((t) => t.speed === speed && new Date(t.date).toDateString() === new Date().toDateString());

export interface OwnPosition {
  fen: string;
  best: string; // UCI
  played: string;
  line: { start: string; moves: string[] };
  phase: Mistake["phase"];
}

/** A Train set: your own positions (kept in Your mistakes, so they come back when due: the
 *  ones due first, then new ones) and puzzles on the same idea, 10 in all, untimed. */
export async function startTrain(speed: string, train: { key: string; name: string; themes: string[]; cue: string; puzzleCue: string; take: boolean },
  positions: OwnPosition[], size: number, ownMost: number, back: () => void, label = "Back to your stats") {
  addMistakes(positions.map((m) => ({ ...m, kind: train.take ? "miss" as const : "mistake" as const, source: "one of your games" })));
  const ids = new Set(positions.map((m) => mistakeId(m.fen, m.best)));
  const day = today();
  const own = loadMistakes().filter((m) => ids.has(m.id) && m.stage < MASTERED)
    .sort((a, b) => Number(b.due <= day) - Number(a.due <= day) || a.due - b.due || a.stage - b.stage).slice(0, ownMost);
  const seen = loadSeen();
  const puzzles = pickPuzzles(train.themes, size - own.length, await themed(), puzzleRating(loadTrains()), seen, false);
  keepSeen(seen);
  // mixed: yours spread among the puzzles
  const list: Mistake[] = [];
  const mine: boolean[] = [];
  const step = own.length ? Math.max(1, Math.floor((own.length + puzzles.length) / own.length)) : 0;
  let o = 0;
  let q = 0;
  while (o < own.length || q < puzzles.length) {
    const yours = o < own.length && (q >= puzzles.length || (list.length + 1) % step === 0);
    if (yours) list.push({ ...own[o++], cue: train.cue });
    else list.push({ ...puzzles[q++], cue: train.puzzleCue });
    mine.push(yours);
  }
  if (!list.length) return;
  clearInterval(run?.timer);
  run = { practice: null, speed, kind: "weekly", seconds: null, groups: [], results: [], deadline: 0, timer: 0,
    train: { key: train.key, name: train.name, own: mine, shownAt: Date.now(), times: [] } };
  startPractice(list, `Train: ${train.name.toLowerCase()}`);
  set.comeBack({ label, run: back });
  run.timer = window.setInterval(tick, 200);
  drawHud();
}

/** A set of another kind that's done (Did they slip?): kept with the Train sets, so Today's training moves on to the next thing. */
export function recordTrain(key: string, speed: string, own: [number, number]) {
  const result: TrainResult = { date: new Date().toISOString(), speed, key, own, puzzles: [0, 0], seconds: 0 };
  try {
    localStorage.setItem(TRAIN_KEY, JSON.stringify([...loadTrains(), result].slice(-200)));
  } catch {
    // (storage full: not kept)
  }
}

function trainDone(r: Run, t: TrainRun): string {
  const count = (yours: boolean): [number, number] => {
    const at = t.own.flatMap((o, i) => (o === yours ? [i] : []));
    return [at.filter((i) => r.results[i]).length, at.length];
  };
  const own = count(true);
  const puzzles = count(false);
  const times = t.times.filter((x) => x > 0);
  const seconds = times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : 0;
  const before = loadTrains().filter((x) => x.key === t.key && x.speed === r.speed).pop();
  const result: TrainResult = { date: new Date().toISOString(), speed: r.speed, key: t.key, own, puzzles, seconds };
  try {
    localStorage.setItem(TRAIN_KEY, JSON.stringify([...loadTrains(), result].slice(-200)));
  } catch {
    // (storage full: not kept)
  }
  const right = own[0] + puzzles[0];
  const total = own[1] + puzzles[1];
  const parts = [`${right} of ${total}${before ? (right > before.own[0] + before.puzzles[0] ? `, up from ${before.own[0] + before.puzzles[0]}` : "") : ""}.`];
  if (own[1]) parts.push(`From your games: ${own[0]} of ${own[1]}. Puzzles: ${puzzles[0]} of ${puzzles[1]}.`);
  if (seconds) parts.push(`About ${seconds} seconds a position.`);
  parts.push(right === total ? "Every one right. Well done!" : "The ones you missed come back in Your mistakes.");
  // the puzzles you missed come back in Your mistakes (your own positions are there already)
  const missed = r.practice!.list.filter((_, i) => !r.results[i] && !t.own[i]);
  addMistakes(missed.map((m) => ({ fen: m.fen, best: m.best, kind: "drill" as const, phase: m.phase, source: "a puzzle", line: m.line, solution: m.solution })));
  return parts.join(" ");
}

// (the first position comes up while the test is starting: it adopts the practice set)
const mine = (p: Practice) => {
  if (run && !run.practice) run.practice = p;
  return run !== null && run.practice === p;
};

practiceHooks.shown = (p) => {
  if (!mine(p)) return;
  if (run!.train) run!.train.shownAt = Date.now();
  // (the position opens a move early: their move is played in first)
  run!.deadline = run!.seconds ? Date.now() + run!.seconds * 1000 + 900 : 0;
  drawHud();
};

practiceHooks.result = (p, right) => {
  if (!mine(p) || run!.results[p.index] !== undefined) return;
  run!.results[p.index] = right;
  if (run!.train) run!.train.times[p.index] = (Date.now() - run!.train.shownAt) / 1000;
  drawHud();
};

practiceHooks.done = (p) => {
  if (!mine(p)) return undefined;
  const r = run!;
  if (r.train) {
    const words = trainDone(r, r.train);
    stop();
    return words;
  }
  const groups: TestResult["groups"] = {};
  r.groups.forEach((group, i) => {
    const [right, total] = groups[group] ?? [0, 0];
    groups[group] = [right + (r.results[i] ? 1 : 0), total + 1];
  });
  const result: TestResult = {
    date: new Date().toISOString(), speed: r.speed, kind: r.kind,
    right: r.results.filter(Boolean).length, total: r.groups.length, groups,
  };
  const before = lastTest(loadTests(), r.speed, r.kind);
  saveTest(result);
  // the puzzles you missed come back in Your mistakes (your own positions are there already)
  const missed = p.list.filter((_, i) => !r.results[i] && r.groups[i] !== "yours");
  addMistakes(missed.map((m) => ({ fen: m.fen, best: m.best, kind: "drill" as const, phase: m.phase, source: "a test", line: m.line, solution: m.solution })));
  const words = testWords(result, before);
  freshResult = { result, words };
  stop();
  return words;
};

function stop() {
  clearInterval(run?.timer);
  run = null;
  $("test-hud").hidden = true;
}

function tick() {
  if (!run) return;
  const p = practice;
  if (!p || p !== run.practice) return stop(); // (left the test)
  drawHud();
  if (!run.seconds || p.state !== "solving" || p.waiting || run.results[p.index] !== undefined) return;
  if (Date.now() >= run.deadline) {
    practiceShow();
    p.note = `Time's up. ${p.note}`;
    refresh();
  }
}

/** Above the board: which position, how each one went, and the clock. */
function drawHud() {
  const hud = $("test-hud");
  if (!run || !run.practice) {
    hud.hidden = true;
    return;
  }
  const p = run.practice;
  hud.hidden = false;
  $("test-count").textContent = `Position ${Math.min(p.index + 1, p.list.length)} of ${p.list.length}`;
  const dots = $("test-dots");
  if (dots.childElementCount !== p.list.length) dots.replaceChildren(...p.list.map(() => document.createElement("i")));
  [...dots.children].forEach((dot, i) => {
    dot.className = run!.results[i] === true ? "right" : run!.results[i] === false ? "wrong" : i === p.index ? "now" : "";
  });
  const ring = $("test-ring");
  ring.hidden = !run.seconds;
  if (run.seconds) {
    const done = run.results[p.index] !== undefined || p.state !== "solving";
    const left = done ? 0 : Math.max(0, Math.min(run.seconds, (run.deadline - Date.now()) / 1000));
    ring.style.setProperty("--left", `${(100 * left) / run.seconds}%`);
    ring.classList.toggle("short", left <= 5);
    ring.firstElementChild!.textContent = done ? "" : String(Math.ceil(left));
  }
}
