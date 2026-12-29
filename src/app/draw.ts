// Drawing everything

import { drawHunt } from "./whereWrong";
import type { DrawShape } from "@lichess-org/chessground/draw";
import type { Key } from "@lichess-org/chessground/types";
import { drawPlayOut } from "./playOut";
import { Chess } from "chessops/chess";
import { chessgroundDests } from "chessops/compat";
import { makeBoardFen } from "chessops/fen";
import type { NormalMove } from "chessops/types";
import { makeSquare, makeUci, parseSquare } from "chessops/util";

import { RATING_COLOUR, badgeSvg } from "../badge";
import { isCastling, afterMove as positionAfter } from "../coach";
import { demoFor } from "../demos";
import { syncDropdowns } from "../dropdown";
import { drawTodayHead } from "./todayGame";
import {
  ARROWS_AT_ONCE, BRILLIANT_ARROW, DEVIATE_ARROW, GUESS_ARROW, OPPONENT_ARROW, THREAT_ARROW, YOUR_ARROW, analyser,
  base, bendKnightArrows, brilliantShown, currentPly, evalOn, ground, insights, markThreats, previewPlan, quizLinePositions,
  quizWaiting, ratingsOn, shown, tidyState,
} from "../main";
import type { OpeningPlan } from "../openingPlan";
import type { OpeningInfo } from "../openings";
import { FALL_ANGLES, fallenKing } from "../pieces";
import { type Review, fenOf, formatScore, isDrawnPosition } from "../review";

import {
  applyView, drawButtons, drawCoach, drawCoachFace, drawMoveStrip, drawTurn, listener, pointShapes, stepperShapes,
  WORTH_SHOWING, boardSaid, insteadShown, showingBest,
} from "./coach";
import {
  $, coachPanel, demoPanel, evalBar, modeTitle, planModeRow, reviewArea, showDemoButton, undoButton,
} from "./dom";
import { drawMomentsBar } from "./keyMoments";
import { checkSettling } from "./settling";
import { drawPrep, drawStatsBack } from "./matches";
import { drawWhatIf, movableColour, premoveColour } from "./moves";
import { checkDeeper, demoShapes, drawDemo, drawDrillSetup, drillShapes, practiceShapes } from "./openingDemos";
import { clockShouldPause, drawClocks, drawMoveList, drawPlayerBars, drawReview } from "./playerBars";
import { analysisReview, moveReviews, openingInfo, requestEval, reviewPly } from "./ratings";
import { lastReviews, reviewing,
  orientation, analysis, clock, demo, drill, editor, fall, game, lastFraction, match, mode, practice, preview,
  puzzle, quiz, replaying, set, stepper, viewPly,
} from "./state";
import { planModeOf } from "./strategyCoach";
import { drawEditor, puzzleShapes } from "./train";

export function refresh() {
  tidyState();
  const reviews = moveReviews();
  requestEval(); // (before drawing, so the review's progress line is current)
  checkDeeper(reviews); // (and so a finished deeper look shows as finished)
  const info = openingInfo();
  applyMode();
  drawBoard(reviews, info);
  drawPlayerBars();
  clock?.setPaused(clockShouldPause());
  drawClocks();
  drawEvalBar();
  drawMoveList(reviews, info);
  drawReview(reviews, info);
  drawTodayHead(); // (first: the coach's words are measured in the room it leaves)
  const was = boardSaid()?.position;
  drawCoachFace(reviews);
  if (boardSaid()?.position !== was) { // (what the coach says now has a board of its own)
    drawBoard(reviews, info);
    drawPlayerBars();
    drawEvalBar();
  }
  drawShapes();
  drawEditor();
  drawDrillSetup();
  drawWhatIf();
  drawMoveStrip(reviews, info);
  syncDropdowns();
  applyView();
  drawTurn();
  drawButtons();
  drawCoach();
  drawDemo();
  drawPrep(reviews);
  checkSettling();
  drawStatsBack();
  drawMomentsBar();
  drawHunt();
  drawPlayOut();
}

