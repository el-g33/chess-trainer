// What if? in an opening lesson (its button, src/app/storyLesson.ts): on the lesson's own
// board you play any move for them, and the coach shows your best answer and whether your
// setup still works (src/whatIf.ts). Then play on, try another move of theirs, or try an answer of your own.
import type { Api } from "@lichess-org/chessground/api";
import type { DrawShape } from "@lichess-org/chessground/draw";
import type { Key } from "@lichess-org/chessground/types";
import { chessgroundDests } from "chessops/compat";
import type { Chess } from "chessops/chess";
import { makeFen } from "chessops/fen";
import { makeSan } from "chessops/san";
import type { Color, NormalMove } from "chessops/types";
import { makeSquare, makeUci } from "chessops/util";

import { bendKnightArrows, coachAnalysis, ground as board } from "../main";
import { type Opening, systemFor } from "../openings";
import { ratingName } from "../ratingNames";
import type { Evaluation } from "../review";
import { play, soundForMove } from "../sounds";
import { type Course, storyMove } from "../storyLessons";
import { PLAN_WORDS, answerSays, pickAnswer, planAfter, playedWords } from "../whatIf";
import { element, setFace } from "./coach";
import { $, menu, movingPiecesBox } from "./dom";
import { evaluate, rateMove } from "./playOut";

type Last = [string, string] | undefined;
interface WhatIf {
  ground: Api;
  user: Color;
  opening: Opening;
  position: Chess; // their turn
  lastMove: Last;
  first: string; // the opening's first moves
  played?: string; // what the lesson had them play here
  course: Course;
  back: () => void;
}
type Arrow = [from: string, to: string, brush: "point" | "pointThreat" | "idea"];

const LOOK = 1; // seconds on your best answer
let on: WhatIf | null = null;
let turn = 0; // a tap somewhere else drops what was being worked out

const root = () => menu.querySelector<HTMLElement>('.screen[data-screen="story"]')!;
export const inWhatIf = () => !!on;

export function openWhatIf(what: WhatIf) {
  on = what;
  root().classList.remove("asking");
  root().classList.add("whatif");
  theirMove(what.position, what.lastMove, true);
}

export function closeWhatIf() {
  if (!on) return;
  on = null;
  turn++;
  root().classList.remove("whatif");
  setFace($("story-face"), "talk", 48);
}

const side = (colour: Color) => (colour === "white" ? "White" : "Black");
const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const pair = (move: NormalMove): [string, string] => [makeSquare(move.from), makeSquare(move.to)];

function say(tag: { words: string; look?: string } | undefined, words: string, prompt = "") {
  const text = $("story-text");
  text.replaceChildren(...(tag ? [element("span", `what-tag ${tag.look ?? ""}`, tag.words)] : []), document.createTextNode(words));
  $("story-bubble").classList.remove("ask");
  $("story-bubble").scrollTop = 0;
  $("story-prompt").textContent = prompt;
}

function buttons(...list: [string, () => void, boolean?][]) {
  $("what-buttons").replaceChildren(...list.map(([label, run, main]) => {
    const button = element("button", main ? "accent" : "", label) as HTMLButtonElement;
    button.type = "button";
    button.addEventListener("click", run);
    return button;
  }));
}

/** The board, with `mover` free to move (nobody, while the coach is thinking). */
function show(position: Chess, last: Last, arrows: Arrow[] = [], moved?: (move: NormalMove) => void) {
  const { ground } = on!;
  ground.set({
    fen: makeFen(position.toSetup()), turnColor: position.turn, check: position.isCheck(), orientation: on!.user, lastMove: last as Key[] | undefined,
    animation: { enabled: movingPiecesBox.checked, duration: 350 },
    highlight: { lastMove: true, check: true, custom: new Map() },
    movable: {
      color: moved ? position.turn : undefined, dests: moved ? (chessgroundDests(position) as Map<Key, Key[]>) : new Map(),
      events: { after: (from, to) => {
        const move = storyMove(position, from + to) ?? storyMove(position, `${from}${to}q`);
        if (move) moved?.(move);
      } },
    },
  });
  ground.state.drawable.brushes = board.state.drawable.brushes;
  ground.setAutoShapes(bendKnightArrows(arrows.map(([orig, dest, brush]): DrawShape => ({ orig: orig as Key, dest: dest as Key, brush })), ground));
}

function sound(before: Chess, move: NormalMove, theirs: boolean) {
  void play(soundForMove(makeSan(before, move)), theirs);
}

/** Their turn: you play it for them. */
function theirMove(position: Chess, last: Last, first = false) {
  turn++;
  const them = side(position.turn);
  setFace($("story-face"), "talk", 48);
  show(position, last, [], (move) => answer(position, last, move));
  say({ words: "What if?" }, first && on!.played ? `${cap(on!.played)} is the lesson's move. Try any other move for ${them}.` : `Play any move for ${them}, and I'll show you the best answer.`,
    `${them}'s move: tap a piece, then a square`);
  buttons(["Back to the lesson", on!.back]);
}

