// Story lessons: one position of an opening told as a story on a moving board.
// The coach talks a move at a time, you play the moves that matter, and a wrong
// one shows what it allows. Written as data, so a new lesson is only words and
// moves; src/app/storyLesson.ts plays them. Every reason was checked with
// Stockfish 19. Each spoken line has its own name (`id`), so a recording of it
// can be added later; numbers from your own games stay out of the spoken lines.
import { Chess, normalizeMove } from "chessops/chess";
import type { NormalMove } from "chessops/types";
import { parseUci } from "chessops/util";

import { openingNamed } from "./openings";
import { type Slot, mainSlot } from "./repertoire";
import type { Ask, Story } from "./stories/beats";
import { CATALAN } from "./stories/catalan";
import { JOBAVA } from "./stories/jobava";
import { JOBAVA_MORE } from "./stories/jobava-more";
import { KID } from "./stories/kings-indian";
import { LION } from "./stories/lion";
import { OPEN_GAME } from "./stories/open-game";
import { PIRC } from "./stories/pirc";
import { SLAV } from "./stories/slav";
import { CARO } from "./stories/caro-kann";
import { FRENCH } from "./stories/french";
import { SICILIAN } from "./stories/sicilian";
import { KAN } from "./stories/kan";
import { LONDON } from "./stories/london";
import { ITALIAN } from "./stories/italian";
import { QUEENS_GAMBIT } from "./stories/queens-gambit";
import { RUY_LOPEZ } from "./stories/ruy-lopez";
import { SCOTCH } from "./stories/scotch";
import { ENGLISH } from "./stories/english";
import { NIMZO } from "./stories/nimzo-indian";
import { STAFFORD } from "./stories/stafford";
import { ALIEN } from "./stories/alien";
import { ALAPIN } from "./stories/alapin";
import { VIENNA } from "./stories/vienna";
import { FRENCH_ADVANCE } from "./stories/french-advance";
import { ANTI_SCANDINAVIAN } from "./stories/anti-scandinavian";
import { CARO_ADVANCE } from "./stories/caro-advance";
import { ANTI_PIRC } from "./stories/anti-pirc";
import { KINGS_GAMBIT } from "./stories/kings-gambit";
import { MIDDLEGAME } from "./stories/middlegame";
import { DUTCH } from "./stories/dutch";
import { QGA } from "./stories/queens-gambit-accepted";
import { BENONI } from "./stories/benoni";
import { PHILIDOR } from "./stories/philidor";
import { PETROFF } from "./stories/petroff";
import { ANTI_ENGLISH } from "./stories/anti-english";
import { QGD } from "./stories/qgd";
import { SCANDINAVIAN } from "./stories/scandinavian";
import { STORY_ANSWERS } from "./storyAnswers";

export type StoryGrade = "best" | "good" | "inaccuracy" | "mistake" | "blunder";
export const GRADE_WORDS: Record<StoryGrade, string> = {
  best: "Best move", good: "Good move", inaccuracy: "Inaccuracy", mistake: "Mistake", blunder: "Blunder",
};

export type { Ask, Beat, Story } from "./stories/beats";

/** Every course's lessons (each course has its own file in src/stories). */
export const STORIES: Story[] = [...JOBAVA, ...JOBAVA_MORE, ...LION, ...PIRC, ...KID, ...OPEN_GAME, ...SCANDINAVIAN, ...QGD, ...SLAV, ...CARO, ...FRENCH, ...SICILIAN, ...KAN, ...LONDON, ...ITALIAN, ...QUEENS_GAMBIT, ...RUY_LOPEZ, ...SCOTCH, ...ENGLISH, ...ANTI_ENGLISH, ...NIMZO, ...STAFFORD, ...ALIEN, ...ALAPIN, ...VIENNA, ...FRENCH_ADVANCE, ...ANTI_SCANDINAVIAN, ...CARO_ADVANCE, ...DUTCH, ...MIDDLEGAME, ...ANTI_PIRC, ...PHILIDOR, ...PETROFF, ...KINGS_GAMBIT, ...QGA, ...BENONI, ...CATALAN];

export const askCount = (story: Story) => story.beats.filter((b) => "ask" in b).length;

/** Plays a move written as two squares; undefined if it isn't legal there. */
export function storyMove(position: Chess, uci: string): NormalMove | undefined {
  const given = parseUci(uci);
  if (!given) return undefined;
  const move = normalizeMove(position, given) as NormalMove;
  return position.isLegal(move) ? move : undefined;
}

/** How good your move is: by how much of the best move's edge it gives away (hundredths of a pawn).
 *  `main`, the move the lesson goes on with, is always right: a second look can put it a hair behind another. */
export function gradeAnswer(ask: string, uci: string, main?: string): { grade: StoryGrade; missed: boolean; then: string[] } | undefined {
  const all = (STORY_ANSWERS[ask] ?? []).map((line) => line.split(" ")); // (none until loadAnswers)
  // (castling can also come as the king onto its rook)
  const castled = uci.replace(/^(e[18])h([18])$/, "$1g$2").replace(/^(e[18])a([18])$/, "$1c$2");
  const mine = all.find(([move]) => move === uci) ?? all.find(([move]) => move.slice(0, 4) === uci.slice(0, 4)) ?? all.find(([move]) => move === castled);
  if (!mine) return undefined;
  const drop = Math.max(...all.map(([, score]) => Number(score))) - Number(mine[1]);
  const missed = Number(mine[1]) >= -30; // you're still fine: a chance missed, not a game lost
  const sameWin = Number(mine[1]) >= 500 && drop <= 30; // both win easily
  const grade = drop <= 10 || sameWin || uci === main ? "best" : drop <= 40 ? "good" : drop <= 90 ? "inaccuracy" : drop <= 180 || missed ? "mistake" : "blunder";
  return { grade, missed, then: mine.slice(2) };
}

/** What the coach says about a move that isn't the best. */
export function answerWords(ask: Ask, uci: string, grade: StoryGrade, missed = false): string {
  if (grade === "best") return ask.wrong[uci]?.why ?? `Just as good. The lesson goes on with ${ask.best}.`;
  if (grade === "good") return ask.wrong[uci]?.why ?? `That works too, but ${ask.best} is a little more accurate, so we'll carry on with that.`;
  return ask.wrong[uci]?.why
    ?? `${grade === "inaccuracy" ? "There's a better move here." : missed ? "You're still fine, but there was much more here." : grade === "mistake" ? "This costs you." : "This loses a lot."} ${ask.hint}`;
}

/** The first moves of a game, read straight from its PGN: quick enough for hundreds at once.
 *  None for a game that didn't start from the usual position. */
export function firstMoves(pgn: string, count = 16): string[] {
  if (/^\[FEN /m.test(pgn)) return [];
  let text = pgn.replace(/^\[.*\]\s*$/gm, "").replace(/\{[^}]*\}/g, " ");
  while (/\([^()]*\)/.test(text)) text = text.replace(/\([^()]*\)/g, " ");
  return text.replace(/\$\d+|\d+\.+/g, " ").split(/\s+/)
    .filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t)).slice(0, count).map((t) => t.replace(/[!?]+$/, ""));
}

/** The same moves for each side, in any order: "Nc3 before Nf3" or the other way round. */
const sides = (sans: string[]) => [0, 1].map((side) => sans.filter((_, i) => i % 2 === side).sort().join(" ")).join("|");

/** Your own games that reached the lesson's position, as your side. */
export function storyRecord(story: Story, games: { colour: string; result: string; sans: string[] }[]): { win: number; loss: number; draw: number } {
  const record = { win: 0, loss: 0, draw: 0 };
  if (!story.line) return record;
  const line = sides(story.line.split(" "));
  const length = story.line.split(" ").length;
  return tally(games.filter((g) => g.colour === story.user && g.sans.length >= length && sides(g.sans.slice(0, length)) === line));
}

export interface Record3 { win: number; loss: number; draw: number }
function tally(games: { result: string }[]): Record3 {
  const count = (result: string) => games.filter((g) => g.result === result).length;
  return { win: count("win"), loss: count("loss"), draw: count("draw") };
}
export const played = (r: Record3) => r.win + r.loss + r.draw;
/** A win 1, a draw a half, as a percentage (as My openings counts it). */
export const scoreOf = (r: Record3) => (played(r) ? Math.round((100 * (r.win + r.draw / 2)) / played(r)) : 0);

// -- Courses: one opening from its idea to the middlegame, in chapters ------------------

export interface Chapter {
  title: string;
  sub: string;
  stories: string[];
  play?: boolean; // the last one: games against the coach (src/coursePlay.ts)
}
export interface Course {
  id: string;
  title: string;
  user: "white" | "black";
  opening: string; // its name in your stats
  board: { fen: string; arrows: string[] };
  chapters: Chapter[];
  middles?: string[]; // the lessons whose middlegames you can play from
}

