// Matches against Stockfish

import { questions } from "../futures";
import { passed } from "../quietMove";
import type { Chess } from "chessops/chess";
import { makeFen } from "chessops/fen";
import { makeSan, parseSan } from "chessops/san";
import type { Color, NormalMove } from "chessops/types";
import { opposite, parseUci } from "chessops/util";

import type { Analyser, ReviewDepth, SavedAnalysis } from "../analyser";
import { Clock, type TimeControl, parseTimeControl, thinkTime, timeControlTag } from "../clock";
import { afterMove as positionAfter } from "../coach";
import { Game, type Outcome } from "../game";
import { LEVELS, OPPONENT_MIN_DELAY, shortName } from "../levels";
import { startLoadAnimation } from "../loading";
import {
  NO_OPENING, STOCKFISH_DECIDES, type Spar, ratingsOn, analyser, bookReady, currentPly, engine, gameMoves, ground, openingEngine, reviewCache,
} from "../main";
import {
  type Opening, REPERTOIRE, chooseOpeningMove, coachOpeningMove, firstMoveOf, menuName, suggestedFor,
} from "../openings";
import { today } from "../pgn";
import { type Review, fenOf } from "../review";
import { play } from "../sounds";

import { SLIPS_SAID, applyView, closeOverlay, explainMove, overlayOpen, onHome, recordGame } from "./coach";
import {
  $, colourBox, levelBox, myOpeningBox, reviewDepthBox, sfOpeningBox, tcIncrement, tcMinutes,
  timeControlBox,
} from "./dom";
import { courseHooks } from "./courseHooks";
import { refresh } from "./draw";
import { goTo, playPremove } from "./moves";
import { CHECKING, labelsLeft } from "./ratings";
import { beginSettling, checkSettling } from "./settling";
import { legalMoveCount, playerName } from "./playerBars";
import { message } from "./popups";
import { openingInfo } from "./ratings";
import { moveSound } from "./startMenu";
import { hideMenu, resetBoard } from "./startScreens";
import {
  analysis, book, canReview, clock, clockHistory, clockTimes, deepMoves, deepNeeded,
  comeBack, game, gameHeaders, gradeJump, lastReviews, match, matchCounter, mode, plyNotes, prepProgress, prepWatch, prepWorked, preparing,
  preparingSince, reviewSide, reviewTitle, reviewing, set, silentJump, speech, stepper, stopLoading, thinking, viewPly, menuOpen,
} from "./state";

// The sparring line of the latest game against the coach (none: an ordinary game), for Play again
let lastSpar: Spar | undefined;

export function startMatch() {
  lastSpar = undefined;
  let colour = colourBox.value;
  if (colour === "Random") colour = Math.random() < 0.5 ? "White" : "Black";
  const user: Color = colour === "White" ? "white" : "black";
  resetBoard(new Game());
  void play("start");
  const level = levelBox.selectedIndex;
  const sfOpening = pickOpening(sfOpeningBox.value, opposite(user), level);
  const myOpening = pickOpening(myOpeningBox.value, user, level);
  set.match({
    id: set.matchCounter(matchCounter + 1), user, level,
    sfOpening, sfActive: sfOpening !== null, sfMisses: 0,
    // Opening coaching is a training tool, so Play mode doesn't have it
    myOpening: mode === "practice" ? myOpening : null,
    myActive: mode === "practice" && myOpening !== null,
  });
  const stockfish = `Coach (${shortName(LEVELS[level])})`; // its name in the game's details
  const you = playerName();
  set.gameHeaders({ White: user === "white" ? you : stockfish, Black: user === "white" ? stockfish : you, Date: today() });
  set.orientation(user); // your pieces at the bottom
  const control = mode === "play" ? menuTimeControl() : undefined;
  if (control) {
    const started = new Clock(control);
    set.clock(started);
    started.start("white");
    set.clockHistory([started.snapshot()]);
    gameHeaders.TimeControl = timeControlTag(control);
  }
  void engine.newGame();
}

