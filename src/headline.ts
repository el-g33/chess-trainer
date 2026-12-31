// The headline over a slip: a few words for the idea, and the board tells the rest (src/story.ts). Two readers of the
// same position: the phrasebook, which is right about plain things (a free piece, a fork, a checkmate), and the
// reading of Stockfish's two lines (src/coachRead.ts), which is right about more of the quiet ones. Where the phrasebook
// is vague or soft, the reading speaks. The rules were settled on the owner's own slips, a new 50 at a time. Pure.
import type { Chess } from "chessops/chess";
import type { NormalMove } from "chessops/types";
import { makeUci } from "chessops/util";

import { type Answer, type Lines, explain } from "./coachRead";
import type { Evaluation } from "./review";

/** Both moves' lines and scores, read as one: what the slip came down to. */
export function readSlip(before: Chess, played: NormalMove, best: NormalMove, looks: { played: Evaluation; better: Evaluation; pass?: Evaluation }): Answer | undefined {
  const sign = before.turn === "white" ? 1 : -1;
  const look = (first: NormalMove | undefined, it: Evaluation): Lines["best"] => {
    const { cp, mate } = it.score;
    const line = `${first ? `${makeUci(first)} ` : ""}${it.line ?? ""}`.trim();
    const row: [string, number, string] = mate !== undefined ? ["mate", mate * sign, line] : ["cp", (cp ?? 0) * sign, line];
    // (the reading was made for four depths of the same search, and believes what most of them say: the app has one)
    return { 14: row, 16: row, 18: row, 20: row };
  };
  return explain(before, makeUci(played), makeUci(best), {
    played: look(played, looks.played),
    best: look(best, looks.better),
    ...(looks.pass?.line ? { pass: look(undefined, looks.pass) } : {}),
  });
}

const VAGUE = /You missed a chance|few moves|turns their best reply|could have used/;
const SOFT = /^Now .* comes|comes with check|chases|goes after|hits your|open [a-h]-file|passed pawn|breaks against|into [a-h]\d|develops with tempo/;
const LOOSE = /lost its guard|more times than|open to attack|can be taken/;
const FREE = /could have taken|free to take|checkmate/;
const GIVEN = /Your (knight|bishop|rook|queen) has gone|left your (knight|bishop|rook|queen) hang|put your (knight|bishop|rook|queen)|gave up more|costs you more/;
const MATERIAL = /could have won|falls|watch your/;
const PAWN = /pawn falls|won a pawn/;
/** Kinds of answer concrete enough to go before a piece that falls a few moves on. */
const HARD = new Set(["material", "missedMaterial", "mate", "mateMissed", "queens", "queensMissed", "stopPawn", "forkReply", "skewerKing", "pinned", "pins", "tempoWin", "tempoFork", "threatFork", "hitsPin", "replyLine", "sameTake", "perpetual", "pawnEnding", "hits", "openLine", "shield"]);
/** ...and those that say no more than the phrasebook's own line. */
const SAME = new Set(["checks", "journey", "chased", "push", "later", "miss-later", "trap", "openFile"]);
const BIG = 20; // points of winning chance: a pawn a few moves on isn't the reason for that

/** Does the reading speak, rather than the phrasebook? (`words`: the phrasebook's, `loss`: points of winning chance) */
export function readingSpeaks(words: string, it: Answer, loss: number): boolean {
  if (it.kind === "none") return /turns their best reply/.test(words);
  if (it.mech === "checks") return false;
  if (it.kind === "level") return true;
  if (["miss-free", "queens", "stopPawn"].includes(it.mech) && !FREE.test(words) && !GIVEN.test(words)) return true;
  if (VAGUE.test(words)) {
    if (it.mech === "miss-later" || it.mech === "later") return !MATERIAL.test(words);
    return !(MATERIAL.test(words) && !HARD.has(it.kind) && !(PAWN.test(words) && loss >= BIG));
  }
  if (SOFT.test(words) && !SAME.has(it.mech)) return true;
  return LOOSE.test(words) && ["guardLeft", "opened"].includes(it.mech);
}

const MISSED = "You missed a chance to ";
const aPiece = (role: string, whose: "your" | "their") => (role === "queen" ? `${whose} queen` : `a ${role}`);

/** The headline, from whichever of the two speaks. `share`: how much of the slip the phrasebook's reason explains. */
export function headline(words: string, it: Answer, loss: number, share = 0): string {
  return pick(words, it, loss, share).replace(/\b2 pawns/, "two pawns");
}
function pick(words: string, it: Answer, loss: number, share: number): string {
  const own = it.head === "A little more accurate" && loss >= 10 ? "There was a better move" : it.head;
  const falls = (role: string) => it.falls.includes(role);
  // (its grade says it cost something: "both moves are fine" would argue with that)
  if (it.kind === "level") return "Hardly anything between the two moves";
  let m: RegExpExecArray | null;
  if (readingSpeaks(words, it, loss)) {
    // the tempo, and what it's for
    m = /could have won a (pawn|knight|bishop|rook)/.exec(words);
    return m && falls(m[1]) && share >= 0.5 && it.kind === "hits" && /(gain a|develop with|gain space with) tempo$/.test(own) ? `${MISSED}gain a tempo and win a ${m[1]}` : own;
  }
  if (it.takes && /their \w+ for nothing|Their \w+ was free/.test(words)) return `${MISSED}win ${aPiece(it.takes, "their")}`;
  if (/checkmate you|force checkmate/.test(words)) return "You've allowed checkmate";
  if (/your pieces could have attacked two|you had a fork/.test(words)) return `${MISSED}play a fork`;
  if (/their pieces can attack two|two of your pieces are in trouble/.test(words)) return "You've allowed a fork";
  if (words.startsWith("One of your pieces moves away")) return `${MISSED}play a discovered attack`;
  if (words.startsWith("One of their pieces moves away")) return "You've allowed a discovered attack";
  if (it.kind === "material" || it.kind === "mate") return own;
  if ((m = /guard away from your (pawn|knight|bishop|rook)/.exec(words))) return `You lose a ${m[1]}`;
  if ((m = /[Yy]our (pawn|knight|bishop|rook|queen)\b/.exec(words)) && /hang|falls|can be taken|gone to a square|more times|needed looking|in danger|isn.t safe|lost its guard|watch your|costs you more/.test(words))
    return `You lose ${aPiece(m[1], "your")}`;
  if (/more than you got|costs you more/.test(words)) return "You lose material";
  if ((m = /could have won (a|the) (pawn|knight|bishop|rook|queen|exchange)/.exec(words))) return `${MISSED}win ${m[1]} ${m[2]}`;
  if (/king should come out/.test(words)) return `${MISSED}bring your king into the game`;
  if ((m = /best reply into a mistake\.(?: >)? The (queen|rook|bishop|knight|pawn) falls/.exec(words)) && falls(m[1])) return `${MISSED}win ${aPiece(m[1], "their")}`;
  if ((m = /^Your move doesn't stop (.+? to [a-h][1-8])\./.exec(words))) return `You've allowed ${m[1]}`;
  if ((m = /^Now (?:their )?(.+? to [a-h][1-8]) comes/.exec(words))) return `You've allowed ${m[1]}`;
  if ((m = /(You missed a chance to [^.]+)/.exec(words))) return m[1];
  return own;
}
