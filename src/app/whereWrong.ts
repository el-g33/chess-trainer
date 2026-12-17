// Where did it go wrong? After a game you lost, before the review shows you,
// the coach asks: step through the game and stop where you think it turned.
// While you look, the move ratings and the eval bar are hidden. Then the coach
// compares your answer with the move that turned the game (your biggest swing
// that changed who was better), says why in plain words, and offers to find a
// better move there. Your answers are kept, so the coach can say how often you
// spot it.

import type { Color } from "chessops/types";

import { analyser, currentPly } from "../main";
import { dangerAfter } from "../narrate";
import { type Review, fenOf } from "../review";
import { moveNo, turningMove, verdictWords, yourMoveAt } from "../whereWrong";
import { type CoachSay, element, findItYourself, listener } from "./coach";
import { refresh } from "./draw";
import { momentSaying, showMoment, keyMoments } from "./keyMoments";
import { startReview, watching } from "./matches";
import { goTo } from "./moves";
import { openingInfo } from "./ratings";
import { currentGameId, game, gameHeaders, reviewing, set } from "./state";

const KEY = "chess-trainer-guesses"; // { game key: { guess, answer, right } }

interface Asking {
  of: typeof game; // the game being asked about
  key: string;
  user: Color;
  answer: number | null; // the ply that turned the game (null: no one move did)
  list: (Review | undefined)[];
  state: "asking" | "answered";
  guess?: number;
  words?: string;
  from?: number; // where the question starts (Today's game: after the opening)
  intro?: string; // what the coach says there
}

let asking: Asking | null = null;

type Kept = Record<string, { guess: number | null; answer: number | null; right: boolean }>;

function loadKept(): Kept {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Kept;
  } catch {
    return {};
  }
}

const gameKey = () => currentGameId ?? game.moves.map((m) => m.san).join(" ");

/** How often you've spotted it (from the games you've answered). */
function tally(): string {
  const answers = Object.values(loadKept()).filter((k) => k.answer !== null);
  if (answers.length < 2) return "";
  const latest = answers.slice(-10);
  const right = latest.filter((k) => k.right).length;
  return ` You've spotted it in ${right} of your last ${latest.length} games.`;
}

/** Is the question on (the ratings and eval bar hidden while you look)? */
export const guessHidesRatings = () => asking !== null && asking.state === "asking" && asking.of === game && reviewing;

const on = () => asking !== null && asking.of === game && reviewing;

/** On the summary, for a game you lost and haven't been asked about: the question,
 *  in place of the turning points. */
export function askCard(list: (Review | undefined)[], redraw: () => void): HTMLElement | null {
  const user = watching() ? null : listener();
  if (!user || !reviewing || !list.length || list.some((r) => !r)) return null;
  const result = gameHeaders.Result;
  const lost = (user === "white" && result === "0-1") || (user === "black" && result === "1-0");
  const key = gameKey();
  // (lost on the board: on time or by resigning from a fine position, no move lost it)
  const last = list.length, end = list[last - 1]!;
  const yourChance = game.moverOf(last) === user ? end.chanceAfter : 100 - end.chanceAfter;
  if (!lost || yourChance > 35 || loadKept()[key] || (asking?.key === key && asking.state === "answered")) return null;
  const box = element("div", "key-moments where-ask");
  box.append(element("p", "key-moments-title", "Where did it go wrong?"),
    element("p", "where-note", "Before I show you: step through the game and stop on the move you think lost it. The ratings stay hidden while you look."));
  const buttons = element("div", "stats-start");
  const go = element("button", "round labelled accent", "Let me find it");
  go.type = "button";
  go.addEventListener("click", () => {
    asking = { of: game, key, user, answer: turningMove(list, user, (p) => game.moverOf(p)), list, state: "asking" };
    set.currentView("board");
    set.stepper(null);
    goTo(0);
    refresh();
  });
  const skip = element("button", "round labelled soft", "Just show me");
  skip.type = "button";
  skip.addEventListener("click", () => {
    keep(key, null, turningMove(list, user, (p) => game.moverOf(p)), false);
    redraw();
  });
  buttons.append(go, skip);
  box.append(buttons);
  return box;
}

/** Ask now, from this move on (Today's game: once the opening has been gone through). */
export function askFrom(list: (Review | undefined)[], user: Color, from: number, intro: string, answer?: number) {
  asking = { of: game, key: gameKey(), user, answer: answer ?? turningMove(list, user, (p) => game.moverOf(p)), list, state: "asking", from, intro };
  set.currentView("board");
  set.stepper(null);
  goTo(from);
  refresh();
}