/** The time control chosen in the menu (undefined = no clock). */
export function menuTimeControl(): TimeControl | undefined {
  if (timeControlBox.value !== "custom") return parseTimeControl(timeControlBox.value);
  const minutes = Math.min(180, Math.max(0.25, Number(tcMinutes.value) || 10));
  const increment = Math.min(60, Math.max(0, Math.round(Number(tcIncrement.value) || 0)));
  return { base: Math.round(minutes * 60), increment };
}

/** Turn a choice from an opening box into an opening for this colour (or null). */
export function pickOpening(choice: string, colour: Color, level: number): Opening | null {
  if (choice === STOCKFISH_DECIDES || choice === NO_OPENING || !choice) return null;
  let chosen = REPERTOIRE.find((o) => menuName(o) === choice);
  if (!chosen || chosen.colour !== colour) {
    // "Suggested", or an opening for the other colour (e.g. after a random
    // colour): pick one suited to this level instead.
    const suited = suggestedFor(colour, level);
    chosen = suited[Math.floor(Math.random() * suited.length)];
  }
  return chosen;
}

/** Spar against one of your problem lines: a practice game against the coach,
 *  who plays your opponents' moves from your games down that line, then plays
 *  on at your level. */
export function startSpar(spar: Spar, fromMenu = true) {
  lastSpar = spar;
  set.mode("practice");
  set.canReview(false);
  set.reviewing(false);
  const back = comeBack; // (playing it again keeps the way back)
  resetBoard(new Game());
  set.comeBack(back);
  set.sparring(spar);
  void play("start");
  const level = levelBox.selectedIndex;
  set.match({
    id: set.matchCounter(matchCounter + 1), user: spar.user, level,
    sfOpening: null, sfActive: false, sfMisses: 0,
    myOpening: spar.opening, myActive: spar.opening !== null && !spar.fromLine, spar,
  });
  if (spar.fromLine) {
    for (const san of spar.line) game.play(parseSan(game.position, san) as NormalMove);
    plyNotes.set(game.length, [spar.cue]);
  }
  const coach = `Coach (${shortName(LEVELS[level])})`;
  const you = playerName();
  set.gameHeaders({ White: spar.user === "white" ? you : coach, Black: spar.user === "white" ? coach : you, Date: today(),
    Event: `Sparring: ${spar.title}` });
  set.orientation(spar.user);
  void engine.newGame();
  if (fromMenu) hideMenu();
  refresh();
  void maybeOpponentMove(); // as Black, the coach moves first
}

/** Their move while sparring: one your opponents played here, as often as they did. */
function sparMove(spar: Spar, position: Chess): NormalMove | undefined {
  const options = spar.replies[makeFen(position.toSetup()).split(" ").slice(0, 4).join(" ")];
  if (!options) return undefined;
  const total = Object.values(options).reduce((a, b) => a + b, 0);
  let pick = Math.random() * total;
  for (const [san, games] of Object.entries(options)) {
    pick -= games;
    if (pick < 0) return parseSan(position, san) as NormalMove | undefined;
  }
  return undefined;
}

/** Before your move is played: note how it fits the opening you're practising. */
export function coachMyOpening(move: NormalMove) {
  if (!match?.myActive || !match.myOpening || !book) return;
  const first = firstMoveOf(game.positionAt(0), gameMoves());
  const note = coachOpeningMove(game.position, move, match.myOpening, book, first);
  if (note === undefined) match.myActive = false; // the opening phase is over
  else plyNotes.set(game.length + 1, [`Your opening: ${note}`]);
}

