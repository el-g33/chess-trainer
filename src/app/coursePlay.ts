// A course's last chapter on screen: choose where to start, play the coach, get a
// nudge when a course idea slips by (if you want them), and look back at the ideas
// you used. The rules are in src/coursePlay.ts.
import type { Chess } from "chessops/chess";
import type { NormalMove } from "chessops/types";

import {
  type Idea, type Moment, courseBook, ideaHere, judgeKnown, judgeMove, lookBack, lookBackWords, playMiddles, playReplies, positionKey, startOf,
} from "../coursePlay";
import { REPERTOIRE } from "../openings";
import { type Evaluation, fenOf } from "../review";
import { COURSES, type Course, type Story, played, moveBefore, ownMoveBefore, replyOf, storyById, storyRecord } from "../storyLessons";
import { loadAnswers } from "../storyAnswers";
import { type CoachSay, element, setFace } from "./coach";
import { courseHooks } from "./courseHooks";
import { $ } from "./dom";
import { refresh } from "./draw";
import { maybeOpponentMove, onReviewGame, startSpar } from "./matches";
import { onUndo } from "./moves";
import { evaluate } from "./playOut";
import { showMenu } from "./startMenu";
import { hideMenu, showScreen } from "./startScreens";
import { game, gameHeaders, match, set, thinking, viewPly } from "./state";
import { courseGames, openCourse, openStory, remember } from "./storyLesson";

const NUDGES = "chess-trainer-course-nudges"; // "off": no nudges during a course game
const LOOK = 0.8; // seconds Stockfish looks at a position

let course: Course = COURSES[0];
let picked: "any" | string = "any"; // a lesson's id, or any reply

const nudgesOn = () => {
  try {
    return localStorage.getItem(NUDGES) !== "off";
  } catch {
    return true;
  }
};

// -- Choosing a start --------------------------------------------------------------

export function openPlay(which: Course) {
  if (course !== which) picked = "any";
  course = which;
  drawPlay();
  showScreen("course-play");
}

function drawPlay() {
  const tile = (story: Story) => {
    const button = element("button", `course-reply ${picked === story.id ? "on" : ""}`) as HTMLButtonElement;
    button.type = "button";
    button.setAttribute("aria-pressed", String(picked === story.id));
    button.append(element("b", "", replyOf(story)));
    // (two setups with the same move, such as 4.Nf3 after 3.e5 and after 3.exd5: say which)
    const same = playReplies(course).filter((s) => replyOf(s) === replyOf(story));
    // Two with the same moves by the other side too: your own move tells them apart (4.d3 or 4.Ng5)
    const own = course.user === "white" && same.filter((s) => moveBefore(s) === moveBefore(story)).length > 1;
    if (same.length > 1) button.append(element("small", "", `after ${own ? ownMoveBefore(story) : moveBefore(story)}`));
    button.addEventListener("click", () => pick(story.id));
    return button;
  };
  const [me, them] = course.user === "white" ? ["White", "Black"] : ["Black", "White"];
  $("cp-any-note").textContent = `${them} picks any ${course.user === "white" ? "reply" : "setup"}, like a real game`;
  $("cp-one").textContent = `Practise one ${course.user === "white" ? "reply" : "setup"}`;
  $("cp-title").textContent = `Play the ${course.title}, as ${me}`;
  const any = $("cp-any");
  any.classList.toggle("on", picked === "any");
  any.setAttribute("aria-pressed", String(picked === "any"));
  $("cp-replies").replaceChildren(...playReplies(course).map(tile));
  $("cp-middles").replaceChildren(...playMiddles(course).map(tile));
  $<HTMLInputElement>("cp-nudges").checked = nudgesOn();
}

function pick(id: typeof picked) {
  picked = id;
  drawPlay();
}

/** Any reply: the ones you meet most in your games come up more often. */
function anyReply(): Story {
  const games = courseGames();
  const replies = playReplies(course).map((story) => ({ story, weight: 1 + played(storyRecord(story, games)) }));
  let left = Math.random() * replies.reduce((sum, r) => sum + r.weight, 0);
  for (const { story, weight } of replies) if ((left -= weight) < 0) return story;
  return replies[0].story;
}

