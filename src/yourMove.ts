// Why? is about the move you played; Show best is about the better one. When nothing falls and the reason is something
// the better move does, this says what that means for yours: what it gives them time for ("Now knight to c3 comes,
// chasing your queen."), what it doesn't do ("Your move doesn't guard f4."), or else what was missed ("You missed a
// chance to go after their knight on e5."). The better move itself is never named here. Pure.
import { attacks } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import type { NormalMove } from "chessops/types";
import { makeUci, opposite, parseSquare } from "chessops/util";

import { afterMove, isCastling } from "./coach";
import type { Mark } from "./drawings";
import { purpose, theirs } from "./futures";
import type { PhraseId, Said } from "./phrasebook";
import { pictureOf } from "./pictures";
import { type Evaluation, winningChance } from "./review";

/** Reasons that are about the better move alone (the others say what your move lost, or a prize you could have had). */
const BETTER = new Set<PhraseId>(["threatens", "prepares", "level", "turned", "safer", "tempo", "blocksIt", "breaks", "pawns", "attack", "develop", "covers", "swap", "activity", "denies", "file", "helps", "centre", "stopsIt",
  "ready", "offer", "noCastle", "joins", "withTempo", "guards", "kingSafety", "pins", "sentBack"]);
export const aboutBetter = (said: Said) => BETTER.has(said.id);

const VALUE = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 100 };
const cap = (words: string) => words[0].toUpperCase() + words.slice(1);
export interface Told { text: string; marks: Mark[] }

/** What their best reply does to you now (undefined: nothing plain, or they'd play it after the better move as well). */
function nowThey(before: Chess, played: NormalMove, best: NormalMove, reply: NormalMove | undefined, better: string | undefined): Told | undefined {
  const a = afterMove(before, played);
  if (!reply || !a.isLegal(reply) || isCastling(a, reply) || a.board.get(reply.to)) return undefined;
  const b = afterMove(before, best);
  if (better?.split(" ")[0] === makeUci(reply)) return undefined;
  const then = afterMove(a, reply);
  const it = a.board.get(reply.from)!;
  const move = `${it.role} to ${makeUci(reply).slice(2, 4)}`;
  // (your piece that just moved, hit by something smaller: it has to move again)
  const mine = then.board.get(played.to);
  const chased = mine && !isCastling(before, played) && VALUE[mine.role] > VALUE[it.role] && mine.role !== "king" && attacks(it, reply.to, then.board.occupied).has(played.to) && !attacks(it, reply.from, a.board.occupied).has(played.to);
  const aim = chased ? `chasing your ${mine.role}` : then.isCheck() ? undefined : purpose(a, reply);
  if (!aim) return undefined;
  const words = chased ? aim : theirs(aim);
  // (it does the same after the better move: no fault of yours)
  if (!chased && b.isLegal(reply) && b.board.get(reply.from)?.role === it.role && purpose(b, reply) === aim && !b.isCheck() && !busy(b, best)) return undefined;
  return { text: `Now ${move} comes, ${words}.`, marks: pictureOf(a, reply, words, false, before.turn) };
}
/** Does the better move give them something to see to first (a piece hit)? */
const busy = (b: Chess, best: NormalMove) => {
  const it = b.board.get(best.to);
  return !!it && [...attacks(it, best.to, b.board.occupied).intersect(b.board[b.turn])].some((s) => b.board.get(s)!.role !== "pawn" && b.board.get(s)!.role !== "king");
};

/** "goes after" is "go after", "takes" is "take". */
const base = (verb: string) => (({ goes: "go", is: "be", does: "do" }) as Record<string, string>)[verb] ?? verb.replace(/(ss|sh|ch|x|z)es$/, "$1").replace(/ies$/, "y").replace(/([^s])s$/, "$1");

