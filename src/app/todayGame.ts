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
import { firstMoveOf, goalWords, isBreak, isStartPosition, popularName, stepsLeft } from "../openings";
import { chanceOf } from "../plan";
import { checkOpening, intendedOpening, whiteOpeningOf } from "../repertoire";
import { fenOf } from "../review";
import { OPENING_END, loosePiece, pgnOpening, type Why, ruleFor, standingWords, whyItHappened } from "../todayGame";
import {
  type PlanGame, type PlanItem, type PlanPick, type PlanTheme, RECENT_GAMES, type Shape, THEME_SHORT, buildPlan, clockRule, linkWords, shapeOf,
} from "../todayPlan";
import { clocksOf, controlOf, mmss } from "../clockStats";
import type { Theme } from "../plan";
import { readPgn } from "../pgn";
import { moveNo } from "../whereWrong";
import { speedOf } from "../howYouDo";
import { type CoachButton, type CoachSay, type SavedGame, applyView, coachBelow, loadHistory } from "./coach";
import { refresh } from "./draw";
import { loadChecks, prepareReview } from "./gameChecks";
import { endMoments } from "./keyMoments";
import { analysisKeyOf, gameKey, stopPreparing, keepAnalysisOf, prepHooks, savedAnalyses, wantedDepth, withBook } from "./matches";
import { goTo } from "./moves";
import { reviewImported } from "./onlineGames";
import { slipsHooks, startPractice } from "./openingDemos";
import { moveReviews, openingInfo } from "./ratings";
import { showMenu } from "./startMenu";
import { currentView, game, gameHeaders, menuOpen, practice, preparing, reviewing, set } from "./state";
import { askFrom, endAsking, guessAnswer } from "./whereWrong";

const KEY = "chess-trainer-today-plan"; // Today's plan, per time control: themes done, games gone through, swaps

interface Done {
  id: string; // the game
  rule: string;
}

interface Kept {
  plans: Record<string, { done: Partial<Record<PlanTheme, Done>>; swap: Partial<Record<PlanTheme, number>> }>; // by time control
  used: string[]; // games gone through (a new set picks others)
  last?: { day: number; speed: string; theme: PlanTheme }; // the game gone through last
}

function loadKept(): Kept {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "null") as Kept | null;
    if (kept?.plans) return kept;
  } catch {
    // (unreadable: start again)
  }
  return { plans: {}, used: [] };
}

function saveKept(kept: Kept) {
  kept.used = kept.used.slice(-500);
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    // (storage full: not kept)
  }
}

const clockCache = new Map<string, { clocks: (number | undefined)[]; base?: number; inc?: number }>();
function clockOf(saved: SavedGame) {
  let found = clockCache.get(saved.id);
  if (!found) {
    const control = controlOf(saved.pgn);
    found = { clocks: clocksOf(saved.pgn), base: control?.base, inc: control?.inc };
    clockCache.set(saved.id, found);
  }
  return found;
}

export interface PlanRow {
  item: PlanItem;
  saved?: SavedGame; // its game (the one done, or the one to go through)
  pick?: PlanPick;
  done: boolean;
  rule?: string;
  others: number; // other games to swap to
}

export interface TodayPlan {
  speed: string;
  rows: PlanRow[];
  next: PlanRow | undefined; // today's
  doneCount: number;
  rules: string[];
  lastToday?: PlanTheme; // a game gone through today, and its theme
}

