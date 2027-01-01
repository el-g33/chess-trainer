// A story lesson on screen (src/storyLessons.ts): its own board in the menu, the
// coach's bubble (always four rows, so the board never moves), your moves as
// coloured dots, and a panel that explains a wrong move: take it back, or play
// on and see. Tap the bubble to go on without waiting.
import { LINE_NAMES, TEACHES } from "../lineNames";
import { Chessground } from "@lichess-org/chessground";
import type { Api } from "@lichess-org/chessground/api";
import type { DrawShape } from "@lichess-org/chessground/draw";
import type { Key } from "@lichess-org/chessground/types";
import { chessgroundDests } from "chessops/compat";
import { Chess } from "chessops/chess";
import { makeFen } from "chessops/fen";
import { makeSan, parseSan } from "chessops/san";

import { DEMOS } from "../demos";
import { bendKnightArrows, ground as board } from "../main";
import { play, soundForMove } from "../sounds";
import {
  type Ask, type Beat, COURSES, aboutOf, courseOf, type Course, GRADE_WORDS, type Story, type StoryGrade, answerWords, askCount, courseRecord, courseSection, courseStories,
  gradeAnswer, nextStory, played, replyOf, scoreOf, storyById, storyMove, storyRecord,
} from "../storyLessons";
import { moveWords } from "../openingSummary";
import { REPERTOIRE, openingNamed } from "../openings";
import {
  REPERTOIRE_KEY, type Slot, addToRepertoire, inRepertoire, loadRepertoire, mainSlot, removeFromRepertoire, saveRepertoire,
} from "../repertoire";
import { loadAnswers } from "../storyAnswers";
import { type WorkingOn, isWorkingOn, sinceStart, workOn, workedOn } from "../workingOn";
import { element, setFace } from "./coach";
import { $, menu, menuCard, movingPiecesBox, themeBox } from "./dom";
import { startSpar } from "./matches";
import { openPlay } from "./coursePlay";
import { closeWhatIf, inWhatIf, openWhatIf } from "./whatIf";
import { openRepertoire } from "./repertoireSettings";
import { showMenu } from "./startMenu";
import { drawHome, openGuide, showScreen } from "./startScreens";
import { namedGames } from "./openingGames";
import { learnColour, set, whichOpenings } from "./state";

let storyFrom: (() => void) | null = null; // a lesson opened from somewhere else than its course goes back there
const SEEN = "chess-trainer-stories"; // story id -> how your moves went, last time through
const STOPPED = Symbol("stopped");

let ground: Api | null = null;
let story: Story | null = null;
let course: Course | null = null; // the page a lesson goes back to
let courseGround: Api | null = null;
let position = Chess.default();
let kept: Chess | null = null;
let run = 0; // a new lesson (or leaving) stops the one before
let paused = false;
let skip: (() => void) | null = null; // go on now
/** Each line told so far (and each question), to go back to: where it was, and the board then. */
interface Stop { beat: number; position: Chess; kept: Chess | null; lastMove: [string, string] | undefined; theirs: Theirs | null; keptTheirs: Theirs | null }
/** Their latest turn in the line: the board they had, for What if? */
interface Theirs { position: Chess; lastMove: [string, string] | undefined; played?: string }
let theirs: Theirs | null = null;
let keptTheirs: Theirs | null = null;
let trail: Stop[] = [];
let aside = false; // past the line itself: its moves are playing, or a wrong move is being shown
let stepping = false; // stepped here with ‹ or ›: it waits at the next line
let known: string | null = null; // the move asked for, once you've answered it before (› plays it)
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

/** Your finished games' first moves (not sparring: those lines were chosen for you). */
export const courseGames = () => myGames();
function myGames() {
  return namedGames();
}

// -- The ways in: Training's Openings tab (My repertoire, with the course you're on; or the other openings) ---

const LAST = "chess-trainer-course"; // the course you last did something in

export function remember(which: Course) {
  try {
    localStorage.setItem(LAST, which.id);
  } catch {
    // storage blocked: your most played one stays on top
  }
}

/** The course to have open: the last one you did a lesson in, else the one you've played most (in your repertoire). */
function currentCourse(): Course | undefined {
  let last: string | null = null;
  try {
    last = localStorage.getItem(LAST);
  } catch {
    // storage blocked
  }
  const found = COURSES.find((c) => c.id === last);
  if (found && inRepertoire(found.opening)) return found;
  const games = myGames();
  return COURSES.filter((c) => inRepertoire(c.opening))
    .sort((a, b) => played(courseRecord(b, games)) - played(courseRecord(a, games)))[0];
}

