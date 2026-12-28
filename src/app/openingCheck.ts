// The review's opening card: the opening you meant to play (from Settings >
// Repertoire, or chosen for this game), whether you kept to it in the first
// 12 moves, and - when you left it - whether that was a drift to practise or
// something your opponent forced (Stockfish decides which).

import type { Chess } from "chessops/chess";
import type { Color, NormalMove } from "chessops/types";
import { makeSquare, makeUci } from "chessops/util";

import { divide } from "../accuracy";
import { fenOf, winningChance } from "../review";
import { analyser, coachAnalysis, gameMoves } from "../main";
import { gameStory } from "../openingStory";
import { adviceAt } from "../sidelines";
import { type Phase, THEME_WORDS, chanceOf, planGameOf } from "../plan";
import { OPENING_PLIES } from "../repertoire";
import { moveReviews } from "./ratings";
import { addMistakes, loadMistakes } from "../mistakes";
import { type Goal, type Opening, firstMoveOf, goalWords, isBreak, isStartPosition, setupLeft, stepWords, systemFor } from "../openings";
import {
  type BreakJudgement, type DriftJudgement, type OpeningCheck, breakWords, checkOpening, intendedOpening, judgeBreak, judgeDrift, openingsForSlot, setGamePlan,
  slotOf,
} from "../repertoire";

import { element, listener, reviewComeBack } from "./coach";
import { gameKey, watching } from "./matches";
import { goTo } from "./moves";
import { refresh } from "./draw";
import { startPractice } from "./openingDemos";
import { game, gameHeaders, set } from "./state";

// Stockfish's word on each game's drift, by game and opening
const judged = new Map<string, DriftJudgement | "checking">();
// ...and on the pawn break that never came
const breaks = new Map<string, BreakJudgement | "checking">();

const ROLE_WORDS: Record<string, string> = { pawn: "pawn", knight: "knight", bishop: "bishop", rook: "rook", queen: "queen", king: "king" };

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "knight to d7", "castle" */
function moveWords(before: Chess, move: NormalMove): string {
  const piece = before.board.get(move.from);
  if (piece?.role === "king" && Math.abs((move.from % 8) - (move.to % 8)) > 1) return "castle";
  if (piece?.role === "king" && before.board.get(move.to)?.role === "rook" && before.board.get(move.to)?.color === piece.color) return "castle";
  return `${ROLE_WORDS[piece?.role ?? "pawn"]} to ${makeSquare(move.to)}`;
}

