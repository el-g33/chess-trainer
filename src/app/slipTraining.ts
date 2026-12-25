// "Did they slip?" on screen (src/didTheySlip.ts chooses and explains): a set of
// ten of your opponents' moves on the menu's own board. Say if each was a slip,
// find the answer to the ones that were, then how you did. Each move gets a
// closer look from Stockfish while you're busy with the one before.

import { Chessground } from "@lichess-org/chessground";
import type { Api } from "@lichess-org/chessground/api";
import type { DrawShape } from "@lichess-org/chessground/draw";
import type { Key } from "@lichess-org/chessground/types";
import type { Chess } from "chessops/chess";
import { chessgroundDests } from "chessops/compat";
import { makeFen } from "chessops/fen";
import { makeSan } from "chessops/san";
import type { NormalMove } from "chessops/types";
import { makeSquare, makeUci } from "chessops/util";

import { afterMove, isCastling } from "../coach";
import {
  AS_GOOD, type Answer, type Asked, type Memory, SET_SIZE, type Told, boardMove, fairQuestion, fineWords, gotIt, judged, keyOf, lineUp, moveSentence, scoreOf, slipOrder,
  slipWords, theirMoves,
} from "../didTheySlip";
import { checkedFully, speedOf } from "../howYouDo";
import { bendKnightArrows } from "../main";
import { readPgn } from "../pgn";
import { chanceOf } from "../plan";
import type { PointArrow } from "../pointArrows";
import type { Evaluation } from "../review";
import { play, soundForMove } from "../sounds";
import { movePhrase } from "../tactics";
import { type SavedGame, element, loadHistory, setFace } from "./coach";
import { $, menu, movingPiecesBox, themeBox } from "./dom";
import { loadChecks } from "./gameChecks";
import { openImport } from "./onlineGames";
import { evaluate } from "./playOut";
import { showScreen } from "./startScreens";
import { recordTrain } from "./tests";

const MEMORY = "chess-trainer-slips";
const LOOK = 0.8; // seconds for each closer look
const LEAST = 4; // moves to ask about before there's a set
const GAMES = 200; // your latest checked games
export const SLIPS_KEY = "slips"; // in the training kept (so Today's training moves on)

const today = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60_000) / 86_400_000);

/** A question, looked at closely and ready to ask. */
interface Question {
  asked: Asked;
  saved: SavedGame;
  prior: Chess; // before their move
  theirs: NormalMove;
  position: Chess; // after it: you're to move
  eval: Evaluation;
  yours?: NormalMove; // what you played in the game
  told: Told;
}

let ground: Api | null = null;
let run = 0; // a new set (or leaving) stops the one before
let back: () => void = () => showScreen("train");
let speedOnly: string | undefined;
let order: boolean[] = [];
let queues: { slip: Asked[]; fine: Asked[] } = { slip: [], fine: [] };
let answers: Answer[] = [];
let games = new Map<string, SavedGame>();
let onMove: ((uci: string) => void) | null = null;

const root = () => menu.querySelector<HTMLElement>('.screen[data-screen="slips"]')!;

function memory(): Memory {
  try {
    return JSON.parse(localStorage.getItem(MEMORY) ?? "{}") as Memory;
  } catch {
    return {};
  }
}

