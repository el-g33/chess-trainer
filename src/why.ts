// What Why? says about a slip, and what it draws: about the move played, or about the better one. The screen
// (`whySays` in src/app/coach.ts) and the check for empty reasons (tools/why-check) both get it from here. Pure.
import type { Chess } from "chessops/chess";
import type { Color, NormalMove } from "chessops/types";
import { makeUci } from "chessops/util";

import { ideaWords } from "./better";
import { afterMove, isCastling } from "./coach";
import { drawingOf } from "./drawings";
import { formula } from "./formula";
import { looksAt, turned } from "./futures";
import { aboutPlayed, betterReason, goodIdea, nothingFalls } from "./grades";
import { type Later, failsSteps, laterSteps, mateSteps, nextSteps, tacticSteps, tradeSteps } from "./later";
import { nameWords, turnMarks, turnWords } from "./otherSide";
import { PHRASES, type Said, lostToo } from "./phrasebook";
import type { PlayableStep } from "./playable";
import { type PointArrow, mainPoint } from "./pointArrows";
import type { Evaluation } from "./review";

/** Stockfish's look at a position, if it has had one. */
export type Find = (position: Chess) => Evaluation | undefined;

export interface WhyAsked {
  asked: "why" | "bestWhy"; // about the move played, or about the better one
  before: Chess;
  played: NormalMove;
  best?: NormalMove; // the better move, when there's one worth showing
  now?: Evaluation; // the look at the position before the move
  find: Find;
  viewer: Color | null; // who it's said to (null: a game between two others)
  tag: string; // the grade, over the drawing
  text: string; // what the coach's other checks said, with their arrows
  arrows: PointArrow[];
  steps?: PlayableStep[];
  slip?: Said; // the reason, worked out for the side that slipped
  theirSlip?: boolean;
}

/** The steps Why? goes through: a few words each, with its board and its drawing. When they'd say nothing about
 *  the board, the formula's plain sentence instead (src/formula.ts). */
export function whySteps(c: WhyAsked): PlayableStep[] {
  const steps = stepsOf(c);
  return steps.every((s) => emptyReason(s.text)) ? plainStep(c) ?? steps : steps;
}
function plainStep({ asked, before, played, now, find, viewer, theirSlip, slip }: WhyAsked): PlayableStep[] | undefined {
  const best = now?.best;
  const reply = find(afterMove(before, played))?.best;
  if (!best) return undefined;
  const looks = looksAt(before, played, best, reply, find);
  const it = formula(asked, slip, before, played, best, { ...looks, better: looks.better ?? { score: now.score, line: restOf(now) } });
  if (it.missing.includes("does") || it.missing.includes("target")) return undefined;
  const text = viewer === null ? nameWords(it.words, before.turn) : theirSlip ? turnWords(it.words) : it.words;
  if (it.about === "allows") return [{ text, arrows: reply ? [{ from: reply.from, to: reply.to, kind: theirSlip ? "point" : "threat" }] : [] }];
  if (it.about === "does" && asked === "why") return [{ text, arrows: [] }];
  const arrows: PointArrow[] = isCastling(before, best) ? [] : [{ from: best.from, to: best.to, kind: theirSlip ? "threat" : "point" }];
  return [{ text, arrows, board: asked === "why" ? { position: before } : bestBoard(before, best) }];
}
function stepsOf(c: WhyAsked): PlayableStep[] {
  const { asked, before, played, now, find, viewer, tag } = c;
  const after = afterMove(before, played);
  const reply = find(after);
  const best = asked === "bestWhy" ? c.best : undefined;
  const told = (words: string) => (viewer === null ? nameWords(words, before.turn) : c.theirSlip ? turnWords(words) : words); // (worked out for the side that slipped)
  // (gone through step by step already: their reply and what it costs, then the better move)
  if (c.steps) return asked === "why" ? c.steps.slice(1, 3) : c.steps.slice(3);
  if (asked === "why" && c.slip && !aboutPlayed(c.slip) && now?.best) {
    // (the reason is in the better move: but did this one lose something too?)
    const better = find(afterMove(before, now.best)) ?? { score: now.score, line: restOf(now) };
    const too = lostToo(before, played, now.best, better, reply);
    if (too && aboutPlayed(too)) return stepsOf({ ...c, slip: too, text: told(too.words), arrows: [] });
  }
  const drawn = c.slip && drawnSteps(c.slip, asked === "bestWhy" ? betterReason(c.slip) : c.slip.words, before, played, find, now, reply);
  // (the picture tells it, with a few words: the sentence after it would only say the same again)
  const shown = drawn?.slice(0, -1).map((step): PlayableStep => ({
    ...step, text: told(step.text),
    ...(step.drawing ? { drawing: { ...step.drawing, marks: c.theirSlip ? turnMarks(step.drawing.marks) : step.drawing.marks, ...(step.drawing.tag ? { tag: tag } : {}) } } : {}),
  }));
  if (best) {
    const board = bestBoard(before, best);
    if (c.slip && !aboutPlayed(c.slip)) return shown ?? [{ text: told(betterReason(c.slip)), board, arrows: mainPoint(before, best, viewer, restOf(now))?.arrows ?? [] }];
    if (c.slip?.id === "lostTempo" && shown) return shown;
    const point = mainPoint(before, best, viewer, restOf(now));
    // (your slip lost something: with the better move it doesn't)
    if (point) return [{ text: point.words, board, arrows: point.arrows }];
    return [{ text: c.slip ? "This way, that doesn't happen." : goodIdea(ideaWords(before, best, viewer)), board, arrows: [] }];
  }
  if (c.slip && !aboutPlayed(c.slip)) {
    // the reason is all in the better move: what their best reply does now, if it wasn't their answer to that too
    const answer = reply?.best;
    const both = now?.best && answer && (find(afterMove(before, now.best))?.line ?? restOf(now) ?? "").split(" ")[0] === makeUci(answer);
    const point = !c.theirSlip && c.slip.id !== "level" && answer && !both && after.isLegal(answer) ? mainPoint(after, answer, viewer, restOf(reply)) : undefined;
    if (point?.arrows.some((a) => a.kind === "threat")) return [{ text: point.words, board: { position: afterMove(after, answer!), last: answer!, from: after }, arrows: point.arrows }];
    return [{ text: told(nothingFalls(c.slip, PHRASES[c.slip.id].group === "missed")), arrows: [] }];
  }
  // (what the better move does with the tempo is in Show best)
  if (c.slip?.id === "lostTempo") return [{ text: told(c.slip.words.replace(/^(That loses a tempo\.) .*/, "$1")), arrows: [] }];
  // (their slip, with nothing to point at: no more than that)
  if (!shown && /^(A loose move|Not their best)/.test(c.text)) return [{ text: nothingFalls(undefined, false), arrows: [] }];
  return shown ?? [{ text: c.text, arrows: c.arrows }];
}
/** A look's line after its first move. */
const restOf = (look?: Evaluation) => look?.line?.split(" ").slice(1).join(" ");
const bestBoard = (before: Chess, best: NormalMove) => ({ position: afterMove(before, best), last: best, from: before, worth: before });