/** Show the parts of the page that belong to the current mode. */
export function applyMode() {
  const practice = mode === "practice";
  document.body.classList.toggle("practice", practice);
  modeTitle.textContent = practice ? "Practice" : "Play";
  for (const element of [coachPanel, reviewArea]) element.hidden = !practice || demo !== null;
  undoButton.hidden = !practice || demo !== null || !match;
  demoPanel.hidden = demo === null;
  if (demo) modeTitle.textContent = "Opening demo";
  showDemoButton.hidden = !(practice && match?.myOpening && demoFor(match.myOpening.name));
  planModeRow.hidden = !(practice && match?.myOpening);
  $("eval-check-label").hidden = !practice;
  evalBar.hidden = !evalOn();
  document.body.classList.toggle("course-game", !!match?.spar?.course); // (no eval bar, room for the nudge)
}

/** Where an arrow for a move ends: for castling, on the king's square. */
export function arrowEnd(position: Chess, move: NormalMove): Key {
  if (isCastling(position, move)) return makeSquare((move.from & ~7) + (move.to > move.from ? 6 : 2)) as Key;
  return makeSquare(move.to) as Key;
}

/** The coach's arrows: Stockfish's line (numbered), the threat, your quiz guess. */
/** During a replay: the move just played, as an arrow. */
export function replayShapes(): DrawShape[] {
  const ply = currentPly();
  if (!replaying || !ply || analysis) return [];
  const before = game.positionAt(ply - 1);
  const move = game.moves[ply - 1].move;
  const mine = before.turn === (listener() ?? orientation);
  return [{ orig: makeSquare(move.from) as Key, dest: arrowEnd(before, move), brush: mine ? "you" : "them" }];
}

export function arrowShapes(): DrawShape[] {
  const insight = insights.get(fenOf(base())) ?? {};
  const hidden = quiz !== null && !quiz.answered; // no spoilers
  const shapes: DrawShape[] = [];
  if (insight.plan && !hidden) {
    // The next few moves of the line from where you are in it
    const first = preview?.step ?? 0;
    const you = base().turn;
    const choices = planModeOf(insight.plan) === "best" ? [] : (insight.plan as OpeningPlan).choices;
    insight.plan.steps.slice(first, first + ARROWS_AT_ONCE).forEach((step, i) => {
      const before = insight.plan!.positions[first + i];
      const choice = choices[first + i];
      const deviating = step.side === you && choice?.kind === "deviate";
      const brush = step.side !== you ? "them" : deviating ? "deviate" : "you";
      const fill = step.side !== you ? OPPONENT_ARROW : deviating ? DEVIATE_ARROW : YOUR_ARROW;
      shapes.push({
        orig: makeSquare(step.move.from) as Key,
        dest: arrowEnd(before, step.move),
        brush,
        label: { text: String(step.number), fill },
      });
      // Your next move: where the opening plan differs from Stockfish's own choice, show that too
      if (i === 0 && step.side === you && choice && makeUci(choice.best) !== makeUci(step.move)) {
        shapes.push({ orig: makeSquare(choice.best.from) as Key, dest: arrowEnd(before, choice.best), brush: "best" });
      }
    });
  }
  if (insight.brilliant?.found && insight.brilliant.move && brilliantShown.has(fenOf(base())) && !hidden && !preview) {
    shapes.push({
      orig: makeSquare(insight.brilliant.move.from) as Key,
      dest: arrowEnd(base(), insight.brilliant.move),
      brush: "brilliant",
      label: { text: "!!", fill: BRILLIANT_ARROW },
    });
  }
  const threat = insight.threat;
  if (threat?.threatMove && threat.passed && !hidden && !preview) {
    shapes.push({
      orig: makeSquare(threat.threatMove.from) as Key,
      dest: arrowEnd(threat.passed, threat.threatMove),
      brush: "threat",
      label: { text: "!", fill: THREAT_ARROW },
    });
  }
  if (quiz?.answered && quiz.guess && quiz.threat?.passed && makeUci(quiz.guess) !== makeUci(quiz.threat.threatMove!)) {
    shapes.push({
      orig: makeSquare(quiz.guess.from) as Key,
      dest: arrowEnd(quiz.threat.passed, quiz.guess),
      brush: "guess",
      label: { text: "?", fill: GUESS_ARROW },
    });
    const reply = quiz.explanation?.reply;
    if (reply && !quiz.lineStep) {
      const afterGuess = positionAfter(quiz.threat.passed, quiz.guess);
      shapes.push({ orig: makeSquare(reply.from) as Key, dest: arrowEnd(afterGuess, reply), brush: "you" });
    }
  }
  return shapes;
}