async function start(line: string[]) {
  const wanted = course;
  await loadAnswers(course.id).catch(() => {}); // (without them, only Stockfish judges your moves)
  if (course !== wanted) return;
  remember(course);
  set.gameOrigin("learn");
  startSpar({
    title: `playing the ${course.title}`, about: "", cue: "", opening: REPERTOIRE.find((o) => o.name === course.opening) ?? null,
    user: course.user, line, replies: courseBook(course).replies, fromLine: true, course: course.id,
  });
  const which = course;
  set.comeBack({ label: "Back to the course", run: () => { showMenu(); openPlay(which); } });
  courseHooks.yourTurn?.();
}

// -- During the game ---------------------------------------------------------------

interface Playing {
  id: number; // the match
  moments: Moment[];
  looks: Map<string, Promise<Evaluation | undefined>>; // position -> Stockfish's look
  done: Set<string>; // positions after your moves that have been looked at (or answered)
  checking: string | null;
  nudge: { fen: string; idea: Idea; ply: number } | null;
  nudged: Map<string, Idea>; // the positions you went back to after a nudge
  told: Set<string>; // ideas you've had a nudge about: once each is enough
}
let playing: Playing | null = null;

function current(): Playing | null {
  if (!match?.spar?.course) return null;
  course = COURSES.find((c) => c.id === match!.spar!.course) ?? course;
  void loadAnswers(course.id).catch(() => {}); // (a game picked up again after the page was closed)
  if (playing?.id !== match.id) {
    playing = { id: match.id, moments: [], looks: new Map(), done: new Set(), checking: null, nudge: null, nudged: new Map(), told: new Set() };
  }
  return playing;
}

function look(now: Playing, position: Chess): Promise<Evaluation | undefined> {
  const fen = fenOf(position);
  let found = now.looks.get(fen);
  if (!found) {
    found = evaluate(position, 2, LOOK).catch(() => undefined);
    now.looks.set(fen, found);
  }
  return found;
}

/** Was a course idea there, and did you play it? */
async function judge(now: Playing, before: Chess, move: NormalMove, after: Chess) {
  const known = judgeKnown(course, before, move);
  if (known !== undefined) return known;
  const seen = await look(now, before);
  if (!seen) return null;
  // (the second look only when there was an idea, and you played something else)
  const quick = judgeMove(course, before, move, seen, undefined);
  if (quick || after.isEnd() || !ideaHere(course, before, seen)) return quick;
  return judgeMove(course, before, move, seen, (await look(now, after))?.score);
}

courseHooks.yourTurn = () => {
  const now = current();
  if (now && !game.outcome() && game.position.turn === match!.user && !courseBook(course).asks.has(positionKey(game.position))) void look(now, game.position.clone());
};

courseHooks.hold = () => {
  const now = current();
  if (!now || game.position.turn === match!.user || !game.length || game.length <= match!.spar!.line.length) return false;
  const fen = fenOf(game.position);
  if (now.done.has(fen)) return false;
  if (now.nudge?.fen === fen || now.checking === fen) return true;
  now.checking = fen;
  now.nudge = null;
  const ply = game.length - 1;
  const before = game.positionAt(ply);
  const { move } = game.moves[ply];
  void judge(now, before.clone(), move, game.position.clone()).catch(() => null).then((judged) => {
    if (now.checking === fen) now.checking = null;
    if (playing !== now || match?.id !== now.id || fenOf(game.position) !== fen) return; // (undone meanwhile)
    const back = now.nudged.get(fenOf(before));
    if (judged) {
      if (judged.status === "missed" && nudgesOn() && !now.told.has(judged.idea.id)) {
        now.told.add(judged.idea.id);
        now.nudge = { fen, idea: judged.idea, ply };
        refresh();
        return;
      }
      note(now, { idea: judged.idea, ply, status: judged.status === "found" && back?.id === judged.idea.id ? "nudged" : judged.status });
    }
    // (taken back after a nudge, then something else that's fine: the idea still got away)
    else if (back) note(now, { idea: back, ply, status: "missed" });
    now.done.add(fen);
    refresh();
    void maybeOpponentMove();
  });
  return true;
};

/** (a move taken back takes what was noted from there on with it) */
function note(now: Playing, moment: Moment) {
  now.moments = [...now.moments.filter((m) => m.ply < moment.ply), moment];
}

function takeBack() {
  const now = current();
  if (!now?.nudge) return;
  now.nudged.set(fenOf(game.positionAt(now.nudge.ply)), now.nudge.idea);
  now.nudge = null;
  onUndo();
}

function carryOn() {
  const now = current();
  if (!now?.nudge) return;
  note(now, { idea: now.nudge.idea, ply: now.nudge.ply, status: "missed" });
  now.done.add(now.nudge.fen);
  now.nudge = null;
  refresh();
  void maybeOpponentMove();
}

