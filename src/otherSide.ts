// The coach's words and drawings on a slip are worked out for the side that made it. When that's your opponent,
// they're turned round: "Your knight is hanging" is "Their knight is hanging", and what was a threat is your chance.
import type { Color } from "chessops/types";

import type { Mark } from "./drawings";

const OTHER: Record<string, string> = { your: "their", their: "your", you: "they", they: "you", them: "you", "you're": "they're", "they're": "you're", yours: "theirs", theirs: "yours" };

export const turnWords = (words: string): string =>
  words.replace(/\b(checkmate|against|for|to|spares?|cost|costs|leaves?|gives?|lets?|kept|keeps?|suits|gets?) you\b(?!')/g, "$1 THEM")
    .replace(/\b(?:you're|they're|yours|theirs|your|their|you|they|them)\b/gi, (word) => {
      if (word === "THEM") return "them";
      const other = OTHER[word.toLowerCase()];
      return /^[A-Z]/.test(word) ? other[0].toUpperCase() + other.slice(1) : other;
    });

const TONE = { good: "bad", bad: "good", plan: "plan" } as const;
export const turnMarks = (marks: Mark[]): Mark[] => marks.map((mark) => ("tone" in mark ? { ...mark, tone: TONE[mark.tone] } : mark));

// A game between two other players: nobody is "you", so the words name the sides instead.
// "That lets them pin your knight" (White's slip) is "That lets Black pin White's knight".
const SHORT: Record<string, string> = { "'re": "is", "'ve": "has", "'d": "would", "'ll": "will" };
const OBJECT = /\b(?:lets?|gives?|gave|for|to|against|of|costs?|leaves?|kept|keeps?|stops?|suits|spares|with|than|on|gets?|helps?|puts|checkmates?|makes?)$/i; // ("lets you castle")
const SAME = /^(?:can|can't|cannot|could|couldn't|would|wouldn't|will|won't|should|must|did|didn't|had|was|got|left|missed|allowed|lost|won|gave|took|made|moved|found|kept|put|let|recaptured|exposed|opened|blocked|passed|castled|brought|walked|[a-z]*[^e]ed)$/i;
const ODD: Record<string, string> = { are: "is", were: "was", have: "has", do: "does", "don't": "doesn't", "aren't": "isn't", "weren't": "wasn't", "haven't": "hasn't", go: "goes" };
const oneDoes = (verb: string) => (SAME.test(verb) ? verb : ODD[verb] ?? (/(?:s|x|z|ch|sh)$/.test(verb) ? `${verb}es` : /[^aeiou]y$/.test(verb) ? `${verb.slice(0, -1)}ies` : `${verb}s`));

export function nameWords(words: string, mover: Color): string {
  const [you, they] = mover === "white" ? ["White", "Black"] : ["Black", "White"];
  let last = ""; // (the side named last in the sentence: its own things are "their" things)
  return words.replace(/[.?!:](?=\s)|\b(?:(yours?|theirs?)|(you|they|them)('(?:re|ve|d|ll))?)\b(?:( (?:still|then|already|just|now|never|simply|also|only|both|either))? (?!you|the[iym]|when\b|if\b|in\b|on\b|with\b|for\b|to\b|and\b)([a-z']+))?/gi,
    (all: string, whose: string | undefined, who: string | undefined, short: string | undefined, adverb = "", next: string | undefined, at: number) => {
      if (!whose && !who) {
        last = "";
        return all;
      }
      const side = /^y/i.test(whose ?? who!) ? you : they;
      const again = last === side;
      last = side;
      const rest = `${adverb}${next ? ` ${next}` : ""}`;
      if (whose) return `${!again ? `${side}'s` : /s$/i.test(whose) ? "theirs" : "their"}${rest}`;
      if (short) return `${side} ${SHORT[short.toLowerCase()]}${rest}`;
      if (/^them$/i.test(who!) || !next || (OBJECT.test(words.slice(0, at).trimEnd()) && next !== "guard")) return `${side}${rest}`;
      return `${side}${adverb} ${oneDoes(next)}`;
    });
}
