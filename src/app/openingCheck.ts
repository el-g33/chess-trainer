// The review's opening card: the opening you meant to play (from Settings >
// Repertoire, or chosen for this game), whether you kept to it in the first
// 12 moves, and - when you left it - whether that was a drift to practise or
// something your opponent forced (Stockfish decides which).

import type { Chess } from "chessops/chess";
import type { Color, NormalMove } from "chessops/types";
import { makeSquare, makeUci } from "chessops/util";

import { fenOf } from "../review";
import { coachAnalysis, gameMoves } from "../main";
import { addMistakes, loadMistakes } from "../mistakes";
import { type Goal, firstMoveOf, goalWords, isStartPosition } from "../openings";
import {
  type DriftJudgement, type OpeningCheck, checkOpening, intendedOpening, judgeDrift, openingsForSlot, setGamePlan,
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
    card.append(head, element("p", "oc-say", "Which opening were you trying? Choose it, or set your openings in Settings > Repertoire."));
    return card;
  }
  const check = checkOpening(positions, colour, opening, first);
  if (check.drift) head.append(element("span", "oc-tag", `Turned into a ${check.drift.into}`));
  head.append(change);
  card.append(head);

  // What the coach says
  const say = element("p", "oc-say");
  const verdict = check.drift ? judgement(check, positions, key, redraw) : undefined;
  say.textContent = coachWords(check, positions, verdict);
  card.append(say);

  // The setup, ticked off
  const list = element("ul", "oc-goals");
  for (const goal of check.system.setup) {
    const done = check.reached.includes(goal);
    const item = element("li", done ? "done" : "todo");
    item.append(element("span", "oc-mark", done ? "✓" : "✗"), document.createTextNode(capital(goalWords(goal))));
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
        startPractice([mistake], `Your ${opening.name}`);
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
  return card;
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
  const todo = check.missing.slice(0, 3).map((goal: Goal) => goalWords(goal)).join(", ");
  if (check.reached.length >= check.system.setup.length / 2) return `You kept to the ${name}. Still to do by move 12: ${todo}.`;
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