/** The card, or null when the game has no opening of yours to judge. */
export function openingCheckCard(redraw: () => void): HTMLElement | null {
  const colour = watching() ? null : listener();
  if (!colour || game.length < 6 || !isStartPosition(game.positionAt(0))) return null;
  const first = firstMoveOf(game.positionAt(0), gameMoves());
  const key = gameKey();
  const positions = Array.from({ length: game.length + 1 }, (_, ply) => game.positionAt(ply));
  const opening = intendedOpening(colour, first, gameHeaders.Date, key, undefined, undefined, positions);
  const card = element("div", "stats-card opening-check");
  const head = element("div", "oc-head");
  const name = element("span", "oc-name");
  name.append(element("span", "oc-label", "Your opening: "), element("b", "", opening ? opening.name : "not set"));
  head.append(name);
  const change = element("button", "oc-change", "Change");
  change.type = "button";
  change.addEventListener("click", () => {
    card.replaceChildren(choiceRow(colour, first, key, redraw));
  });
  if (!opening) {
    head.append(change);
    card.append(head, element("p", "oc-say", "Which opening were you trying? Choose it, or set your openings in Training, under My repertoire."));
    return card;
  }
  const check = checkOpening(positions, colour, opening, first);
  if (check.drift) head.append(element("span", "oc-tag", `Turned into a ${check.drift.into}`));
  head.append(change);
  card.append(head);

  // What the coach says
  const say = element("p", "oc-say");
  const verdict = check.drift ? judgement(check, positions, key, redraw) : undefined;
  const onlyBreak = !check.drift && check.missing.length === 1 && isBreak(check.missing[0]);
  const onBreak = onlyBreak ? breakJudgement(check, positions, key, redraw) : undefined;
  say.textContent = (onBreak && onBreak !== "checking" && breakWords(check.system.label, onBreak)) || coachWords(check, positions, verdict);
  card.append(say);

  // The setup, ticked off
  const list = element("ul", "oc-goals");
  for (const goal of check.system.setup) {
    const done = check.reached.includes(goal);
    // (a pawn break is only a miss when it was the move to play)
    const wait = !done && isBreak(goal) && !(onBreak && onBreak !== "checking" && onBreak.kind === "moment");
    const item = element("li", done ? "done" : wait ? "wait" : "todo");
    item.append(element("span", "oc-mark", done ? "✓" : wait ? "–" : "✗"), document.createTextNode(capital(stepWords(goal))));
    list.append(item);
  }
  card.append(element("p", "oc-list-title", `${opening.name} setup by move 12`), list);
  if (check.drift) {
    const off = element("p", "oc-off");
    off.append(element("span", "oc-mark", "✗"),
      document.createTextNode(`Not in the ${check.system.label}: ${goalWords(check.drift.goal)} (move ${Math.ceil(check.drift.ply / 2)})`));
    card.append(off);
  }

  // What you can do with it
  if (check.drift) {
    const buttons = element("div", "oc-buttons");
    const show = element("button", "oc-show", "Show me");
    show.type = "button";
    show.addEventListener("click", () => {
      set.currentView("board");
      set.stepper(null);
      goTo(check.drift!.ply);
      refresh();
    });
    buttons.append(show);
    if (verdict && verdict !== "checking" && verdict.kind === "drift" && verdict.setupMove) {
      const practise = element("button", "oc-practise accent", "Practise this position");
      practise.type = "button";
      const before = positions[check.drift.ply - 1];
      const best = verdict.setupMove;
      practise.addEventListener("click", () => {
        const played = game.moves[check.drift!.ply - 1]?.move;
        addMistakes([{
          fen: fenOf(before), best: makeUci(best), played: played ? makeUci(played) : undefined,
          line: { start: game.fenAt(0), moves: game.moves.slice(0, check.drift!.ply - 1).map((m) => makeUci(m.move)) },
          kind: "miss", phase: "opening", source: `your ${opening.name}`,
        }]);
        const mistake = loadMistakes().find((m) => m.fen === fenOf(before) && m.best === makeUci(best));
        if (!mistake) return;
        const back = reviewComeBack();
        // (a position saved before keeps your game's move from now on too)
        const then = game.moves.slice(check.drift!.ply, check.drift!.ply + 10).map((m) => makeUci(m.move));
        startPractice([{ ...mistake, played: mistake.played ?? (played ? makeUci(played) : undefined), then }], `Your ${opening.name}`, {});
        set.comeBack(back);
        refresh();
      });
      buttons.append(practise);
    }
    const meant = element("button", "oc-meant link-button", `I meant a ${check.drift.into}`);
    meant.type = "button";
    meant.addEventListener("click", () => {
      setGamePlan(key, check.drift!.into);
      redraw();
    });
    card.append(buttons, meant);
  }
  const side = sidelinePart(positions, colour, opening);
  if (side) card.append(side);
  const story = gameStoryPart(positions, colour, opening);
  if (story) card.append(story);
  return card;
}

/** Where they left your line, when My openings has already checked that
 *  position: keep your opening (in which order) or switch to another setup. */
function sidelinePart(positions: Chess[], colour: Color, opening: Opening): HTMLElement | null {
  for (let ply = 1; ply <= Math.min(8, positions.length - 1); ply++) {
    if (positions[ply].turn !== colour) continue; // after a move of theirs
    const advice = adviceAt(fenOf(positions[ply]), opening.name);
    if (!advice) continue;
    const box = element("div", "oc-side");
    const their = game.moves[ply - 1];
    const words = their ? capital(moveWords(positions[ply - 1], their.move)) : "";
    const tag = advice.kind === "switch" ? `Switch to your ${advice.opening}` : `Keep the ${advice.opening}`;
    box.append(element("p", "oc-list-title", `They left your line: move ${Math.ceil(ply / 2)}, ${words.toLowerCase()}`));
    const tags = element("div", "mo-side-tags");
    tags.append(element("span", `mo-tag ${advice.kind}`, tag), element("span", "mo-tag checked", "✓ Stockfish-checked"));
    box.append(tags, element("p", "oc-say", advice.words));
    const practise = element("button", "oc-practise", advice.kind === "switch" ? "Practise the switch" : "Practise it");
    practise.type = "button";
    practise.addEventListener("click", () => {
      const before = positions[ply];
      const best = advice.pick.moves[0];
      addMistakes([{
        fen: fenOf(before), best, line: { start: game.fenAt(0), moves: game.moves.slice(0, ply).map((m) => makeUci(m.move)) },
        kind: "drill", phase: "opening", source: `your ${opening.name}`,
      }]);
      const mistake = loadMistakes().find((m) => m.fen === fenOf(before) && m.best === best);
      if (!mistake) return;
      const plan = advice.pick.words.join(", ");
      const cue = advice.kind === "switch"
        ? `Against ${words.toLowerCase()}, switch to your ${advice.opening} setup: ${plan}. Play the first move.`
        : `Against ${words.toLowerCase()}, keep your ${advice.opening} in this order: ${plan}. Play the first move.`;
      const back = reviewComeBack();
      startPractice([{ ...mistake, cue }], advice.kind === "switch" ? `Switch to your ${advice.opening}` : `Your ${advice.opening}`, {});
      set.comeBack(back);
      refresh();
    });
    box.append(practise);
    return box;
  }
  return null;
}