const STARTED = "chess-trainer-repertoire-started";
const PLAYS = 3; // this many games with an opening, and it's one you play

/** Once: your repertoire starts with the courses for openings you already play. */
function startRepertoire() {
  try {
    if (localStorage.getItem(STARTED)) return;
    const games = myGames();
    if (!games.length && !localStorage.getItem(REPERTOIRE_KEY)) return; // (nothing to go by yet)
    localStorage.setItem(STARTED, "1");
    for (const which of COURSES) {
      const opening = openingNamed(which.opening);
      if (opening && !inRepertoire(opening.name) && played(courseRecord(which, games)) >= PLAYS) addToRepertoire(opening);
    }
  } catch {
    // storage blocked: it starts empty
  }
}

/** The button that puts an opening in your repertoire, or takes it out. */
export function addButton(opening: string, small = false): HTMLElement {
  const made = button("rep-add", () => {
    if (inRepertoire(opening)) {
      const before = loadRepertoire();
      removeFromRepertoire(opening);
      taken.set(opening, before);
      const which = COURSES.find((c) => c.opening === opening);
      if (which && which === currentCourse()) localStorage.removeItem(LAST);
    } else {
      // (just taken out by mistake? Back as it was, with its month)
      const before = taken.get(opening);
      const now = loadRepertoire();
      if (before) {
        for (const slot of Object.keys(before) as Slot[]) {
          const mine = before[slot]?.find((c) => c.opening === opening);
          if (mine) now[slot] = [...(now[slot] ?? []), mine];
        }
        saveRepertoire(now);
      } else addToRepertoire(openingNamed(opening)!);
    }
    draw();
  });
  const draw = () => {
    const mine = inRepertoire(opening);
    made.classList.toggle("on", mine);
    made.textContent = small ? (mine ? "✓" : "+") : mine ? "✓ Mine" : "+ Add";
    made.setAttribute("aria-label", mine ? `Take the ${opening} out of my repertoire` : `Add the ${opening} to my repertoire`);
    made.title = mine ? "In my repertoire" : "Add to my repertoire";
  };
  draw();
  return made;
}
const taken = new Map<string, ReturnType<typeof loadRepertoire>>();

const GROUPS: [Slot, string][] = [
  ["white", "As White"], ["e4", "As Black, against 1.e4"], ["d4", "As Black, against 1.d4"], ["other", "As Black, against other first moves"],
];

/** An opening without a course yet, as a picture: where its quick guide's main line gets to. */
function guidePicture(opening: string): Pictured {
  const user = openingNamed(opening)?.colour ?? "white";
  const position = Chess.default();
  for (const san of (DEMOS.find((d) => d.opening === opening)?.lines[0].moves ?? "").split(" ")) {
    const move = parseSan(position, san);
    if (!move) break;
    position.play(move);
  }
  return { id: `guide-${opening}`, user, board: { fen: makeFen(position.toSetup()), arrows: [] } };
}

/** A lesson's arrows, as a review draws them: green for what your piece does, red for theirs, yellow for what's planned, a knight's in an L. */
function drawArrows(on: Api, does: string[] = [], plans: string[] = []) {
  on.state.drawable.brushes = board.state.drawable.brushes; // (the same colours, colour-blind friendly ones too)
  const arrow = (brush: string) => (uci: string): DrawShape => ({ orig: uci.slice(0, 2) as Key, dest: uci.slice(2, 4) as Key, brush });
  const isTheirs = (uci: string) => (on.state.pieces.get(uci.slice(0, 2) as Key) ?? on.state.pieces.get(uci.slice(2, 4) as Key))?.color === (on.state.orientation === "white" ? "black" : "white");
  on.setAutoShapes(bendKnightArrows([...does.map((uci) => arrow(isTheirs(uci) ? "pointThreat" : "point")(uci)), ...plans.map(arrow("idea"))], on));
}