/** Called after every move of the game, yours or Stockfish's. */
export function afterMove() {
  set.stepper(null);
  closeOverlay(false);
  if (match && clock?.running()) {
    clockTimes[game.length - 1] = clock.moved();
    clockHistory[game.length] = clock.snapshot();
    if (game.outcome()) clock.stop();
  }
  const last = game.moves[game.length - 1];
  if (last) moveSound(last.san, opposite(game.position.turn));
  // (checkmate has its own sound)
  if (!match && game.outcome() && !last?.san.includes("#")) setTimeout(() => void play("gameover"), 350);
  set.viewPly(null);
  set.preview(null);
  set.analysis(null);
  set.showReply(false); // the review goes back to your move
  refresh();
  if (!match) return;
  if (game.outcome()) {
    // A short wait first, so the last move can be seen before the message
    const id = match.id;
    setTimeout(() => match?.id === id && finishMatch(), 900);
  } else {
    if (match.spar?.course) courseHooks.yourTurn?.();
    void maybeOpponentMove();
  }
}

/** Your slip, with the coach on: their reply waits until you've read what's wrong with it (a tap on the words once
 *  they're all there goes on sooner; a card or a look back holds it too). You can take the move back meanwhile. */
const RATED_WITHIN_MS = 2000; // (how long a reply waits for the move's rating)
const READ_WITHIN_MS = 15_000;
let holding = 0;
async function slipRead(id: number, position: Chess): Promise<boolean> {
  const mine = ++holding;
  const fen = fenOf(position);
  const here = () => mine === holding && match?.id === id && fenOf(game.position) === fen;
  if (!ratingsOn() || clock || match?.spar?.course) return here();
  const pause = () => new Promise((resolve) => setTimeout(resolve, 50));
  const rating = () => lastReviews[game.length - 1]?.rating;
  let since = performance.now();
  while (here() && (!rating() || rating() === CHECKING) && performance.now() - since < RATED_WITHIN_MS) await pause();
  if (!here() || !SLIPS_SAID.has(rating() ?? "")) return here();
  set.thinking(false); // (so it can be taken back)
  refresh();
  since = performance.now();
  for (;;) {
    await pause();
    if (!here()) return false;
    if (viewPly !== null || overlayOpen() || stepper || analysis || menuOpen) since = performance.now();
    else if (speech.done || performance.now() - since > READ_WITHIN_MS) return true;
  }
}

export async function maybeOpponentMove() {
  if (!match || thinking || game.position.turn === match.user || game.outcome()) return;
  if (match.spar?.course && courseHooks.hold?.()) {
    refresh();
    return;
  }
  const { id, level: levelIndex } = match;
  const level = LEVELS[levelIndex];
  set.thinking(true);
  refresh();
  const started = performance.now();
  try {
    // While it follows an opening, Stockfish plays book moves or builds the
    // opening's setup in a sensible order - unless that would be a real
    // mistake, in which case it plays what the position needs.
    let move: NormalMove | undefined;
    let note: string | undefined;
    let openingOver = false;
    let misses = match.sfMisses;
    const position = game.position;
    let cue: string | undefined;
    if (match.spar) {
      // your opponents' moves from your games, while there are any; the
      // problem move itself with a word from the coach
      move = sparMove(match.spar, position);
      const { line } = match.spar;
      const onLine = game.length + 1 === line.length && game.moves.every((m, i) => m.san === line[i]);
      if (move && onLine && makeSan(position, move) === line[line.length - 1]) cue = match.spar.cue;
    }
    if (move === undefined && match.sfActive && match.sfOpening) {
      await bookReady;
      if (book) {
        const first = firstMoveOf(game.positionAt(0), gameMoves());
        const choice = await chooseOpeningMove(openingEngine, position, match.sfOpening, book, levelIndex, first);
        ({ move, note } = choice);
        if (move === undefined) {
          // Finished with the opening, or had to drop the plan twice in a row
          misses += 1;
          openingOver = choice.finished || misses >= 2;
        } else {
          misses = 0;
        }
      }
    }
    const gameClock = clock;
    const target = gameClock
      ? thinkTime({
          left: gameClock.timeLeft(position.turn),
          increment: gameClock.control.increment,
          fullmoves: position.fullmoves,
          legalMoves: legalMoveCount(position),
          inCheck: position.isCheck(),
          book: move !== undefined,
        })
      : 0;
    if (move === undefined) {
      const uci = await engine.bestMove(fenOf(position), {
        skill: level.skill,
        depth: level.depth,
        // with a clock it mustn't think longer than a person would
        movetime: gameClock ? Math.min(level.seconds * 1000, Math.max(50, target * 0.7)) : level.seconds * 1000,
      });
      const parsed = parseUci(uci);
      if (!parsed || !("from" in parsed)) throw new Error(`unexpected answer "${uci}"`);
      move = parsed;
    }
    if (gameClock) {
      // Its clock runs while it "thinks" (and stops while yours is paused)
      while (match?.id === id && clock === gameClock && gameClock.running() === position.turn && gameClock.usedThisMove() < target) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    } else {
      const wait = OPPONENT_MIN_DELAY * 1000 - (performance.now() - started);
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    }
    if (match?.id === id && fenOf(game.position) === fenOf(position) && !(await slipRead(id, position))) return;
    // Ignore a move meant for a match that has since been stopped or changed (Undo)
    if (match?.id !== id || fenOf(game.position) !== fenOf(position)) {
      set.thinking(false);
      refresh();
      void maybeOpponentMove();
      return;
    }
    set.thinking(false);
    match.sfMisses = misses;
    if (openingOver) match.sfActive = false;
    if (note) plyNotes.set(game.length + 1, [`The coach's opening: ${note}`]);
    if (cue) plyNotes.set(game.length + 1, [cue]);
    game.play(move);
    afterMove();
    // A move you set up while it was thinking: played at once (if still legal)
    if (gameClock && match?.id === id && !game.outcome()) playPremove();
  } catch (error) {
    if (match?.id !== id) return;
    set.thinking(false);
    set.match(null);
    set.errorText(`I couldn't make my move: ${error}`);
    refresh();
  }
}