courseHooks.says = (): CoachSay => {
  if (viewPly !== null) return { mood: "talk", text: "An earlier move. Go forward again to carry on.", buttons: [] };
  const now = current();
  const fen = fenOf(game.position);
  if (now?.nudge?.fen === fen) {
    const wide = window.innerWidth >= 700; // (a phone with room labels them itself)
    return {
      mood: "think", text: `Hold on. There was an idea from the course here. ${now.nudge.idea.hint}`, key: `nudge:${fen}`,
      buttons: [{ ico: "undo", label: "Take it back", run: takeBack, kind: "accent", labelled: wide }, { ico: "play", label: "Play on", run: carryOn, kind: "soft", labelled: wide }],
    };
  }
  if (thinking || game.position.turn !== match!.user) return { mood: "think", text: "Let me think…", buttons: [] };
  const again = now?.nudged.get(fen);
  if (again) return { mood: "talk", text: `Have another look. ${again.hint}`, buttons: [] };
  return { mood: "talk", text: game.length <= match!.spar!.line.length ? "Your move. From here it's a real game. Good luck!" : "Your move.", buttons: [] };
};

// -- Looking back -------------------------------------------------------------------

courseHooks.ended = (text) => {
  const now = playing;
  const moments = now?.nudge ? [...now.moments.filter((m) => m.ply < now.nudge!.ply), { idea: now.nudge.idea, ply: now.nudge.ply, status: "missed" as const }] : now?.moments ?? [];
  const lines = lookBack(moments.filter((m) => m.ply < game.length));
  setFace($("lb-face"), lines.some((l) => l.status !== "missed") ? "happy" : "talk", 56);
  $("lb-words").textContent = lookBackWords(lines);
  const list = $("lb-ideas");
  list.hidden = !lines.length;
  list.replaceChildren(...lines.map((line) => {
    const row = element("li", line.status);
    const words = element("span", "tr-label");
    words.append(element("b", "", line.idea.name), element("small", "", line.words));
    row.append(element("i", ""), words);
    const lesson = element("button", "course-go", "Lesson ›") as HTMLButtonElement;
    lesson.type = "button";
    lesson.setAttribute("aria-label", `Lesson: ${storyById(line.idea.story).title}`);
    lesson.addEventListener("click", () => openStory(storyById(line.idea.story), () => showScreen("look-back")));
    row.append(lesson);
    return row;
  }));
  const result = gameHeaders.Result;
  const mine = course.user === "white" ? "1-0" : "0-1";
  $("lb-result").textContent = result === "1/2-1/2" ? "A draw" : result === mine ? "You won" : "The coach won";
  const moves = Math.ceil(game.length / 2);
  $("lb-about").textContent = `${course.title}, ${moves} move${moves === 1 ? "" : "s"}`;
  $("lb-review").title = text;
  // Try again from the idea that got away, else a new game
  const again = $<HTMLButtonElement>("lb-again");
  const retry = $<HTMLButtonElement>("lb-retry");
  const missed = lines.find((l) => l.status === "missed");
  const sans = game.moves.map((m) => m.san);
  retry.hidden = !missed;
  again.classList.toggle("accent", !missed);
  if (missed) {
    retry.textContent = `Try move ${Math.floor(missed.missedAt! / 2) + 1} again`;
    retry.onclick = () => void start(sans.slice(0, missed.missedAt));
  }
  showMenu();
  showScreen("look-back");
};

export function setupCoursePlay() {
  $("cp-back").addEventListener("click", () => openCourse(course));
  $("cp-any").addEventListener("click", () => pick("any"));
  $("cp-nudges").addEventListener("change", () => {
    try {
      localStorage.setItem(NUDGES, $<HTMLInputElement>("cp-nudges").checked ? "on" : "off");
    } catch {
      // storage blocked: on for next time
    }
  });
  $("cp-start").addEventListener("click", () => void start(startOf(picked === "any" ? anyReply() : storyById(picked))));
  $("lb-back").addEventListener("click", () => openPlay(course));
  $("lb-again").addEventListener("click", () => openPlay(course));
  $("lb-review").addEventListener("click", () => {
    const which = course;
    hideMenu();
    set.sparring(null); // (the game is over: New says Done, back to the course)
    onReviewGame();
    set.comeBack({ label: "Back to the course", run: () => { showMenu(); openPlay(which); } });
  });
}
