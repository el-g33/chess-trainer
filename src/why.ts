// What Why? says about a slip, and what it draws: about the move played, or about the better one. The screen
// (`whySays` in src/app/coach.ts) and the check for empty reasons (tools/why-check) both get it from here. Pure.
import type { Chess } from "chessops/chess";
import type { Color, NormalMove } from "chessops/types";
import { attacks } from "chessops/attacks";
import { makeSquare, makeUci, opposite } from "chessops/util";

import { ideaWords } from "./better";
import { afterMove, isCastling } from "./coach";
import { type Mark, drawingOf, withLines } from "./drawings";
import { exact } from "./exact";
import { formula } from "./formula";
import { looksAt, turned } from "./futures";
import { headline, readSlip, readingSpeaks } from "./headline";
import { aboutPlayed, betterReason, goodIdea, nothingFalls } from "./grades";
import { type Later, failsSteps, laterSteps, mateSteps, nextSteps, tacticSteps, tradeSteps } from "./later";
import { nameWords, turnMarks, turnWords } from "./otherSide";
import { type Said, lostToo } from "./phrasebook";
import { pictureOf } from "./pictures";
import { laterWords, overPicture, plainWords, spelled } from "./plainWords";
import type { PlayableStep } from "./playable";
import { type PointArrow, mainPoint } from "./pointArrows";
import { type Evaluation, winningChance } from "./review";
import { otherLines } from "./otherLines";
import { asLine, steps as onBoard, storyOf } from "./story";
import { passed } from "./quietMove";
import { exchangeGain } from "./tactics";
import { aboutBetter, ofYourMove } from "./yourMove";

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

/** The steps Why? goes through. First what happened, in a coach's words ("You moved the guard away."), with the board
 *  marked to show which pieces; then what falls later is played out a tap at a time, or one more tap spells it out.
 *  Under Show best the picture comes with the sentence at once. */
export function whySteps(c: WhyAsked): PlayableStep[] {
  // (gone through step by step already: their reply and what it costs, then the better move)
  if (c.steps) return c.asked === "why" ? c.steps.slice(1, 3) : c.steps.slice(3);
  return ((c.slip && c.now?.best ? toldBy(c, c.slip, c.now.best) : undefined) ?? unnamed(c)).map((step) => precise(step, c));
}

/** Each sentence saying exactly what the move on its board adds (`src/exact.ts`). */
function precise(step: PlayableStep, c: WhyAsked): PlayableStep {
  const [from, move] = [step.board?.from ?? c.before, step.board ? step.board.last : c.played];
  if (!move || c.viewer === null) return step;
  return { ...step, text: step.text.split(/(?<=\.) /).map((words) => exact(words, from, move, c.viewer!)).join(" ") };
}

/** A slip as a headline and its story on the board: Why? your move and what came of it, Show best the better move and
 *  what it was for. Undefined without a reason to give (then `whySteps` speaks). */
export function storySteps(c: WhyAsked): PlayableStep[] | undefined {
  const { asked, before, played, now, find, viewer, slip, tag } = c;
  const best = now?.best;
  const reply = find(afterMove(before, played));
  if (c.steps || !slip || !best || !reply?.line) return undefined;
  const better = find(afterMove(before, best)) ?? { score: now.score, line: restOf(now) };
  const other = passed(before);
  const it = readSlip(before, played, best, { played: reply, better, pass: other && find(other) });
  if (!it) return undefined;
  // (what the phrasebook says, to the side that slipped)
  const mine = { ...c, text: slip.words, viewer: before.turn, theirSlip: false };
  const words = whySteps({ ...mine, asked: "why" }).map((s) => s.text).join(" > ");
  const [good] = whySteps({ ...mine, asked: "bestWhy" });
  const loss = winningChance(now.score, before.turn) - winningChance(reply.score, before.turn);
  const cp = (s: Evaluation["score"]) => (s.mate !== undefined ? (s.mate > 0 ? 1e4 : -1e4) : s.cp ?? 0) * (before.turn === "white" ? 1 : -1);
  const between = cp(now.score) - cp(reply.score);
  const head = headline(words, it, loss, slip.share);
  const [mover, top] = [asLine(makeUci(played), reply.line), asLine(makeUci(best), better.line)];
  const told = storyOf(before, it, head, readingSpeaks(words, it, loss), mover, top, { text: good.text, marks: good.drawing?.marks ?? [] }, loss, otherLines(before, played, best, find), between);
  const says = (text: string) => {
    if (viewer !== null && !c.theirSlip) return text;
    const plain = text.replace(/\bthe opponent\b/g, "them");
    return viewer === null ? nameWords(plain, before.turn) : turnWords(plain);
  };
  const list = asked === "why" ? onBoard(before, told.lines.why, told.why, true, tag) : onBoard(before, told.lines.best, told.best, false, tag);
  // (the reason's own sentence comes again as the move is played: said once, on the board that shows it)
  const once = list.flatMap((step, i) => {
    const next = list[i + 1];
    if (next && step.text !== next.text && step.text.startsWith(`${next.text} `)) return [];
    return [i && list[i - 1].text !== step.text && list[i - 1].text.startsWith(`${step.text} `) ? { ...step, text: list[i - 1].text } : step];
  }).map((step) => precise(step, { ...c, viewer: before.turn }));
  return once.map((step, i) => ({ ...step, text: says(step.text), drawing: { ...step.drawing!, ...(step.drawing!.at ? { at: [i, once.length] as [number, number] } : {}), marks: c.theirSlip ? turnMarks(step.drawing!.marks) : step.drawing!.marks } }));
}

