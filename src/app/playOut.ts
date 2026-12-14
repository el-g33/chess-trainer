// Play it out: after you find the right move in a practised position, the game
// carries on for a few of your moves. Their replies are the ones your opponents
// played there in your games (when known), otherwise moves a player at your
// level would choose. The coach speaks up only when a move costs you, and at the
// end says whether you kept the edge you had.

import { makeFen } from "chessops/fen";
import { parseSan } from "chessops/san";
import type { Color, NormalMove } from "chessops/types";
import { makeUci, opposite } from "chessops/util";

import { type Band, likelyMoves, pickLikely } from "../explore";
import { coachAnalysis } from "../main";
import { narrateMove } from "../narrate";
import { recordAttempt } from "../mistakes";
import { moveWords } from "../openingSummary";
import { winningChance } from "../review";
import { play } from "../sounds";

import { $, levelBox } from "./dom";
import { refresh } from "./draw";
import type { Practice } from "./openingDemos";
import { moveSound } from "./startMenu";
import { game, practice } from "./state";

export const PLAY_OUT_MOVES = 5; // your moves after the one you found
const THINK = 0.6; // seconds Stockfish takes on each move
const REPLY_PAUSE = 500; // ms before their reply, so it can be followed
const SLIP = 4; // a move this much worse (winning chances, 0-100) than the best is "a little less accurate"
const COSTLY = 10; // ...and this much worse costs you
const KEPT = 5; // finishing within this of where you started counts as keeping it

export interface PlayOutSetup {
  replies?: Record<string, Record<string, number>>; // position key → their moves (SAN) → games
}

export interface PlayOutMove {
  san: string;
  words: string; // "Knight to f3"
  kind: "good" | "slip" | "costly";
  better?: string; // "knight to f3"
}

export interface PlayOut {
  user: Color;
  from: number; // the game's length when it started (to play it again)
  start: number | null; // your winning chance then, 0-100
  edge: number | null; // and now
  moves: PlayOutMove[];
  waiting: boolean;
  said?: string; // the word on your last move, kept while they reply
  kept?: boolean;
}

const positionKey = (fen: string) => fen.split(" ").slice(0, 4).join(" ");
const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** How you stand, in words: "level", "a little better"... */
export function edgeWords(chance: number): string {
  if (chance >= 80) return "winning";
  if (chance >= 62) return "clearly better";
  if (chance >= 54) return "a little better";
  if (chance > 46) return "level";
  if (chance > 38) return "a little worse";
  if (chance > 20) return "clearly worse";
  return "losing";
}

/** The level you play the coach at, as an opponent band. */
function yourBand(): Band {
  const level = levelBox.selectedIndex;
  return level <= 1 ? "beginner" : level <= 3 ? "club" : level === 4 ? "advanced" : level === 5 ? "expert" : "master";
}

/** Start playing on from the position on the board (their move next). */
export function startPlayOut(p: Practice, said: string) {
  const user = opposite(game.position.turn);
  const out: PlayOut = { user, from: game.length, start: null, edge: null, moves: [], waiting: true };
  p.out = out;
  p.state = "playing";
  p.note = `${said} Now play it out.`;
  p.mood = "happy";
  refresh();
  void (async () => {
    const [best] = await coachAnalysis.analyse(game.position.clone(), THINK, 1);
    if (practice !== p || p.out !== out) return;
    out.start = out.edge = best ? winningChance(best.score, user) : 50;
    await theirMove(p, out);
  })();
}

/** Play it out again, from the same start. */
export function replayPlayOut(p: Practice) {
  const out = p.out;
  if (!out) return;
  while (game.length > out.from) game.undo();
  const again: PlayOut = { user: out.user, from: out.from, start: out.start, edge: out.start, moves: [], waiting: true };
  p.out = again;
  p.state = "playing";
  p.note = "Again, from the same position.";
  p.mood = "talk";
  refresh();
  void theirMove(p, again);
}

async function theirMove(p: Practice, out: PlayOut) {
  if (game.position.isEnd()) return finish(p, out);
  const position = game.position.clone();
  const started = performance.now();
  let move: NormalMove | undefined;
  const known = p.playOut?.replies?.[positionKey(makeFen(position.toSetup()))];
  if (known) {
    const total = Object.values(known).reduce((a, b) => a + b, 0);
    let roll = Math.random() * total;
    for (const [san, games] of Object.entries(known)) {
      roll -= games;
      if (roll <= 0) {
        move = parseSan(position, san) as NormalMove | undefined;
        break;
      }
    }
  }
  if (!move) move = pickLikely(await likelyMoves(coachAnalysis, position, yourBand()))?.move;
  if (practice !== p || p.out !== out) return;
  if (!move || !position.isLegal(move)) return finish(p, out);
  const wait = REPLY_PAUSE - (performance.now() - started);
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  if (practice !== p || p.out !== out) return;
  const played = game.play(move);
  moveSound(played.san, position.turn);
  if (game.position.isEnd()) return finish(p, out);
  out.waiting = false;
  // What their move does, after your last move's verdict
  const lead = out.moves.length ? out.said ?? "" : `Now play it out: ${PLAY_OUT_MOVES} moves.`;
  p.note = `${lead} ${narrateMove(position, move, out.user)}`.trim();
  p.mood = "talk";
  refresh();
}