/** The answer, once given: the move that turned it and what the coach said. */
export function guessAnswer(): { answer: number | null; words: string } | null {
  return on() && asking!.state === "answered" ? { answer: asking!.answer, words: asking!.words ?? "" } : null;
}

/** Done with the question (Today's game moves on). */
export function endAsking() {
  asking = null;
}

function keep(key: string, guess: number | null, answer: number | null, right: boolean) {
  const kept = loadKept();
  kept[key] = { guess, answer, right };
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    // (storage full: not kept)
  }
}

/** What the turning move let them do ("Your rook can be taken."), when nothing more is known. */
function dangerWords(a: Asking): string {
  const ply = a.answer!;
  const before = game.positionAt(ply - 1), after = game.positionAt(ply);
  const danger = dangerAfter(a.list[ply - 1]!, before, after, analyser.evals.get(fenOf(before)), analyser.evals.get(fenOf(after)), !!openingInfo()[ply - 1]?.book, a.user);
  return danger?.text.replace(/\.$/, "") ?? "";
}

function answer(guess: number | null) {
  const a = asking!;
  const others = keyMoments(a.list).filter((p) => game.moverOf(p) === a.user);
  const said0 = a.answer === null ? "" : momentSaying(a.list, a.answer);
  const why = /^Your (mistake|blunder)$/.test(said0) ? dangerWords(a) : said0; // (a label is not a reason)
  const said = verdictWords(guess, a.answer, others, why ? `${why}.` : "", guess ? a.list[guess - 1]?.rating : undefined);
  keep(a.key, guess, a.answer, said.right);
  a.state = "answered";
  a.guess = guess ?? undefined;
  a.words = said.text + tally();
  if (a.answer !== null) showMoment(a.answer, [a.answer]);
  else refresh();
}

// (the phone's room under the board; coachBelow asks guessSays, so this asks the screen alone)
const roomBelow = () => window.matchMedia("(max-width: 900px) and (orientation: portrait) and (min-height: 800px)").matches;

/** What the coach says while asking, and with the answer. */
export function guessSays(): CoachSay | null {
  if (!on()) return null;
  const a = asking!;
  const ply = currentPly();
  if (a.state === "asking") {
    const yours = yourMoveAt(ply, a.user, (p) => game.moverOf(p));
    const buttons = [
      { ico: "flag", label: yours ? `It went wrong here, move ${moveNo(yours)}` : "Step forward to a move", kind: "accent" as const, labelled: true,
        run: () => { if (yours) answer(yours); } },
      { ico: "eye", label: "I don't know, show me", kind: "soft" as const, labelled: true, run: () => answer(null) },
    ];
    if (a.intro && ply === a.from) {
      return { mood: "think", text: a.intro, buttons: buttons.map((b) => ({ ...b, labelled: roomBelow() })), key: `guess:${ply}` };
    }
    const text = ply === 0 ? "Step through the game with the arrows and stop on the move you think lost it."
      : yours ? `Move ${moveNo(yours)}: is this where it went wrong? If not, keep going.` : "Keep going: your first move is next.";
    // (in the strip above the board there's only room for icons: the words say which)
    if (!roomBelow()) {
      const said = ply === 0 ? "Step through the game with the arrows and stop on the move you think lost it. Not sure? Tap the eye."
        : yours ? `Move ${moveNo(yours)}: is this where it went wrong? Tap the flag if so, or keep going.` : text;
      return { mood: "think", text: said, buttons: buttons.map((b) => ({ ...b, labelled: false })), key: `guess:${ply}` };
    }
    return { mood: "think", text, buttons, key: `guess:${ply}` };
  }
  // answered: the verdict, while the board is at the moment it turned
  if (a.answer !== null && ply !== a.answer && ply !== a.answer - 1) return null;
  const turnedAt = a.answer;
  const buttons = turnedAt === null ? [{ ico: "play", label: "Go through the review", kind: "accent" as const, labelled: true, run: () => { asking = null; startReview(); refresh(); } }]
    : [
      { ico: "target", label: `Try move ${moveNo(turnedAt)} again`, kind: "accent" as const, labelled: true, run: () => { asking = null; findItYourself(turnedAt); refresh(); } },
      { ico: "play", label: "Go through the review", kind: "soft" as const, labelled: true, run: () => { asking = null; startReview(); refresh(); } },
    ];
  if (!roomBelow()) return { mood: "talk", text: (a.words ?? "") + (turnedAt === null ? "" : " Tap the target to try that move again."), buttons: buttons.map((b) => ({ ...b, labelled: false })), key: `guessed:${a.key}` };
  return { mood: "talk", text: a.words ?? "", buttons, key: `guessed:${a.key}` };
}

/** Back to the summary with no answer: the question is asked again next time. */
export function stopAsking() {
  if (asking?.state === "asking") asking = null;
}