/** The rating badge on the piece that made the move being reviewed. */
export function badgeShapes(reviews: (Review | undefined)[], info: OpeningInfo[]): DrawShape[] {
  const better = showingBest();
  if (better && !preview) return [{ orig: arrowEnd(game.positionAt(currentPly() - 1), better), customSvg: { html: badgeSvg("Best") } }];
  if (preview || !ratingsOn() || insteadShown()) return [];
  let rating: string;
  let square: string;
  if (analysis) {
    const review = analysisReview();
    if (!review) return [];
    square = analysis.line.moves[analysis.line.length - 1].to;
    rating = review.symbol === "#" ? "Checkmate" : review.rating;
  } else {
    const ply = reviewPly();
    if (ply === 0) return [];
    square = game.moves[ply - 1].to;
    const piece = shown().board.get(parseSquare(square)!);
    if (!piece || piece.color !== game.moverOf(ply)) return []; // that piece has since been captured
    const review = reviews[ply - 1];
    if (info[ply - 1]?.book) rating = "Book";
    else if (review) rating = review.symbol === "#" ? "Checkmate" : review.rating;
    else return [];
  }
  return [{ orig: square as Key, customSvg: { html: badgeSvg(rating) } }];
}

/** The move that leads from one position to the next, as its from and to
 *  squares; undefined when they aren't one move apart. */
function moveBetween(from: Chess, to: Chess): [Key, Key] | undefined {
  const wanted = makeBoardFen(to.board);
  if (from.turn === to.turn) return undefined;
  for (const [square, dests] of from.allDests()) {
    for (const dest of dests) {
      const move: NormalMove = { from: square, to: dest };
      const promote = from.board.get(square)?.role === "pawn" && (dest >> 3 === 0 || dest >> 3 === 7);
      const tried = positionAfter(from, promote ? { ...move, promotion: "queen" } : move);
      if (makeBoardFen(tried.board) === wanted) return [makeSquare(square) as Key, arrowEnd(from, move)];
    }
  }
  return undefined;
}

// A card page that plays its move in: the position before it shows first, then
// the move is made on the board (so you see the piece go)
let playIn: { frame: object; done: boolean } | undefined;

/** The arrows and badges for the board as it stands: worked out after the coach
 *  has spoken (its main point is drawn with the words that say it). */
let boardShapes: () => DrawShape[] = () => [];
function drawShapes() {
  ground.setAutoShapes(bendKnightArrows(markThreats(boardShapes())));
}

/** On a reviewed move: its badge, the arrows you asked for, else the coach's main point. */
function reviewShapes(reviews: (Review | undefined)[], info: OpeningInfo[]): DrawShape[] {
  const asked = [...arrowShapes(), ...replayShapes()];
  return [...(asked.length || preview ? asked : pointShapes()), ...badgeShapes(reviews, info)]; // (the badge on top)
}