export function finishMatch() {
  ground.cancelPremove(); // a move set up for a game that has ended
  const outcome = game.outcome() as Outcome;
  let text: string;
  gameHeaders.Result = !outcome.winner ? "1/2-1/2" : outcome.winner === "white" ? "1-0" : "0-1";
  if (!outcome.winner) text = `It's a draw (${outcome.reason}).`;
  else if (outcome.winner === match!.user) text = "You won! Well played.";
  else text = "I won this time.";
  endMatch(text);
}

/** Out of time: a loss - or a draw if the other side can't possibly checkmate. */
export function onFlag(colour: Color) {
  if (!match || !clock) return;
  clock.stop();
  ground.cancelPremove();
  const other = opposite(colour);
  const draw = game.position.hasInsufficientMaterial(other);
  const you = colour === match.user;
  gameHeaders.Result = draw ? "1/2-1/2" : other === "white" ? "1-0" : "0-1";
  gameHeaders.Termination = "Time forfeit";
  set.result(draw ? "Out of time - a draw" : you ? "You ran out of time - the coach wins" : "The coach ran out of time - you win");
  const text = draw
    ? `${you ? "You" : "I"} ran out of time, but ${you ? "I" : "you"} can't checkmate with the pieces left, so it's a draw.`
    : you ? "You ran out of time, so I win this one." : "I ran out of time - you win!";
  endMatch(text);
}

/** The match is over: Play games can then be reviewed in Practice mode. */
export function endMatch(text: string) {
  const user = match?.user;
  const inCourse = !!match?.spar?.course;
  recordGame();
  clock?.stop();
  if (!game.moves[game.length - 1]?.san.includes("#")) void play("gameover"); // (checkmate has its own sound)
  set.match(null);
  set.thinking(false);
  set.canReview(mode === "play" && game.length > 0);
  refresh();
  if (inCourse && courseHooks.ended) courseHooks.ended(text);
  else showResult(text, user);
}

/** The end of a game: the result, then what next. Started from somewhere (a lesson, an
 *  opening): play again, or back there; otherwise review it (or look through it, in
 *  Practice), play again with the same settings, or Home. */