/** The reason drawn on the board, only its name in the bubble; then, a tap away, the sentence. */
export function drawnSteps(slip: Said, text: string, before: Chess, played: NormalMove, find: Find, now?: Evaluation, reply?: Evaluation): PlayableStep[] | undefined {
  const later = playedOutSteps(slip, text, before, played, find, now, reply);
  if (later) return later;
  // (what you'd play next after the better move, if they did nothing: looked at for the reason already)
  const next = now?.best && find(turned(afterMove(before, now.best), before.turn))?.best;
  const picture = now?.best && drawingOf(slip, before, played, now.best, reply?.best, next);
  if (!picture) return undefined;
  const better = picture.on !== "played";
  const board = picture.on === "better" ? { position: afterMove(before, now!.best!), last: now!.best!, from: before } : { position: before };
  const step = { arrows: [], ...(better ? { board } : {}) };
  return [
    { text: picture.title, ...step, drawing: { marks: picture.marks, tag: better ? "Better move" : "Your move" } },
    { text, ...step, drawing: { marks: picture.marks } },
  ];
}

/** Ideas played out from your own move (the others from the better one). */
const YOURS = new Set(["lostSoon", "badSwap", "swapSoon", "mated", "matedSoon", "skewered", "discovered", "guardTaken", "trapped"]);

/** What falls a few moves on, a trade or a checkmate: the moves played out, a tap at a time, then the sentence. */
function playedOutSteps(slip: Said, text: string, before: Chess, played: NormalMove, find: Find, now?: Evaluation, reply?: Evaluation): PlayableStep[] | undefined {
  if (!now?.best) return undefined;
  // (the same line the sentence comes from)
  const better = find(afterMove(before, now.best))?.line ?? now.line?.split(" ").slice(1).join(" ");
  const after = afterMove(before, now.best);
  const tried = slip.id === "stopsIt" && reply?.best && after.isLegal(reply.best) ? afterMove(after, reply.best) : undefined; // (their move, tried after the better one)
  const later = tried ? failsSteps(slip, before, now.best, reply!.best, find(tried)?.line)
    : [tacticSteps, laterSteps, tradeSteps, mateSteps, (said: Said, at: Chess, _: NormalMove, best: NormalMove, line?: string) => nextSteps(said, at, best, line)].reduce<Later | undefined>((found, steps) => found ?? steps(slip, before, played, now.best!, YOURS.has(slip.id) ? reply?.line : better), undefined);
  if (!later) return undefined;
  const lost = later.on === "played";
  const worth = lost ? afterMove(before, played) : tried ?? before;
  const tag = lost ? "Your move" : "Better move";
  const steps = later.steps.map(({ title, board, via, marks }, i): PlayableStep => ({
    text: title, arrows: [],
    ...(board ? { board: { ...board, worth } } : lost ? {} : { board: later.on === "better" ? { position: after, last: now.best!, from: before } : { position: before } }),
    ...(via ? { via: via.map((v) => ({ ...v, worth })) } : {}),
    drawing: { marks, tag, at: [i, later.steps.length] },
  }));
  const last = steps[steps.length - 1];
  return [...steps, { text, arrows: [], board: last.board, drawing: { marks: last.drawing!.marks } }];
}

/** Words that tell you nothing about the board: true of any slip, or only that there was something better. */
const EMPTY = /^(Nothing falls\. The better move does more|You passed up a chance|This way, that doesn't happen|Just a small difference|Only a little more accurate)|was a little more accurate\.$| kept (you|the game|a bigger)| gave you the better chances|^(A loose move|Not (the|their) best|A small slip)/;
export const emptyReason = (words: string) => EMPTY.test(words);