type Pictured = Pick<Course, "id" | "user" | "board">;
const thumbs = new Map<string, { board: HTMLElement; ground: Api }>();
/** A small picture of an opening's setup (made once for each place it's shown in). */
function thumb(which: Pictured, place: string): HTMLElement {
  const key = `${place}:${which.id}`;
  let made = thumbs.get(key);
  if (!made) {
    const board = element("span", "");
    made = { board, ground: Chessground(board, { viewOnly: true, coordinates: false, fen: which.board.fen, orientation: which.user }) };
    if (place === "now") drawArrows(made.ground, which.board.arrows);
    thumbs.set(key, made);
  }
  const { board, ground } = made;
  board.className = `course-thumb ${themeBox.value}`;
  board.setAttribute("aria-hidden", "true");
  requestAnimationFrame(() => board.offsetWidth && ground.redrawAll());
  const frame = element("span", "thumb-frame");
  frame.append(board);
  return frame;
}

function progress(done: number, all: number): HTMLElement {
  const bar = element("span", "course-progress");
  const part = element("i", "");
  part.style.width = `${(100 * done) / all}%`;
  bar.append(part);
  return bar;
}

export function drawCourses() {
  if (menu.querySelector<HTMLElement>('.screen[data-screen="train"]')!.hidden) return;
  startRepertoire();
  const last = results();
  const games = myGames();
  const about = (which: Course, slot = courseSection(which)) => {
    const all = courseStories(which);
    const record = courseRecord(which, games, slot);
    return { all: all.length, done: all.filter((s) => last[s.id]).length, score: played(record) ? `${scoreOf(record)}% so far` : "" };
  };
  const other = whichOpenings === "other";
  for (const tile of menu.querySelectorAll<HTMLButtonElement>("#which-openings button")) {
    const on = tile.dataset.which === whichOpenings;
    tile.classList.toggle("on", on);
    tile.setAttribute("aria-pressed", String(on));
  }
  $("openings-mine").hidden = other;
  $("openings-other").hidden = !other;
  $("train-cards").classList.toggle("other", other);
  if (other) {
    const courses = COURSES.filter((c) => c.user === learnColour && !inRepertoire(c.opening));
    $("other-courses-title").hidden = !courses.length;
    $("other-courses").replaceChildren(...courses.map((which) => {
      if (isOpen(which.opening)) return openingCard(which.opening);
      const { all, done, score } = about(which);
      const row = element("div", "train-row story-row course-row");
      const open = button("course-row-open", () => unfold(row, which.opening));
      const label = element("span", "tr-label");
      label.append(element("b", "", which.title), teaches(which), element("small", "", [done ? `${done} of ${all} lessons` : `${all} lessons`, score].filter(Boolean).join(", ")));
      open.append(thumb(which, "row"), label);
      row.append(open, addButton(which.opening));
      return row;
    }));
    return;
  }

  const repertoire = loadRepertoire();
  // One of them is open as a card: the one you tapped, else the course you're on
  if (!openings.mine || !repertoire[openings.mine.slot]?.some((c) => c.opening === openings.mine!.opening)) {
    const now = currentCourse()?.opening;
    const slot = GROUPS.map(([each]) => each).find((each) => repertoire[each]?.some((c) => (now ? c.opening === now : true)));
    openings.mine = slot && { slot, opening: now ?? repertoire[slot]![0].opening };
  }
  $("my-repertoire").replaceChildren(...GROUPS.flatMap(([slot, title], i) => {
    const mine = repertoire[slot] ?? [];
    if (!mine.length && slot === "other") return []; // (a gap here is no great matter)
    const rows = mine.map(({ opening }) => {
      if (openings.mine?.slot === slot && openings.mine.opening === opening) return openingCard(opening, slot);
      const which = COURSES.find((c) => c.opening === opening);
      const label = element("span", "course-now-words");
      if (which) {
        const { all, done, score } = about(which, slot);
        label.append(element("b", "", which.title), teaches(which), progress(done, all), element("small", "", [`${done} of ${all} lessons`, score].filter(Boolean).join(", ")));
      } else label.append(element("b", "", opening), element("small", "", "Quick guide"));
      const row = button("train-row course-row", () => unfold(row, opening, slot));
      row.append(thumb(which ?? guidePicture(opening), `row-${slot}`), label, element("span", "tr-go"));
      return row;
    });
    if (!mine.length) {
      const add = button("train-row rep-gap", () => {
        set.learnColour(slot === "white" ? "white" : "black");
        set.whichOpenings("other");
        showScreen("train");
      });
      add.append(element("span", "tr-label", "Nothing here yet"), element("span", "tr-go", "Add one"));
      rows.push(add);
    }
    const name = element("div", "rep-group-name");
    name.append(element("span", "", title));
    if (!i) {
      const edit = button("rep-edit", () => openRepertoire(() => showScreen("train")));
      edit.textContent = "Edit";
      edit.setAttribute("aria-label", "Edit my repertoire");
      name.append(edit);
    }
    return [name, ...rows];
  }));
}

