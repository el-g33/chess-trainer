// Today: one of your games, walked through on the review board, in four steps:
// 1 the opening and your plan (the setup you reached, a move from another plan),
// 2 where it went wrong (you find it first: src/app/whereWrong.ts),
// 3 why it happened and the rule to take into your next game,
// 4 fix it: that position as a practice (why your move hurt, play the better
//   move, then play on for 5 moves), saved to Your mistakes too.
// The choice of game and the words are in src/todayGame.ts.

import type { Chess } from "chessops/chess";
import type { Color, NormalMove } from "chessops/types";
import { makeSquare, makeUci, parseUci } from "chessops/util";

import { analyser } from "../main";
import { addMistakes, loadMistakes, today as dayNumber } from "../mistakes";
import { type GameCheck, gameStory } from "../openingStory";
import { firstMoveOf, goalWords, isStartPosition, popularName } from "../openings";
import { chanceOf } from "../plan";
import { checkOpening, intendedOpening, whiteOpeningOf } from "../repertoire";
import { fenOf } from "../review";
import {
  OPENING_END, SLIP_WORDS, loosePiece, pgnOpening, type TodayPick, type Why, habitWords, ruleFor, standingWords, todayPicks, whyItHappened,
} from "../todayGame";
import { moveNo } from "../whereWrong";
import { speedOf } from "../howYouDo";
import { type CoachButton, type CoachSay, type SavedGame, applyView, coachBelow, loadHistory } from "./coach";
import { refresh } from "./draw";
import { loadChecks } from "./gameChecks";
import { endMoments } from "./keyMoments";
import { gameKey, prepHooks, withBook } from "./matches";
import { goTo } from "./moves";
import { reviewImported } from "./onlineGames";
import { slipsHooks, startPractice } from "./openingDemos";
import { moveReviews, openingInfo } from "./ratings";
import { showMenu } from "./startMenu";
import { game, gameHeaders, reviewing, set } from "./state";
import { askFrom, endAsking, guessAnswer } from "./whereWrong";

const KEY = "chess-trainer-today"; // { day, done: game ids gone through, skipped: passed over today, finished, rule }

interface Kept {
  day: number;
  done: string[];
  skipped: string[];
  finished?: string; // the game gone through today
  rule?: string; // its rule
}

function loadKept(): Kept {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "null") as Kept | null;
    if (kept && kept.day === dayNumber()) return kept;
    return { day: dayNumber(), done: kept?.done ?? [], skipped: [] };
  } catch {
    return { day: dayNumber(), done: [], skipped: [] };
  }
}

function saveKept(kept: Kept) {
  kept.done = kept.done.slice(-300);
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    // (storage full: not kept)
  }
}

/** The games to go through (best first), for Home. */
export function todayList(checks: Record<string, GameCheck>, speed: string | undefined): { pick: TodayPick; saved: SavedGame }[] {
  const history = loadHistory().filter((g) => g.source || g.mode === "play");
  const byId = new Map(history.map((g) => [g.id, g]));
  const kept = loadKept();
  const games = history.map((g) => ({ id: g.id, date: g.date, speed: speedOf(g), result: g.result }));
  return todayPicks(games, checks, speed, new Set([...kept.done, ...kept.skipped]))
    .flatMap((pick) => (byId.has(pick.id) ? [{ pick, saved: byId.get(pick.id)! }] : []));
}

/** Today's game is done: its rule (for Home), else nothing. */
export function finishedToday(): { id: string; rule: string } | null {
  const kept = loadKept();
  return kept.finished ? { id: kept.finished, rule: kept.rule ?? "" } : null;
}

/** Pass over this game today ("Another game"). */
export function skipToday(id: string) {
  const kept = loadKept();
  if (!kept.skipped.includes(id)) kept.skipped.push(id);
  saveKept(kept);
}

/** Another game after today's is done. */
export function againToday() {
  const kept = loadKept();
  delete kept.finished;
  delete kept.rule;
  saveKept(kept);
}

// -- Going through it -----------------------------------------------------------------------

type Step = "opening" | "drift" | "wrong" | "why";