/** What the better move does, as what yours didn't do, or as the chance that went by. */
function without(does: string, a: Chess, you: Chess["turn"]): string | undefined {
  const can = (whose: string, what: string) => `Now ${whose} can ${what}.`;
  let m = /^gets there before (their pawn), which would (.+)$/.exec(does);
  if (m) return can(m[1], m[2]);
  m = /^hits (their \w+) before it can (.+)$/.exec(does);
  if (m) return can(m[1], m[2]);
  m = /^means (.+?) won't come with check$/.exec(does);
  if (m) return `After your move, ${m[1]} comes with check.`;
  m = /^guards ([a-h][1-8]), so (.+) no longer works$/.exec(does) ;
  if (m) return `Your move still allows ${m[2]}.`;
  m = /^(?:guards|adds another guard to) (your .+?)(?: from their \w+|, which .+)?$/.exec(does);
  if (m && !/ and \w+s /.test(m[1])) {
    // (only when it's so: nothing of yours guards it after your move)
    const square = /[a-h][1-8]/.exec(m[1])?.[0];
    const at = square ? parseSquare(square) : undefined;
    if (at !== undefined && !a.kingAttackers(at, you, a.board.occupied).isEmpty()) return `${cap(m[1])} could have used another guard.`;
    return `Your move doesn't guard ${m[1]}.`;
  }
  m = /^is ready for (.+)$/.exec(does);
  if (m) return `Your move isn't ready for ${m[1]}.`;
  m = /^stops (.+)$/.exec(does);
  if (m && !/^them castling/.test(m[1])) return `Your move doesn't stop ${m[1]}.`;
  m = /^keeps (their .+) out of ([a-h][1-8])(.*)$/.exec(does);
  if (m) return `Your move lets ${m[1]} into ${m[2]}${m[3]}.`;
  m = /^holds up (.+)$/.exec(does);
  if (m) return `Your move doesn't hold up ${m[1]}.`;
  if (/^stops them castling/.test(does)) return "You missed a chance to stop them castling.";
  if (/^works because/.test(does)) return "You missed a chance to give something up and get more back.";
  if (/^(moves your|was |means |leaves )/.test(does)) return undefined;
  m = /^threatens to take (.+)$/.exec(does);
  if (m) return `You missed a chance to go after ${m[1]}.`;
  m = /^threatens (\w+ to [a-h][1-8].*)$/.exec(does);
  if (m) return `You missed a chance to threaten ${m[1]}.`;
  m = /^is the pawn break, (.+)$/.exec(does);
  if (m) return `You missed the pawn break, ${m[1]}.`;
  m = /^clears the way to castle/.exec(does);
  if (m) return "You missed a chance to get ready to castle.";
  m = /^gives check(.*)$/.exec(does);
  if (m) return `You missed a check${m[1]}.`;
  m = /^takes (their \w+)$/.exec(does);
  if (m) return `You missed a chance to take ${m[1]}.`;
  m = /^clears the way for you to castle/.exec(does);
  if (m) return "You missed a chance to clear the way to castle.";
  m = /^gives up (your \w+) for (.+)$/.exec(does);
  if (m) return `You missed a sacrifice: ${m[1]} for ${m[2]}.`;
  if (/^makes room for the pieces behind it/.test(does)) return "You missed a chance to make room for your pieces.";
  m = /^spares you (.+)$/.exec(does);
  if (m) return `You missed a chance to avoid ${m[1]}.`;
  // (one thing at a time: what comes after it is Show best's to tell)
  const [verb, ...rest] = does.replace(/, (?:and|then) .+ (?:comes|come) next.*$/, "").split(" ");
  return `You missed a chance to ${base(verb)} ${rest.join(" ").replace(/ and (\w+s) /g, (all, v: string) => (/^(hits|attacks|guards|adds|opens|goes|stops|takes|puts|gives|keeps|makes|clears|brings|covers)$/.test(v) ? ` and ${base(v)} ` : all))}.`;
}

/** Their second choice, when Stockfish has it level with the first: worth showing if it does something you can see and the first doesn't. */
const LEVEL = 2; // (per cent of winning chance: too small to lose a grade over)
function asGood(reply: Evaluation | undefined, a: Chess): NormalMove | undefined {
  if (!reply?.second || !reply.secondScore) return undefined;
  const [first, second] = [reply.own ?? reply.score, reply.secondScore].map((s) => winningChance(s, a.turn));
  return first - second <= LEVEL ? reply.second : undefined;
}

/** What Why? says of your own move, when the reason is all in the better one. `does`: what the better move does. */
export function ofYourMove(said: Said, before: Chess, played: NormalMove, best: NormalMove, reply: Evaluation | undefined, better: string | undefined, does: string): Told | undefined {
  const a = afterMove(before, played);
  // (a fork, a win or a checkmate that went by matters more than what they can do now)
  const big = /checkmate|winning|forking/.test(does);
  const it = (big ? undefined : nowThey(before, played, best, reply?.best, better) ?? nowThey(before, played, best, asGood(reply, a), better)) ?? (() => {
    const text = without(does, a, before.turn);
    return text ? { text, marks: named(a, text, before.turn) } : undefined;
  })();
  if (!it) return undefined;
  const first = said.id === "level" ? "Only a small difference. " : said.id === "turned" ? "The game turned here. " : "";
  return { text: first + it.text, marks: it.marks };
}

/** The pieces and squares the words name, ringed on the board as it stands (nothing named: your own move's square). */
function named(a: Chess, text: string, you: Chess["turn"]): Mark[] {
  const marks = [...new Set(text.match(/\b[a-h][1-8]\b/g) ?? [])].map((s) => parseSquare(s)!).slice(0, 3).map((at): Mark => {
    const there = a.board.get(at);
    return there ? { kind: "ring", at, tone: there.color === you ? "bad" : "good" } : { kind: "square", at, tone: "plan" };
  });
  if (marks.length) return marks;
  // (one of a kind: no square in the words, but only one it could be)
  const [, whose, role] = /\b(your|their) (queen|rook|bishop|knight|king)\b/.exec(text) ?? [];
  const all = role ? [...a.board.pieces(whose === "your" ? you : opposite(you), role as "queen")] : [];
  return all.length === 1 ? [{ kind: "ring", at: all[0], tone: whose === "your" ? "bad" : "good" }] : [];
}