function showResult(text: string, user: Color | undefined) {
  const dialog = $<HTMLDialogElement>("result-dialog");
  const result = gameHeaders.Result;
  const won = user && ((result === "1-0" && user === "white") || (result === "0-1" && user === "black"));
  $("result-title").textContent = result === "1/2-1/2" ? "A draw" : won ? "You won" : user ? "The coach won" : "Game over";
  const moves = Math.ceil(game.length / 2);
  text = text.replace(/^You won! /, ""); // (the title says so)
  $("result-text").textContent = moves ? `${text} ${moves} move${moves === 1 ? "" : "s"}.` : text;
  const look = { label: canReview ? "Review this game" : "Look through the game", run: () => { if (canReview) onReviewGame(); } };
  const again = { label: "Play again", run: () => {
    if (lastSpar) startSpar(lastSpar, false);
    else startMatch();
    refresh();
    void maybeOpponentMove(); // if you're Black, the coach moves first
  } };
  const from = comeBack;
  const choices = from && lastSpar ? [again, { label: from.label, run: () => from.run() }, look]
    : [look, again, { label: "Choose another mode", run: () => void onHome() }];
  ["result-first", "result-second", "result-third"].forEach((id, i) => {
    const button = $<HTMLButtonElement>(id);
    button.textContent = choices[i].label;
    button.onclick = () => {
      dialog.close();
      choices[i].run();
    };
  });
  if (!dialog.open) dialog.showModal();
  $("result-first").focus();
}

/** After a Play game: switch to Practice to see the ratings and the coach. */
export function onReviewGame() {
  set.reviewTitle("");
  set.mode("practice");
  set.canReview(false);
  set.reviewing(true);
  set.currentView("stats"); // the statistics first, then the review from move 1
  set.viewPly(game.length ? 0 : null);
  startPreparing();
  refresh();
}

/** Watching a game you didn't play: the coach says "White" and "Black", not "you". */
export const watching = () => reviewing && reviewTitle !== "" && reviewSide === null;

// -- The load screen: Stockfish checks everything before the review --------------

export const PREP_MIN_MS = 1200; // long enough to see the animation once Stockfish has work to do
export const PREP_STALL_MS = 30000; // no progress for this long: show what's ready rather than wait for ever
export const PREP_MAX_MS = 90000; // ...and never longer than this, progress or not

export function startPreparing() {
  set.deepening(null);
  useDepth(reviewDepthBox.value === "deep" ? "deep" : "quick");
  restoreAnalysis();
  set.prepWorked(false);
  set.prepProgress({ key: "", since: performance.now() });
  $("prep-progress").textContent = "";
  $("prep-note").textContent = "The review opens once every move has been checked.";
  clearInterval(prepWatch);
  set.prepWatch(window.setInterval(refresh, 5000));
  set.preparing(true);
  set.preparingSince(performance.now());
  stopLoading?.();
  set.stopLoading(startLoadAnimation($("prep-stage"), $("prep-caption")));
  $("prep-screen").hidden = !!prepHooks.behind; // (Today's game: the walk-through starts at once)
}

export function stopPreparing() {
  set.preparing(false);
  clearInterval(prepWatch);
  stopLoading?.();
  set.stopLoading(null);
  $("prep-screen").hidden = true;
}

/** Once every move has its final rating (the second looks included), the
 *  load screen gives way to the statistics. */