/** The opening shown as a card in each list. */
const openings: { mine?: { slot: Slot; opening: string }; other?: string } = {};
export const isOpen = (opening: string) => openings.other === opening;

/** Open this one as a card (and fold the one before), without it moving under your finger. */
export function unfold(row: HTMLElement, opening: string, slot?: Slot) {
  const top = row.getBoundingClientRect().top;
  if (slot) openings.mine = { slot, opening };
  else openings.other = opening;
  drawHome();
  const card = menu.querySelector<HTMLElement>("#train-openings .course-now:not([hidden])");
  for (const scroller of [menu, menuCard]) {
    if (card) scroller.scrollTop += card.getBoundingClientRect().top - top;
  }
  card?.querySelector<HTMLElement>(".course-now-go")?.focus({ preventScroll: true });
}

/** An opening as a card: its setup on a board, how you're doing, and Start. */
export function openingCard(opening: string, slot?: Slot): HTMLElement {
  const which = COURSES.find((c) => c.opening === opening);
  const last = results();
  const lessons = which ? courseStories(which) : [];
  const done = lessons.filter((s) => last[s.id]).length;
  const next = which && nextStory(which, (id) => !!last[id]);
  const record = courseRecord({ opening }, myGames(), slot);
  const user = openingNamed(opening)?.colour === "black" ? "Black" : "White";
  const card = element("div", "course-now");
  const picture = which ?? guidePicture(opening);
  const open = button("course-now-open", () => {
    if (!which) return openGuide(opening);
    courseFrom = "train";
    openCourse(which);
  });
  const words = element("span", "course-now-words");
  words.append(element("b", "", which?.title ?? opening), ...(which ? [teaches(which)] : []), element("small", "", `As ${user}${played(record) ? `, ${scoreOf(record)}% so far` : ""}`));
  if (which) {
    const see = element("small", "see-all", `${done} of ${lessons.length} lessons`);
    see.append(element("i", "", "See all ›"));
    words.append(progress(done, lessons.length), see);
  } else words.append(element("small", "", DEMOS.find((d) => d.opening === opening)?.intro ?? ""));
  open.append(thumb(picture, "now"), words);
  const go = button("accent course-now-go", () => {
    if (!which) return openGuide(opening);
    courseFrom = "train";
    course = which;
    if (next) openStory(next);
    else openPlay(which);
  });
  go.textContent = !which ? "Start" : !next ? "Play it" : done ? "Carry on" : "Start";
  go.setAttribute("aria-label", `${go.textContent}: ${which?.title ?? opening}${next ? `, ${next.title}` : ""}`);
  card.append(open, go);
  // The one thing you're working on (Today's training takes turns with it)
  const on = isWorkingOn(opening);
  const work = button(`work-on ${on ? "on" : ""}`, () => {
    if (on) workOn(undefined);
    else {
      workOn({ opening });
      if (!inRepertoire(opening)) {
        // (it joins your repertoire, and is open there)
        addToRepertoire(openingNamed(opening)!);
        set.whichOpenings("mine");
      }
      if (!slot) openings.mine = { slot: mainSlot(openingNamed(opening)!), opening };
    }
    drawHome();
  });
  work.textContent = on ? "✓ Working on this" : "Work on this";
  work.setAttribute("aria-pressed", String(on));
  work.setAttribute("aria-label", on ? `Stop working on the ${which?.title ?? opening}` : `Work on the ${which?.title ?? opening}: Today's training brings you its next lesson`);
  card.append(work);
  if (!slot) {
    card.classList.add("to-add");
    card.append(addButton(opening));
  }
  return card;
}

// -- The course page: your score, its chapters in order, and one button for what's next ---

export const lastDots = (story: Story) => dotsFor(story, results());
function dotsFor(story: Story, last: Record<string, StoryGrade[]>): HTMLElement | null {
  if (!last[story.id]) return null;
  const dots = element("span", "story-dots small");
  dots.append(...last[story.id].map((g) => element("i", g)));
  dots.setAttribute("role", "img");
  dots.setAttribute("aria-label", `Last time: ${last[story.id].map((g) => GRADE_WORDS[g].toLowerCase()).join(", ")}`);
  return dots;
}

function button(className: string, onClick: (() => void) | null): HTMLElement {
  const made = element(onClick ? "button" : "div", className);
  if (onClick) {
    (made as HTMLButtonElement).type = "button";
    made.addEventListener("click", onClick);
  }
  return made;
}

