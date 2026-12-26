// The batch reviewer's work, run in Node by tools/batch-review.mjs: each game
// reviewed the way the app does it (the same Stockfish, depths and second
// looks, so the same ratings), then for every move worth a word, what the
// coach says about it. Stockfish's results are kept per game in
// batch/evals/, so changing the coach's words and running again takes
// seconds, not hours.

import type { Chess } from "chessops/chess";
import { makeSan } from "chessops/san";
import type { Color, NormalMove } from "chessops/types";
import { makeUci } from "chessops/util";

import type { Analyser, SavedAnalysis } from "../src/analyser";
import { winPercent } from "../src/accuracy";
import { brilliantCandidates } from "../src/brilliant";
import type { Score } from "../src/coach";
import type { Game } from "../src/game";
import { betterCard, justAsGood } from "../src/better";
import { verdict, whyMove } from "../src/narrate";
import { readPgn } from "../src/pgn";
import { passed } from "../src/quietMove";
import { recaptureReason } from "../src/reasons";
import { type Evaluation, type Review, fenOf } from "../src/review";
import { rateGame as rate } from "../src/rateGame";

const rateGame = async (game: Game, analyser: Analyser, you: Color) => (await rate(game, analyser, 4, () => false, you))!;

const HARSH = new Set(["Inaccuracy", "Mistake", "Blunder", "Miss", "Missed Win"]);
const SHOWN = new Set(["Inaccuracy", "Mistake", "Miss", "Missed Win", "Blunder"]);
const BIG_DROP = 8;

export interface Moment {
  ply: number;
  move: string; // "7...Qxf6"
  mover: Color;
  rating: string;
  best?: string;
  second?: string;
  scoreBefore?: string; // White's point of view, in pawns
  scoreAfter?: string;
  bestScore?: string;
  secondScore?: string;
  chanceBefore: number;
  chanceAfter: number;
  bubble: string; // what the coach says on the move
  toMover: string; // the same, said to the player who moved
  card: string; // which card the move's button opens
  fenBefore: string;
  uci: string;
  bestUci?: string;
  reply?: string; // their best answer to the move played
  better?: string; // on a See the best move card: its pages (" / " between), said to the player who moved
  tier?: string; // which way the card compares the moves (see betterCard)
  playedIdea?: string; // what the move played does, in the same words (to set beside the better move's)
}

export interface Reviewed {
  id: string;
  url: string;
  white: string;
  black: string;
  user: Color;
  result: string;
  date: string;
  speed: string;
  opening: string;
  moments: Moment[];
}

const pawns = (score: Score | undefined) => (!score ? undefined : "mate" in score && score.mate !== undefined ? `#${score.mate}` : ((score.cp ?? 0) / 100).toFixed(2));

/** Which card the move's button opens (as the app picks it). */
function cardFor(review: Review, before: Chess, played: NormalMove): string {
  if (review.rating === "Brilliant" || review.rating === "Great") return "Why it works";
  const best = review.bestSan;
  if (SHOWN.has(review.rating) && best) return "Slip card";
  if (best && ["Excellent", "Good"].includes(review.rating) && makeSan(before, played) !== best && !justAsGood(review)) return "See the best move";
  return "";
}

export interface ChesscomGame {
  url: string;
  sampleUser?: string; // (a game from the wider sample: whose games they are)
  pgn: string;
  time_class: string;
  end_time: number;
  white: { username: string; result: string };
  black: { username: string; result: string };
}

/** Review one game (Stockfish's results from `saved`, when there are some),
 *  and what's left to keep. */