// -- This game's story: setup in, kept to it when you shouldn't have, where it fell apart --

/** Practise a position from this game (then play it out), coming back to the review. */
function practiseFrom(ply: number, best: string, source: string, title: string) {
  const before = game.positionAt(ply);
  const played = game.moves[ply]?.move;
  addMistakes([{
    fen: fenOf(before), best, played: played ? makeUci(played) : undefined,
    line: { start: game.fenAt(0), moves: game.moves.slice(0, ply).map((m) => makeUci(m.move)) },
    kind: "miss", phase: ply < OPENING_PLIES ? "opening" : "middlegame", source,
  }]);
  const mistake = loadMistakes().find((m) => m.fen === fenOf(before) && m.best === best);
  if (!mistake) return;
  const back = reviewComeBack();
  const then = game.moves.slice(ply + 1, ply + 11).map((m) => makeUci(m.move));
  startPractice([{ ...mistake, played: mistake.played ?? (played ? makeUci(played) : undefined), then }], title, {});
  set.comeBack(back);
  refresh();
}

function gameStoryPart(positions: Chess[], colour: Color, opening: Opening): HTMLElement | null {
  // (once the review has looked at every move)
  const ratings = moveReviews();
  if (ratings.length < game.length || ratings.some((r) => !r)) return null;
  const evals = analyser.evals;
  const chances = positions.map((position) => {
    if (position.isCheckmate()) return position.turn === colour ? 0 : 100;
    const chance = chanceOf(evals.get(fenOf(position))?.score, colour);
    return chance === undefined ? -1 : Math.round(chance);
  });
  const best: Record<number, string> = {};
  positions.forEach((position, ply) => {
    const move = evals.get(fenOf(position))?.best;
    if (position.turn === colour && move && position.isLegal(move)) best[ply] = makeUci(move);
  });
  const division = divide(positions);
  const phaseOf = (ply: number) => (division.middle === undefined || ply < division.middle ? "opening"
    : division.end !== undefined && division.end <= ply ? "endgame" : "middlegame") as Phase;
  const result = gameHeaders.Result === "1/2-1/2" ? "draw" : (gameHeaders.Result === "1-0") === (colour === "white") ? "win" : "loss";
  const { game: planned } = planGameOf("review", colour, result, positions, game.moves.map((m) => m.move as NormalMove),
    game.moves.map((m) => m.san), evals, ratings, phaseOf);
  const slips = planned.slips.map((s) => ({ ply: s.ply, theme: s.theme, phase: s.phase, drop: s.drop }));
  const story = gameStory(positions, game.moves.map((m) => m.san), colour, opening, chances, best, slips);
  if (!story.setup && !story.kept && !story.fell) return null;
  const box = element("div", "oc-story");
  box.append(element("p", "oc-list-title", `Your ${opening.name} in this game`));
  const event = (kind: string, mark: string, title: string, text: string, button?: [string, () => void]) => {
    const row = element("div", `oc-event ${kind}`);
    const body = element("span", "");
    body.append(element("b", "", title), element("small", "", text));
    if (button) {
      const go = element("button", "oc-event-go", button[0]);
      go.type = "button";
      go.addEventListener("click", button[1]);
      body.append(go);
    }
    row.append(element("span", "oc-mark", mark), body);
    box.append(row);
  };
  const setup = story.setup;
  if (setup && setup.met === setup.of) event("good", "✓", `Setup complete by move ${setup.move}`, `All of the ${opening.name} setup was on the board.`);
  else if (setup && setup.met === setup.of - 1 && systemFor(opening, firstMoveOf(positions[0], gameMoves())).setup.some(isBreak)) event("good", "✓", `Setup in place by move ${setup.move}`, "Everything but the pawn break, which comes after it.");
  else if (setup) event(setup.met * 2 >= setup.of ? "good" : "todo", setup.met * 2 >= setup.of ? "✓" : "–", `Most of your setup by move ${setup.move}`,
    `${setup.met} of the ${setup.of} ${opening.name} setup moves were on the board.`);
  if (story.kept) {
    const kept = story.kept;
    event("kept", "!", `Move ${(kept.ply >> 1) + 1}: you kept to the setup when you should have changed course`,
      `${capital(kept.played)} was your setup move, but ${kept.better} was stronger here.`,
      ["Practise this", () => practiseFrom(kept.ply, kept.best, `your ${opening.name}`, `Your ${opening.name}`)]);
  }
  if (story.fell) {
    const fell = story.fell;
    const ply = fell.ply - 1; // your move that turned it
    const move = (ply >> 1) + 1;
    const where = fell.phase === "opening" ? "Still in the opening" : fell.phase === "endgame" ? "In the endgame" : "A middlegame moment";
    const top = best[ply];
    event("fell", "✕", `Move ${move}: where it fell apart`, `${where}: ${fell.theme ? THEME_WORDS[fell.theme].toLowerCase() : "a costly move"}.`,
      top ? ["Play it out", () => practiseFrom(ply, top, "one of your games", "Where it fell apart")] : undefined);
  }
  return box;
}