interface Walk {
  of: typeof game | null; // the game on the board (once it has opened)
  saved: SavedGame;
  pick: TodayPick;
  user: Color;
  step: Step;
  opening: string; // what the coach says about the opening
  drift?: { ply: number; text: string }; // a move from another plan, or a setup move that wasn't right here
  turned?: number;
  why?: Why;
  rule?: string;
}

let walk: Walk | null = null;

const on = () => walk !== null && walk.of === game && reviewing;
slipsHooks.quiet = () => walk !== null && (walk.of === null || walk.of === game);

/** Is Today's game on the board (the coach talks it through)? */
export const todayOn = () => on();

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Go through this game: the review opens (once every move is checked) at the end of the opening. */
export function startToday(saved: SavedGame, pick: TodayPick) {
  walk = { of: null, saved, pick, user: saved.user, step: "opening", opening: "" };
  prepHooks.done = () => {
    prepHooks.done = undefined;
    if (!walk || walk.of !== null) return false;
    walk.of = game;
    openingWords(walk);
    set.currentView("board");
    applyView(); // (the board shown first, so the coach's words are measured for their room)
    goTo(Math.min(OPENING_END, game.length));
    return true;
  };
  reviewImported(saved);
}

/** Step 1's words: the opening you played, your setup, a move from another plan, how it stood. */
function openingWords(w: Walk) {
  const positions = Array.from({ length: game.length + 1 }, (_, ply) => game.positionAt(ply));
  const moves = game.moves.map((m) => m.move as NormalMove);
  const check = loadChecks()[w.saved.id];
  const chances = check?.chances ?? positions.map(() => -1);
  const end = Math.min(OPENING_END, game.length);
  // (the review's own look at it, else the background check's)
  const looked = chanceOf(analyser.evals.get(fenOf(positions[end]))?.score, w.user);
  const standing = looked !== undefined ? looked : chances[end] ?? -1;
  const parts: string[] = [];
  const first = isStartPosition(positions[0]) ? firstMoveOf(positions[0], moves) : null;
  const opening = first ? intendedOpening(w.user, first, gameHeaders.Date, gameKey(), undefined, undefined, positions)
    ?? (w.user === "white" ? whiteOpeningOf(positions, first) : undefined) : undefined;
  if (opening) {
    const checked = checkOpening(positions, w.user, opening, first);
    const story = gameStory(positions, game.moves.map((m) => m.san), w.user, opening, chances, check?.best ?? {}, []);
    parts.push(`You played the ${opening.name}.`);
    const setup = story.setup;
    if (setup && setup.met === setup.of) parts.push(`By move ${setup.move} your whole setup was on the board.`);
    else if (setup) {
      const missing = checked.missing[0];
      parts.push(`By move ${setup.move} you had ${setup.met} of your ${setup.of} setup moves${missing ? `; ${goalWords(missing)} never came` : ""}.`);
    }
    if (checked.drift) {
      const ply = checked.drift.ply;
      const played = game.moves[ply - 1];
      const words = played ? moveWordsAt(ply) : goalWords(checked.drift.goal);
      let text = `Move ${moveNo(ply)}, ${words}, belongs to the ${checked.drift.into}, not your ${checked.system.label}.`;
      const better = check?.best[ply - 1];
      const drop = (chances[ply - 1] ?? -1) >= 0 && (chances[ply] ?? -1) >= 0 ? chances[ply - 1] - chances[ply] : 0;
      const move = better ? parseUciSafe(better) : undefined;
      const betterMove = move && positions[ply - 1].isLegal(move) ? move : undefined;
      if (drop >= 8 && betterMove) text += ` It cost you: ${wordsOf(positions[ply - 1], betterMove)} was better.`;
      else text += " It didn't cost you anything yet, but it's a different plan.";
      w.drift = { ply, text };
    } else if (story.kept) {
      const k = story.kept;
      w.drift = { ply: k.ply + 1, text: `Move ${moveNo(k.ply + 1)}: ${k.played} was your setup move, but ${k.better} was stronger here.` };
    }
  } else {
    const name = [...openingInfo()].reverse().find((i) => i.opening)?.opening?.[1] ?? w.saved.opening ?? pgnOpening(w.saved.pgn);
    if (name) parts.push(`The opening was the ${popularName(name)}.`);
  }
  if (standing >= 0 && end >= OPENING_END) parts.push(`Out of the opening, at move 10, ${standingWords(standing)}.`);
  else if (!parts.length) parts.push("Here's how the opening went.");
  w.opening = parts.join(" ");
}