/** Ideas that are about a line: the squares the arrow runs over are coloured in. */
const LINES = new Set(["discovery", "discovered", "skewer", "skewered", "pin", "pinned", "threatens", "lostSoon", "winSoon", "linedUp"]);

function toldBy(c: WhyAsked, first: Said, best: NormalMove): PlayableStep[] | undefined {
  const { asked, before, played, now, find, viewer } = c;
  const after = afterMove(before, played);
  const reply = find(after);
  let slip = first;
  if (asked === "why" && !aboutPlayed(slip)) {
    // (the reason is in the better move: but did this one lose something too?)
    const too = lostToo(before, played, best, find(afterMove(before, best)) ?? { score: now!.score, line: restOf(now) }, reply);
    if (too && aboutPlayed(too)) slip = too;
  }
  const yours = aboutPlayed(slip);
  const told = (words: string) => (viewer === null ? nameWords(words, before.turn) : c.theirSlip ? turnWords(words) : words); // (worked out for the side that slipped)
  const drawing = (marks: Mark[], at?: [number, number]) => ({ marks: c.theirSlip ? turnMarks(marks) : marks, tag: c.tag, ...(at ? { at } : {}) });

  const looks = looksAt(before, played, best, reply?.best, find);
  const it = formula(asked, slip, before, played, best, { ...looks, better: looks.better ?? { score: now!.score, line: restOf(now) } });
  const whole = !it.missing.includes("does") && !it.missing.includes("target");
  const detail = whole ? spelled(it) : undefined;
  const turn = played.to + best.to + before.fullmoves;
  const plain = plainWords(slip, turn);

  // the better move, when the slip lost something: what it does about that
  if (asked === "bestWhy" && yours) {
    if (!detail || slip.id === "lostTempo") return undefined;
    if (it.does === "leaves") {
      const does = leftAlone(before, played, best, `${it.target}`, reply?.best, looks.better?.line ?? restOf(now));
      return [{ text: told(does.text), arrows: [], board: bestBoard(before, best), drawing: drawing(does.marks) }];
    }
    return [{ text: told(detail), arrows: [], board: bestBoard(before, best), drawing: drawing(pictureOf(before, best, `${it.does} ${it.target}`, true, before.turn)) }];
  }
  // the reason is all in the better move: Why? says what that means for the one played, and leaves the better move to Show best
  if (asked === "why" && aboutBetter(slip) && whole) {
    const own = ofYourMove(slip, before, played, best, reply, find(afterMove(before, best))?.line ?? restOf(now), `${it.does}${it.target ? ` ${it.target}` : ""}`);
    if (own) return [{ text: told(own.text), arrows: [], drawing: drawing(own.marks.length ? own.marks : [{ kind: "square", at: played.to, tone: "bad" }]) }];
  }
  const steps = (drawnSteps(slip, slip.words, before, played, find, now, reply) ?? []).slice(0, -1);
  const lined = (step: PlayableStep): Mark[] => (LINES.has(slip.id) ? withLines(step.board?.position ?? after, step.drawing!.marks) : step.drawing!.marks);
  if (steps.length > 1) {
    // (played out: the plain line stands where the idea's name was)
    const first = asked === "why" && !/ is trapped$/.test(steps[0].text) ? plain : steps[0].text;
    return steps.map((step, i) => ({ ...step, text: told(i === 0 ? first : laterWords(step.text, first, step.board?.last && step.board.position.board.get(step.board.last.to)?.role)), drawing: drawing(lined(step), step.drawing!.at) }));
  }
  const picture = slip.id === "file" ? undefined : steps[0]; // (an open file: the whole of it)
  const allows = it.about === "allows" || (it.about === "does" && yours);
  const move = allows ? reply?.best : best;
  if (!picture && !move) return undefined;
  // (where the piece came from, seen through, when it's what it does from its new square that counts)
  const came: Mark[] = ["fork", "threatens"].includes(slip.id) && picture?.board && !isCastling(before, best) && !picture.board.position.board.get(best.from) ? [{ kind: "piece", at: best.from, role: before.board.get(best.from)!.role, color: before.turn }] : [];
  const marks = picture ? [...came, ...lined(picture)] : pictureOf(allows ? after : before, move!, whole ? `${it.does} ${it.target}` : slip.words, !allows, before.turn);
  const board = picture ? picture.board : allows ? undefined : bestBoard(before, best);
  const words = asked === "why" ? overPicture(slip, whole ? it : undefined, turn) : [detail ?? betterReason(slip)];
  return words.map((text, i) => ({ text: told(text), arrows: [], ...(board ? { board } : {}), drawing: drawing(marks, words.length > 1 ? [i, words.length] : undefined) }));
}