export const COURSES: Course[] = [
  {
    id: "jobava",
    title: "Jobava London",
    user: "white",
    opening: "Jobava",
    board: { fen: "rnbqkbnr/ppp1pppp/8/3p4/3P1B2/2N5/PPP1PPPP/R2QKBNR", arrows: ["c3b5", "f4c7"] },
    chapters: [
      { title: "The idea", sub: "The setup, and why c7", stories: ["jobava-idea"] },
      { title: "The main lines", sub: "Your score against each reply", stories: ["jobava-nf6", "jobava-nf6-bf5", "jobava-a6", "jobava-g6", "jobava-e6", "jobava-bb4", "jobava-nc6", "jobava-c6"] },
      { title: "When they won't let you", sub: "Early moves that stop the setup", stories: ["jobava-bf5", "jobava-c5", "jobava-2c5", "jobava-no-d5", "jobava-ind-e6", "jobava-d6", "jobava-e5", "jobava-f5"] },
      { title: "Tactics", sub: "The patterns that keep coming up", stories: ["jobava-fork", "jobava-h5", "jobava-mate", "jobava-d4", "jobava-cross", "jobava-greedy"] },
      { title: "The middlegame", sub: "Your structure, and where pieces belong", stories: ["jobava-break", "jobava-gift", "jobava-ne5", "jobava-hfile", "jobava-hit-d4", "jobava-quiet"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["jobava-break", "jobava-ne5", "jobava-hfile", "jobava-hit-d4"],
  },
  {
    id: "catalan",
    title: "Catalan",
    user: "white",
    opening: "Catalan",
    board: { fen: "rnbqkb1r/ppp2ppp/4pn2/3p4/2PP4/5NP1/PP2PPBP/RNBQK2R", arrows: ["g2d5", "g2b7"] },
    chapters: [
      { title: "The idea", sub: "One bishop on a long diagonal", stories: ["cat-idea"] },
      { title: "The main lines", sub: "Your score against each reply", stories: ["cat-dxc4-late", "cat-closed", "cat-c5", "cat-bb4", "cat-bd6", "cat-dxc4-early", "cat-nc6", "cat-b6"] },
      { title: "When they play something else", sub: "Other replies, from the first move on", stories: ["cat-qga", "cat-slav", "cat-marshall", "cat-albin", "cat-odd", "cat-g6", "cat-c5-benoni", "cat-budapest", "cat-dutch", "cat-other"] },
      { title: "Tactics", sub: "The patterns that keep coming up", stories: ["cat-ng5-trick", "cat-loose-bishop", "cat-ne5-trick", "cat-qga-trick"] },
      { title: "The middlegame", sub: "Your plans, and where pieces belong", stories: ["cat-e4-plan", "cat-iqp", "cat-queenside"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["cat-e4-plan", "cat-iqp", "cat-queenside"],
  },
  {
    id: "lion",
    title: "Black Lion",
    user: "black",
    opening: "Black Lion",
    board: { fen: "r1bqkb1r/pppn1ppp/3p1n2/4p3/3PP3/2N2N2/PPP2PPP/R1BQKB1R", arrows: ["d7e5", "d6e5"] },
    chapters: [
      { title: "The idea", sub: "The setup, and why e5", stories: ["lion-idea"] },
      { title: "The main lines", sub: "Your score against each move", stories: ["lion-dxe5", "lion-d5", "lion-bc4", "lion-f4", "lion-bg5"] },
      { title: "When White plays something else", sub: "Other setups, and 1.d4", stories: ["lion-nf3", "lion-bc4-early", "lion-f4-early", "lion-d3", "lion-bd3", "lion-e5", "lion-f3", "lion-c4", "lion-london"] },
      { title: "Tactics", sub: "The patterns that keep coming up", stories: ["lion-trick", "lion-fork", "lion-bxf7", "lion-ng5"] },
      { title: "The middlegame", sub: "Your plans, and when to use the claw", stories: ["lion-queenside", "lion-e4", "lion-claw"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["lion-queenside", "lion-e4", "lion-claw"],
  },
  {
    id: "pirc",
    title: "Pirc",
    user: "black",
    opening: "Pirc",
    board: { fen: "rnbqk2r/ppp1ppbp/3p1np1/8/3PP3/2N2N2/PPP2PPP/R1BQKB1R", arrows: ["g7d4", "f6e4"] },
    chapters: [
      { title: "The idea", sub: "Let White build, then hit it", stories: ["pirc-idea"] },
      { title: "The main lines", sub: "Your score against each move", stories: ["pirc-bc4", "pirc-bd3", "pirc-bg5", "pirc-be3", "pirc-e5", "pirc-f4", "pirc-be2", "pirc-h3"] },
      { title: "When White plays something else", sub: "Other setups, from move two on", stories: ["pirc-3bd3", "pirc-nf3", "pirc-2bc4", "pirc-f3", "pirc-h4"] },
      { title: "Tactics", sub: "The patterns that keep coming up", stories: ["pirc-b4", "pirc-fork", "pirc-qa5", "pirc-ng5"] },
      { title: "The middlegame", sub: "Your plans, and the bishop on g7", stories: ["pirc-locked", "pirc-bishop", "pirc-race"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["pirc-locked", "pirc-bishop", "pirc-race"],
  },
  {
    id: "kings-indian",
    title: "King's Indian",
    user: "black",
    opening: "King's Indian",
    board: { fen: "rnbq1rk1/ppp2pbp/3p1np1/4p3/2PPP3/2N2N2/PP2BPPP/R1BQK2R", arrows: ["e5d4", "g7d4"] },
    chapters: [
      { title: "The idea", sub: "Give White the middle, then attack", stories: ["kid-idea"] },
      { title: "The main lines", sub: "Your score against each move", stories: ["kid-d5", "kid-oo", "kid-dxe5", "kid-bd3", "kid-f4", "kid-f3", "kid-h3", "kid-be2-bg5", "kid-bg5", "kid-nge2", "kid-e5-push"] },
      { title: "When White plays something else", sub: "The London, quiet setups, and no d4", stories: ["kid-london", "kid-quiet", "kid-nc3", "kid-bg5-early", "kid-g3", "kid-english"] },
      { title: "Tactics", sub: "The patterns that keep coming up", stories: ["kid-be3-trick", "kid-d4-trick", "kid-qa5-trick"] },
      { title: "The middlegame", sub: "Your plans, and the storm", stories: ["kid-storm", "kid-knight-c5", "kid-diagonal"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["kid-storm", "kid-knight-c5", "kid-diagonal"],
  },
  {
    id: "open-game",
    title: "Open Game",
    user: "black",
    opening: "Open Game",
    board: { fen: "r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQ1RK1", arrows: ["c5f2", "f6e4"] },
    chapters: [
      { title: "The idea", sub: "Your share of the middle, and a safe king", stories: ["og-idea"] },
      { title: "The main lines", sub: "Your score against each move", stories: ["og-c3", "og-d3", "og-e5", "og-evans", "og-ruy", "og-exchange", "og-scotch", "og-gambit", "og-nc3"] },
      { title: "When White plays something else", sub: "Gambits, early queens and quiet setups", stories: ["og-bc4", "og-f4", "og-d4", "og-danish", "og-vienna", "og-viennaqh5", "og-qh5", "og-c3early", "og-d3early"] },
      { title: "Tactics", sub: "The patterns that keep coming up", stories: ["og-forktrick", "og-ark", "og-hfile", "og-ng5"] },
      { title: "The middlegame", sub: "Your plans once the pieces are out", stories: ["og-quietplan", "og-lonely", "og-ruyplan"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["og-quietplan", "og-lonely", "og-ruyplan"],
  },
  {
    id: "scandinavian",
    title: "Scandinavian",
    user: "black",
    opening: "Scandinavian",
    board: { fen: "rn2kb1r/pp3ppp/2p1pn2/q4b2/2BP4/2N2N2/PPP2PPP/R1BQ1RK1", arrows: ["a5c3", "f5c2"] },
    chapters: [
      { title: "The idea", sub: "Hit e4 on move one", stories: ["sc-idea"] },
      { title: "The main lines", sub: "Your score against each move", stories: ["sc-nf3", "sc-bd2", "sc-ne5", "sc-bd3", "sc-4nf3", "sc-bc4", "sc-d3", "sc-b4"] },
      { title: "When White plays something else", sub: "From move two on", stories: ["sc-e5", "sc-3nf3", "sc-3d4", "sc-c4", "sc-qf3", "sc-2nf3", "sc-2nc3", "sc-2d3", "sc-2d4"] },
      { title: "Tactics", sub: "Keep your queen safe, and punish early raids", stories: ["sc-qtrap", "sc-pin", "sc-tennison"] },
      { title: "The middlegame", sub: "Your plans once the pieces are out", stories: ["sc-wall", "sc-chain", "sc-queenless"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["sc-wall", "sc-chain", "sc-queenless"],
  },
  {
    id: "qgd",
    title: "Queen's Gambit Declined",
    user: "black",
    opening: "Queen's Gambit Declined",
    board: { fen: "rnbq1rk1/ppp1bppp/4pn2/3p2B1/2PP4/2N1PN2/PP3PPP/R2QKB1R", arrows: ["e6d5", "c7c5"] },
    chapters: [
      { title: "The idea", sub: "Keep your pawn in the middle", stories: ["qd-idea"] },
      { title: "The Queen's Gambit", sub: "Your score against each move", stories: ["qd-bg5", "qd-nf3", "qd-exch", "qd-e3", "qd-bf4", "qd-exch3", "qd-c5", "qd-g3"] },
      { title: "When White plays something else", sub: "The London and other setups", stories: ["qd-london", "qd-3bf4", "qd-colle", "qd-stone", "qd-2nc3", "qd-veresov", "qd-bdg", "qd-2bg5", "qd-3g3"] },
      { title: "Tactics", sub: "Traps to set, and one to avoid", stories: ["qd-elephant", "qd-pinback", "qd-b2"] },
      { title: "The middlegame", sub: "Your plans once the pieces are out", stories: ["qd-free", "qd-lonely", "qd-exchplan"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["qd-free", "qd-lonely", "qd-exchplan"],
  },
  {
    id: "slav",
    title: "Slav",
    user: "black",
    opening: "Slav",
    board: { fen: "rn1qkb1r/pp3ppp/2p1pn2/3p1b2/2PP4/2N1PN2/PP3PPP/R1BQKB1R", arrows: ["c6d5", "c8f5"] },
    chapters: [
      { title: "The idea", sub: "Guard d5, keep the bishop's door open", stories: ["sl-idea"] },
      { title: "The main lines", sub: "Your score against each move", stories: ["sl-a4", "sl-e4", "sl-e3b5", "sl-ne5", "sl-4e3", "sl-qb3", "sl-3nc3", "sl-bg5", "sl-bf4", "sl-exch", "sl-c5", "sl-g3"] },
      { title: "When White plays something else", sub: "The London and other setups", stories: ["sl-london", "sl-colle", "sl-2e3", "sl-jobava", "sl-veresov", "sl-bdg", "sl-2bg5", "sl-3g3"] },
      { title: "Tactics", sub: "Two to play, and one to avoid", stories: ["sl-guard", "sl-fork", "sl-pin"] },
      { title: "The middlegame", sub: "Your plans once the pieces are out", stories: ["sl-main", "sl-hfile", "sl-exchplan"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["sl-main", "sl-hfile", "sl-exchplan"],
  },
  {
    id: "caro-kann",
    title: "Caro-Kann",
    user: "black",
    opening: "Caro-Kann",
    board: { fen: "rn1qkbnr/pp3ppp/2p1p3/3pPb2/3P4/5N2/PPP2PPP/RNBQKB1R", arrows: ["c8f5", "c6c5"] },
    chapters: [
      { title: "The idea", sub: "A solid middle, and a free bishop", stories: ["ck-idea"] },
      { title: "When White pushes", sub: "After 3.e5: your score against each move", stories: ["ck-advnf3", "ck-advbd3", "ck-advnc3", "ck-advf4", "ck-advh4", "ck-advg4"] },
      { title: "When White takes on d5", sub: "After 3.exd5", stories: ["ck-exnf3", "ck-exnc3", "ck-exbd3", "ck-panov", "ck-panovc5"] },
      { title: "When White plays 3.Nc3", sub: "The classical lines", stories: ["ck-clnf3", "ck-clh4", "ck-cl5bd3", "ck-clnc5", "ck-gambit"] },
      { title: "When White plays something else", sub: "From move two on", stories: ["ck-fantasy", "ck-2knights", "ck-2nf3e5", "ck-bc4", "ck-2f4", "ck-c4", "ck-d3"] },
      { title: "Tactics", sub: "One to play, and two to avoid", stories: ["ck-fork", "ck-smother", "ck-e5jump"] },
      { title: "The middlegame", sub: "Your plans once the pieces are out", stories: ["ck-c5plan", "ck-minority", "ck-lonely"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["ck-c5plan", "ck-minority", "ck-lonely"],
  },
  {
    id: "french",
    title: "French",
    user: "black",
    opening: "French",
    board: { fen: "r1b1kbnr/pp3ppp/1qn1p3/2ppP3/3P4/2P2N2/PP3PPP/RNBQKB1R", arrows: ["c5d4", "b6b2"] },
    chapters: [
      { title: "The idea", sub: "Let White build a chain, then knock it down", stories: ["fr-idea"] },
      { title: "When White pushes", sub: "After 3.e5: your score against each move", stories: ["fr-advbd3", "fr-advbe2", "fr-adva3", "fr-advbe3", "fr-advbb5", "fr-advf4", "fr-advnf3", "fr-advdxc5"] },
      { title: "When White takes on d5", sub: "After 3.exd5", stories: ["fr-exnf3", "fr-exnc3", "fr-exbd3", "fr-exc4"] },
      { title: "When White plays 3.Nc3", sub: "The sharpest lines", stories: ["fr-ncf4", "fr-ncnf3", "fr-ncnce2", "fr-ncbg5"] },
      { title: "When White plays 3.Nd2", sub: "The Tarrasch", stories: ["fr-tarc3", "fr-tarexd5", "fr-tarnf3"] },
      { title: "When White plays something else", sub: "From move two on", stories: ["fr-bd3", "fr-f3", "fr-wing", "fr-2nc3", "fr-bc4", "fr-2f4", "fr-2e5", "fr-kia", "fr-c4", "fr-b3", "fr-qe2"] },
      { title: "Tactics", sub: "Two to play, and one to avoid", stories: ["fr-qh4", "fr-qg4", "fr-greek"] },
      { title: "The middlegame", sub: "Your plans once the pieces are out", stories: ["fr-f6plan", "fr-badbishop", "fr-storm"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["fr-f6plan", "fr-badbishop", "fr-storm"],
  },
  {
    id: "sicilian",
    title: "Sicilian",
    user: "black",
    opening: "Sicilian",
    board: { fen: "r1bqk2r/pp1pppbp/2n2np1/8/3NP3/2N1B3/PPP2PPP/R2QKB1R", arrows: ["g7d4", "c6d4"] },
    chapters: [
      { title: "The idea", sub: "The c-pawn first, then a bishop on the long line", stories: ["si-idea"] },
      { title: "When White opens the middle", sub: "After 3.d4: your score against each move", stories: ["si-bc4", "si-f3", "si-be2", "si-qd2", "si-7nxc6", "si-6nxc6", "si-5nxc6", "si-5bc4", "si-c4", "si-5be3"] },
      { title: "When White waits with the d-pawn", sub: "Other third moves", stories: ["si-3bc4", "si-bb5take", "si-bb5", "si-3c3", "si-3nc3"] },
      { title: "When White plays something else", sub: "From move two on", stories: ["si-2bc4", "si-gpbc4", "si-gpbb5", "si-closed", "si-nc3bb5", "si-morra", "si-qxd4", "si-c3", "si-f4", "si-d3", "si-2c4", "si-b3", "si-b4", "si-2e5", "si-qh5"] },
      { title: "Tactics", sub: "Two to play, and one to avoid", stories: ["si-fork", "si-qb6", "si-fischer"] },
      { title: "The middlegame", sub: "Your plans once the pieces are out", stories: ["si-cfile", "si-d5plan", "si-swap"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["si-cfile", "si-d5plan", "si-swap"],
  },
  {
    id: "kan",
    title: "Kan Sicilian",
    user: "black",
    opening: "Kan Sicilian",
    board: { fen: "rnb1k2r/1bqp1ppp/p3pn2/1p6/3NP3/2NBB3/PPP2PPP/R2Q1RK1 b kq - 0 8", arrows: ["b7e4", "c7c3"] },
    chapters: [
      { title: "The idea", sub: "A flexible wall, and a queen on c7", stories: ["kn-idea"] },
      { title: "When White opens the middle", sub: "After 5.Nc3: your setup against each move", stories: ["kn-be3", "kn-be3qd2", "kn-be3f3", "kn-be3f4", "kn-bd3", "kn-be2", "kn-g3", "kn-a3", "kn-bc4", "kn-f4"] },
      { title: "When White keeps the c-pawn free", sub: "The bishop first, or pawn to c4", stories: ["kn-5bd3", "kn-5bd3c3", "kn-c4", "kn-c4e5", "kn-c4f3", "kn-c4bd2", "kn-c4push"] },
      { title: "Other fifth moves", sub: "A bishop comes out early", stories: ["kn-5bc4", "kn-5be3", "kn-5be2"] },
      { title: "When White plays something else", sub: "Other third and fourth moves", stories: ["kn-qxd4", "kn-4c3", "kn-3bc4", "kn-3bc4a4", "kn-3c3", "kn-3c3e5", "kn-3nc3", "kn-3nc3g3", "kn-3d3", "kn-3b3", "kn-3e5"] },
      { title: "From move two on", sub: "No knight on f3 yet", stories: ["kn-2bc4", "kn-2qf3", "kn-2nc3", "kn-2c3", "kn-2f4", "kn-morra", "kn-2qxd4", "kn-2b4", "kn-2qh5"] },
      { title: "Tactics", sub: "A fork, a shut door, and a pin that comes too soon", stories: ["kn-fork", "kn-door", "kn-pin"] },
      { title: "The middlegame", sub: "Three plans, for the positions you'll have", stories: ["kn-e4", "kn-d5plan", "kn-swap"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["kn-e4", "kn-d5plan", "kn-swap"],
  },
  {
    id: "london",
    title: "London",
    user: "white",
    opening: "London",
    board: { fen: "rnbqkb1r/pp3ppp/4pn2/2pp4/3P1B2/2P1PN2/PP3PPP/RN1QKB1R", arrows: ["f4b8", "f3e5"] },
    chapters: [
      { title: "The idea", sub: "The bishop first, then the triangle", stories: ["lon-idea"] },
      { title: "When Black hits d4", sub: "After 1…d5, with the c-pawn: your score against each move", stories: ["lon-bd6", "lon-be7", "lon-qb6", "lon-bf5c", "lon-cxd4", "lon-c5qb6"] },
      { title: "When Black builds first", sub: "After 1…d5, without the c-pawn", stories: ["lon-nc6", "lon-bf5", "lon-e6", "lon-g6", "lon-bg4", "lon-nh5", "lon-f6"] },
      { title: "When Black plays 1…Nf6", sub: "The same setup, new plans", stories: ["lon-kid", "lon-ind-e6", "lon-ind-c5", "lon-ind-d6"] },
      { title: "When Black plays something else", sub: "Other first moves", stories: ["lon-1e6", "lon-1e5", "lon-1g6", "lon-1c5", "lon-1c6", "lon-1d6", "lon-1f5", "lon-1b6", "lon-1nc6"] },
      { title: "Tactics", sub: "Four to play, and one to avoid", stories: ["lon-b2", "lon-piece", "lon-gift", "lon-loose", "lon-englund"] },
      { title: "The middlegame", sub: "Your plans once the pieces are out", stories: ["lon-e5plan", "lon-e4plan", "lon-hfile"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["lon-e5plan", "lon-e4plan", "lon-hfile"],
  },
  {
    id: "italian",
    title: "Italian",
    user: "white",
    opening: "Italian",
    board: { fen: "r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2PP1N2/PP3PPP/RNBQK2R", arrows: ["c4f7", "d3d4"] },
    chapters: [
      { title: "The idea", sub: "The bishop on c4, then a calm centre", stories: ["ita-idea"] },
      { title: "When Black plays 3…Bc5", sub: "The main line: your score against each move", stories: ["ita-d6", "ita-oo", "ita-bg4", "ita-d5b", "ita-ng4", "ita-4d6", "ita-qe7", "ita-qf6", "ita-4h6"] },
      { title: "When Black plays 3…Nf6", sub: "The calm way, with pawn to d3", stories: ["ita-2n-bc5", "ita-2n-be7", "ita-2n-h6", "ita-2n-d5", "ita-2n-d6", "ita-2n-bb4"] },
      { title: "The sharp way", sub: "After 3…Nf6, jump to g5 instead", stories: ["ita-ng5-na5", "ita-ng5-nxd5", "ita-ng5-nd4", "ita-ng5-b5", "ita-ng5-bc5", "ita-ng5-nxe4"] },
      { title: "Other third moves", sub: "When Black plays something else on move three", stories: ["ita-3h6", "ita-3d6", "ita-3be7", "ita-3nd4", "ita-3f5", "ita-3qf6", "ita-3a6", "ita-3g6"] },
      { title: "Other second moves", sub: "When Black doesn't guard the pawn with the knight", stories: ["ita-phil", "ita-petrov", "ita-2d5", "ita-2qf6", "ita-2f5", "ita-2f6", "ita-2bc5"] },
      { title: "Tactics", sub: "Three to play, and one to avoid", stories: ["ita-legal", "ita-lock", "ita-disc", "ita-stafford"] },
      { title: "The middlegame", sub: "Your plans once the pieces are out", stories: ["ita-tour", "ita-d4plan", "ita-room"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["ita-tour", "ita-d4plan", "ita-room"],
  },
  {
    id: "queens-gambit",
    title: "Queen's Gambit",
    user: "white",
    opening: "Queen's Gambit",
    board: { fen: "rnbq1rk1/ppp1bppp/5n2/3p2B1/3P4/2NBP3/PP3PPP/R2QK1NR", arrows: ["d3h7", "g5f6"] },
    chapters: [
      { title: "The idea", sub: "Offer a pawn, then own the middle", stories: ["qg-idea"] },
      { title: "When Black guards with 2…e6", sub: "The main line: your score against each move", stories: ["qg-be7", "qg-h6", "qg-c5", "qg-5c6", "qg-5bb4", "qg-5nbd7", "qg-5be6", "qg-nxd5", "qg-3bb4", "qg-3c6", "qg-3dxc4", "qg-3c5", "qg-3nc6", "qg-3be7"] },
      { title: "When Black takes with 2…dxc4", sub: "You always get the pawn back", stories: ["qg-tnf6", "qg-b5", "qg-te6", "qg-te5", "qg-tbf5", "qg-tbf5b", "qg-tbg4", "qg-tnc6", "qg-tbe6", "qg-tc5"] },
      { title: "When Black guards with 2…c6", sub: "The Slav, with both your knights out", stories: ["qg-sd6", "qg-sbd7", "qg-sbb4", "qg-sbe7", "qg-sbf5", "qg-sbg4", "qg-sdxc4", "qg-sg6", "qg-sa6", "qg-s3bf5"] },
      { title: "Other second moves", sub: "When Black leaves d5 loose", stories: ["qg-nf6", "qg-nf6q", "qg-e5", "qg-bf5", "qg-nc6", "qg-2c5", "qg-be6", "qg-g6", "qg-b6", "qg-f5"] },
      { title: "Tactics", sub: "Two to play, and two to avoid", stories: ["qg-ne4", "qg-diag", "qg-elephant", "qg-albin"] },
      { title: "The middlegame", sub: "Your plans once the pieces are out", stories: ["qg-centre", "qg-minority", "qg-iqp"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["qg-centre", "qg-minority", "qg-iqp"],
  },
  {
    id: "ruy-lopez",
    title: "Ruy Lopez",
    user: "white",
    opening: "Ruy Lopez",
    board: { fen: "r1bq1rk1/2p1bppp/p1np1n2/1p2p3/4P3/1BP2N1P/PP1P1PP1/RNBQR1K1", arrows: ["b3f7", "d2d4"] },
    chapters: [
      { title: "The idea", sub: "Hit the guard of e5, then build slowly", stories: ["ruy-idea"] },
      { title: "The main line", sub: "3…a6, then castling: your score against each move", stories: ["ruy-na5", "ruy-bb7", "ruy-nb8", "ruy-be6", "ruy-7oo"] },
      { title: "After you castle", sub: "When Black leaves the main line on move five or six", stories: ["ruy-nxe4", "ruy-b5bc5", "ruy-b5nxe4", "ruy-5bc5", "ruy-5d6"] },
      { title: "Before you castle", sub: "3…a6, then something else on move four or five", stories: ["ruy-4na5", "ruy-4bc5", "ruy-4b5d6", "ruy-4bb7", "ruy-4d6", "ruy-4bc"] },
      { title: "When Black plays 3…Nf6", sub: "The Berlin, and how to keep it simple", stories: ["ruy-berlin", "ruy-bernf6", "ruy-berd5", "ruy-berbc5", "ruy-berd6", "ruy-berother"] },
      { title: "Other third moves", sub: "When Black plays something else on move three", stories: ["ruy-d6ex", "ruy-d6bd7", "ruy-d6a6", "ruy-d6bg4", "ruy-bc5nf6", "ruy-bc5d6", "ruy-bc5nge7", "ruy-nge7", "ruy-nd4", "ruy-qf6", "ruy-f5", "ruy-g6", "ruy-f6", "ruy-be7"] },
      { title: "Tactics", sub: "Four to play, and two to avoid", stories: ["ruy-fork", "ruy-tarrasch", "ruy-pin", "ruy-bmate", "ruy-noah", "ruy-pole"] },
      { title: "The middlegame", sub: "Your plans once the pieces are out", stories: ["ruy-mga4", "ruy-mgking"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["ruy-mga4", "ruy-mgking"],
  },
  {
    id: "scotch",
    title: "Scotch",
    user: "white",
    opening: "Scotch",
    board: { fen: "r1b1k2r/ppppnppp/2n2q2/2b5/2BNP3/2P1B3/PP3PPP/RN1QK2R", arrows: ["c4f7", "e3c5"] },
    chapters: [
      { title: "The idea", sub: "Open the middle on move three", stories: ["sco-idea"] },
      { title: "When Black plays 4…Bc5", sub: "The bishop hits your knight, and you guard it", stories: ["sco-7ne5", "sco-7oo", "sco-6d6", "sco-6nxd4", "sco-6bxd4", "sco-5nxd4", "sco-5bb6", "sco-5bxd4", "sco-5nf6", "sco-5d6"] },
      { title: "When Black plays 4…Nf6", sub: "Black hits e4: your score against each move", stories: ["sco-nf6", "sco-8d6", "sco-8re8", "sco-7bxc3", "sco-6dxc6", "sco-nf6bc5", "sco-nf6nxd4", "sco-nf6d6", "sco-nf6nxe4"] },
      { title: "When Black swaps on d4", sub: "Your queen gets the middle after 4…Nxd4", stories: ["sco-4d6", "sco-4nf6", "sco-4c5", "sco-4qf6", "sco-4b6", "sco-4ne7"] },
      { title: "Other fourth moves", sub: "When Black plays something else on move four", stories: ["sco-qh4", "sco-qh4bc5", "sco-d6", "sco-qf6", "sco-bb4", "sco-bb4ba5", "sco-nge7", "sco-d5", "sco-be7", "sco-g6", "sco-ne5", "sco-a6"] },
      { title: "When Black doesn't take", sub: "Something else on move three", stories: ["sco-3d6", "sco-3d6nb8", "sco-3nf6", "sco-3nf6g4", "sco-3nxd4", "sco-3f6", "sco-3bb4"] },
      { title: "Tactics", sub: "Four to play, and one to avoid", stories: ["sco-smother", "sco-hunt", "sco-c7", "sco-g7", "sco-mf2"] },
      { title: "The middlegame", sub: "Your plans once the pieces are out", stories: ["sco-mgstorm", "sco-mgpawns"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["sco-mgstorm", "sco-mgpawns"],
  },
  {
    id: "english",
    title: "English",
    user: "white",
    opening: "English",
    board: { fen: "r2q1rk1/ppp1bppp/1nn1b3/4p3/1P6/P1NP1NP1/4PPBP/R1BQ1RK1", arrows: ["g2b7", "b4b5"] },
    chapters: [
      { title: "The idea", sub: "Aim a bishop at the long diagonal", stories: ["eng-idea"] },
      { title: "When Black plays 1…e5, then 2…Nf6", sub: "Your score against each move after 3.g3", stories: ["eng-5nxc3", "eng-5be6", "eng-5c6", "eng-3bc5", "eng-bc5c6", "eng-4ng4", "eng-3bb4", "eng-4bxc3", "eng-4bb4", "eng-4d6", "eng-3c6", "eng-3d6"] },
      { title: "When Black plays 1…e5, then something else", sub: "Other second moves, and a mate to stop", stories: ["eng-2nc6", "eng-3f5", "eng-nc6bc5", "eng-3qf6", "eng-2d6", "eng-2bb4", "eng-3ba5", "eng-2f5", "eng-2c6"] },
      { title: "When Black copies you", sub: "The mirror after 1…c5", stories: ["eng-1c5", "eng-6e6", "eng-3e5", "eng-3e6", "eng-c5nf6d5", "eng-c5nxc3", "eng-c5e6"] },
      { title: "When Black plays 1…Nf6", sub: "Set-ups with g6, e6 or d5", stories: ["eng-1nf6", "eng-5d5", "eng-2e6", "eng-4d4", "eng-4ne4", "eng-3c5", "eng-mikbb4", "eng-mikd6", "eng-2d5", "eng-5qd5"] },
      { title: "Other first moves", sub: "When Black plays something else on move one", stories: ["eng-1e6", "eng-4dxc4", "eng-1c6", "eng-3dxc4", "eng-4bg4", "eng-1d5", "eng-3qa5", "eng-2nf6", "eng-1g6", "eng-1d6", "eng-1b6", "eng-1f5", "eng-1nc6"] },
      { title: "Tactics", sub: "Four to play, and one to avoid", stories: ["eng-qa4", "eng-fork", "eng-star", "eng-ne5", "eng-avoid"] },
      { title: "The middlegame", sub: "Your plans once the pieces are out", stories: ["eng-mgpush", "eng-mgwall"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["eng-mgpush", "eng-mgwall"],
  },
  {
    id: "anti-english",
    title: "Anti-English",
    user: "black",
    opening: "Anti-English",
    board: { fen: "r2q1rk1/ppp1bppp/1nn1b3/4p3/8/P1NP1NP1/1P2PPBP/R1BQ1RK1 w - - 0 1", arrows: ["e6c4", "e6b3"] },
    chapters: [
      { title: "The idea", sub: "Take the middle that White left alone", stories: ["ae-idea"] },
      { title: "When White plays 1.c4, then 3.g3", sub: "Your score against each move after 3…d5", stories: ["ae-8a3", "ae-6e3", "ae-5nxd5", "ae-4bg2"] },
      { title: "When White plays 1.c4, then 3.Nf3", sub: "Four knights, and five ways to go on", stories: ["ae-4e3", "ae-5nd5", "ae-4d4", "ae-4d3", "ae-4e4", "ae-4g3"] },
      { title: "Other moves after 1.c4", sub: "Small moves, and an early queen", stories: ["ae-3e4", "ae-3e3", "ae-3d3", "ae-3a3", "ae-3d4", "ae-2g3", "ae-2e3", "ae-2e4", "ae-2d3", "ae-2d4", "ae-4qe3", "ae-2nf3", "ae-2b3"] },
      { title: "When White plays 1.Nf3", sub: "The Réti, a gambit, and quiet set-ups", stories: ["ae-r2d4", "ae-r3bf4", "ae-r3e3", "ae-r2g3", "ae-r2e4", "ae-r2d3", "ae-r2b3", "ae-r2nc3", "ae-r3g3", "ae-r3cxd5", "ae-r3b3"] },
      { title: "Tactics", sub: "Five to play, and one to avoid", stories: ["ae-qpin", "ae-knight", "ae-loose", "ae-smother", "ae-ng4", "ae-f7"] },
      { title: "The middlegame", sub: "Your plans once the pieces are out", stories: ["ae-mgswap", "ae-mgroll"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["ae-mgswap", "ae-mgroll"],
  },
  {
    id: "nimzo-indian",
    title: "Nimzo-Indian",
    user: "black",
    opening: "Nimzo-Indian",
    board: { fen: "rnbq1rk1/pp3ppp/4pn2/2pp4/1bPP4/2NBPN2/PP3PPP/R1BQ1RK1 b - - 0 1", arrows: ["b4c3", "c5d4"] },
    chapters: [
      { title: "The idea", sub: "Pin the knight that wants e4", stories: ["nim-idea"] },
      { title: "When White plays 4.Bd2 or 4.Nf3", sub: "The moves you'll meet most", stories: ["nim-4bd2", "nim-bd2a3", "nim-bd2e4", "nim-nf3bg5", "nim-nf3g3", "nim-nf3bf4"] },
      { title: "When White plays 4.e3", sub: "The solid main line, five ways", stories: ["nim-6nf3", "nim-6nge2", "nim-6cxd5", "nim-5nge2", "nim-e3a3"] },
      { title: "When White asks the bishop", sub: "You take on c3, and White's pawns are weak", stories: ["nim-4a3", "nim-a3bg5", "nim-a3f3", "nim-a3d5", "nim-nf3a3"] },
      { title: "When the queen comes out", sub: "To c2, b3, d3 or a4", stories: ["nim-qc2a3", "nim-qc2e4", "nim-qc2nf3", "nim-qc2bg5", "nim-4qb3", "nim-4qd3", "nim-4qa4"] },
      { title: "Other fourth moves", sub: "Pins, a slow f3, and a free pawn", stories: ["nim-4bg5", "nim-bg5d5", "nim-5bxf6", "nim-4f3", "nim-4g3", "nim-4bf4", "nim-4e4"] },
      { title: "When White avoids the pin", sub: "No knight on c3? Check on b4 anyway", stories: ["nim-3nf3", "nim-4nbd2", "nim-3g3", "nim-3bg5", "nim-3e3", "nim-3a3"] },
      { title: "When White doesn't play c4", sub: "The London and other quiet set-ups", stories: ["nim-2bf4", "nim-2bg5", "nim-2nc3", "nim-3bf4", "nim-3bg5b", "nim-3e3b", "nim-3g3b"] },
      { title: "Tactics", sub: "Four tricks this opening gives you", stories: ["nim-fork", "nim-g5", "nim-tromp", "nim-qg4"] },
      { title: "The middlegame", sub: "Two weak pawns, and how to win them", stories: ["nim-mgc4", "nim-mgiso"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["nim-mgc4", "nim-mgiso"],
  },
  {
    id: "stafford",
    title: "Stafford Gambit",
    user: "black",
    opening: "Stafford Gambit",
    board: { fen: "r1bqk2r/ppp2pp1/2p5/2b4p/4P1n1/3P4/PPP1BPPP/RNBQ1RK1 w kq - 0 9", arrows: ["g4h2", "c5f2"] },
    chapters: [
      { title: "The idea", sub: "A pawn for fast pieces and traps", stories: ["st-idea"] },
      { title: "When White plays 5.d3 and 6.Be2", sub: "The best answer, and how to attack it", stories: ["st-oo", "st-8c3", "st-8bxg4", "st-7c3", "st-7h3", "st-7bg5", "st-7nc3"] },
      { title: "Other moves after 5.d3", sub: "The famous mate, and what else White tries", stories: ["st-6bg5", "st-7dxe4", "st-7be3", "st-6be3", "st-6h3", "st-6nc3", "st-7d4", "st-6c3", "st-6f3"] },
      { title: "When White plays 5.Nc3", sub: "Five ways for White to go on", stories: ["st-6bc4", "st-3h3", "st-6be2", "st-6d4", "st-6e5"] },
      { title: "Other fifth moves", sub: "Often your pawn comes straight back", stories: ["st-5e5", "st-5bc4", "st-bxf7", "st-5d4", "st-5f3", "st-5qe2", "st-5be2"] },
      { title: "When White doesn't swap on c6", sub: "Step back, hold on, or give a knight", stories: ["st-4nf3", "st-4d4", "st-4nc3", "st-4nxf7", "st-4nc4"] },
      { title: "When White doesn't take on e5", sub: "Good chess, no gambit", stories: ["st-3nc3bb5", "st-3nc3bc4", "st-3nc3d4", "st-3d4", "st-3d4dxe5", "st-3bc4", "st-4oo", "st-4qe2", "st-3d3"] },
      { title: "Tactics", sub: "Two mates, and two traps on e4", stories: ["st-h3mate", "st-nxh3", "st-e5d3", "st-e5g3"] },
      { title: "The middlegame", sub: "Your plan when the traps are gone", stories: ["st-mglong"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["st-mglong"],
  },
  {
    id: "alien",
    title: "Alien Gambit",
    user: "white",
    opening: "Alien Gambit",
    board: { fen: "rnbq1b1r/pp2pkp1/2p2n1p/8/3P4/5N2/PPP2PPP/R1BQKB1R b KQ - 1 7", arrows: ["f3e5", "f1c4"] },
    chapters: [
      { title: "The idea", sub: "A knight for a king that can't hide", stories: ["al-idea"] },
      { title: "When Black pins your knight", sub: "The most common answer, and a mistake", stories: ["al-bg4", "al-bg4kg8", "al-bg4kh7", "al-bg4qd4"] },
      { title: "Black's best answers", sub: "Black hits the middle, or guards e5", stories: ["al-c5", "al-c5be6", "al-nbd7", "al-e6", "al-e6be7", "al-e6c5"] },
      { title: "Other ways to defend", sub: "A bishop, a king or a pawn", stories: ["al-bf5", "al-bf5ke8", "al-be6", "al-be6g6", "al-kg8", "al-g6"] },
      { title: "When Black doesn't kick your knight", sub: "No gambit yet, but plenty of traps", stories: ["al-5bf5", "al-5e6", "al-5qxd4", "al-5bg4", "al-5c5", "al-5nbd7", "al-5bd3bd6", "al-5g6", "al-5qa5"] },
      { title: "Other fourth moves", sub: "The bishop comes out, or a knight blocks", stories: ["al-bf5main", "al-bf5nf6", "al-nd7", "al-nd7qa5", "al-g64"] },
      { title: "When Black doesn't take on e4", sub: "Push on, and take room", stories: ["al-3e6", "al-3e6nf6", "al-3nf6", "al-3nfd7", "al-3g6"] },
      { title: "Tactics", sub: "Three mates, and a double jump", stories: ["al-bd3mate", "al-ndf6", "al-bc4e6", "al-kg6"] },
      { title: "The middlegame", sub: "Your plan when there's no quick win", stories: ["al-mg"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["al-mg"],
  },
  {
    id: "alapin",
    title: "Alapin",
    user: "white",
    opening: "Alapin",
    board: { fen: "rnbqkbnr/pp1ppppp/8/2p5/4P3/2P5/PP1P1PPP/RNBQKBNR b KQkq - 0 2", arrows: ["d2d4"] },
    chapters: [
      { title: "The idea", sub: "A small pawn move for a big middle", stories: ["ap-idea"] },
      { title: "When Black brings the knight to c6", sub: "The most common answer", stories: ["ap-nc6d5", "ap-ne5", "ap-qd8", "ap-bxf3", "ap-nc6nf6", "ap-nc6e6", "ap-nc6e5"] },
      { title: "After the swap on d4", sub: "The knight on c6 is a target", stories: ["ap-nc6e6early", "ap-nc6bb4", "ap-e6nf6", "ap-nc6nf6early", "ap-g6", "ap-nc6d6", "ap-nc6pine5"] },
      { title: "When Black moves the d-pawn one step", sub: "You get the dream middle", stories: ["ap-d6", "ap-d6g6", "ap-d6e5", "ap-d6nf6"] },
      { title: "When Black moves the e-pawn one step", sub: "Push past, and take room", stories: ["ap-e6", "ap-e6cxd4", "ap-e6bb4", "ap-e6a6"] },
      { title: "When Black hits back in the middle", sub: "The d-pawn jumps at once", stories: ["ap-d5", "ap-d5e6", "ap-d5nc6", "ap-d5nf6"] },
      { title: "When Black hits your e-pawn", sub: "The best answer: the knight comes out", stories: ["ap-nf6", "ap-nf6dxe5", "ap-nf6e6", "ap-ne4", "ap-ng8"] },
      { title: "Other second moves", sub: "Less common, and most of them easier for you", stories: ["ap-e5", "ap-e5d6", "ap-g6c", "ap-g6d5", "ap-g6dxc5", "ap-a6", "ap-b6", "ap-qa5"] },
      { title: "Tactics", sub: "Two queens to win, and two gifts on h7", stories: ["ap-tqueen", "ap-fakepin", "ap-tgreek", "ap-tgreek2", "ap-tcheck"] },
      { title: "The middlegame", sub: "Three plans, for the pawns you'll have", stories: ["ap-miqp", "ap-mbreak", "ap-mwedge"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["ap-miqp", "ap-mbreak", "ap-mwedge"],
  },
  {
    id: "vienna",
    title: "Vienna",
    user: "white",
    opening: "Vienna",
    board: { fen: "rnbqkbnr/pppp1ppp/8/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR b KQkq - 1 2", arrows: ["f2f4"] },
    chapters: [
      { title: "The idea", sub: "A knight first, then the f-pawn", stories: ["vi-idea"] },
      { title: "When Black takes on f4", sub: "The most common reply, and a mistake", stories: ["vi-exf4", "vi-exf4d5", "vi-exf4g5", "vi-exf4nc6", "vi-exf4bb4", "vi-qe7", "vi-ng4"] },
      { title: "When Black hits back in the middle", sub: "The best answer to your f-pawn", stories: ["vi-d5", "vi-d5bg4", "vi-d5nxc3", "vi-d5bc5", "vi-d5nc6", "vi-d5d4", "vi-f4ng4"] },
      { title: "When Black guards the e-pawn", sub: "Or thinks it's guarded", stories: ["vi-f4nc6", "vi-f4nc6bb4", "vi-f4nc6d6", "vi-f4nc6g6", "vi-f4d6", "vi-f4d6bg4", "vi-f4d6exf4", "vi-f4bb4", "vi-f4bc5", "vi-f4bc5ne4"] },
      { title: "When the queen's knight comes out", sub: "Your bishop goes to c4, and your queen to g4", stories: ["vi-nc6bc5", "vi-nc6qf6", "vi-nc6qf6nf6", "vi-nc6kf8", "vi-nc6nf6bc5"] },
      { title: "When both knights come out", sub: "The quiet Vienna, still with the f-pawn", stories: ["vi-nc6nf6", "vi-nc6nf6bb4", "vi-nc6nf6h6", "vi-nc6nf6d6", "vi-nc6nf6na5", "vi-nc6d6", "vi-nc6bb4"] },
      { title: "Other second moves", sub: "Bishops, small pawns and a wild one", stories: ["vi-bc5", "vi-bc5nc6", "vi-bc5bxf2", "vi-bc5nf6", "vi-d6", "vi-bb4", "vi-c6", "vi-f5"] },
      { title: "Tactics", sub: "A queen to give away, and one to catch", stories: ["vi-tlegal", "vi-tlegal2", "vi-tfork", "vi-tqueen"] },
      { title: "The middlegame", sub: "Three plans, for the pawns you'll have", stories: ["vi-mfile", "vi-msqueeze", "vi-mf5"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["vi-mfile", "vi-msqueeze", "vi-mf5"],
  },
  {
    id: "french-advance",
    title: "Advance French",
    user: "white",
    opening: "Advance French",
    board: { fen: "rnbqkbnr/ppp2ppp/4p3/3pP3/3P4/8/PPP2PPP/RNBQKBNR b KQkq - 0 3", arrows: ["d4e5"] },
    chapters: [
      { title: "The idea", sub: "Push past, take room, and hold the chain", stories: ["af-idea"] },
      { title: "When the queen comes to b6", sub: "Black's main plan: lean on d4", stories: ["af-qb6", "af-qb6bd7", "af-qb6nge7", "af-qb6nh6", "af-qb6c4", "af-qb6a5", "af-qb6f6", "af-qb6early"] },
      { title: "When the bishop comes to d7", sub: "Black develops first", stories: ["af-bd7", "af-bd7qb6"] },
      { title: "When Black swaps on d4", sub: "It gives your knight a square", stories: ["af-cxd4early", "af-cxd4bb4early", "af-cxd4bb4", "af-cxd4nge7"] },
      { title: "Other fifth moves", sub: "A knight, a break and a small step", stories: ["af-nge7", "af-f6", "af-a6"] },
      { title: "When Black pushes past", sub: "No more pressure on d4", stories: ["af-c4", "af-c4cxb3"] },
      { title: "Other third moves", sub: "Black doesn't hit d4 at once", stories: ["af-nc6", "af-nc6nge7", "af-f6early", "af-ne7early", "af-bb4", "af-a6early", "af-b6early"] },
      { title: "Other second moves", sub: "No French after all", stories: ["af-c5", "af-c5d6", "af-d6", "af-b6", "af-c6", "af-nf6", "af-qh4"] },
      { title: "Tactics", sub: "A poisoned pawn, a gift on h7 and a raid", stories: ["af-ttrap", "af-tgreek", "af-tqg4"] },
      { title: "The middlegame", sub: "Three plans, for the pawns you'll have", stories: ["af-mroom", "af-mknight", "af-mbreak"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["af-mroom", "af-mknight", "af-mbreak"],
  },
  {
    id: "anti-scandinavian",
    title: "Anti-Scandinavian",
    user: "white",
    opening: "Anti-Scandinavian",
    board: { fen: "rnb1kbnr/ppp1pppp/8/q7/3P4/2N5/PPP2PPP/R1BQKBNR b KQkq - 0 4", arrows: ["c1d2"] },
    chapters: [
      { title: "The idea", sub: "Take, chase the queen, and get ahead", stories: ["as-idea"] },
      { title: "When the queen goes home", sub: "She's back on d8: you're two moves up", stories: ["as-qd8e6", "as-qd8bg4", "as-qd8bxf3", "as-qd8nc6", "as-qd8bf5", "as-qd8g6", "as-qd8bb4", "as-qd8bf5early", "as-qd8nc6early", "as-qd8c6"] },
      { title: "When the queen goes to a5", sub: "The main line, with a bishop behind your knight", stories: ["as-qa5bf5", "as-qa5bg4", "as-qa5nf6bg4", "as-qa5bg4early", "as-qa5nc6", "as-qa5nc6early", "as-qa5bf5early", "as-qa5e5"] },
      { title: "When the queen checks", sub: "Block with the bishop, then hit her", stories: ["as-qe6nc6", "as-qe6qg6", "as-qe6nf6", "as-qe5bg4", "as-qe5c6"] },
      { title: "When the queen stops on d6", sub: "A modern idea, and your knight on e5", stories: ["as-qd6bf5", "as-qd6a6"] },
      { title: "When the knight takes on d5", sub: "Your c-pawn chases it", stories: ["as-nf6nxd5bg4", "as-nxd5nc6", "as-nxd5bf5", "as-nxd5g6", "as-nf6bg4", "as-nf6qxd5"] },
      { title: "When Black gives the pawn", sub: "Three gambits: take, then develop", stories: ["as-c6", "as-e6", "as-e5"] },
      { title: "Tactics", sub: "A knight steps aside, a swap on g6, and a fork", stories: ["as-tcross", "as-tpawns", "as-tc7"] },
      { title: "The middlegame", sub: "Three plans, for the positions you'll have", stories: ["as-mroom", "as-mstorm", "as-mchase"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["as-mroom", "as-mstorm", "as-mchase"],
  },
  {
    id: "caro-advance",
    title: "Advance Caro-Kann",
    user: "white",
    opening: "Advance Caro-Kann",
    board: { fen: "rn1qkbnr/pp3ppp/2p1p3/3pPb2/3P4/5N2/PPP1BPPP/RNBQK2R b KQkq - 1 5", arrows: ["d4e5"] },
    chapters: [
      { title: "The idea", sub: "Push past, develop calmly, castle", stories: ["ac-idea"] },
      { title: "When the c-pawn hits d4", sub: "The main line: open the middle while Black's king is there", stories: ["ac-c5bg6", "ac-c5ne7", "ac-c5nxf5", "ac-c5nc6", "ac-c5qb6", "ac-c5c4"] },
      { title: "Other fifth moves", sub: "Black prepares, or gives a check", stories: ["ac-nd7c5", "ac-nd7ne7", "ac-ne7", "ac-h6", "ac-bb4"] },
      { title: "Other fourth moves", sub: "Black does something else with the bishop out", stories: ["ac-h6early", "ac-c5early", "ac-bg4"] },
      { title: "When the c-pawn comes at move three", sub: "Take it, and hold on to it", stories: ["ac-3c5e6", "ac-3c5bxf3", "ac-3c5quiet", "ac-3c5bg4", "ac-3c5cxd4"] },
      { title: "Other third moves", sub: "No bishop to f5, and no c-pawn", stories: ["ac-e6", "ac-g6", "ac-f6", "ac-qb6"] },
      { title: "Other second moves", sub: "No Caro-Kann after all", stories: ["ac-d6", "ac-2g6", "ac-nf6"] },
      { title: "Tactics", sub: "A queen given up, a check that forks, and a mate", stories: ["ac-ttrap", "ac-tqa4", "ac-te6"] },
      { title: "The middlegame", sub: "Three plans, for the positions you'll have", stories: ["ac-mroom", "ac-mking", "ac-mbishop"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["ac-mroom", "ac-mking", "ac-mbishop"],
  },
  {
    id: "anti-pirc",
    title: "Anti-Pirc",
    user: "white",
    opening: "Anti-Pirc",
    board: { fen: "rnbq1rk1/ppp1ppbp/3p1np1/8/3PP3/2N1B3/PPPQ1PPP/2KR1BNR b - - 5 7", arrows: ["e3h6", "h2h4"] },
    chapters: [
      { title: "The idea", sub: "Three pieces, castle long, then attack", stories: ["pm-idea"] },
      { title: "When Black castles", sub: "The main line: kings on opposite sides", stories: ["pm-nc6", "pm-nbd7", "pm-c6", "pm-re8", "pm-ng4"] },
      { title: "When Black waits to castle", sub: "The same setup, with small changes", stories: ["pm-ng4early", "pm-nc6early", "pm-c6early", "pm-nbd7early", "pm-h6"] },
      { title: "The Modern: the knight stays home", sub: "The bishop comes to g7 first", stories: ["pm-ma6", "pm-mc6", "pm-mnc6", "pm-mnd7", "pm-me5", "pm-me6"] },
      { title: "The Modern: other third moves", sub: "No small move with the d-pawn", stories: ["pm-mc5", "pm-mc6d5", "pm-me6ne7", "pm-mb6", "pm-mnf6"] },
      { title: "After the g-pawn: other second moves", sub: "The knight or the d-pawn first", stories: ["pm-g6nf6", "pm-g6d5"] },
      { title: "After the d-pawn: other second moves", sub: "Black turns to the middle, or waits", stories: ["pm-e5exd4", "pm-e5nc6", "pm-e5f6", "pm-nd7", "pm-e6", "pm-secondc6", "pm-c5", "pm-c5qa5", "pm-nc6second"] },
      { title: "Other third moves", sub: "The knight is out, but no bishop on g7", stories: ["pm-pe5", "pm-pnbd7", "pm-pc6", "pm-pnc6", "pm-pbg4"] },
      { title: "Tactics", sub: "A trapped knight, a mate, and taking in passing", stories: ["pm-tnh5", "pm-tmate", "pm-tdrop"] },
      { title: "The middlegame", sub: "Three plans, for the positions you'll have", stories: ["pm-mstorm", "pm-mclosed", "pm-mcentre"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["pm-mstorm", "pm-mclosed", "pm-mcentre"],
  },
  {
    id: "kings-gambit",
    title: "King's Gambit",
    user: "white",
    opening: "King's Gambit",
    board: { fen: "rnbqkbnr/ppp2ppp/3p4/8/3PPp2/5N2/PPP3PP/RNBQKB1R b KQkq - 0 4", arrows: ["c1f4", "f3h4"] },
    chapters: [
      { title: "The idea", sub: "A pawn, for open lines at Black's king", stories: ["kg-idea"] },
      { title: "When Black takes, then brings the knight", sub: "The most common answer", stories: ["kg-nc6d5", "kg-nc6d6", "kg-nc6nf6", "kg-nc6g5", "kg-nc6bb4"] },
      { title: "When Black takes, then moves the d-pawn one step", sub: "It guards e5, and shuts a bishop in", stories: ["kg-d6bg4", "kg-d6g5", "kg-d6nf6"] },
      { title: "When Black takes, then moves the d-pawn two steps", sub: "Black opens the middle as well", stories: ["kg-d5qxd5", "kg-d5qd8", "kg-d5nf6", "kg-d5bg4"] },
      { title: "When Black takes, and guards with the g-pawn", sub: "Hit the chain at once with your h-pawn", stories: ["kg-g5g4ng", "kg-g5h5", "kg-g5nf6", "kg-g5f6", "kg-g5h6", "kg-g5be7"] },
      { title: "When Black takes, then hits e4", sub: "Chase the knight around the board", stories: ["kg-nf6nd5", "kg-nf6nh5", "kg-nf6qe7", "kg-nf6ng4", "kg-nf6ne4"] },
      { title: "When Black takes: everything else", sub: "A check on h4, and slow moves", stories: ["kg-be7", "kg-be7nf6", "kg-h6", "kg-bc5", "kg-qf6"] },
      { title: "When Black doesn't take: the d-pawn", sub: "It holds e5, and Black waits", stories: ["kg-dd6", "kg-dbg4", "kg-dexf4"] },
      { title: "When Black doesn't take: the knight", sub: "It holds e5 from c6", stories: ["kg-dnc6exf4", "kg-dbc5nc6", "kg-dnc6nf6"] },
      { title: "When Black doesn't take: hitting back", sub: "A bishop, a pawn in the middle, or an early queen", stories: ["kg-dbc5", "kg-falk", "kg-dqxd5", "kg-dexf4d5", "kg-dnf6", "kg-dqh4", "kg-dqf6"] },
      { title: "Tactics", sub: "A check on h5, a loose rook, and three things at once", stories: ["kg-tf6", "kg-trook", "kg-tking"] },
      { title: "The middlegame", sub: "The f-file, castling long, and the two pawns", stories: ["kg-mfile", "kg-mlong", "kg-mcentre"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["kg-mfile", "kg-mlong", "kg-mcentre"],
  },
  {
    id: "dutch",
    title: "Dutch",
    user: "black",
    opening: "Dutch",
    board: { fen: "rnbq1rk1/ppp1p1bp/3p1np1/5p2/2PP4/2N2NP1/PP2PPBP/R1BQ1RK1 b - - 0 7", arrows: ["e7e5"] },
    chapters: [
      { title: "The idea", sub: "Take e4 away, then play on the kingside", stories: ["du-idea"] },
      { title: "The main lines", sub: "White plays the c-pawn, and the knight to c3", stories: ["du-g3e5", "du-g3d5", "du-g3re1", "du-e3", "du-bg5g7", "du-bg5early", "du-bf4", "du-h4", "du-nge2", "du-f3", "du-bg5c4"] },
      { title: "When White develops quietly", sub: "The London, a knight first, and small moves", stories: ["du-g3early", "du-london", "du-londonnf3", "du-nf3bg5", "du-nf3e3", "du-e3early"] },
      { title: "When the queen's knight comes first", sub: "White wants e4: put a pawn on d5", stories: ["du-nc3bf4", "du-nc3bg5", "du-nc3e4"] },
      { title: "Gambits and surprises", sub: "The Staunton, an early bishop, and the g-pawn", stories: ["du-staunton", "du-stauntonbxf6", "du-stauntonf3", "du-bg5second", "du-g4", "du-h3"] },
      { title: "Tactics", sub: "A mate to avoid, a fork, and a check", stories: ["du-tmate", "du-tfork", "du-tqa5"] },
      { title: "The middlegame", sub: "The storm, the wall, and an open middle", stories: ["du-mstorm", "du-mstone", "du-mopen"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["du-mstorm", "du-mstone", "du-mopen"],
  },
  {
    id: "queens-gambit-accepted",
    title: "Queen's Gambit Accepted",
    user: "black",
    opening: "Queen's Gambit Accepted",
    board: { fen: "r1bq1rk1/ppp2ppp/2nb1n2/8/2BP4/2N2N2/PP3PPP/R1BQ1RK1 w - - 5 9", arrows: ["c6d4"] },
    chapters: [
      { title: "The idea", sub: "Take the pawn, then hit back in the middle", stories: ["qa-idea"] },
      { title: "When White's e-pawn takes one step", sub: "Your e-pawn hits d4, and White gets a lone pawn", stories: ["qa-e3nf3", "qa-e3bg5", "qa-e3h3", "qa-e3nc3", "qa-e3qb3", "qa-e3qxd4", "qa-e3nf3early", "qa-e3d5", "qa-e3dxe5"] },
      { title: "When White's e-pawn takes two steps", sub: "The same answer, with more to win", stories: ["qa-e4d5", "qa-e4nf3", "qa-e4nxd4", "qa-e4qxd4", "qa-e4dxe5", "qa-e4bxc4", "qa-e4nc3"] },
      { title: "When the queen's knight comes first", sub: "The same answer again", stories: ["qa-nc3d5", "qa-nc3dxe5", "qa-nc3nf3", "qa-nc3e3", "qa-nc3e4"] },
      { title: "When the king's knight comes first: the classical game", sub: "It stops your e-pawn, so the c-pawn does the work", stories: ["qa-mainnc3", "qa-maina4", "qa-maindxc5", "qa-mainqe2", "qa-main6nc3"] },
      { title: "When the king's knight comes first: other fourth moves", sub: "White waits to take on c4, so you can hold it", stories: ["qa-nf3nc3", "qa-nf3nc3a4", "qa-nf3g3", "qa-nf3bg5", "qa-nf3qa4"] },
      { title: "Other third moves", sub: "A check, and slow moves", stories: ["qa-qa4", "qa-bg5", "qa-bf4", "qa-g3"] },
      { title: "Tactics", sub: "A knight on d3, a busy knight, and a free pawn", stories: ["qa-tdxe5", "qa-tb5", "qa-td4"] },
      { title: "The middlegame", sub: "Three plans, for the positions you'll have", stories: ["qa-mlone", "qa-mb7", "qa-mking"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["qa-mlone", "qa-mb7", "qa-mking"],
  },
  {
    id: "benoni",
    title: "Benoni",
    user: "black",
    opening: "Benoni",
    board: { fen: "rnbqr1k1/pp3pbp/3p1np1/2pP4/4P3/2N2N2/PP2BPPP/R1BQ1RK1 w - - 3 10", arrows: ["e8e4", "g7b2"] },
    chapters: [
      { title: "The idea", sub: "Give White the middle, and take the diagonal", stories: ["bn-idea"] },
      { title: "The main lines", sub: "White's pawn comes to e4, and the knight to f3", stories: ["bn-be2nd2", "bn-be2qc2", "bn-bd3", "bn-h3", "bn-bg5", "bn-bb5", "bn-bc4"] },
      { title: "When White pushes the f-pawn", sub: "Two steps, or one", stories: ["bn-f4nf3", "bn-f4bb5", "bn-f4e5", "bn-f3be3", "bn-f3bg5"] },
      { title: "Other seventh moves", sub: "A bishop out first, or a small pawn move", stories: ["bn-bg5early", "bn-bd3nge2", "bn-h3early", "bn-bf4"] },
      { title: "When White waits with the e-pawn", sub: "The knight first, or a pin", stories: ["bn-g3", "bn-nf3bg5", "bn-nf3bf4", "bn-bg5six"] },
      { title: "When White does something else in the middle", sub: "Trades on d5 and e6, and early surprises", stories: ["bn-nxd5", "bn-dxe6", "bn-dxe6bg5", "bn-bg5four", "bn-e4four", "bn-nf3four"] },
      { title: "When White doesn't push past", sub: "You get a level game at once", stories: ["bn-dxc5", "bn-dxc5b4", "bn-nf3three", "bn-nf3threeb", "bn-e3", "bn-nc3"] },
      { title: "Without the c-pawn", sub: "The king's knight at move two", stories: ["bn-kd5", "bn-knc3", "bn-ke3", "bn-kc3", "bn-kdxc5"] },
      { title: "Against the London", sub: "The bishop left b2 alone", stories: ["bn-lone3", "bn-lond5"] },
      { title: "Tactics", sub: "A check from a5, the long diagonal, and a scary knight", stories: ["bn-tqa5", "bn-tlong", "bn-td6"] },
      { title: "The middlegame", sub: "Three plans, for the positions you'll have", stories: ["bn-mb5", "bn-me5", "bn-mexchange"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["bn-mb5", "bn-me5", "bn-mexchange"],
  },
  {
    id: "philidor",
    title: "Philidor",
    user: "black",
    opening: "Philidor",
    board: { fen: "rnbqr1k1/ppp1bppp/3p1n2/8/3NP3/2N5/PPP1BPPP/R1BQ1RK1 w - - 5 8", arrows: ["e8e4"] },
    chapters: [
      { title: "The idea", sub: "Solid first, then hit e4", stories: ["ph-idea"] },
      { title: "The main line: when the bishop comes to c4", sub: "Give a knight, and fork", stories: ["ph-bc4", "ph-bc4bxf7", "ph-bc4be3"] },
      { title: "Other sixth moves", sub: "The same setup against everything", stories: ["ph-bg5", "ph-bg5bc4", "ph-bg5qd2", "ph-bd3", "ph-be2", "ph-be3", "ph-f3", "ph-bf4", "ph-bf4long"] },
      { title: "Other moves after the trade", sub: "The queen takes back, or White offers a gambit", stories: ["ph-5bd3", "ph-5bg5", "ph-qxd4", "ph-qd1", "ph-c3", "ph-c3e5"] },
      { title: "When White leaves the pawn on d4", sub: "The bishop comes to c4 first", stories: ["ph-4bc4nxd4", "ph-4bc4ng5", "ph-4bc4e5"] },
      { title: "When White plays the bishop at move three", sub: "What you'll see most: White looks at f7", stories: ["ph-3bc4", "ph-3bc4d4", "ph-3bc4re1", "ph-3bc4ng5", "ph-3bc4nc3", "ph-3bc4c3"] },
      { title: "Other third moves", sub: "Knights, small moves, and a check", stories: ["ph-nc3", "ph-h3", "ph-d3", "ph-bb5", "ph-c4"] },
      { title: "Tactics", sub: "A fork, a loose bishop, and two pieces for a rook", stories: ["ph-tfork", "ph-tbg5", "ph-tf7"] },
      { title: "The middlegame", sub: "Three plans, for the positions you'll have", stories: ["ph-me4", "ph-mrace", "ph-mtrade"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["ph-me4", "ph-mrace", "ph-mtrade"],
  },
  {
    id: "petroff",
    title: "Petroff",
    user: "black",
    opening: "Petroff",
    board: { fen: "rnbq1rk1/ppp2ppp/3b4/3p4/3Pn3/3B1N2/PPP2PPP/RNBQ1RK1 w - - 6 8", arrows: ["d5e4"] },
    chapters: [
      { title: "The idea", sub: "Hit back, and don't rush to take", stories: ["pt-idea"] },
      { title: "The main line", sub: "Your knight in the middle, and a pawn that holds it", stories: ["pt-c4", "pt-re1", "pt-onc3", "pt-nbd2", "pt-bd3c4", "pt-qe2late", "pt-nc3bb4"] },
      { title: "Other fifth moves", sub: "White hits your knight in another way", stories: ["pt-qe2", "pt-qe2nc3", "pt-nc3be3", "pt-nc3bc4", "pt-nc3b", "pt-d3d4", "pt-d3bg5", "pt-d3be2", "pt-bc4", "pt-bd3", "pt-5c4"] },
      { title: "Other fourth moves", sub: "A knight for two pawns, and two retreats", stories: ["pt-nxf7d4", "pt-nxf7bc4", "pt-nc4", "pt-nd3"] },
      { title: "When White opens the middle at move three", sub: "Two pawns are offered: take the right one", stories: ["pt-d4dxe5", "pt-d4bd3", "pt-d4nxe5"] },
      { title: "When the bishop comes to c4 at move three", sub: "Take on e4, then hit the bishop", stories: ["pt-3bc4", "pt-3bc4oo", "pt-3bc4d3", "pt-3bc4qe2", "pt-3bc4nc3", "pt-3bc4bxf7"] },
      { title: "When White guards the pawn", sub: "A knight to c3, or a shy pawn", stories: ["pt-3nc3bc4", "pt-3nc3bb5", "pt-3nc3d4", "pt-3d3"] },
      { title: "Tactics", sub: "A double hit, a pinned knight, and a free piece", stories: ["pt-tqg5", "pt-tc3", "pt-tpiece"] },
      { title: "The middlegame", sub: "Three plans, for the positions you'll have", stories: ["pt-mfile", "pt-mrace", "pt-mqueenless"] },
      { title: "Play it", sub: "Use it all, in games against the coach", stories: [], play: true },
    ],
    middles: ["pt-mfile", "pt-mrace", "pt-mqueenless"],
  },
];

/** Does an opening (its name in your stats) have a full course? */
/** The middlegame plans (Training, Middlegame, Principles): lessons told the same way, but not an opening course. */
export const PLANS: Course = {
  id: "middlegame", title: "Middlegame plans", user: "white", opening: "", board: { fen: "", arrows: [] },
  chapters: [{ title: "Middlegame plans", sub: "", stories: ["mid-worst", "mid-stop", "mid-push"] }],
};
/** The course a lesson is in (the plans count as one). */
export const courseOf = (story: Story): Course => [...COURSES, PLANS].find((c) => courseStories(c).includes(story))!;
export const hasCourse = (opening: string) => COURSES.some((c) => c.opening === opening);
export const storyById = (id: string) => STORIES.find((s) => s.id === id)!;
/** The course's lessons, in order. */
export const courseStories = (course: Course) => course.chapters.flatMap((c) => c.stories.map(storyById));
/** The other side's move a lesson is about: "2…Nf6", or "3.e5" when they're White. */
export function replyOf(story: Story): string {
  if (story.reply) return story.reply;
  const sans = story.line.split(" ");
  return `${Math.ceil(sans.length / 2)}${sans.length % 2 ? "." : "…"}${sans[sans.length - 1]}`;
}
/** The other side's move before that one: "3.e5". */
export function moveBefore(story: Story): string {
  const sans = story.line.split(" ").slice(0, -2);
  return `${Math.ceil(sans.length / 2)}${sans.length % 2 ? "." : "…"}${sans[sans.length - 1]}`;
}

/** White's own move just before Black's reply, e.g. "4.Ng5". */
export function ownMoveBefore(story: Story): string {
  const sans = story.line.split(" ").slice(0, -1);
  return `${Math.ceil(sans.length / 2)}.${sans[sans.length - 1]}`;
}
/** The move that tells a setup from others with the same reply: the other side's move just before it, then yours,
 *  then further back, e.g. "1…c5" when 5…Nxc3 comes up after 1…e5 as well. */
export function setApartBy(story: Story, others: Story[]): string {
  const at = (s: Story, i: number) => s.line.split(" ").slice(0, i + 1).pop();
  const last = story.line.split(" ").length - 2;
  const apart = (i: number) => others.every((o) => at(o, i) !== at(story, i));
  const label = (i: number) => `${Math.floor(i / 2) + 1}${i % 2 ? "…" : "."}${at(story, i)}`;
  const back = [...Array(Math.max(0, last - 1)).keys()].reverse();
  if (others.every((o) => moveBefore(o) !== moveBefore(story))) return moveBefore(story);
  if (story.user === "white" && others.every((o) => ownMoveBefore(o) !== ownMoveBefore(story))) return ownMoveBefore(story);
  const found = back.find(apart);
  return found === undefined ? moveBefore(story) : label(found);
}
/** What a lesson is about, to finish "Carry on: ...": "Black plays 2…Nf6", or its title. */
export const aboutOf = (story: Story) =>
  /^\d/.test(replyOf(story)) && story.line ? `${story.user === "white" ? "Black" : "White"} plays ${replyOf(story)}` : story.title[0].toLowerCase() + story.title.slice(1);
/** What to do next: the first lesson not done yet; undefined once all are. */
export const nextStory = (course: Course, done: (id: string) => boolean) => courseStories(course).find((s) => !done(s.id));

export const courseSection = (course: Pick<Course, "opening">): Slot => mainSlot(openingNamed(course.opening)!);

/** Your games with the course's opening, all together: as White, or as Black against one first move
 *  (the one it's mainly an answer to, unless you say). */
export function courseRecord(
  course: Pick<Course, "opening">, games: { result: string; opening?: string; section: Slot }[], section = courseSection(course),
): Record3 {
  return tally(games.filter((g) => g.opening === course.opening && g.section === section));
}