/** Your move while playing it out. */
export async function playOutMove(p: Practice, move: NormalMove) {
  const out = p.out;
  if (!out || out.waiting || game.position.turn !== out.user) return;
  const before = game.position.clone();
  const played = game.play(move);
  moveSound(played.san, before.turn);
  out.waiting = true;
  refresh();
  const [best] = await coachAnalysis.analyse(before, THINK, 1);
  const score = await coachAnalysis.moveScore!(before, move, THINK);
  if (practice !== p || p.out !== out) return;
  const mine = winningChance(score, out.user);
  const top = best ? winningChance(best.score, out.user) : mine;
  const loss = top - mine;
  const bestMove = best?.pv[0];
  const better = bestMove && makeUci(bestMove) !== makeUci(move) ? moveWords(before, bestMove) : undefined;
  const kind: PlayOutMove["kind"] = !better || loss < SLIP ? "good" : loss < COSTLY ? "slip" : "costly";
  out.moves.push({ san: played.san, words: cap(moveWords(before, move)), kind, better });
  out.edge = mine;
  const left = PLAY_OUT_MOVES - out.moves.length;
  p.note = kind === "good" ? (left ? (left === 1 ? "Good. One more." : "Good.") : "Good.")
    : kind === "slip" ? `A little less accurate than ${better}.`
      : `That costs you: ${better} was stronger.`;
  out.said = p.note;
  p.mood = kind === "good" ? "happy" : "worried";
  if (kind !== "good") void play("illegal");
  if (!left || game.position.isEnd()) return finish(p, out);
  refresh();
  await theirMove(p, out);
}

/** The end: did you keep the edge you had? */
export function finish(p: Practice, out: PlayOut) {
  if (p.out !== out || p.state === "played") return;
  const start = out.start ?? 50;
  const end = game.position.isCheckmate() ? (game.position.turn === out.user ? 0 : 100) : out.edge ?? start;
  out.kept = end >= start - KEPT;
  out.waiting = false;
  p.state = "played";
  // A slip doesn't fail it, but losing the edge brings it back tomorrow
  if (!out.kept) recordAttempt(p.list[p.index].id, false);
  const n = out.moves.length;
  const from = edgeWords(start);
  const to = edgeWords(end);
  const slips = out.moves.filter((m) => m.kind !== "good").length;
  const moves = `${n} move${n === 1 ? "" : "s"}`;
  let words = !out.kept ? `It slipped: from ${from} to ${to} in ${moves}. This one comes back tomorrow.`
    : end >= start + KEPT && from !== to ? `You made it better: from ${from} to ${to} in ${moves}.`
      : from === to ? `You kept it: ${from} at the start, still ${to} ${moves} on.`
        : `You kept it: from ${from} to ${to} in ${moves}.`;
  if (out.kept && slips) words += slips === 1 ? " One move was a little less accurate." : ` ${slips} moves were less accurate.`;
  p.note = words;
  p.mood = out.kept ? "wow" : "worried";
  void play(out.kept ? "right" : "illegal");
  refresh();
}

/** Under the board while playing it out: your moves so far and how you stand. */
export function drawPlayOut() {
  const panel = $("playout-panel");
  const out = practice?.out;
  panel.hidden = !out;
  if (!out || !practice) return;
  const pips = document.createElement("div");
  pips.className = "po-pips";
  pips.setAttribute("aria-label", `Move ${Math.min(out.moves.length + 1, PLAY_OUT_MOVES)} of ${PLAY_OUT_MOVES}`);
  for (let i = 0; i < PLAY_OUT_MOVES; i++) {
    const pip = document.createElement("span");
    const move = out.moves[i];
    pip.className = move ? `po-pip ${move.kind}` : i === out.moves.length && practice.state === "playing" ? "po-pip now" : "po-pip";
    pips.append(pip);
  }
  const edge = document.createElement("div");
  edge.className = "po-edge";
  const label = document.createElement("span");
  label.textContent = practice.state === "played" ? (out.kept ? "Kept it" : "It slipped") : "Your edge";
  const value = document.createElement("b");
  value.textContent = out.edge === null ? "…" : cap(edgeWords(out.edge));
  edge.append(label, value);
  const head = document.createElement("div");
  head.className = "po-head";
  head.append(edge, pips);
  const parts: HTMLElement[] = [head];
  if (practice.state === "played" && out.moves.length) {
    const list = document.createElement("ol");
    list.className = "po-moves";
    for (const move of out.moves) {
      const item = document.createElement("li");
      item.className = move.kind;
      const mark = document.createElement("span");
      mark.className = "po-mark";
      mark.textContent = move.kind === "good" ? "✓" : "!";
      mark.setAttribute("aria-hidden", "true");
      const text = document.createElement("span");
      const name = document.createElement("b");
      name.textContent = move.words;
      text.append(name);
      if (move.kind !== "good" && move.better) {
        const note = document.createElement("small");
        note.textContent = move.kind === "slip" ? `A little less accurate than ${move.better}` : `${cap(move.better)} was stronger`;
        text.append(note);
      }
      item.append(mark, text);
      list.append(item);
    }
    parts.push(list);
  }
  panel.replaceChildren(...parts);
}