const parseUciSafe = (uci: string) => parseUci(uci) as NormalMove | undefined;

const ROLE: Record<string, string> = { pawn: "pawn", knight: "knight", bishop: "bishop", rook: "rook", queen: "queen", king: "king" };

function wordsOf(before: Chess, move: NormalMove): string {
  const piece = before.board.get(move.from);
  if (piece?.role === "king" && Math.abs((move.from % 8) - (move.to % 8)) > 1) return "castling";
  return `${ROLE[piece?.role ?? "pawn"]} to ${makeSquare(move.to)}`;
}

const moveWordsAt = (ply: number) => wordsOf(game.positionAt(ply - 1), game.moves[ply - 1].move as NormalMove);

function toWrong(w: Walk) {
  const list = withBook(moveReviews());
  w.step = "wrong";
  askFrom(list, w.user, Math.min(OPENING_END, game.length),
    "Now step on through the game and stop on the move you think lost it. The ratings stay hidden while you look.");
}

function toWhy(w: Walk, answer: number | null) {
  endAsking();
  endMoments(); // (no turning-points bar: the coach has the room under the board)
  const turned = answer ?? w.pick.ply;
  w.turned = turned;
  w.step = "why";
  const positions = Array.from({ length: game.length + 1 }, (_, ply) => game.positionAt(ply));
  const reply = analyser.evals.get(fenOf(positions[turned]))?.best;
  w.why = whyItHappened(positions, game.moves.map((m) => m.move as NormalMove), w.user, turned, reply);
  const sameSlip = Math.abs(turned - w.pick.ply) <= 2;
  // (no name to the slip: what their reply took, if it was left loose)
  const loose = loosePiece(positions, w.user, turned, reply);
  const theme = sameSlip && w.pick.theme !== "lost-other" ? w.pick.theme : loose ? (loose === "pawn" ? "pawn" : "hung") : undefined;
  w.rule = ruleFor(theme, w.why);
  set.currentView("board");
  goTo(turned);
  refresh();
}

function whyText(w: Walk): string {
  const parts: string[] = [];
  const why = w.why;
  if (why) {
    const what = `${why.move} took the guard off your ${why.piece} on ${why.square}`;
    if (why.onto) parts.push(`Why it happened: ${why.move} put your ${why.piece} where nothing guarded it.`);
    else parts.push(why.ply === w.turned ? `Why it happened: ${what}.` : `Why it happened: it started at move ${moveNo(why.ply)}, when ${what}.`);
  }
  if (Math.abs(w.turned! - w.pick.ply) <= 2) {
    const habit = habitWords(w.pick, speedOf(w.saved));
    if (habit) parts.push(habit.replace(/\.$/, `: ${SLIP_WORDS[w.pick.theme]}.`));
  }
  parts.push(`Take into your next game: ${w.rule}`);
  return parts.join(" ");
}

/** Step 4: the move that turned it, as a practice: why it hurt, the better move, then 5 moves on. */
function fixIt(w: Walk) {
  const turned = w.turned!;
  const ply = turned - 1; // the position before your move
  const before = game.positionAt(ply);
  const best = analyser.evals.get(fenOf(before))?.best;
  const played = game.moves[ply]?.move;
  const kept = loadKept();
  if (!kept.done.includes(w.saved.id)) kept.done.push(w.saved.id);
  kept.finished = w.saved.id;
  kept.rule = w.rule;
  saveKept(kept);
  if (!best || !before.isLegal(best)) {
    walk = null;
    showMenu();
    return;
  }
  const bestUci = makeUci(best);
  addMistakes([{
    fen: fenOf(before), best: bestUci, played: played ? makeUci(played) : undefined,
    line: { start: game.fenAt(0), moves: game.moves.slice(0, ply).map((m) => makeUci(m.move)) },
    kind: "miss", phase: ply < OPENING_END ? "opening" : "middlegame", source: "today's game",
  }]);
  const mistake = loadMistakes().find((m) => m.fen === fenOf(before) && m.best === bestUci);
  walk = null;
  if (!mistake) {
    showMenu();
    return;
  }
  const then = game.moves.slice(ply + 1, ply + 11).map((m) => makeUci(m.move));
  startPractice([{ ...mistake, played: mistake.played ?? (played ? makeUci(played) : undefined), then }], "Today: fix it", {});
  set.comeBack({ label: "Done for today", run: () => showMenu() });
  refresh();
}