export function drawPrep(list: (Review | undefined)[]) {
  if (!preparing) return;
  const { done, total } = analyser.progress();
  // Every move has had its quick look: the closer looks go on behind the open
  // review (settling.ts). Today's game goes through it its own way: all of it first.
  const all = done >= total && !labelsLeft() && !deepNeeded.length && !deepMoves.length;
  // (any other review opens at once, each move graded as its look comes in)
  const finished = !prepHooks.whole || (all && list.every(Boolean));
  if (!finished) {
    set.prepWorked(true);
    $("prep-progress").textContent = `Checked ${Math.min(done, total)} of ${total} positions` +
      ` · ${list.filter(Boolean).length} of ${list.length} moves rated`;
    // Stuck (no progress for a long time, or far too long): show what's ready rather than wait for ever
    const key = `${done}/${total}/${deepNeeded.length}/${deepMoves.length}/${list.filter(Boolean).length}`;
    if (key !== prepProgress.key) set.prepProgress({ key, since: performance.now() });
    // (full-strength Stockfish runs as one copy, not several: twice as long again)
    const slower = (analyser.depth === "deep" ? 4 : 1) * (analyser.wantsFull ? 2 : 1);
    const stalled = performance.now() - prepProgress.since >= PREP_STALL_MS * slower;
    const tooLong = performance.now() - preparingSince >= PREP_MAX_MS * slower;
    if (!stalled && !tooLong) return;
  }
  const wait = prepWorked ? PREP_MIN_MS - (performance.now() - preparingSince) : 0;
  if (wait > 0) {
    setTimeout(refresh, wait);
    return;
  }
  if (list.every(Boolean)) keepAnalysis();
  stopPreparing();
  beginSettling();
  if (!prepHooks.done?.()) set.currentView("stats");
  applyView();
  checkSettling();
}

/** Something that opened the review (Today's game) can take over once it's ready:
 *  true when it has chosen the view itself. */
export const prepHooks: { done?: () => boolean; behind?: boolean; whole?: boolean } = {};

// -- Games reviewed before: their analysis is kept, so they open at once -----------

export const ANALYSIS_KEY = "chess-trainer-analysis"; // { game key: SavedAnalysis }, oldest first
export const ANALYSIS_KEEP = 40; // games

/** The positions of the game on the board. */
export function gameFens(): Set<string> {
  const fens = new Set<string>();
  for (let ply = 0; ply <= game.length; ply++) fens.add(fenOf(game.positionAt(ply)));
  return fens;
}

/** A short key for the game: its positions, hashed. */
export function gameKey(): string {
  return keyOfGame(game);
}

/** The same key for any game (a game in your history, say). */
export function keyOfGame(of: Game): string {
  const fens = new Set<string>();
  for (let ply = 0; ply <= of.length; ply++) fens.add(fenOf(of.positionAt(ply)));
  let hash = 2166136261;
  const text = [...fens].join("|");
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return `g${(hash >>> 0).toString(36)}-${of.length}`;
}

export function savedAnalyses(): Record<string, SavedAnalysis> {
  try {
    return JSON.parse(localStorage.getItem(ANALYSIS_KEY) ?? "{}");
  } catch {
    return {};
  }
}

/** A game reviewed before: what Stockfish found then. */
export function restoreAnalysis() {
  if (!game.length) return;
  const saved = savedAnalyses()[analysisKey()];
  // (once full strength is here and chosen, a game looked at by Lite is looked at again)
  if (saved && (saved.full || !analyser.wantsFull)) analyser.restore(saved);
}

/** The game's key for its kept analysis: one for each depth. */
export const analysisKey = () => `${gameKey()}${analyser.depth === "deep" ? ":deep" : ""}`;

/** Look at the game at this depth from now on (forgetting the other depth's results). */
export function useDepth(depth: ReviewDepth) {
  if (analyser.depth === depth) return;
  analyser.depth = depth;
  analyser.forget();
  reviewCache.clear();
}

/** Keep this game's analysis (the most recent games only). */
export function keepAnalysis() {
  if (!game.length) return;
  keepAnalysisOf(game, analyser, analysisKey());
}

/** The depth a review is done at (Settings). */
export const wantedDepth = (): ReviewDepth => (reviewDepthBox.value === "deep" ? "deep" : "quick");

/** The key a game's analysis is kept under, at this depth. */
export const analysisKeyOf = (of: Game, depth: ReviewDepth) => `${keyOfGame(of)}${depth === "deep" ? ":deep" : ""}`;