/** The better move, when what counts is that another piece stays where it is: what the better move does itself (it guards
 *  that piece, say), and only then what the other piece goes on doing. "Queen to e7 leaves your knight on e4, where it
 *  shields your bishop" gave the queen the credit for what the knight does. */
function leftAlone(before: Chess, played: NormalMove, best: NormalMove, target: string, reply: NormalMove | undefined, line?: string): { text: string; marks: Mark[] } {
  const you = before.turn;
  const after = afterMove(before, best);
  const [at, role, on] = [played.from, before.board.get(played.from)!.role, makeSquare(played.from)];
  const point = mainPoint(before, best, you, line);
  const pointed: Mark[] = (point?.arrows ?? []).map((a) => ({ kind: "arrow", from: a.from, to: a.to, tone: a.kind === "threat" ? "bad" : "good" }));
  // (it can be won there after the better move too: then it isn't safe, and shields nothing)
  const holds = ![...after.board[opposite(you)]].some((from) => after.isLegal({ from, to: at }) && exchangeGain(after, { from, to: at }) > 0);
  const job = /, (?:where it (shields .*)|(in the way of .*))$/.exec(target);
  if (job && holds && reply) {
    const lands = isCastling(before, best) ? undefined : after.board.get(best.to)!;
    const guards = !!lands && attacks(lands, best.to, after.board.occupied).has(at) && / now guards | adds another guard to /.test(point?.words ?? "") && !!point?.arrows.some((a) => a.to === at);
    const kept: Mark[] = [{ kind: "arrow", from: reply.from, to: at, tone: "bad", thin: true }, ...(job[1] ? [{ kind: "ring", at: reply.to, tone: "good" } as Mark] : [])];
    const goes = job[1] ? `still ${job[1]}` : `is still ${job[2]}`;
    if (guards) return { text: `Your ${lands!.role} ${point!.words.includes(" adds ") ? "adds another guard to" : "guards"} your ${role} on ${on}. The ${role} ${goes}.`, marks: [{ kind: "arrow", from: best.to, to: at, tone: "good" }, ...kept] };
    return { text: `${point ? `${point.words} ` : ""}Your ${role} on ${on} ${goes}.`, marks: [...pointed, ...kept] };
  }
  if (point) return { text: point.words, marks: pointed };
  if (holds && played.from !== best.from && /where it was safe$/.test(target)) return { text: `Your ${role} stays safe on ${on}.`, marks: [{ kind: "ring", at, tone: "good" }] };
  const idea = goodIdea(ideaWords(before, best, you));
  return { text: idea, marks: pictureOf(before, best, idea, true, you) };
}
/** No reason worked out for it (a good move, or a slip of theirs with nothing falling): what the coach's other checks said. */
function unnamed(c: WhyAsked): PlayableStep[] {
  const { asked, before, now, viewer } = c;
  const best = asked === "bestWhy" ? c.best : undefined;
  if (best) {
    const board = bestBoard(before, best);
    const point = mainPoint(before, best, viewer, restOf(now));
    if (point) return [{ text: point.words, board, arrows: point.arrows }];
    return [{ text: goodIdea(ideaWords(before, best, viewer)), board, arrows: isCastling(before, best) ? [] : [{ from: best.from, to: best.to, kind: c.theirSlip ? "threat" : "point" }] }];
  }
  // (their slip, with nothing to point at: no more than that)
  if (/^(A loose move|Not their best)/.test(c.text)) return [{ text: nothingFalls(undefined, false), arrows: [] }];
  return [{ text: c.text, arrows: c.arrows }];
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
const EMPTY = /^(Nothing falls\. The better move does more|You passed up a chance|This way, that doesn't happen|Just a small difference|Only a little more accurate)|was a little more accurate\.$| kept (you|the game|a bigger)| gave you the better chances|^(A loose move|Not (the|their) best|A small slip|(Only a small difference|The game turned here)\.$)/;
/** (once it has been said that the difference is small, or that the game turned, what the better move does is all there is to add) */
export const emptyReason = (words: string) => EMPTY.test(words);