export function drawBoard(reviews: (Review | undefined)[], info: OpeningInfo[]) {
  let position = shown();
  let playingIn = false; // (the arrows come once the move is made)
  if (!stepper?.frames) playIn = undefined;
  let last: [Key, Key] | undefined;
  const plan = previewPlan();
  const quizLine = quizLinePositions();
  if (stepper?.frames) {
    // the from and to squares of the move this page shows (one move on from the page before, or the game)
    const frame = stepper.frames[stepper.step - 1];
    const page = frame?.position;
    const previous = stepper.step > 1 ? stepper.frames[stepper.step - 2].position : base();
    // (a page back in time names its own move: their move before it, say)
    last = frame?.last ? [makeSquare(frame.last.from) as Key, makeSquare(frame.last.to) as Key] : page ? moveBetween(previous, page) : undefined;
    if (frame?.from) {
      if (playIn?.frame !== frame) {
        const shownFrame = { frame, done: false };
        playIn = shownFrame;
        setTimeout(() => {
          if (playIn !== shownFrame) return;
          shownFrame.done = true;
          refresh();
        }, 700);
      }
      if (!playIn!.done) {
        position = frame.from;
        last = undefined;
        playingIn = true;
      }
    } else playIn = undefined;
  } else if (stepper && stepper.step > 0) {
    const move = stepper.moves[stepper.step - 1];
    last = [makeSquare(move.from) as Key, arrowEnd(stepper.positions[stepper.step - 1], move)];
  } else if (quizLine && quiz?.lineStep) {
    const move = quiz.explanation!.line[quiz.lineStep - 1];
    last = [makeSquare(move.from) as Key, arrowEnd(quizLine[quiz.lineStep - 1], move)];
  } else if (plan && preview) {
    const step = plan.steps[preview.step - 1];
    last = [makeSquare(step.move.from) as Key, arrowEnd(plan.positions[preview.step - 1], step.move)];
  } else if (boardSaid()) {
    const said = boardSaid()!;
    last = said.last && said.from ? [makeSquare(said.last.from) as Key, arrowEnd(said.from, said.last)] : undefined;
  } else if (analysis && analysis.line.length) {
    const played = analysis.line.moves[analysis.line.length - 1];
    last = [played.from as Key, played.to as Key];
  } else if (!analysis && currentPly() > 0) {
    const played = game.moves[currentPly() - 1];
    last = [played.from as Key, played.to as Key];
  }
  const colour = movableColour();
  const premoving = colour ? undefined : premoveColour(); // your move set up while the coach thinks
  const movesFrom = quizWaiting() ? quiz!.threat!.passed! : position;
  boardShapes = () => (playingIn || rolling ? [] : stepper ? stepperShapes() : drill ? drillShapes() : practice ? practiceShapes() : puzzle ? puzzleShapes() : editor ? [] : demo ? demoShapes() : reviewShapes(reviews, info));
  if (editor || demo?.intro) last = undefined;
  const before = !playingIn && !stepper && !quizLine && !(plan && preview) && !analysis && !editor && !demo ? boardSaid()?.from ?? (currentPly() > 0 && !boardSaid() ? game.positionAt(currentPly() - 1) : undefined) : undefined;
  if (rollBack(position, before)) {
    position = before!;
    last = undefined;
  }
  ground.set({
    fen: fenOf(position),
    orientation,
    turnColor: quizWaiting() ? quiz!.threat!.them : position.turn,
    lastMove: last,
    check: quizWaiting() ? false : position.isCheck(),
    movable: editor && !editor.pick
      ? { color: "both", free: true, showDests: false }
      : { color: rolling ? undefined : colour ?? premoving, free: false, showDests: true, dests: colour ? chessgroundDests(movesFrom) : new Map() },
    premovable: { enabled: !!premoving || (!!colour && !!clock && mode === "play" && !!match) },
    draggable: { deleteOnDropOff: !!editor && !editor.pick },
  });
  // In analysis the board gets a blue frame, so it's clear the moves aren't the game
  $("board").classList.toggle("analysis", analysis !== null);
  drawFallingKing(position);
}

/** From one move to another from the same position (the better move, or your own again): the first is taken back, a
 *  short beat, then the other is played. True while it's being taken back (the board shows `from`). */
const ROLL_BACK_MS = 420; // (the slide back is 220 of it)
let onBoard: { fen: string; from?: string } = { fen: "" };
let rolling = 0;
function rollBack(position: Chess, from: Chess | undefined): boolean {
  const next = { fen: fenOf(position), from: from && fenOf(from) };
  const was = onBoard;
  onBoard = next;
  if (rolling && next.from === was.from) return true; // (on its way: whichever is wanted by then is played)
  window.clearTimeout(rolling);
  rolling = 0;
  if (!ground.state.animation.enabled || !next.from || next.from !== was.from || next.fen === was.fen) return false;
  rolling = window.setTimeout(() => {
    rolling = 0;
    refresh();
  }, ROLL_BACK_MS);
  return true;
}

// -- The checkmated king falls over ---------------------------------------------

export const FALL_PAUSE_MS = 180; // a short pause before it topples
export const FALL_SPEED_MS = 45; // time between pictures
export const fallStyle = document.createElement("style");
document.head.append(fallStyle);