/** Today's plan at this time control (null: no theme with a game to show yet). */
export function todayPlan(checks: Record<string, GameCheck>, speed: string | undefined): TodayPlan | null {
  if (!speed) return null;
  const history = loadHistory().filter((g) => (g.source || g.mode === "play") && speedOf(g) === speed);
  const byId = new Map(history.map((g) => [g.id, g]));
  const colours = Object.fromEntries(history.map((g) => [g.id, g.user]));
  const games: PlanGame[] = history.filter((g) => checks[g.id]).map((g) => {
    const clock = clockOf(g);
    return { id: g.id, date: g.date, result: g.result, clocks: clock.clocks, base: clock.base };
  });
  const items = buildPlan(games, checks, colours);
  if (!items.length) return null;
  const kept = loadKept();
  let plan = kept.plans[speed] ?? { done: {}, swap: {} };
  // (every theme done: the set stays done for the day, then a new set, with games not gone through yet)
  const finishedToday = kept.last?.day === dayNumber() && kept.last.speed === speed;
  if (items.every((i) => plan.done[i.theme]) && !finishedToday) {
    plan = { done: {}, swap: {} };
    kept.plans[speed] = plan;
    saveKept(kept);
  }
  const used = new Set(kept.used);
  const rows: PlanRow[] = items.map((item) => {
    const done = plan.done[item.theme];
    if (done) return { item, saved: byId.get(done.id), done: true, rule: done.rule, others: 0 };
    const fresh = item.picks.filter((p) => !used.has(p.id) && byId.has(p.id));
    const list = fresh.length ? fresh : item.picks.filter((p) => byId.has(p.id));
    const pick = list[(plan.swap[item.theme] ?? 0) % Math.max(1, list.length)];
    return { item, pick, saved: pick ? byId.get(pick.id) : undefined, done: false, others: list.length - 1 };
  });
  const last = kept.last;
  return {
    speed, rows, next: rows.find((r) => !r.done && r.pick), doneCount: rows.filter((r) => r.done).length,
    rules: rows.flatMap((r) => (r.done && r.rule ? [r.rule] : [])),
    lastToday: last && last.day === dayNumber() && last.speed === speed ? last.theme : undefined,
  };
}

/** Another game for this theme. */
export function swapGame(speed: string, theme: PlanTheme) {
  const kept = loadKept();
  const plan = kept.plans[speed] ?? { done: {}, swap: {} };
  plan.swap[theme] = (plan.swap[theme] ?? 0) + 1;
  kept.plans[speed] = plan;
  saveKept(kept);
}

function markDone(speed: string, theme: PlanTheme, id: string, rule: string) {
  const kept = loadKept();
  const plan = kept.plans[speed] ?? { done: {}, swap: {} };
  plan.done[theme] = { id, rule };
  delete plan.swap[theme];
  kept.plans[speed] = plan;
  if (!kept.used.includes(id)) kept.used.push(id);
  kept.last = { day: dayNumber(), speed, theme };
  saveKept(kept);
}

// -- Going through it -----------------------------------------------------------------------

type Step = "opening" | "drift" | "wrong" | "why";

interface Walk {
  of: typeof game | null; // the game on the board (once it has opened)
  saved: SavedGame;
  pick: PlanPick;
  item: PlanItem;
  index: number; // game N of the plan
  total: number;
  speed: string;
  user: Color;
  step: Step;
  opening: string; // what the coach says about the opening
  drift?: { ply: number; text: string }; // a move from another plan, or a setup move that wasn't right here
  turned?: number;
  why?: Why;
  told?: string; // the opening theme: what the costly move was
  link?: string; // what links it to your other games
  rule?: string;
}

let walk: Walk | null = null;
// Step 4, fix it: the practice it started (the heading stays while it's on)
let fixing: { w: Walk; of: typeof practice } | null = null;
const fixOn = () => fixing !== null && fixing.of !== null && fixing.of === practice && !menuOpen && currentView === "board";

/** Today's game on the screen, in any of its 4 steps (the heading shows, nothing else). */
export const todayFocus = () => on() || fixOn();

const on = () => walk !== null && walk.of === game && reviewing && currentView === "board";
slipsHooks.quiet = () => walk !== null && (walk.of === null || walk.of === game);

/** Is Today's game on the board (the coach talks it through)? */
export const todayOn = () => on();

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Go through this game of the plan. Step 1 starts at once, on the board; the review
 *  (every move rated) is got ready behind it, at once when it was looked at ahead of time. */
