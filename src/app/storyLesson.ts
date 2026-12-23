// A story lesson on screen (src/storyLessons.ts): its own board in the menu, the
// coach's bubble (always four rows, so the board never moves), your moves as
// coloured dots, and a panel that explains a wrong move: take it back, or play
// on and see. Tap the bubble to go on without waiting.
import { Chessground } from "@lichess-org/chessground";
import type { Api } from "@lichess-org/chessground/api";
import type { DrawShape } from "@lichess-org/chessground/draw";
import type { Key } from "@lichess-org/chessground/types";
import { chessgroundDests } from "chessops/compat";
import { Chess } from "chessops/chess";
import { makeFen } from "chessops/fen";
import { makeSan } from "chessops/san";

import { icon } from "../icons";
import { play, soundForMove } from "../sounds";
import {
  type Ask, type Beat, GRADE_WORDS, STORIES, type Story, type StoryGrade, answerWords, askCount, gradeAnswer, storyMove, storyRecord,
} from "../storyLessons";
import { REPERTOIRE } from "../openings";
import { element, setFace } from "./coach";
import { $, menu, movingPiecesBox, themeBox } from "./dom";
import { startSpar } from "./matches";
import { yourGames } from "./myOpenings";
import { showMenu } from "./startMenu";
import { showScreen } from "./startScreens";
import { set } from "./state";

const SEEN = "chess-trainer-stories"; // story id -> how your moves went, last time through
const STOPPED = Symbol("stopped");

let ground: Api | null = null;
let story: Story | null = null;
let position = Chess.default();
let kept: Chess | null = null;
let run = 0; // a new lesson (or leaving) stops the one before
let paused = false;
let skip: (() => void) | null = null; // go on now
let grades: StoryGrade[] = [];
let answered: ((uci: string) => void) | null = null;

const root = () => menu.querySelector<HTMLElement>('.screen[data-screen="story"]')!;
const open = () => !menu.hidden && !root().hidden;

function results(): Record<string, StoryGrade[]> {
  try {
    return JSON.parse(localStorage.getItem(SEEN) ?? "{}");
  } catch {
    return {};
  }
}

// -- The way in: a row for each story on Training's Openings tab ------------------------

export function drawStoryRows() {
  const last = results();
  $("story-rows").replaceChildren(...STORIES.map((s) => {
    const row = element("button", "train-row story-row");
    (row as HTMLButtonElement).type = "button";
    const ico = element("span", "tc-ico");
    ico.innerHTML = icon("knight", 20);
    row.append(ico);
    const label = element("span", "tr-label");
    label.append(element("b", "", s.title), element("small", "", s.about));
    row.append(label);
    if (last[s.id]) {
      const dots = element("span", "story-dots small");
      dots.append(...last[s.id].map((g) => element("i", g)));
      dots.setAttribute("aria-label", `Last time: ${last[s.id].map((g) => GRADE_WORDS[g].toLowerCase()).join(", ")}`);
      row.append(dots);
    }
    row.append(element("span", "tr-go", last[s.id] ? "Again" : "Start"));
    row.addEventListener("click", () => openStory(s));
    return row;
  }));
}

export function setupStories() {
  $("story-back").addEventListener("click", () => {
    stop();
    showScreen("train");
  });
  $("story-bubble").addEventListener("click", () => skip?.());
  $("story-again").addEventListener("click", () => begin());
  $("story-pause").addEventListener("click", () => {
    paused = !paused;
    drawPause();
    if (!paused) skip?.();
  });
  $("story-play").addEventListener("click", playOn);
}

function stop() {
  run++;
  skip = null;
  answered = null;
  closePanel();
}

