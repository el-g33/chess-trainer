// The fact checker over a saved slip: what the app shows under Why? and Show best, Why? (src/why.ts), each picture with
// its board, handed to tools/factCheck.ts.
import { makeUci } from "chessops/util";

import { afterMove } from "../src/coach";
import { slipSays } from "../src/phrasebook";
import { verdict } from "../src/narrate";
import type { PlayableStep } from "../src/playable";
import { storySteps, whySteps } from "../src/why";
import { type Asked, type Shown, factCheck } from "./factCheck";
import { type Slip, setUp } from "./whyCheck";

/** The slip and its pictures, as the checker reads them. */
export function slipSteps(slip: Slip): Asked | undefined {
  const { before, played, best, after, find, now, review } = setUp(slip);
  const said = slipSays(slip.rating, before, played, now, find, verdict(review, before, after, find(after), before.turn, 1, false, now));
  if (!said) return undefined;
  const steps = (asked: "why" | "bestWhy"): Shown[] => {
    const about = { asked, before, played, best, now, find, viewer: before.turn, tag: slip.rating, text: said.words, arrows: [], slip: said };
    return (storySteps(about) ?? whySteps(about)).map((s: PlayableStep) => ({
      text: s.text, from: s.board?.from ?? before, last: s.board?.last ?? played, at: s.board?.position ?? afterMove(before, played),
    }));
  };
  const line = (move: typeof best, rest?: string) => [makeUci(move), ...(rest ?? "").split(" ").filter(Boolean)];
  return { before, played, best, playedLine: line(played, slip.looks.played?.line), bestLine: line(best, slip.looks.better?.line), why: steps("why"), bestWhy: steps("bestWhy") };
}

export function checkFacts(slip: Slip) {
  const asked = slipSteps(slip);
  return asked ? factCheck(asked) : { found: [], read: 0, unread: [], idle: 0 };
}