/** Keep a game's analysis, from any Stockfish (Today's game, looked at ahead of time). */
export function keepAnalysisOf(of: Game, from: Analyser, key: string) {
  const all = savedAnalyses();
  delete all[key];
  // the game's positions, and the ones after each best (and second best) move, which the ratings use too
  const fens = new Set<string>();
  for (let ply = 0; ply <= of.length; ply++) fens.add(fenOf(of.positionAt(ply)));
  for (let ply = 0; ply <= of.length; ply++) {
    const position = of.positionAt(ply);
    const other = passed(position); // (had you passed: asked for your quiet slips)
    if (other) fens.add(fenOf(other));
    const found = from.evals.get(fenOf(position));
    // (the two futures of a slip nothing simpler explains)
    const played = ply < of.length ? of.moves[ply].move as NormalMove : undefined;
    if (found?.best && played && position.isLegal(found.best)) for (const p of Object.values(questions(position, played, found.best, from.evals.get(fenOf(of.positionAt(ply + 1)))?.best, from.evals.get(fenOf(positionAfter(position, found.best)))?.best))) if (p && from.evals.has(fenOf(p))) fens.add(fenOf(p));
    for (const move of [found?.best, found?.second]) if (move && position.isLegal(move)) fens.add(fenOf(positionAfter(position, move)));
  }
  all[key] = from.save(fens);
  const keys = Object.keys(all);
  for (const old of keys.slice(0, Math.max(0, keys.length - ANALYSIS_KEEP))) delete all[old];
  try {
    localStorage.setItem(ANALYSIS_KEY, JSON.stringify(all));
  } catch {
    // storage full or blocked: the game just takes a moment to check next time
  }
}


/** The move ratings with the opening's known moves rated Book, as the board's badges show them. */
export function withBook(list: (Review | undefined)[]): (Review | undefined)[] {
  const info = openingInfo();
  return list.map((review, i) => (review && info[i]?.book ? { ...review, rating: "Book" } : review));
}

/** From the statistics: the next move of this grade by this side, on the board, explained. */
export function jumpToGrade(colour: Color, grade: string, list: (Review | undefined)[]) {
  const plies = list.flatMap((review, i) => (review?.rating === grade && game.moverOf(i + 1) === colour ? [i + 1] : []));
  if (!plies.length) return;
  const key = `${colour}:${grade}`;
  if (gradeJump.key !== key) set.gradeJump({ key, next: 0 });
  const ply = plies[gradeJump.next % plies.length];
  gradeJump.next++;
  jumpToMove(ply, list[ply - 1]!);
}

/** To one move of the review: the position before it first, then the move
 *  plays in with its explanation. */
export function jumpToMove(ply: number, review: Review) {
  set.currentView("board");
  set.stepper(null);
  goTo(ply - 1);
  set.silentJump(true);
  set.fromStats(true);
  refresh();
  setTimeout(() => {
    if (silentJump && currentPly() === ply - 1 && !stepper) explainMove(ply, review);
  }, GRADE_JUMP_PAUSE);
}

export const GRADE_JUMP_PAUSE = 1000; // ms on the position before the move

/** The bar back to the statistics, while you're on the board after a jump. */
export function drawStatsBack() {
  if (!reviewing) set.fromStats(false); // (the review bar's Summary is the way back now)
}

export function backToStats() {
  set.fromStats(false);
  set.silentJump(false);
  set.stepper(null);
  set.currentView("stats");
  refresh();
}

/** Start going through the game, from the first move. */
export function startReview() {
  set.currentView("board");
  set.stepper(null);
  goTo(0);
}

export async function onResign() {
  if (!match) return;
  if (!(await message("Resign?", "Are you sure you want to resign this game?", true))) return;
  set.result("You resigned - the coach wins");
  gameHeaders.Result = match.user === "white" ? "0-1" : "1-0";
  gameHeaders.Termination = `${match.user === "white" ? "White" : "Black"} resigns`;
  endMatch("You resigned.");
}