let courseFrom: "train" | "welcome" | "how" = "train"; // where the course page goes back to

/** For Today's training: the course for this opening ("Jobava (White): ..."), if it has lessons still to do. */
export function courseFor(opening: string, from: typeof courseFrom = "welcome"): (() => void) | undefined {
  const last = results();
  const which = COURSES.find((c) => opening.toLowerCase().startsWith(`${c.opening} (${c.user})`.toLowerCase()));
  if (!which || !nextStory(which, (id) => !!last[id])) return undefined;
  return () => {
    courseFrom = from;
    openCourse(which);
  };
}

/** The opening you've chosen to work on: what's next in it, and how it's going since you started.
 *  Nothing once it's out of your repertoire. `back`: where its lessons go back to. */
export function openingWork(on: Extract<WorkingOn, { opening: string }>, back: () => void, from: typeof courseFrom) {
  const { opening } = on;
  if (!inRepertoire(opening)) return undefined;
  const which = COURSES.find((c) => c.opening === opening);
  const last = results();
  const lessons = which ? courseStories(which) : [];
  const next = which && nextStory(which, (id) => !!last[id]);
  const title = which?.title ?? opening;
  const games = sinceStart(myGames().filter((g) => g.opening === opening && g.section === mainSlot(openingNamed(opening)!)), on.since);
  const score = (list: { result: string }[]) => Math.round((100 * list.reduce((s, g) => s + (g.result === "win" ? 1 : g.result === "draw" ? 0.5 : 0), 0)) / list.length);
  const n = games.since.length;
  return {
    title,
    why: `You're working on the ${title}: ${next ? `lesson ${lessons.indexOf(next) + 1} is next` : which ? "play it against the coach" : "go through its main lines"}`,
    progress: [
      which ? `${lessons.filter((s) => last[s.id]).length} of ${lessons.length} lessons done` : "Quick guide",
      !n ? "No games with it since you started" : `${n} game${n === 1 ? "" : "s"} since you started`
        + (n >= 3 ? `: you score ${score(games.since)}%${games.before.length >= 3 ? `, before ${score(games.before)}%` : ""}` : ""),
    ],
    run: () => {
      if (!which) {
        workedOn(opening);
        return openGuide(opening);
      }
      course = which;
      courseFrom = from;
      if (next) openStory(next, back);
      else openPlay(which);
    },
  };
}

export function openCourse(which: Course) {
  course = which;
  $("course-title").textContent = which.title;
  $("course-teaches").textContent = TEACHES[which.id] ?? "";
  drawCourse();
  showScreen("course");
  const board = $("course-board");
  board.className = `story-board course-board ${themeBox.value}`;
  courseGround ??= Chessground(board, { viewOnly: true, coordinates: false });
  courseGround.set({ fen: which.board.fen, orientation: which.user });
  drawArrows(courseGround, which.board.arrows);
  requestAnimationFrame(() => courseGround?.redrawAll());
}

/** Which variation the course teaches, under its name. */
const teaches = (which: Course) => element("small", "teaches", TEACHES[which.id] ?? "");