/** Your best answer to it, then whether your setup still works. */
async function answer(before: Chess, lastBefore: Last, move: NormalMove) {
  const what = on!;
  const me = ++turn;
  const position = before.clone();
  position.play(move);
  const last = pair(move);
  sound(before, move, true);
  const again = () => theirMove(before, lastBefore);
  show(position, last);
  buttons(["Another move", again], ["Back to the lesson", what.back]);
  if (position.isEnd()) {
    say({ words: "What if?" }, position.isCheckmate() ? "That's checkmate, so don't let it get this far." : "That's a draw.");
    return;
  }
  setFace($("story-face"), "think", 48);
  say({ words: "What if?" }, `${playedWords(before, move)}. Let me think…`);
  const look = await evaluate(position, 1, LOOK).catch(() => undefined);
  if (me !== turn) return;
  if (!look?.best) {
    say({ words: "What if?" }, "I couldn't work that one out. Try another move.");
    return;
  }
  const system = systemFor(what.opening, what.first);
  const { move: best, yours: fits } = await pickAnswer(coachAnalysis, what.course, before, position, system, look.best, look.score)
    .catch(() => ({ move: look.best!, yours: false }));
  if (me !== turn) return;
  const line = makeUci(best) === makeUci(look.best) ? look.line ?? "" : "";
  const said = answerSays(position, best, line.split(" ").slice(1).join(" "));
  const from = pair(best);
  const arrows: Arrow[] = [
    ...said.arrows.map((a): Arrow => [makeSquare(a.from), makeSquare(a.to), a.kind === "threat" ? "pointThreat" : "idea"]),
    [...from, "point"],
  ];
  setFace($("story-face"), "talk", 48);
  const tell = (tag: { words: string; look?: string }) => say(tag, said.words, "Tap a piece to try your own answer");
  tell(fits ? { words: PLAN_WORDS.on, look: "on" } : { words: "Checking your setup…" });
  show(position, last, arrows, (mine) => void yours(position, mine, look, best, () => shown()));
  buttons(["Another move", again], ["Back to the lesson", what.back], ["Play on", () => {
    const next = position.clone();
    next.play(best);
    sound(position, best, false);
    if (next.isEnd()) ended(next, pair(best));
    else theirMove(next, pair(best));
  }, true]);
  const row = [...$("what-buttons").children];
  let tag: { words: string; look?: string } = { words: "Your best answer" };
  // (...back to this answer, after trying your own)
  const shown = () => {
    turn++;
    show(position, last, arrows, (mine) => void yours(position, mine, look, best, () => shown()));
    tell(tag);
    $("what-buttons").replaceChildren(...row);
  };
  const plan = fits ? "on" as const
    : await planAfter(coachAnalysis, before, position, system, best, line, look.score).catch(() => undefined);
  if (plan) tag = { words: PLAN_WORDS[plan], look: plan };
  if (me === turn) tell(tag);
}

/** Your own answer instead: how good it is, and their best reply when it isn't. */
async function yours(before: Chess, move: NormalMove, look: Evaluation, best: NormalMove, again: () => void) {
  const me = ++turn;
  const after = before.clone();
  after.play(move);
  sound(before, move, false);
  show(after, pair(move));
  buttons(["Take it back", again], ["Back to the lesson", on!.back]);
  if (after.isEnd()) return ended(after, pair(move));
  say({ words: "Your answer" }, `${playedWords(before, move)}. Let me see…`);
  const next = await evaluate(after, 1, LOOK).catch(() => undefined);
  if (me !== turn) return;
  const same = makeUci(move) === makeUci(best);
  const rating = same ? "Best" : rateMove(before, move, look, next)?.rating;
  if (!rating) return say({ words: "Your answer" }, "I couldn't work that one out.");
  const slip = /Inaccuracy|Mistake|Blunder|Miss/.test(rating);
  const reply = slip ? next?.best : undefined;
  if (slip) setFace($("story-face"), "worried", 48);
  const said = answerSays(before, move, (next?.line ?? ""));
  show(after, pair(move), reply ? [[...pair(reply), "pointThreat"]] : []);
  say({ words: ratingName(rating), look: slip ? "slip" : "good" },
    slip ? `${reply ? `${playedWords(after, reply)} is their best reply. ` : ""}${playedWords(before, best)} was better.`
      : same ? said.words : `${said.words.split(". ")[0]} works too.`);
  buttons(["Take it back", again], ["Back to the lesson", on!.back], ["Play on", () => theirMove(after, pair(move)), true]);
}

/** The line is over: mate or a draw. */
function ended(position: Chess, last: Last) {
  const start = on!;
  turn++;
  show(position, last);
  setFace($("story-face"), "happy", 48);
  say({ words: "What if?" }, position.isCheckmate() ? "Checkmate! That line is all yours." : "That's a draw.");
  buttons(["Another move", () => theirMove(start.position, start.lastMove)], ["Back to the lesson", start.back]);
}