export function drawFallingKing(position: Chess) {
  if (!position.isCheckmate()) {
    if (fall) clearTimeout(fall.timer);
    set.fall(null);
    fallStyle.textContent = "";
    return;
  }
  const fen = fenOf(position);
  if (fall?.fen === fen) return; // already falling (or fallen)
  if (fall) clearTimeout(fall.timer);
  const falling: NonNullable<typeof fall> = { fen, colour: position.turn, step: 0 };
  set.fall(falling);
  showFallFrame();
  falling.timer = window.setTimeout(advanceFall, FALL_PAUSE_MS);
}

export function advanceFall() {
  if (!fall || fall.step >= FALL_ANGLES.length - 1) return;
  fall.step++;
  showFallFrame();
  fall.timer = window.setTimeout(advanceFall, FALL_SPEED_MS);
}

export function showFallFrame() {
  if (!fall) return;
  const url = fallenKing(fall.colour, FALL_ANGLES[fall.step]);
  // (more specific than the normal piece pictures, so it wins; the game board only: a lesson has a board of its own)
  fallStyle.textContent = url ? `#board cg-board piece.king.${fall.colour} { background-image: url("${url}"); }` : "";
}

/** A slip on the board: what it cost, as a slice of the bar in the grade's colour. */
function drawCost(now: number | undefined) {
  const slice = evalBar.querySelector<HTMLElement>(".eval-cost")!;
  const ply = currentPly();
  const review = reviewing && !analysis && !preview && !stepper && ply ? lastReviews[ply - 1] : undefined;
  const was = review && WORTH_SHOWING.has(review.rating) && !openingInfo()[ply - 1]?.book ? analyser.from(game.positionAt(ply - 1))?.score : undefined;
  slice.hidden = !was || now === undefined;
  if (!was || now === undefined) return;
  const before = was.mate !== undefined ? (was.mate > 0 ? 1 : 0) : 1 / (1 + Math.exp(-0.00368208 * was.cp));
  slice.style.setProperty("--from", `${Math.min(before, now) * 100}%`);
  slice.style.setProperty("--size", `${Math.abs(before - now) * 100}%`);
  slice.style.background = RATING_COLOUR[review!.rating];
}

/** Stockfish's verdict on the position on screen, as White's share of the bar. */
export function drawEvalBar() {
  if (!evalOn()) return;
  const position = shown();
  let fraction: number | undefined;
  let label = "";
  if (position.isCheckmate()) {
    [fraction, label] = position.turn === "black" ? [1, "1-0"] : [0, "0-1"];
  } else if (isDrawnPosition(position) || (!analysis && !preview && viewPly === null && game.outcome())) {
    [fraction, label] = [0.5, "½"];
  } else {
    // (while Stockfish is still looking: its score so far, so the bar moves at once)
    // (a best move the coach is showing: worth what the position before it is)
    const from = boardSaid()?.worth ?? boardSaid()?.from;
    const score = analyser.evals.get(fenOf(position))?.score ?? (from && analyser.evals.get(fenOf(from))?.score) ?? analyser.earlyScore(fenOf(position));
    if (score?.mate !== undefined) {
      [fraction, label] = [score.mate > 0 ? 1 : 0, `M${Math.abs(score.mate)}`];
    } else if (score) {
      // Same formula lichess uses: the bar moves a lot for the first few pawns
      fraction = 1 / (1 + Math.exp(-0.00368208 * score.cp));
      label = formatScore(score);
    }
  }
  if (fraction === undefined) [fraction, label] = [lastFraction, "..."];
  const other = boardSaid(); // (their reply to your move is still about your move; the better move isn't)
  drawCost(other && (!other.from || fenOf(other.from) !== fenOf(game.positionAt(currentPly()))) ? undefined : fraction);
  set.lastFraction(fraction);
  // White's share sits on White's side of the board
  evalBar.classList.toggle("flipped", orientation === "black");
  evalBar.style.setProperty("--white", `${fraction * 100}%`);
  const tag = evalBar.querySelector<HTMLElement>(".eval-label")!;
  tag.textContent = label;
  tag.classList.toggle("on-white", fraction >= 0.5);
}