export function openStory(which: Story) {
  story = which;
  $("story-title").textContent = which.title;
  $("story-record").textContent = which.about;
  showScreen("story");
  const board = $("story-board");
  board.className = `story-board ${themeBox.value}`;
  ground ??= Chessground(board, {
    coordinates: true, premovable: { enabled: false }, drawable: { enabled: false, visible: true },
    movable: { free: false, showDests: true, events: { after: (from, to) => answered?.(from + to) } },
  });
  // (the board's place on the page is remembered: forget it before each touch)
  board.onpointerdown = () => ground?.state.dom.bounds.clear();
  requestAnimationFrame(() => ground?.redrawAll());
  begin();
  void yourGames().then((games) => {
    if (story !== which) return;
    const { win, loss, draw } = storyRecord(which, games);
    const total = win + loss + draw;
    if (total) $("story-record").textContent = `You've had this ${total === 1 ? "once" : `${total} times`}: won ${win}, lost ${loss}${draw ? `, drew ${draw}` : ""}`;
  });
}

// -- Telling it ---------------------------------------------------------------------------

/** Waits, unless you tap to go on; stays while paused; gives up once the lesson is left. */
async function wait(me: number, ms: number, tap = false) {
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    if (tap) skip = () => { clearTimeout(timer); resolve(); };
  });
  skip = null;
  await gate(me);
}
async function gate(me: number) {
  while (paused && me === run) await new Promise((resolve) => setTimeout(resolve, 120));
  if (me !== run || !open()) throw STOPPED;
}

function bubble(words: string, ask = false) {
  const text = $("story-text");
  text.replaceChildren(...words.split("**").map((part, i) => (i % 2 ? element("b", "", part) : document.createTextNode(part))));
  $("story-bubble").classList.toggle("ask", ask);
  $("story-prompt").textContent = ask ? "Your move: tap a piece, then a square" : "Tap the coach's words to go on sooner";
}

type Marks = { arrows?: string[]; plan?: string[]; look?: string[]; bad?: string[] };
function show(marks: Marks = {}, last?: [string, string]) {
  const arrow = (brush: string) => (uci: string): DrawShape => ({ orig: uci.slice(0, 2) as Key, dest: uci.slice(2, 4) as Key, brush });
  const custom = new Map<Key, string>();
  for (const square of marks.look ?? []) custom.set(square as Key, "story-look");
  for (const square of marks.bad ?? []) custom.set(square as Key, "story-bad");
  ground!.set({
    fen: makeFen(position.toSetup()), turnColor: position.turn, check: position.isCheck(),
    orientation: story!.user, lastMove: last as Key[] | undefined,
    animation: { enabled: movingPiecesBox.checked, duration: 350 },
    highlight: { lastMove: true, check: true, custom },
    movable: { color: undefined, dests: new Map() },
  });
  ground!.setAutoShapes([...(marks.arrows ?? []).map(arrow("green")), ...(marks.plan ?? []).map(arrow("blue"))]);
}

let lastMove: [string, string] | undefined;
async function move(me: number, uci: string, marks: Marks = {}) {
  const found = storyMove(position, uci);
  if (!found) return;
  const san = makeSan(position, found);
  const theirs = position.turn !== story!.user;
  position.play(found);
  lastMove = [uci.slice(0, 2), uci.slice(2, 4)];
  show(marks, lastMove);
  void play(soundForMove(san), theirs);
  await wait(me, 750);
}

const readingTime = (words: string) => 1300 + words.length * 48;

async function tell(me: number, beats: Beat[]) {
  for (const beat of beats) {
    await gate(me);
    if ("move" in beat) await move(me, beat.move, beat);
    else if ("say" in beat) {
      bubble(beat.say);
      show(beat, lastMove);
      await wait(me, readingTime(beat.say), true);
    } else if ("keep" in beat) kept = position.clone();
    else if ("back" in beat) {
      if (kept) position = kept.clone();
      lastMove = undefined;
      show();
      await wait(me, 500);
    } else await ask(me, beat.ask);
  }
}