export function startToday(plan: TodayPlan, row: PlanRow) {
  if (!row.saved || !row.pick) return;
  const index = plan.rows.indexOf(row) + 1;
  const w: Walk = { of: null, saved: row.saved, pick: row.pick, item: row.item, index, total: plan.rows.length, speed: plan.speed, user: row.saved.user, step: "opening", opening: "" };
  walk = w;
  prepHooks.done = () => {
    prepHooks.done = undefined;
    prepHooks.whole = false;
    if (walk !== w || w.of !== game) return false;
    openingWords(w); // (again: the review's own look at the position at move 10)
    set.currentView("board");
    setTimeout(refresh); // (the next step's button, now the review is ready)
    return true;
  };
  prepHooks.behind = prepHooks.whole = true;
  reviewImported(row.saved);
  prepHooks.behind = false;
  if (walk !== w) return;
  w.of = game;
  openingWords(w);
  set.currentView("board");
  applyView(); // (the board shown first, so the coach's words are measured for their room)
  goTo(Math.min(OPENING_END, game.length));
}

/** Today's next game, looked at ahead of time while Home is open and your games are
 *  checked, so Start opens it at once. */
let readying: string | null = null;

/** Today's next game, ready to look at ahead of time (or null: none, or done). */
function nextToReady(speed: string | undefined) {
  const row = todayPlan(loadChecks(), speed)?.next;
  if (!row?.saved || readying === row.saved.id) return null;
  const [parsed] = readPgn(row.saved.pgn);
  if (!parsed) return null;
  const { game: loaded } = parsed.load();
  const depth = wantedDepth();
  const key = analysisKeyOf(loaded, depth);
  return savedAnalyses()[key] ? null : { id: row.saved.id, loaded, depth, key };
}

/** Is there a game of Today's to look at ahead of time? */
export const needsReady = (speed: string | undefined) => nextToReady(speed) !== null;

export async function readyNext(speed: string | undefined, keepGoing: () => boolean) {
  const next = nextToReady(speed);
  if (!next) return;
  const { id, loaded, depth, key } = next;
  readying = id;
  const done = await prepareReview(loaded, depth, keepGoing, (found) => keepAnalysisOf(loaded, found, key), loadHistory().find((g) => g.id === id)?.user);
  if (!done && readying === id) readying = null;
}

/** Step 1's words: why this game, the opening you played, your setup, a move from another plan, how it stood. */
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
    if (setup && setup.met === setup.of) parts.push(`Your whole setup was on the board by move ${setup.move}.`);
    else if (setup) {
      const missing = checked.missing[0];
      parts.push(missing && isBreak(missing) ? `Your setup was in place by move ${setup.move}.` : missing ? `${capital(stepsLeft([missing]))} never came.` : `By move ${setup.move} you had ${setup.met} of your ${setup.of} setup moves.`);
    }
    if (checked.drift) {
      const ply = checked.drift.ply;
      const played = game.moves[ply - 1];
      const words = played ? moveWordsAt(ply) : goalWords(checked.drift.goal);
      let text = `Move ${moveNo(ply)}, ${words}, belongs to the ${checked.drift.into}, not your ${checked.system.label}.`;
      const better = betterAt(ply);
      const drop = (chances[ply - 1] ?? -1) >= 0 && (chances[ply] ?? -1) >= 0 ? chances[ply - 1] - chances[ply] : 0;
      if (drop >= 8 && better) text += ` It cost you: ${better} was better.`;
      else text += " It didn't cost you anything yet, but it's a different plan.";
      w.drift = { ply, text };
    } else if (story.kept) {
      const k = story.kept;
      w.drift = { ply: k.ply + 1, text: `Move ${moveNo(k.ply + 1)}: ${k.played} was your setup move, but ${k.better} was stronger here.` };
    }
  } else {
    const name = [...openingInfo()].reverse().find((i) => i.opening)?.opening?.[1] ?? w.saved.opening ?? pgnOpening(w.saved.pgn);
    if (name) parts.push(`You played the ${popularName(name)}.`);
  }
  if (standing >= 0 && end >= OPENING_END) parts.push(`At move 10, ${standingWords(standing)}.`);
  w.opening = parts.join(" ") || "First, the opening.";
}

const parseUciSafe = (uci: string) => parseUci(uci) as NormalMove | undefined;

const ROLE: Record<string, string> = { pawn: "pawn", knight: "knight", bishop: "bishop", rook: "rook", queen: "queen", king: "king" };