function coachWords(check: OpeningCheck, positions: Chess[], verdict: DriftJudgement | "checking" | undefined): string {
  const name = check.system.label;
  if (check.drift) {
    const move = Math.ceil(check.drift.ply / 2);
    const first = `Move ${move}: the ${goalWords(check.drift.goal)} is a ${check.drift.into} move.`;
    if (!verdict || verdict === "checking") return `${first} Checking with Stockfish whether your ${name} setup still worked there…`;
    if (verdict.kind === "drift" && verdict.setupMove) {
      return `${first} The ${name} move, ${moveWords(positions[check.drift.ply - 1], verdict.setupMove)}, was fine here. Worth practising.`;
    }
    if (verdict.setupMove) return `${first} Here the ${name} setup would have cost too much, so changing plans was right.`;
    return `${first} Your opponent's moves made the ${name} setup impossible here. That's not on you.`;
  }
  if (!check.missing.length) return `You played the ${name} setup in full. Well done.`;
  const todo = check.missing.slice(0, 3).map((goal: Goal) => stepWords(goal)).join(", ");
  if (check.reached.length >= check.system.setup.length / 2) return setupLeft(name, check.missing);
  return `Only part of the ${name} setup by move 12. Missing: ${todo}.`;
}

/** Stockfish's word on the drift: from memory, or started now (the card redraws when it's in). */
function judgement(check: OpeningCheck, positions: Chess[], key: string, redraw: () => void): DriftJudgement | "checking" {
  const id = `${key}|${check.opening.name}`;
  const known = judged.get(id);
  if (known) return known;
  judged.set(id, "checking");
  judgeDrift(coachAnalysis, positions[check.drift!.ply - 1], check.system)
    .then((result) => judged.set(id, result))
    .catch(() => judged.set(id, { kind: "forced" }))
    .finally(redraw);
  return "checking";
}

/** Stockfish's word on a pawn break that never came: from memory, or started now. */
function breakJudgement(check: OpeningCheck, positions: Chess[], key: string, redraw: () => void): BreakJudgement | "checking" {
  const id = `${key}|${check.opening.name}`;
  const known = breaks.get(id);
  if (known) return known;
  // (once the review has looked at every move: what it says of a move goes first, so the two never disagree)
  const ratings = moveReviews();
  if (ratings.length < game.length || ratings.some((r) => !r)) return "checking";
  breaks.set(id, "checking");
  const seen = (ply: number) => {
    const before = analyser.evals.get(fenOf(positions[ply]));
    const after = positions[ply + 1] && analyser.evals.get(fenOf(positions[ply + 1]));
    return {
      best: before?.best,
      cost: before && after ? winningChance(before.score, check.colour) - winningChance(after.score, check.colour) : undefined,
    };
  };
  judgeBreak(coachAnalysis, positions, gameMoves(), check, seen)
    .then((result) => breaks.set(id, result))
    .catch(() => breaks.set(id, { kind: "late" }))
    .finally(redraw);
  return "checking";
}

/** Change: which opening this game was meant to be. */
function choiceRow(colour: Color, first: string | null, key: string, redraw: () => void): HTMLElement {
  const row = element("div", "oc-choose");
  const label = element("label", "", "In this game I was trying");
  const box = element("select");
  box.id = "oc-choice";
  label.htmlFor = box.id;
  box.append(new Option("Choose…", "?"), ...openingsForSlot(slotOf(colour, first)).map((o) => new Option(o.name, o.name)),
    new Option("None of my openings", ""), new Option("Use my repertoire", "*"));
  box.addEventListener("change", () => {
    if (box.value === "?") return;
    setGamePlan(key, box.value === "*" ? null : box.value);
    redraw();
  });
  row.append(label, box);
  return row;
}
