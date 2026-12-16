// Tests aimed at your weak spots (the words and the choice of positions are in
// src/weakTests.ts): a practice set of puzzles on the ideas that keep costing
// you games and positions from your own games, each against a clock at your
// pace, then how you did by idea. The ones you miss go into Your mistakes.

import { type Mistake, MASTERED, addMistakes, loadMistakes } from "../mistakes";
import type { Theme } from "../plan";
import {
  type Group, type TestKind, type TestResult, GROUP_CUES, GROUP_PUZZLES, groupsFor, lastTest, secondsFor, testPlan, testWords,
} from "../weakTests";

import { $ } from "./dom";
import { refresh } from "./draw";
import { bandFor, puzzleMistake, themed } from "./lessonPlan";
import { type Practice, practiceHooks, practiceShow, startPractice } from "./openingDemos";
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
  const band = bandFor();
  const seen = new Set<string>(JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]") as string[]);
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
    // puzzles on the idea, at about your level: a one-move answer first (it's against the clock), not seen before
    const rows = GROUP_PUZZLES[group].flatMap((theme) => sets[theme]?.[band] ?? []);
    const short = (r: (typeof rows)[number]) => r[2].split(" ").length;
    const pick = [...rows].sort((a, b) => Number(seen.has(a[0])) - Number(seen.has(b[0])) || Math.min(short(a), 4) - Math.min(short(b), 4) || Math.random() - 0.5);
    let added = 0;
    for (const row of pick) {
      if (added >= count) break;
      const made = puzzleMistake(row);
      if (!made.length) continue;
      seen.add(row[0]);
      list.push({ ...made[0], cue: GROUP_CUES[group] });
      of.push(group);
      added++;
    }
  }
  if (!list.length) return;
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-1000)));
  } catch {
    // (not kept: the same puzzles may come again)
  }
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

// (the first position comes up while the test is starting: it adopts the practice set)
const mine = (p: Practice) => {
  if (run && !run.practice) run.practice = p;
  return run !== null && run.practice === p;
};

practiceHooks.shown = (p) => {
  if (!mine(p)) return;
  // (the position opens a move early: their move is played in first)
  run!.deadline = run!.seconds ? Date.now() + run!.seconds * 1000 + 900 : 0;
  drawHud();
};

practiceHooks.result = (p, right) => {
  if (!mine(p) || run!.results[p.index] !== undefined) return;
  run!.results[p.index] = right;
  drawHud();
};

practiceHooks.done = (p) => {
  if (!mine(p)) return undefined;
  const r = run!;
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