function wordsOf(before: Chess, move: NormalMove): string {
  const piece = before.board.get(move.from);
  if (piece?.role === "king" && Math.abs((move.from % 8) - (move.to % 8)) > 1) return "castling";
  return `${ROLE[piece?.role ?? "pawn"]} to ${makeSquare(move.to)}`;
}

const moveWordsAt = (ply: number) => wordsOf(game.positionAt(ply - 1), game.moves[ply - 1].move as NormalMove);

/** The better move before your move at this ply, in words (the review's, else the background check's). */
function betterAt(ply: number): string | undefined {
  const before = game.positionAt(ply - 1);
  const best = analyser.from(before)?.best ?? (() => {
    const uci = walk && loadChecks()[walk.saved.id]?.best[ply - 1];
    return uci ? parseUciSafe(uci) : undefined;
  })();
  return best && before.isLegal(best) ? wordsOf(before, best as NormalMove) : undefined;
}

function toWrong(w: Walk) {
  // The opening: no hunting for it, the move that cost most in the opening
  if (w.item.theme === "opening") {
    const ply = w.pick.ply;
    const better = betterAt(ply);
    w.told = `This game went wrong in the opening: move ${moveNo(ply)}, ${moveWordsAt(ply)}, cost you the most.${better ? ` ${capital(better)} was better.` : ""}`;
    return toWhy(w, ply);
  }
  const list = withBook(moveReviews());
  w.step = "wrong";
  // (from the end of the opening, or a few moves before the slip when it came earlier)
  askFrom(list, w.user, Math.max(0, Math.min(OPENING_END, game.length, w.pick.ply - 7)),
    "Tap the gold button on the move you think lost it.",
    w.pick.ply); // (the slip this game was picked for)
}

/** Your other recent games at this time control with the same kind of slip: their shapes. */
function otherShapes(w: Walk): Shape[] {
  const theme = w.item.theme as Theme;
  const checks = loadChecks();
  const recent = loadHistory().filter((g) => (g.source || g.mode === "play") && speedOf(g) === w.speed && checks[g.id] && g.id !== w.saved.id)
    .sort((a, b) => b.date.localeCompare(a.date)).slice(0, RECENT_GAMES - 1);
  const shapes: Shape[] = [];
  for (const g of recent) {
    const slip = checks[g.id].slips.find((s) => s.theme === theme);
    if (!slip) continue;
    const [parsed] = readPgn(g.pgn);
    if (!parsed) continue;
    const { game: loaded } = parsed.load();
    const positions = Array.from({ length: loaded.length + 1 }, (_, ply) => loaded.positionAt(ply));
    const shape = shapeOf(w.item.theme, positions, loaded.moves.map((m) => m.move as NormalMove), g.user, slip.ply);
    shapes.push(shape ?? { key: "", broad: "", words: "", broadWords: "" });
  }
  return shapes;
}

function toWhy(w: Walk, answer: number | null) {
  endAsking();
  endMoments(); // (no turning-points bar: the coach has the room under the board)
  const turned = answer ?? w.pick.ply;
  w.turned = turned;
  w.step = "why";
  const positions = Array.from({ length: game.length + 1 }, (_, ply) => game.positionAt(ply));
  const moves = game.moves.map((m) => m.move as NormalMove);
  const reply = analyser.evals.get(fenOf(positions[turned]))?.best;
  const theme = w.item.theme;
  w.why = theme === "opening" ? undefined : whyItHappened(positions, moves, w.user, turned, reply);
  const sameSlip = Math.abs(turned - w.pick.ply) <= 2;
  // What links it to your other games
  w.link = "";
  if (theme === "opening") {
    const name = w.saved.opening || pgnOpening(w.saved.pgn);
    w.link = name ? openingLink(w, popularName(name)) : "";
  } else if (theme === "clock") {
    const clock = clockOf(w.saved);
    const left = clock.clocks.length ? (turned <= 2 ? clock.base : clock.clocks[turned - 3]) : undefined;
    w.link = sameSlip && left !== undefined ? `You had ${mmss(left)} left when you played it.` : "";
  } else if (sameSlip && theme !== "mated") {
    w.link = linkWords(theme, shapeOf(theme, positions, moves, w.user, turned, reply), otherShapes(w));
  }
  // The rule
  if (theme === "opening") w.rule = "In the opening: before each move, check what their last move threatens.";
  else if (theme === "clock") {
    const clock = clockOf(w.saved);
    w.rule = clock.base ? clockRule(clock.base, clock.inc ?? 0) : "Keep time in hand for the middlegame.";
  } else {
    // (another kind of slip turned it: what their reply took, if it was left loose)
    const loose = loosePiece(positions, w.user, turned, reply);
    const kind: Theme | undefined = sameSlip ? theme : loose ? (loose === "pawn" ? "pawn" : "hung") : undefined;
    w.rule = ruleFor(kind, w.why);
  }
  set.currentView("board");
  goTo(turned);
  refresh();
}