function drawCourse() {
  const games = myGames();
  const told = course!;
  const last = results();
  const next = nextStory(told, (id) => !!last[id]);
  const all = courseRecord(told, games);
  const against = told.user === "black" && courseSection(told) !== "other" ? ` against 1.${courseSection(told)}` : "";
  const score = $("course-score");
  if (played(all)) {
    const bar = element("span", "course-bar");
    for (const kind of ["win", "draw", "loss"] as const) {
      if (!all[kind]) continue;
      const part = element("i", kind);
      part.style.flexGrow = String(all[kind]);
      bar.append(part);
    }
    score.replaceChildren(element("b", "", `${scoreOf(all)}%`), element("small", "", `your score${against} in ${played(all)} game${played(all) === 1 ? "" : "s"}`), bar,
      element("small", "", `won ${all.win}, ${all.draw ? `drew ${all.draw}, ` : ""}lost ${all.loss}`));
  } else score.replaceChildren(element("small", "", "Your score with it shows here once you've played it."));

  $("course-chapters").replaceChildren(...told.chapters.map((chapter, i) => {
    const lessons = chapter.stories.map(storyById);
    const done = lessons.filter((s) => last[s.id]).length;
    const finished = lessons.length > 0 && done === lessons.length;
    const now = !!next && lessons.includes(next);
    const item = element("li", `${finished ? "done" : ""} ${now ? "now" : ""} ${!next && chapter.play ? "now" : ""}`);
    const mark = element("span", "course-mark", finished ? "✓" : String(i + 1));
    const single = lessons.length === 1 ? lessons[0] : null;
    const card = button("course-card", chapter.play ? () => openPlay(told) : single ? () => openStory(single) : null);
    const head = element("span", "course-head");
    const words = element("span", "tr-label");
    words.append(element("b", "", chapter.title), element("small", "", chapter.sub));
    // (every lesson in it on the same variation: its name once, not on each)
    // (nor the course's own variation: that's at the top)
    const names = lessons.map((s) => ((TEACHES[told.id] ?? "").startsWith(LINE_NAMES[s.id] ?? "-") ? undefined : LINE_NAMES[s.id]));
    const shared = names[0] && names.every((name) => name === names[0]) ? names[0] : undefined;
    const named = !shared && names.some(Boolean);
    if (shared) words.append(element("small", "teaches", shared));
    head.append(words);
    if (chapter.play) head.append(element("span", "course-go", "Play ›"));
    else if (single) head.append(dotsFor(single, last) ?? element("span", "course-go", "Start"));
    else if (done) head.append(element("span", "course-go", `${done} of ${lessons.length}`));
    card.append(head);
    if (lessons.length > 1) {
      // replies show your score against each; tactics just their names
      const tactics = lessons.every((s) => !s.line);
      const tiles = element("span", `course-replies ${tactics ? "tactics" : named ? "named" : ""}`);
      tiles.append(...lessons.map((s, k) => {
        const tile = button("course-reply", () => openStory(s));
        if (tactics) {
          tile.append(element("b", "", replyOf(s)), dotsFor(s, last) ?? element("em", "", "Start"));
          return tile;
        }
        const mine = storyRecord(s, games);
        const n = played(mine);
        tile.append(element("b", "", replyOf(s)), ...(named ? [element("small", "line-name", names[k] ?? "")] : []), element("span", `course-pc ${n && scoreOf(mine) < 50 ? "low" : ""}`, n ? `${scoreOf(mine)}%` : "–"),
          element("small", "", n ? `${n} game${n === 1 ? "" : "s"}` : "no games"), dotsFor(s, last) ?? element("em", "", "Start"));
        return tile;
      }));
      card.append(tiles);
    }
    item.append(mark, card);
    return item;
  }));

  // What's next: the first lesson not done; then the reply you score lowest against
  const known = courseStories(told).filter((s) => played(storyRecord(s, games)));
  const weakest = known.sort((a, b) => scoreOf(storyRecord(a, games)) - scoreOf(storyRecord(b, games)))[0];
  const go = next ?? weakest ?? courseStories(told)[0];
  const started = courseStories(told).some((s) => last[s.id]);
  $("course-next").textContent = !next && told.chapters.some((c) => c.play) ? "Play it against the coach" : next ? `${started ? "Carry on" : "Start"}${go.line ? ": " : " with "}${aboutOf(go)}` : `Go over it again: ${aboutOf(go)}`;
  $("course-next").onclick = () => (!next && told.chapters.some((c) => c.play) ? openPlay(told) : openStory(go));
}

export function setupStories() {
  $("story-back").addEventListener("click", () => {
    if (inWhatIf()) return backFromWhatIf();
    stop();
    if (storyFrom) storyFrom();
    else if (course) openCourse(course);
    else showScreen("train");
  });
  $("course-back").addEventListener("click", () => showScreen(courseFrom));
  $("story-bubble").addEventListener("click", goOn);
  $("story-prev").addEventListener("click", goBack);
  $("story-next").addEventListener("click", goOn);
  $("story-again").addEventListener("click", () => begin());
  $("story-pause").addEventListener("click", () => {
    paused = !paused;
    drawPause();
    if (!paused) skip?.();
  });
  $("story-play").addEventListener("click", playOn);
  $("story-whatif").addEventListener("click", whatIf);
}

/** What if they play something else? Any move of theirs, from the board they have now (or had a move ago). */
function whatIf() {
  const at = position.turn !== story!.user ? { position, lastMove } : theirs;
  if (!at || at.position.isEnd()) return;
  const told = story!;
  stop();
  openWhatIf({
    ground: ground!, user: told.user, opening: openingNamed(courseOf(told).opening)!, position: at.position.clone(), lastMove: at.lastMove,
    first: firstMovesOf(told), played: "played" in at ? at.played : undefined, course: courseOf(told), back: backFromWhatIf,
  });
}

