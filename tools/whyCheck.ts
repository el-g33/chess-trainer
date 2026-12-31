// The check for empty reasons, run in Node by tools/why-check.mjs: for every saved slip, what the app shows under
// Why? and under Show best, Why? (the same code: src/why.ts), and the formula's blanks for it (src/formula.ts).
import { Chess } from "chessops/chess";
import { parseFen } from "chessops/fen";
import type { NormalMove } from "chessops/types";
import { makeUci, opposite, parseUci } from "chessops/util";

import { afterMove } from "../src/coach";
import { type Formula, formula } from "../src/formula";
import { type Looks, questions } from "../src/futures";
import { type Said, slipSays } from "../src/phrasebook";
import type { Score } from "../src/coach";
import { verdict } from "../src/narrate";
import { type Evaluation, type Review, fenOf, winningChance } from "../src/review";
import { aboutPlayed } from "../src/grades";
import { turnWords } from "../src/otherSide";
import type { PlayableStep } from "../src/playable";
import { emptyReason, whySteps } from "../src/why";

/** What a second tap on the same picture may say: why it can't be helped, or what it wins. */
const ADDS = /^(You (win|lose|keep) |It's attacked |A \w+ is worth more |Its guard |Nothing can take |It can't )/;

export interface Slip { fen: string; played: string; best: string | NormalMove; rating: string; own: boolean; looks: Looks }
export interface Checked { fen: string; played: string; best: string; rating: string; own: boolean; id: string; asked: "why" | "bestWhy"; shows: string[]; empty: boolean; drawn: boolean; wrong: boolean; again: boolean; theirs: string[]; theirsEmpty: boolean; formula: Formula }

/** A saved slip, with Stockfish's looks at it where the coach would find them. */
export function setUp(slip: Slip) {
  const before = Chess.fromSetup(parseFen(slip.fen).unwrap()).unwrap();
  const played = parseUci(slip.played) as NormalMove;
  const best = typeof slip.best === "string" ? (parseUci(slip.best) as NormalMove) : slip.best;
  const after = afterMove(before, played);
  const first = parseUci((slip.looks.played?.line ?? "").split(" ")[0]) as NormalMove | undefined;
  const reply = first && after.isLegal(first) ? first : undefined;
  const answer = parseUci((slip.looks.better?.line ?? "").split(" ")[0]) as NormalMove | undefined;
  const known = new Map<string, Evaluation>();
  for (const [name, position] of Object.entries(questions(before, played, best, reply, answer))) {
    const look = slip.looks[name as keyof Looks];
    const move = parseUci((look?.line ?? "").split(" ")[0]) as NormalMove | undefined;
    const second = (look as { second?: { score: Score; line: string } } | undefined)?.second;
    if (position && look) known.set(fenOf(position), { ...look, second: undefined, ...(move ? { best: move } : {}), ...(second ? { secondScore: second.score, secondLine: second.line } : {}) } as Evaluation);
  }
  const find = (position: Chess) => known.get(fenOf(position));
  const now = { score: slip.looks.better!.score, line: `${makeUci(best)} ${slip.looks.better!.line ?? ""}`, best } as Evaluation;
  const review = { rating: slip.rating, bestSan: "", symbol: "", chanceBefore: winningChance(now.score, before.turn), chanceAfter: winningChance(find(after)!.score, before.turn) } as unknown as Review;
  return { before, played, best, after, find, now, review };
}

/** `seen`: called with the steps themselves (for looking at the drawings). */
export function check(slip: Slip, seen?: (asked: "why" | "bestWhy", said: Said | undefined, steps: PlayableStep[]) => void): Checked[] {
  const { before, played, best, after, find, now, review } = setUp(slip);
  const old = verdict(review, before, after, find(after), before.turn, 1, false, now);
  const said: Said | undefined = slipSays(slip.rating, before, played, now, find, old);
  return (["why", "bestWhy"] as const).map((asked) => {
    const steps = whySteps({ asked, before, played, best, now, find, viewer: before.turn, tag: slip.rating, text: said?.words ?? old, arrows: [], slip: said });
    seen?.(asked, said, steps);
    // (the same slip, made by the other player: the words turned round)
    const theirs = whySteps({ asked, before, played, best, now, find, viewer: opposite(before.turn), tag: slip.rating, text: said ? turnWords(said.words) : verdict(review, before, after, find(after), opposite(before.turn), 1, false, now), arrows: [], slip: said, theirSlip: true });
    return {
      fen: slip.fen, played: slip.played, best: makeUci(best), rating: slip.rating, own: slip.own, id: said?.id ?? "none", asked, shows: steps.map((s) => s.text),
      theirs: theirs.map((s) => s.text), theirsEmpty: !said || theirs.every((s) => emptyReason(s.text)),
      empty: steps.every((s) => emptyReason(s.text)), drawn: steps.some((s) => s.drawing?.marks.length || s.arrows.length), 
      // (the reason is in the better move, and all it shows is what they do after yours)
      wrong: !!said && !aboutPlayed(said) && steps.length === 1 && !steps[0].board && /^Their /.test(steps[0].text),
      // (one picture, two taps: the second has to add something the first left out)
      again: steps.some((s, i) => i > 0 && !!s.drawing && s.board?.position === steps[i - 1].board?.position && JSON.stringify(s.drawing.marks) === JSON.stringify(steps[i - 1].drawing?.marks) && !ADDS.test(s.text)),
      formula: formula(asked, said, before, played, best, slip.looks),
    };
  });
}