/** What the coach says while going through Today's game (null: not on, or the
 *  question is being asked: src/app/whereWrong.ts says that). */
export function todaySays(): CoachSay | null {
  if (!on()) return null;
  const w = walk!;
  // (beside the board on a computer, or on a short phone, there's only room for icons: the words say which)
  const room = coachBelow();
  const say = (text: string, buttons: CoachButton[], cue: string, key: string): CoachSay =>
    ({ mood: "talk", text: room ? text : `${text} ${cue}`, buttons: buttons.map((b) => ({ ...b, labelled: room })), key });
  const next = { ico: "skipNext", kind: "accent" as const };
  if (w.step === "opening" || w.step === "drift") {
    const buttons: CoachButton[] = [];
    const show = w.step === "opening" && w.drift;
    if (show) {
      buttons.push({ ico: "eye", label: `Show me move ${moveNo(w.drift!.ply)}`, kind: "soft", run: () => {
        w.step = "drift";
        goTo(w.drift!.ply);
        refresh();
      } });
    }
    buttons.push({ ...next, label: "Next: where it went wrong", run: () => toWrong(w) });
    const cue = show ? `Tap the eye to see move ${moveNo(w.drift!.ply)}, or the gold button for the next step.` : "Tap the gold button for the next step.";
    return say(w.step === "drift" ? w.drift!.text : w.opening, buttons, w.step === "drift" ? "Tap the gold button for the next step." : cue, `today:${w.step}`);
  }
  if (w.step === "wrong") {
    const got = guessAnswer();
    if (!got) return null; // (still asking)
    return say(got.words, [{ ...next, label: "Next: why it happened", run: () => toWhy(w, got.answer) }], "Tap the gold button for why it happened.", "today:answered");
  }
  return say(whyText(w), [{ ico: "target", label: "Fix it", kind: "accent", run: () => fixIt(w) }], "Tap the target to fix it.", "today:why");
}

/** The game's line on Home: "Bullet 2+1 · you lost as White · London System". */
export function todayMeta(saved: SavedGame, pick: TodayPick, len: number): [string, string] {
  const kept = /^\d+(\+\d+)?$/.test(saved.timeControl) ? saved.timeControl : /\[TimeControl "(\d+(?:\+\d+)?)"\]/.exec(saved.pgn)?.[1];
  const control = kept ? controlWords(kept) : "";
  const opening = saved.opening || pgnOpening(saved.pgn);
  const parts = [[speedOf(saved), control].filter(Boolean).join(" "), `you lost as ${capital(saved.user)}`, opening ? popularName(opening) : ""].filter(Boolean);
  const days = Math.round((dayNumber() - dayNumber(new Date(saved.date))));
  const when = days <= 0 ? "Today" : days === 1 ? "Yesterday" : days < 7 ? `${days} days ago`
    : new Date(saved.date).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  return [parts.join(" · "), `${when} · ${Math.ceil(len / 2)} moves · ${pick.theme === "lost-other" ? "one move turned it" : SLIP_WORDS[pick.theme]}`];
}

/** "180+2" → "3+2" */
function controlWords(control: string): string {
  const [base, inc] = control.split("+").map(Number);
  const minutes = base >= 60 ? String(Math.round((base / 60) * 10) / 10) : `${base}s`;
  return `${minutes}+${inc ?? 0}`;
}