/** "3 of your 5 games that went wrong in the opening were in the Scotch." */
function openingLink(w: Walk, name: string): string {
  const checks = loadChecks();
  const recent = loadHistory().filter((g) => (g.source || g.mode === "play") && speedOf(g) === w.speed && checks[g.id])
    .sort((a, b) => b.date.localeCompare(a.date)).slice(0, RECENT_GAMES);
  const worse = recent.filter((g) => {
    const c = checks[g.id];
    const at = c.chances[Math.min(OPENING_END, c.chances.length - 1)] ?? -1;
    return c.len > OPENING_END && at >= 0 && at < 40 && (c.chances[0] ?? -1) >= 40;
  });
  const same = worse.filter((g) => {
    const theirs = g.opening || pgnOpening(g.pgn);
    return theirs && popularName(theirs) === name;
  }).length;
  return same >= 2 ? `${same} of your ${worse.length} games that went wrong in the opening were in the ${name}.` : "";
}

function whyText(w: Walk): string {
  const parts: string[] = [];
  if (w.told) parts.push(w.told);
  const why = w.why;
  if (why) {
    const what = `${why.move} took the guard off your ${why.piece} on ${why.square}`;
    if (why.onto) parts.push(`Why it happened: ${why.move} put your ${why.piece} where nothing guarded it.`);
    else parts.push(why.ply === w.turned ? `Why it happened: ${what}.` : `Why it happened: it started at move ${moveNo(why.ply)}, when ${what}.`);
  }
  if (w.link) parts.push(w.link);
  parts.push(`Take into your next game: ${w.rule}`);
  return parts.join(" ");
}

/** Step 4: the move that turned it, as a practice: why it hurt, the better move, then 5 moves on. */
function fixIt(w: Walk) {
  const turned = w.turned!;
  const ply = turned - 1; // the position before your move
  const before = game.positionAt(ply);
  const best = analyser.from(before)?.best;
  const played = game.moves[ply]?.move;
  markDone(w.speed, w.item.theme, w.saved.id, w.rule ?? "");
  walk = null;
  if (!best || !before.isLegal(best)) {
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
  if (!mistake) {
    showMenu();
    return;
  }
  const then = game.moves.slice(ply + 1, ply + 11).map((m) => makeUci(m.move));
  startPractice([{ ...mistake, played: mistake.played ?? (played ? makeUci(played) : undefined), then }], "Today: fix it", {});
  fixing = { w, of: practice };
  set.comeBack({ label: "Done for today", run: () => showMenu() });
  refresh();
}

/** What the coach says while going through Today's game (null: not on, or the
 *  question is being asked: src/app/whereWrong.ts says that). */
export function todaySays(): CoachSay | null {
  if (!on()) return null;
  const w = walk!;
  // (beside the board on a computer, or on a short phone, there's only room for icons: the words say which)
  const room = coachBelow() || document.body.classList.contains("sidebar");
  const say = (text: string, buttons: CoachButton[], cue: string, key: string): CoachSay =>
    ({ mood: "talk", text: room ? text : `${text} ${cue}`, buttons: buttons.map((b) => ({ ...b, labelled: room })), key });
  const next = { ico: "skipNext", kind: "accent" as const };
  const nextLabel = w.item.theme === "opening" ? "Next: the costly move" : "Next: find the slip";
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
    // (the review still being got ready: the next step waits for it)
    if (preparing) buttons.push({ ico: "history", label: "Getting the game ready…", kind: "soft", run: () => undefined });
    else buttons.push({ ...next, label: nextLabel, run: () => toWrong(w) });
    const cue = show ? `Tap the eye to see move ${moveNo(w.drift!.ply)}, or the gold button for the next step.` : "Tap the gold button for the next step.";
    return say(w.step === "drift" ? w.drift!.text : w.opening, buttons, w.step === "drift" ? "Tap the gold button for the next step." : cue, `today:${w.step}`);
  }
  if (w.step === "wrong") {
    const got = guessAnswer();
    if (!got) return null; // (still asking)
    return say(got.words, [{ ...next, label: "Next: why it happened", run: () => toWhy(w, got.answer) }], "Tap the gold button for why it happened.", "today:answered");
  }
  return say(whyText(w), [
    { ico: "target", label: "Fix it", kind: "accent", run: () => fixIt(w) },
    { ico: "chart", label: "Full review", kind: "soft", run: () => fullReview() },
  ], "Tap the target to fix it.", "today:why");
}

