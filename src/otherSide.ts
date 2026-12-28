// The coach's words and drawings on a slip are worked out for the side that made it. When that's your opponent,
// they're turned round: "Your knight is hanging" is "Their knight is hanging", and what was a threat is your chance.
import type { Mark } from "./drawings";

const OTHER: Record<string, string> = { your: "their", their: "your", you: "they", they: "you", them: "you", "you're": "they're", "they're": "you're", yours: "theirs", theirs: "yours" };

export const turnWords = (words: string): string =>
  words.replace(/\b(checkmate|against|for|to|cost|costs|leaves?|gives?|lets?|kept|keeps?) you\b(?!')/g, "$1 THEM")
    .replace(/\b(?:you're|they're|yours|theirs|your|their|you|they|them)\b/gi, (word) => {
      if (word === "THEM") return "them";
      const other = OTHER[word.toLowerCase()];
      return /^[A-Z]/.test(word) ? other[0].toUpperCase() + other.slice(1) : other;
    });

const TONE = { good: "bad", bad: "good", plan: "plan" } as const;
export const turnMarks = (marks: Mark[]): Mark[] => marks.map((mark) => ("tone" in mark ? { ...mark, tone: TONE[mark.tone] } : mark));