/** Your move: until it's the best (or as good as), with each wrong one explained. */
async function ask(me: number, question: Ask) {
  const n = grades.length;
  bubble(question.say, true);
  for (;;) {
    drawDots(n);
    show({ look: question.look }, lastMove);
    ground!.set({ movable: { color: story!.user, dests: chessgroundDests(position) as Map<Key, Key[]> } });
    root().classList.add("asking");
    const uci = await new Promise<string>((resolve) => (answered = resolve));
    answered = null;
    root().classList.remove("asking");
    await gate(me);
    const graded = gradeAnswer(question.id, uci);
    if (!graded) continue;
    if (grades.length === n) grades.push(graded.grade); // (the dot keeps your first try)
    drawDots();
    if (graded.grade === "best") return;
    const before = position.clone();
    const lastBefore = lastMove;
    await move(me, uci, { look: question.look });
    const why = answerWords(question, uci, graded.grade);
    const good = graded.grade === "good";
    const pick = await panel(me, graded.grade, why, good ? [["on", "Carry on"]] : [["back", "Take it back"], ["see", "Play on and see"]]);
    if (pick === "see") {
      const see = question.wrong[uci]?.see;
      if (see) await tell(me, see);
      else {
        bubble("Here's how it could go on.");
        for (const next of graded.then) await move(me, next);
      }
      await panel(me, graded.grade, "Now take it back and find the better move.", [["back", "Take it back"]]);
    }
    position = before;
    lastMove = lastBefore;
    show({ look: question.look }, lastMove);
    if (good) return;
    bubble(`Your move again. ${question.hint}`, true);
  }
}

function closePanel() {
  $("story-panel").classList.remove("open");
  $("story-panel").inert = true;
}

/** The panel over the buttons: how good the move was, why, and what to do. */
async function panel(me: number, grade: StoryGrade, why: string, buttons: [string, string][]): Promise<string> {
  await gate(me);
  const head = element("div", "story-grade");
  head.append(element("i", grade), element("b", "", GRADE_WORDS[grade]));
  const row = element("div", "story-buttons");
  const picked = new Promise<string>((resolve) => {
    for (const [id, label] of buttons) {
      const button = element("button", id === "see" ? "" : "accent", label);
      (button as HTMLButtonElement).type = "button";
      button.addEventListener("click", () => resolve(id));
      row.append(button);
    }
  });
  $("story-panel").replaceChildren(head, element("p", "", why), row);
  $("story-panel").inert = false;
  $("story-panel").classList.add("open");
  const pick = await picked;
  closePanel();
  await gate(me);
  return pick;
}

function drawDots(on = -1) {
  $("story-dots").replaceChildren(...Array.from({ length: askCount(story!) }, (_, i) => {
    const dot = element("i", grades[i] ?? (i === on ? "on" : ""));
    if (grades[i]) dot.title = GRADE_WORDS[grades[i]];
    return dot;
  }));
}

function drawPause() {
  $("story-pause").textContent = paused ? "Carry on" : "Pause";
}

function begin() {
  stop();
  const me = run;
  const told = story!;
  position = Chess.default();
  kept = null;
  lastMove = undefined;
  grades = [];
  paused = false;
  drawPause();
  drawDots();
  root().classList.remove("asking", "done");
  setFace($("story-face"), "talk", 48);
  show();
  void tell(me, told.beats).then(() => {
    root().classList.add("done");
    try {
      localStorage.setItem(SEEN, JSON.stringify({ ...results(), [told.id]: grades }));
    } catch {
      // storage blocked: the row just doesn't remember
    }
  }).catch((error) => {
    if (error !== STOPPED) throw error;
  });
}

/** Play it from here: a practice game against the coach from where the lesson ends. */
function playOn() {
  const told = story!;
  const walk = Chess.default();
  const line: string[] = [];
  const add = (uci: string) => {
    const found = storyMove(walk, uci);
    if (!found) return;
    line.push(makeSan(walk, found));
    walk.play(found);
  };
  // (the lesson's own line: a position it went back to drops what was tried)
  let mark = 0;
  const moves: string[] = [];
  for (const beat of told.beats) {
    if ("move" in beat) moves.push(beat.move);
    else if ("keep" in beat) mark = moves.length;
    else if ("back" in beat) moves.length = mark;
  }
  moves.forEach(add);
  stop();
  set.gameOrigin("learn");
  startSpar({
    title: told.title, about: "We carry on from where the lesson ended.", cue: "From here it's a real game. Remember the plan from the lesson.",
    opening: REPERTOIRE.find((o) => o.name === told.opening) ?? null, user: told.user, line, replies: {}, fromLine: true,
  });
  set.comeBack({ label: "Back to the lesson", run: () => { showMenu(); openStory(told); } });
}