/** The lesson's first moves, which decide the setup you're playing: "e4 c6". */
function firstMovesOf(told: Story): string {
  const walk = Chess.default();
  return told.beats.flatMap((beat) => ("move" in beat ? [beat.move] : [])).slice(0, 2).map((uci) => {
    const found = storyMove(walk, uci)!;
    const san = makeSan(walk, found);
    walk.play(found);
    return san;
  }).join(" ");
}

/** Back to the line (or question) the lesson was at. */
function backFromWhatIf() {
  closeWhatIf();
  const at = trail[trail.length - 1];
  if (at) resume(at);
  else begin();
}

function stop() {
  run++;
  closeWhatIf();
  skip = null;
  answered = null;
  known = null;
  closePanel();
}

/** Where ‹ goes: the line on show again if its moves have started, else the one before. */
const before = (): Stop | undefined => trail[trail.length - (aside ? 1 : 2)];

function goBack() {
  const to = before();
  if (to) resume(to);
}

function resume(to: Stop) {
  trail = trail.slice(0, trail.indexOf(to));
  stop();
  position = to.position.clone();
  kept = to.kept?.clone() ?? null;
  theirs = to.theirs;
  keptTheirs = to.keptTheirs;
  lastMove = to.lastMove;
  paused = false;
  stepping = true;
  drawPause();
  root().classList.remove("asking", "done");
  tellFrom(to.beat);
}

/** On to the next line: straight away, and one at a time once you're stepping. */
function goOn() {
  if (inWhatIf()) return;
  if (root().classList.contains("asking")) {
    if (known) answered?.(known);
    return;
  }
  if (paused) {
    stepping = true;
    paused = false;
    drawPause();
  }
  skip?.();
}

function drawNav() {
  $<HTMLButtonElement>("story-prev").disabled = !before();
  $<HTMLButtonElement>("story-next").disabled = root().classList.contains("done") || (root().classList.contains("asking") && !known);
  // (their first move has to have come up; the middlegame plans aren't an opening)
  $<HTMLButtonElement>("story-whatif").disabled = position.turn === story!.user && !theirs;
  $("story-whatif").hidden = !COURSES.includes(courseOf(story!));
}

export function openStory(which: Story, from: (() => void) | null = null) {
  storyFrom = from;
  story = which;
  const its = courseOf(which);
  if (COURSES.includes(its)) remember(its); // (not the middlegame plans: they're no opening)
  $("story-title").textContent = which.title;
  $("story-record").textContent = [LINE_NAMES[which.id], which.about].filter((words, i) => words && !(i === 0 && which.about.includes(words))).join(" · ");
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
  const { win, loss, draw } = storyRecord(which, myGames());
  const total = win + loss + draw;
  if (total) $("story-record").textContent = `You've had this ${total === 1 ? "once" : `${total} times`}: won ${win}, lost ${loss}${draw ? `, drew ${draw}` : ""}`;
}

// -- Telling it ---------------------------------------------------------------------------

/** Waits, unless you tap to go on; stays while paused; gives up once the lesson is left. */
async function wait(me: number, ms: number, tap = false) {
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    if (tap) skip = () => { clearTimeout(timer); resolve(); };
  });
  if (me === run) skip = null;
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
  const custom = new Map<Key, string>();
  for (const square of marks.look ?? []) custom.set(square as Key, "story-look");
  for (const square of marks.bad ?? []) custom.set(square as Key, "story-bad");
  ground!.set({
    fen: makeFen(position.toSetup()), turnColor: position.turn, check: position.isCheck(),
    orientation: story!.user, lastMove: last as Key[] | undefined,
    animation: { enabled: movingPiecesBox.checked, duration: 350 },
    highlight: { lastMove: true, check: true, custom },
    // (What if? takes the board over: it answers to the lesson again)
    movable: { color: undefined, dests: new Map(), events: { after: (from, to) => answered?.(from + to) } },
  });
  drawArrows(ground!, marks.arrows, marks.plan);
}

let lastMove: [string, string] | undefined;
async function move(me: number, uci: string, marks: Marks = {}, quick = false) {
  const found = storyMove(position, uci);
  if (!found) return;
  const san = makeSan(position, found);
  const byThem = position.turn !== story!.user;
  if (byThem) theirs = { position: position.clone(), lastMove, played: moveWords(position, found) };
  position.play(found);
  lastMove = [uci.slice(0, 2), uci.slice(2, 4)];
  show(marks, lastMove);
  void play(soundForMove(san), byThem);
  drawNav();
  await wait(me, quick ? 420 : 750);
}