function remember(answer: Answer) {
  const all = { ...memory(), [answer.key]: { day: today(), ok: gotIt(answer) } };
  // (the latest 600 are plenty)
  const kept = Object.entries(all).sort((a, b) => b[1].day - a[1].day).slice(0, 600);
  try {
    localStorage.setItem(MEMORY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // storage full: it may be asked again sooner
  }
}

/** Your latest checked games (at one time control, or all). */
function checkedGames(speed?: string): SavedGame[] {
  const checks = loadChecks();
  return loadHistory().filter((g) => (g.source || g.mode === "play") && (!speed || speedOf(g) === speed) && checkedFully(checks[g.id]) && checks[g.id].len > 0)
    .sort((a, b) => b.date.localeCompare(a.date)).slice(0, GAMES);
}

const askedIn = (list: SavedGame[]) => {
  const checks = loadChecks();
  return list.flatMap((g) => theirMoves({ id: g.id, colour: g.user, chances: checks[g.id].chances }));
};

/** Training's row: ready, or what it needs first. */
export function drawSlipsRow(shown: boolean) {
  const row = $<HTMLButtonElement>("train-slips");
  row.hidden = !shown;
  if (!shown) return;
  const ready = askedIn(checkedGames()).filter((a) => a.slip).length >= LEAST;
  $("train-slips-note").textContent = ready ? "Your opponents' moves: slips, or fine?" : loadHistory().some((g) => g.source || g.mode === "play") ? "Needs a few more checked games" : "Bring in your games first";
  row.onclick = () => (ready ? startSlips(() => showScreen("train")) : loadHistory().some((g) => g.source) ? showScreen("welcome") : openImport());
}

// -- A set -----------------------------------------------------------------------------------

export function startSlips(from: () => void, speed?: string) {
  back = from;
  // (too few at one time control: all of them)
  speedOnly = speed && askedIn(checkedGames(speed)).filter((a) => a.slip).length >= LEAST ? speed : undefined;
  showScreen("slips");
  const board = $("slips-board");
  board.className = `story-board ${themeBox.value}`;
  ground ??= Chessground(board, {
    coordinates: true, premovable: { enabled: false }, drawable: { enabled: false, visible: true },
    movable: { free: false, showDests: true, events: { after: (orig, dest) => onMove?.(orig + dest) } },
  });
  board.onpointerdown = () => ground?.state.dom.bounds.clear();
  requestAnimationFrame(() => ground?.redrawAll());
  setFace($("slips-face"), "talk", 48);
  begin();
}

function begin() {
  const me = ++run;
  onMove = null;
  answers = [];
  const list = checkedGames(speedOnly);
  games = new Map(list.map((g) => [g.id, g]));
  const line = lineUp(askedIn(list), memory(), today());
  queues = { slip: line.filter((a) => a.slip), fine: line.filter((a) => !a.slip) };
  order = slipOrder();
  root().classList.remove("over");
  $("slips-over").hidden = true;
  drawDots();
  say("Let me find some moves from your games…");
  buttons();
  ground!.set({ fen: "8/8/8/8/8/8/8/8", lastMove: undefined, movable: { color: undefined, dests: new Map() }, highlight: { custom: new Map() } });
  ground!.setAutoShapes([]);
  $("slips-from").textContent = "";
  void ask(me, 0, prepare(me, 0));
}

/** The next question of the kind wanted, looked at closely (the other kind when there are none left). */
async function prepare(me: number, index: number): Promise<Question | undefined> {
  const kinds = order[index] ? ["slip", "fine"] as const : ["fine", "slip"] as const;
  for (const kind of kinds) {
    while (queues[kind].length) {
      if (me !== run) return undefined;
      const asked = queues[kind].shift()!;
      const made = await question(asked).catch(() => undefined);
      if (made) return made;
    }
  }
  return undefined;
}

async function question(asked: Asked): Promise<Question | undefined> {
  const saved = games.get(asked.id);
  const [parsed] = saved ? readPgn(saved.pgn) : [];
  if (!saved || !parsed) return undefined;
  const { game } = parsed.load();
  if (game.length < asked.ply) return undefined;
  const prior = game.positionAt(asked.ply - 1);
  const position = game.positionAt(asked.ply);
  const theirs = game.moves[asked.ply - 1].move as NormalMove;
  if (position.turn !== saved.user || position.isEnd()) return undefined;
  const mine = game.moves[asked.ply - 2]?.move as NormalMove | undefined;
  if (!fairQuestion(prior, theirs, mine, asked.ply >= 2 ? game.positionAt(asked.ply - 2) : undefined)) return undefined;
  const was = await evaluate(prior, 1, LOOK);
  const now = await evaluate(position, 2, LOOK);
  if (!was || !now?.best) return undefined;
  if (judged(was, now, saved.user) !== (asked.slip ? "slip" : "fine")) return undefined;
  const yours = game.moves[asked.ply]?.move as NormalMove | undefined;
  return {
    asked, saved, prior, theirs, position, eval: now, yours,
    told: asked.slip ? slipWords(prior, position, now.best, now.line, yours && makeUci(yours) !== makeUci(now.best) ? yours : now.second) : fineWords(prior, theirs, saved.user, now.line),
  };
}

async function ask(me: number, index: number, coming: Promise<Question | undefined>) {
  const slow = setTimeout(() => { if (me === run && index) say("One moment: I'm looking at the next one…"); }, 400);
  const q = await coming;
  clearTimeout(slow);
  if (me !== run) return;
  if (!q) return finish();
  const next = index + 1 < SET_SIZE ? prepare(me, index + 1) : undefined;
  const answer: Answer = { key: keyOf(q.asked), slip: q.asked.slip, spotted: false, quiet: q.told.quiet };
  $("slips-from").textContent = fromWords(q.saved);
  drawDots(index);
  // the board just before, then their move is played in
  draw(q.prior, undefined, q.saved.user);
  buttons();
  say("Watch their move…");
  await pause(650);
  if (me !== run) return;
  const last = squares(q.prior, q.theirs);
  draw(q.position, last, q.saved.user);
  void play(soundForMove(makeSan(q.prior, q.theirs)), true);
  say(`${moveSentence(q.prior, q.theirs, false, true)}. Did they slip, or was it fine?`, true);

  const go = () => {
    answers.push(answer);
    remember(answer);
    drawDots();
    const onward: Choice = [index + 1 < SET_SIZE ? "Next" : "How I did", () => (next ? void ask(me, index + 1, next) : finish()), true];
    return onward;
  };
  const fine = (right: boolean) => {
    answer.spotted = right;
    void play(right ? "right" : "illegal");
    setFace($("slips-face"), right ? "happy" : "talk", 48);
    say(`${right ? "Right, that was fine." : "That one was fine."} ${q.told.words}`);
    arrows(q.told.arrows);
    buttons(go());
  };
  const slipped = (right: boolean) => {
    answer.spotted = right;
    void play(right ? "right" : "illegal");
    say(right ? "Yes, that was a slip. Now find your best answer." : "It was a slip, in fact. Can you find the best answer?", true);
    find(me, q, answer, last, go);
  };
  buttons(["They slipped", () => (q.asked.slip ? slipped(true) : fine(false))], ["It was fine", () => (q.asked.slip ? slipped(false) : fine(true))]);
}

/** Your answer to their slip: the best move, or one as good. */
function find(me: number, q: Question, answer: Answer, last: Key[], go: () => Choice) {
  const best = q.eval.best!;
  const target = chanceOf(q.eval.score, q.saved.user) ?? 50;
  let busy = false;
  let hinted = false;
  const solved = (move: NormalMove, words: string) => {
    onMove = null;
    const after = afterMove(q.position, move);
    draw(after, squares(q.position, move), q.saved.user);
    void play(soundForMove(makeSan(q.position, move)), false);
    setFace($("slips-face"), "happy", 48);
    say(words);
    if (makeUci(move) === makeUci(best)) arrows(q.told.arrows);
    const onward = go();
    const game: Choice = ["In your game", () => { say(inGame(q)); buttons(onward); }];
    buttons(...(q.yours ? [game, onward] : [onward]));
  };
  const open = () => {
    draw(q.position, last, q.saved.user);
    ground!.set({ movable: { color: q.saved.user, dests: chessgroundDests(q.position) as Map<Key, Key[]> } });
    buttons(["Hint", () => {
      answer.found = false;
      const custom = new Map<Key, string>([[makeSquare(best.from) as Key, "story-look"]]);
      ground!.set({ highlight: { custom } });
      say(hinted ? `It goes to ${makeSquare(isCastling(q.position, best) ? squareTo(q.position, best) : best.to)}.` : `It's a move with this ${q.position.board.get(best.from)!.role}.`, true);
      hinted = true;
    }], ["Show me", () => {
      if (busy) return;
      answer.found = false;
      solved(best, q.told.words);
    }]);
  };
  onMove = (uci) => void (async () => {
    const move = boardMove(q.position, uci);
    if (!move || busy) return;
    if (makeUci(move) === makeUci(best) || (move.to === best.to && move.from === best.from)) {
      answer.found ??= true;
      return solved(best, q.told.words);
    }
    busy = true;
    const after = afterMove(q.position, move);
    draw(after, squares(q.position, move), q.saved.user);
    void play(soundForMove(makeSan(q.position, move)), false);
    buttons();
    say("Let me check that one…");
    const found = after.isEnd() ? undefined : await evaluate(after, 1, LOOK).catch(() => undefined);
    if (me !== run) return;
    busy = false;
    const chance = after.isCheckmate() ? 100 : after.isEnd() ? 50 : chanceOf(found?.score, q.saved.user);
    if (chance !== undefined && target - chance <= AS_GOOD) {
      answer.found ??= true;
      return solved(move, `That's just as good as my choice, ${movePhrase(q.position, best, "your")}. Well found!`);
    }
    answer.found = false;
    void play("illegal");
    say(chance !== undefined && target - chance <= 10 ? "A good try, but there's something stronger. Have another go." : "That lets them off. What did their last move leave behind? Have another go.", true);
    open();
  })();
  open();
}

/** What happened in the game itself. */
function inGame(q: Question): string {
  const yours = q.yours!;
  if (makeUci(yours) === makeUci(q.eval.best!)) return "You found it in your game too!";
  const words = moveSentence(q.position, yours, true, true);
  const chances = loadChecks()[q.asked.id]?.chances ?? [];
  const [had, left] = [chances[q.asked.ply] ?? -1, chances[q.asked.ply + 1] ?? -1];
  const lost = had >= 0 && left >= 0 ? had - left : 0;
  return `In your game, ${words.charAt(0).toLowerCase()}${words.slice(1)}${lost >= 10 ? ", and the chance was gone." : lost >= 5 ? ", which kept only some of the chance." : ", which was good too."}`;
}

function finish() {
  onMove = null;
  if (!answers.length) {
    say("I couldn't find enough moves to ask about yet. Play or bring in a few more games, then try again.");
    buttons(["Done", leave, true]);
    return;
  }
  const score = scoreOf(answers);
  recordTrain(SLIPS_KEY, speedOnly ?? "", [answers.filter(gotIt).length, answers.length]);
  root().classList.add("over");
  const box = $("slips-over");
  const tile = ([right, of]: [number, number], label: string) => {
    const made = element("div");
    made.append(element("b", "", `${right} of ${of}`), element("small", "", label));
    return made;
  };
  const tiles = element("div", "slips-score");
  if (score.slips[1]) tiles.append(tile(score.slips, "slips spotted"), tile(score.answers, "best answers found"));
  if (score.fine[1]) tiles.append(tile(score.fine, "fine moves trusted"));
  box.replaceChildren(tiles);
  if (score.missed) {
    const card = element("div", "slips-missed");
    card.append(element("b", "", "What you missed"), element("p", "", score.missed));
    box.append(card);
  }
  box.hidden = false;
  setFace($("slips-face"), "happy", 48);
  say(answers.every(gotIt) ? score.say : `${score.say} The ones you missed come back from tomorrow.`);
  drawDots();
  buttons(["Done", leave], ["Another set", begin, true]);
}

function leave() {
  run++;
  onMove = null;
  back();
}

export function setupSlips() {
  $("slips-back").addEventListener("click", leave);
}

// -- Drawing ------------------------------------------------------------------------------------

type Choice = [label: string, run: () => void, main?: boolean];

function buttons(...choices: Choice[]) {
  const row = $("slips-buttons");
  row.replaceChildren(...choices.map(([label, onClick, main]) => {
    const button = element("button", main ? "accent" : "", label) as HTMLButtonElement;
    button.type = "button";
    button.addEventListener("click", onClick);
    return button;
  }));
}

function say(words: string, asking = false) {
  $("slips-text").textContent = words;
  $("slips-bubble").classList.toggle("ask", asking);
  if (asking) setFace($("slips-face"), "talk", 48);
}

function draw(position: Chess, last: Key[] | undefined, user: "white" | "black") {
  ground!.set({
    fen: makeFen(position.toSetup()), orientation: user, turnColor: position.turn, check: position.isCheck(), lastMove: last,
    animation: { enabled: movingPiecesBox.checked, duration: 350 }, highlight: { lastMove: true, check: true, custom: new Map() },
    movable: { color: undefined, dests: new Map() },
  });
  ground!.setAutoShapes([]);
}

const BRUSH: Record<PointArrow["kind"], string> = { point: "green", threat: "red", idea: "yellow" };

function arrows(list: PointArrow[]) {
  const shapes: DrawShape[] = list.map((a) => ({ orig: makeSquare(a.from) as Key, dest: makeSquare(a.to) as Key, brush: BRUSH[a.kind] }));
  ground!.setAutoShapes(bendKnightArrows(shapes, ground!));
}

/** Ten dots: green for all of it, yellow for half, red for missed. */
function drawDots(on = -1) {
  $("slips-dots").replaceChildren(...order.map((_, i) => {
    const a = answers[i];
    const half = a?.slip && (a.spotted || a.found);
    return element("i", !a ? (i === on ? "on" : "") : gotIt(a) ? "best" : half ? "inaccuracy" : "blunder");
  }));
  $("slips-dots").setAttribute("aria-label", `${answers.length} of ${order.length} done`);
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** Where the king lands when castling (kept as the king onto its rook). */
const squareTo = (position: Chess, move: NormalMove) => (isCastling(position, move) ? (move.from & ~7) + (move.to > move.from ? 6 : 2) : move.to);
const squares = (position: Chess, move: NormalMove) => [makeSquare(move.from), makeSquare(squareTo(position, move))] as Key[];

function fromWords(saved: SavedGame): string {
  const day = new Date(saved.date);
  const date = Number.isNaN(day.getTime()) ? "" : ` · ${day.toLocaleDateString(undefined, { day: "numeric", month: "short", year: day.getFullYear() === new Date().getFullYear() ? undefined : "numeric" })}`;
  const speed = speedOf(saved);
  return `From your game${speed ? ` · ${speed}` : ""}${date}`;
}