/** Leave the walk-through for Home (the game stays on the plan). */
export function leaveToday() {
  walk = null;
  fixing = null;
  prepHooks.done = undefined;
  prepHooks.whole = false;
  endAsking();
  if (preparing) stopPreparing();
  showMenu();
  drawTodayHead();
}

/** Leave the walk-through for the game's full review (it isn't ticked off). */
function fullReview() {
  walk = null;
  set.currentView("stats");
  refresh();
}

const STEPS = ["Opening", "Find the slip", "Why", "Fix it"];

/** The walk-through's heading, in the top bar: the theme, the game, and the 4 steps. */
export function drawTodayHead() {
  const live = todayFocus();
  document.body.classList.toggle("today-walk", live);
  const head = document.getElementById("today-head");
  if (!head) return;
  head.hidden = !live;
  if (!live) return;
  const w = on() ? walk! : fixing!.w;
  const now = !on() ? 3 : w.step === "opening" || w.step === "drift" ? 0 : w.step === "wrong" ? 1 : 2;
  const key = `${w.saved.id}:${now}`;
  if (head.dataset.key === key) return;
  head.dataset.key = key;
  const title = document.createElement("b");
  title.textContent = `${THEME_SHORT[w.item.theme]} · game ${w.index} of ${w.total}`;
  const meta = document.createElement("small");
  meta.textContent = todayMeta(w.saved);
  const steps = document.createElement("div");
  steps.className = "th-steps";
  const names = w.item.theme === "opening" ? ["Opening", "The costly move", "Why", "Fix it"] : STEPS;
  names.forEach((name, i) => {
    const step = document.createElement("span");
    step.className = i < now ? "done" : i === now ? "now" : "";
    step.textContent = name;
    steps.append(step);
  });
  head.replaceChildren(title, meta, steps);
}

/** The game's line on the plan: "Bullet 2+1 · lost as White · London · 2 days ago". */
export function todayMeta(saved: SavedGame): string {
  const kept = /^\d+(\+\d+)?$/.test(saved.timeControl) ? saved.timeControl : /\[TimeControl "(\d+(?:\+\d+)?)"\]/.exec(saved.pgn)?.[1];
  const control = kept ? controlWords(kept) : "";
  const opening = saved.opening || pgnOpening(saved.pgn);
  const days = Math.round((dayNumber() - dayNumber(new Date(saved.date))));
  const when = days <= 0 ? "today" : days === 1 ? "yesterday" : days < 7 ? `${days} days ago`
    : new Date(saved.date).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  return [[speedOf(saved), control].filter(Boolean).join(" "), `lost as ${capital(saved.user)}`, opening ? popularName(opening) : "", when].filter(Boolean).join(" · ");
}

/** "180+2" → "3+2" */
function controlWords(control: string): string {
  const [base, inc] = control.split("+").map(Number);
  const minutes = base >= 60 ? String(Math.round((base / 60) * 10) / 10) : `${base}s`;
  return `${minutes}+${inc ?? 0}`;
}
