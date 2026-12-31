// The fact checker over a saved slip: what the app shows under Why? and Show best, Why? (src/why.ts), each picture with
// its board, handed to tools/factCheck.ts.
import type { NormalMove } from "chessops/types";
import { makeUci, parseUci } from "chessops/util";

import { afterMove } from "../src/coach";
import { otherLines } from "../src/otherLines";
import { slipSays } from "../src/phrasebook";
import { verdict } from "../src/narrate";
import type { PlayableStep } from "../src/playable";
import { fenOf } from "../src/review";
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
  const [why, bestWhy] = [steps("why"), steps("bestWhy")];
  // (the story may be told on another of Stockfish's level lines: the one its boards come from)
  const others = otherLines(before, played, best, find);
  const told = (main: string[], rest: string[], shown: Shown[]) => {
    const lines = [main, ...rest.map((l) => l.split(" "))];
    const met = lines.map((l) => {
      const boards = new Set<string>();
      let at = before;
      for (const u of l) {
        const m = parseUci(u) as NormalMove | undefined;
        if (!m || !at.isLegal(m)) break;
        boards.add(fenOf((at = afterMove(at, m))));
      }
      return shown.filter((x) => boards.has(fenOf(x.at))).length;
    });
    return lines[met.indexOf(Math.max(...met))];
  };
  return { before, played, best, playedLine: told(line(played, slip.looks.played?.line), others.yours, why), bestLine: told(line(best, slip.looks.better?.line), others.better, bestWhy), why, bestWhy };
}

export function checkFacts(slip: Slip) {
  const asked = slipSteps(slip);
  return asked ? factCheck(asked) : { found: [], read: 0, unread: [], idle: 0 };
}