export async function reviewGame(raw: ChesscomGame, username: string, analyser: Analyser, saved?: SavedAnalysis): Promise<{ reviewed: Reviewed; saved: SavedAnalysis } | undefined> {
  const [pgn] = readPgn(raw.pgn);
  if (!pgn) return undefined;
  const { game } = pgn.load();
  if (game.length < 2) return undefined;
  analyser.forget(); // (one game at a time: nothing kept from the last one)
  if (saved) {
    // (results kept from before Stockfish's lines were kept: looked at again)
    const dropped = new Set(saved.evals.filter(([, e]) => e.best && !e.line).map(([fen]) => fen));
    analyser.restore({ ...saved, evals: saved.evals.filter(([fen]) => !dropped.has(fen)), deep: saved.deep.filter((fen) => !dropped.has(fen)) });
  }
  const user: Color = raw.white.username.toLowerCase() === (raw.sampleUser ?? username).toLowerCase() ? "white" : "black";
  const reviews = await rateGame(game, analyser, user);
  const moments: Moment[] = [];
  reviews.forEach((review, i) => {
    if (!review) return;
    const ply = i + 1;
    const before = game.positionAt(i);
    const after = game.positionAt(ply);
    const played = game.moves[i].move as NormalMove;
    const card = cardFor(review, before, played);
    const beforeEval: Evaluation | undefined = analyser.evals.get(fenOf(before));
    const afterEval: Evaluation | undefined = analyser.evals.get(fenOf(after));
    const prior = i > 0 ? game.positionAt(i - 1) : undefined;
    const other = passed(before); // (had you passed: asked for your quiet slips)
    const pass = other ? analyser.evals.get(fenOf(other)) : undefined;
    // (said as the app says it in a review, from your side)
    const bubble = verdict(review, before, after, afterEval, user, ply, false, beforeEval, prior, pass);
    // (and as the coach would say it to whoever played it: more moves to check the words on)
    const toMover = before.turn === user ? bubble : verdict(review, before, after, afterEval, before.turn, ply, false, beforeEval, prior, pass);
    const number = `${Math.ceil(ply / 2)}${ply % 2 ? "." : "..."}`;
    const best = beforeEval?.best;
    const recapture = best ? recaptureReason(before, played, best) : undefined;
    moments.push({
      ply,
      move: number + makeSan(before, played),
      mover: before.turn,
      rating: review.rating,
      best: review.bestSan,
      second: beforeEval?.second ? makeSan(before, beforeEval.second) : undefined,
      scoreBefore: pawns(beforeEval?.score),
      scoreAfter: pawns(afterEval?.score),
      bestScore: pawns(beforeEval?.score),
      secondScore: pawns(beforeEval?.secondScore),
      chanceBefore: Math.round(review.chanceBefore),
      chanceAfter: Math.round(review.chanceAfter),
      bubble,
      toMover,
      card: recapture && card ? `${card} (took back with the wrong piece)` : card,
      fenBefore: fenOf(before),
      uci: makeUci(played),
      bestUci: best ? makeUci(best) : undefined,
      reply: afterEval?.best && !after.isEnd() ? makeSan(after, afterEval.best) : undefined,
      ...(best && card.startsWith("See the best move") ? {
        ...((card) => ({ better: card.pages.map((page) => page.text).join(" / "), tier: card.tier }))(betterCard(before, played, best, beforeEval, afterEval, before.turn)),
        playedIdea: whyMove(before, played, before.turn).replace(/^it /, ""),
      } : {}),
    });
  });
  const fens = new Set<string>();
  for (let i = 0; i <= game.length; i++) fens.add(fenOf(game.positionAt(i)));
  for (const [fen] of analyser.evals) fens.add(fen);
  const headers = pgn.headers;
  return {
    reviewed: {
      id: raw.url.split("/").pop() ?? raw.url,
      url: raw.url,
      white: raw.white.username,
      black: raw.black.username,
      user,
      result: headers.Result ?? "",
      date: new Date(raw.end_time * 1000).toISOString().slice(0, 10),
      speed: raw.time_class,
      opening: (headers.ECOUrl ?? "").split("/").pop()?.replace(/-/g, " ") ?? "",
      moments,
    },
    saved: analyser.save(fens),
  };
}