const readingTime = (words: string) => 1300 + words.length * 48;

async function tell(me: number, beats: Beat[], from = 0, main = false) {
  for (const [i, beat] of beats.entries()) {
    if (i < from) continue;
    await gate(me);
    if (main) {
      const line = "say" in beat || "ask" in beat;
      if (line) trail.push({ beat: i, position: position.clone(), kept: kept?.clone() ?? null, lastMove, theirs, keptTheirs });
      aside = !line;
      drawNav();
    }
    if ("move" in beat) await move(me, beat.move, beat, beat.quick);
    else if ("say" in beat) {
      bubble(beat.say);
      show(beat, lastMove);
      if (main && stepping) {
        stepping = false;
        paused = true;
        drawPause();
      }
      await wait(me, readingTime(beat.say), true);
    } else if ("keep" in beat) {
      kept = position.clone();
      keptTheirs = theirs;
    }
    else if ("back" in beat) {
      if (kept) {
        position = kept.clone();
        theirs = keptTheirs;
      }
      lastMove = undefined;
      show();
      await wait(me, 500);
    } else {
      const after = beats[i + 1];
      const n = beats.slice(0, i).filter((b) => "ask" in b).length;
      stepping = false;
      await ask(me, beat.ask, n, after && "move" in after ? after.move : undefined);
    }
  }
}

/** Your move: until it's the best (or as good as), with each wrong one explained. */
async function ask(me: number, question: Ask, n: number, main?: string) {
  bubble(question.say, true);
  for (;;) {
    drawDots(n);
    show({ look: question.look }, lastMove);
    ground!.set({ movable: { color: story!.user, dests: chessgroundDests(position) as Map<Key, Key[]> } });
    root().classList.add("asking");
    known = grades[n] && main ? main : null;
    drawNav();
    const uci = await new Promise<string>((resolve) => (answered = resolve));
    if (me !== run) throw STOPPED;
    answered = null;
    known = null;
    root().classList.remove("asking");
    drawNav();
    await gate(me);
    const graded = gradeAnswer(question.id, uci, main);
    if (!graded) continue;
    grades[n] ??= graded.grade; // (the dot keeps your first try)
    drawDots();
    if (graded.grade === "best" && (!main || storyMove(position, main)?.to === storyMove(position, uci)?.to && main.slice(0, 2) === uci.slice(0, 2))) return;
    const before = position.clone();
    const lastBefore = lastMove;
    const theirsBefore = theirs;
    aside = true;
    drawNav();
    await move(me, uci, { look: question.look });
    const why = answerWords(question, uci, graded.grade, graded.missed);
    const good = graded.grade === "good" || graded.grade === "best";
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
    theirs = theirsBefore;
    aside = false;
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
  trail = [];
  aside = stepping = false;
  position = Chess.default();
  kept = null;
  theirs = keptTheirs = null;
  lastMove = undefined;
  grades = [];
  paused = false;
  drawPause();
  drawDots();
  root().classList.remove("asking", "done");
  setFace($("story-face"), "talk", 48);
  show();
  tellFrom(0);
}

function tellFrom(beat: number) {
  const me = run;
  const told = story!;
  void loadAnswers(courseOf(told).id).then(() => tell(me, told.beats, beat, true)).then(() => {
    root().classList.add("done");
    aside = stepping = false;
    drawNav();
    $("story-play").hidden = position.isEnd(); // (a lesson can end in checkmate)
    try {
      localStorage.setItem(SEEN, JSON.stringify({ ...results(), [told.id]: grades }));
    } catch {
      // storage blocked: the row just doesn't remember
    }
    workedOn(courseOf(told).opening);
  }).catch((error) => {
    if (error === STOPPED) return;
    if (me === run && open()) bubble("This lesson couldn't be fetched. Check your connection, then tap Start again.");
    console.error(error);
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
  if (!COURSES.includes(courseOf(told))) {
    const back = storyFrom;
    set.comeBack({ label: "Back to the lessons", run: () => { showMenu(); back?.(); } });
    return;
  }
  // (back to the course, where the other lines are)
  const from = course ?? courseOf(told);
  set.comeBack({ label: "Back to the course", run: () => { showMenu(); openCourse(from); } });
}
