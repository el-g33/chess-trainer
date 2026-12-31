// Stockfish scores positions in the background so every move of the game
// can be rated - like the desktop app's eval thread. Several copies of
// Stockfish work side by side (one per spare processor core, up to three),
// each taking the next position nobody is working on, so a whole game is
// checked in a fraction of the time. The list of wanted positions can change
// at any time (the first ones go first).
//
// A second, longer look: the browser's Stockfish is the light version and
// thinks briefly, so it can miss a deep idea (e.g. a mating sacrifice) and
// call a good move a mistake. Positions behind a harsh rating are therefore
// analysed again for longer before the rating is final (requestDeep).
import { normalizeMove, type Chess } from "chessops/chess";
import type { NormalMove } from "chessops/types";
import { makeSquare, makeUci, parseUci } from "chessops/util";

import { afterMove, type Score } from "./coach";
import { Engine, type AnalysisLine } from "./engine";
import { usesFull, type EngineUse } from "./fullEngine";
import { fenOf, isDrawnPosition, winningChance, type Evaluation } from "./review";

// Taking an offered piece is "poisoned" when it leaves the taker this much
// worse (in winning chance) than their best reply
const POISON_DROP = 15;

// How deep Stockfish looks at each position: a fixed depth, so the same game
// gets the same ratings every time and on every device (thinking for a fixed
// time instead depends on how fast and how busy the device is). The time is
// only a safety limit for the odd position that takes much longer.
const THINK_DEPTH = 12;
// The eval bar shows the score as the look goes deeper, from this depth (a few
// hundredths of a second in), redrawn at most this often
const EARLY_DEPTH = 6;
const EARLY_REDRAW_MS = 150;
const THINK_LIMIT = 4.0;
// ...deeper for the second look at inaccuracies, mistakes and sacrifices
const DEEP_DEPTH = 16;
const DEEP_LIMIT = 12.0;
// ...and for what happens if an offered piece is taken
const POISON_DEPTH = 14;
const POISON_LIMIT = 8.0;

// A deep review looks this much deeper everywhere (about four times the work),
// with time limits to match
const DEEP_REVIEW_EXTRA = 4;
const DEEP_REVIEW_TIME = 4;
// ...and a light check this much shallower (a quarter of the work, or less)
const LIGHT_REVIEW_LESS = -3;

// "light": shallower, for checking many games in the background
export type ReviewDepth = "quick" | "deep" | "light";

// How many copies of Stockfish work at once: the spare cores, at most three
const POOL = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1));
// ...but full-strength Stockfish needs over 100 MB a copy: one, or two on a
// device with plenty of memory
const FULL_POOL = Math.min(POOL, ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4) >= 8 ? 2 : 1);
// Copies with nothing to do for this long are shut down, to give the phone its
// memory back (each holds tens of MB); they start again when there's work
const REST_AFTER_MS = 30_000;
// ...all but one: it stays ready for longer, so a move you try while reading a
// review is looked at straight away (starting Stockfish again takes a moment,
// full strength several seconds)
const LAST_REST_AFTER_MS = 5 * 60_000;

type Job =
  | { kind: "eval"; position: Chess; fens: string[] }
  | { kind: "move"; move: DeepMove; fens: string[] }
  | { kind: "deep"; position: Chess; fens: string[] };

/** What Stockfish found for a game's positions, kept so the game opens at
 *  once next time (the searches are fixed-depth, so the results are the same). */
export interface SavedAnalysis {
  evals: [string, Evaluation][];
  deep: string[];
  judged?: string[]; // (none: kept by an older version)
  poisoned: string[];
  full?: boolean; // every look by full-strength Stockfish
}

export class Analyser {
  readonly evals = new Map<string, Evaluation>();
  // Two kinds of closer look, kept apart so it doesn't matter which comes first:
  private readonly deepDone = new Set<string>(); // the position's own
  private readonly judged = new Set<string>(); // "fen uci": the move played, searched from the position before it
  private readonly fair = new Map<string, Score>(); // what that said, by the position after it
  private readonly older = new Set<string>(); // (kept by versions that didn't tell them apart)
  private readonly engines: Engine[] = [];
  private readonly claimed = new Set<string>(); // positions a copy of Stockfish is working on
  private readonly busy = new Set<Engine>(); // the copies working right now
  private wanted: Chess[] = [];
  private deepWanted: Chess[] = [];
  private deepFirst: Chess[] = []; // (the ones the screen is waiting for)
  private deepMoves: DeepMove[] = [];
  private readonly poisoned = new Set<string>(); // "fen uci" of moves offering a piece that can't be taken
  private generation = 0; // goes up when the results are forgotten
  private reviewDepth: ReviewDepth = "quick";
  private restTimer = 0;
  // The position on screen while its look runs: the score so far, depth by depth
  private early: { fen: string; score: Score } | null = null;
  private earlyShown = 0;

  /** Called after each position Stockfish finishes. */
  constructor(private onUpdate: () => void) {}

  /** Positions to score, most urgent first. Replaces the previous list. */
  request(positions: Chess[]) {
    this.wanted = positions.filter((p) => !p.isEnd() && !isDrawnPosition(p));
    this.start();
  }

  /** Positions to look at again, for longer (after the normal ones, and after the
   *  moves to look at again, but for `first`: the ones the screen is waiting for). */
  requestDeep(positions: Chess[], first: Chess[] = []) {
    const left = (list: Chess[]) => list.filter((p) => !p.isEnd() && !isDrawnPosition(p) && !this.deepDone.has(fenOf(p)));
    this.deepFirst = left(first);
    this.deepWanted = left(positions);
    this.start();
  }

  /** Moves to look at again, the fair way: the best move and the played
   *  move scored in the same search from the position before, so both are
   *  judged at the same depth. (Two separate searches - before and after -
   *  can disagree enough to turn a good move into an "inaccuracy".) */
  requestDeepMoves(moves: DeepMove[]) {
    // (both positions: one may have had its own second look while the other hasn't)
    this.deepMoves = moves.filter((m) => !m.after.isEnd() && !isDrawnPosition(m.after) && !this.isJudged(m.before, m.move));
    this.start();
  }

  /** Quick (the usual) or deep: how hard Stockfish looks from now on. */
  get depth(): ReviewDepth {
    return this.reviewDepth;
  }

  set depth(depth: ReviewDepth) {
    this.reviewDepth = depth;
  }

  /** Forget everything found so far (e.g. to look again at the other depth).
   *  Searches still running finish, but their results are dropped. */
  forget() {
    this.generation++;
    this.evals.clear();
    this.deepDone.clear();
    this.judged.clear();
    this.fair.clear();
    this.older.clear();
    this.poisoned.clear();
    this.looks = { full: 0, lite: 0 };
    this.onUpdate();
  }

  private limits() {
    const extra = this.reviewDepth === "deep" ? DEEP_REVIEW_EXTRA : this.reviewDepth === "light" ? LIGHT_REVIEW_LESS : 0;
    const time = this.reviewDepth === "deep" ? DEEP_REVIEW_TIME : this.reviewDepth === "light" ? 0.5 : 1;
    return {
      think: { depth: THINK_DEPTH + extra, time: THINK_LIMIT * time * 1000 },
      deep: { depth: DEEP_DEPTH + extra, time: DEEP_LIMIT * time * 1000 },
      poison: { depth: POISON_DEPTH + extra, time: POISON_LIMIT * time * 1000 },
    };
  }

  /** The results for these positions, to keep. */
  save(fens: Set<string>): SavedAnalysis {
    return {
      evals: [...this.evals].filter(([fen]) => fens.has(fen)),
      deep: [...this.deepDone].filter((fen) => fens.has(fen)),
      judged: [...this.judged].filter((key) => fens.has(key.slice(0, key.lastIndexOf(" ")))),
      poisoned: [...this.poisoned].filter((key) => fens.has(key.slice(0, key.lastIndexOf(" ")))),
      ...(this.fullStrength ? { full: true } : {}),
    };
  }

  /** Results kept from before: a game opened again. */
  restore(saved: SavedAnalysis) {
    // (a result with no best move is unfinished: Stockfish looks again)
    for (const [fen, evaluation] of saved.evals) if (evaluation.best) this.evals.set(fen, evaluation);
    for (const fen of saved.deep) this.deepDone.add(fen);
    for (const key of saved.judged ?? []) this.judged.add(key);
    if (!saved.judged) for (const fen of saved.deep) this.older.add(fen);
    for (const [fen, evaluation] of saved.evals) if (evaluation.own) this.fair.set(fen, evaluation.score);
    for (const key of saved.poisoned) this.poisoned.add(key);
    if (saved.evals.length) this.looks[saved.full ? "full" : "lite"]++;
  }

  /** Does this move offer a piece the opponent can't safely take? */
  isPoisoned(before: Chess, move: NormalMove): boolean {
    return this.poisoned.has(`${fenOf(before)} ${makeUci(move)}`);
  }

  /** The score so far for a position still being looked at (the one on screen):
   *  for the eval bar, which moves at once while the move is rated. */
  earlyScore(fen: string): Score | undefined {
    return this.early?.fen === fen ? this.early.score : undefined;
  }

  /** Has this position had its second, longer look? */
  isDeep(position: Chess): boolean {
    return this.deepDone.has(fenOf(position)) || position.isEnd() || isDrawnPosition(position);
  }

  /** Has this move had its closer look, and the position it was played from? */
  isJudged(before: Chess, move: NormalMove): boolean {
    const fen = fenOf(before);
    return this.deepDone.has(fen) && (this.judged.has(`${fen} ${makeUci(move)}`) || (this.older.has(fen) && this.older.has(fenOf(afterMove(before, move)))));
  }

  /** What Stockfish found for a position a move is played from: its own score. */
  from(position: Chess): Evaluation | undefined {
    const found = this.evals.get(fenOf(position));
    return found?.own ? { ...found, score: found.own } : found;
  }

  /** Keep a position's own look (the score of the move that led to it stays, once that's had its closer look). */
  private keep(fen: string, found: Evaluation) {
    const fair = this.fair.get(fen);
    this.evals.set(fen, fair ? { ...found, score: fair, own: found.score } : found);
  }

  /** How many of the wanted positions are scored. */
  progress(): { done: number; total: number } {
    const fens = new Set(this.wanted.map(fenOf));
    let done = 0;
    for (const fen of fens) if (this.evals.has(fen)) done++;
    const deep = new Set(this.deepWanted.map(fenOf));
    for (const fen of deep) if (this.deepDone.has(fen)) done++;
    return { done, total: fens.size + deep.size };
  }

  /** Has every wanted position had its quick look? */
  get scored(): boolean {
    return this.wanted.every((position) => this.evals.has(fenOf(position)));
  }

  /** Nothing running and nothing left to look at, the second looks at moves included (progress() leaves those out). */
  get idle(): boolean {
    return !this.busy.size && !this.peek();
  }

  /** Put idle copies of Stockfish to work, while there's work for them. */
  /** Which Stockfish this depth uses: full strength (deep reviews, once downloaded) or Lite. */
  private use(): EngineUse {
    return this.reviewDepth === "deep" ? "deep" : this.reviewDepth === "light" ? "games" : "quick";
  }

  /** Is full strength here, and used at this depth? */
  get wantsFull(): boolean {
    return usesFull(this.use());
  }

  // How the results so far were found: by full strength, by Lite (since forget())
  private looks = { full: 0, lite: 0 };

  /** Was every result so far found by full-strength Stockfish? */
  get fullStrength(): boolean {
    return this.looks.full > 0 && this.looks.lite === 0;
  }

  private start() {
    const full = usesFull(this.use());
    // Idle copies of the other kind (the depth or the setting changed) are shut down
    for (const engine of this.engines.filter((e) => e.full !== full && !this.busy.has(e))) {
      engine.quit();
      this.engines.splice(this.engines.indexOf(engine), 1);
    }
    while (this.peek()) {
      window.clearTimeout(this.restTimer); // (only real work keeps the copies running)
      let engine = this.engines.find((e) => !this.busy.has(e) && e.full === full);
      if (!engine) {
        if (this.engines.length >= (full ? FULL_POOL : POOL)) break;
        engine = new Engine(this.use());
        this.engines.push(engine);
      }
      this.busy.add(engine);
      void this.work(engine); // claims its first job before returning here
    }
  }

  /** The next job nobody is working on: the wanted positions first (in
   *  order), then the second looks at moves, then at positions. */
  private peek(): Job | undefined {
    const free = (fens: string[]) => fens.every((fen) => !this.claimed.has(fen));
    for (const position of this.wanted) {
      const fen = fenOf(position);
      if (!this.evals.has(fen) && free([fen])) return { kind: "eval", position, fens: [fen] };
    }
    for (const position of this.deepFirst) {
      const fen = fenOf(position);
      if (!this.deepDone.has(fen) && free([fen])) return { kind: "deep", position, fens: [fen] };
    }
    for (const move of this.deepMoves) {
      // (two looks that don't need each other: the position it was played from, and the move)
      if (this.isJudged(move.before, move.move)) continue;
      const fen = fenOf(move.before);
      if (!this.deepDone.has(fen) && free([fen])) return { kind: "deep", position: move.before, fens: [fen] };
      const key = `${fen} ${makeUci(move.move)}`;
      if (!this.judged.has(key) && free([key])) return { kind: "move", move, fens: [key] };
    }
    for (const position of this.deepWanted) {
      const fen = fenOf(position);
      if (!this.deepDone.has(fen) && free([fen])) return { kind: "deep", position, fens: [fen] };
    }
    return undefined;
  }

  private async work(engine: Engine) {
    try {
      // (a copy of the wrong kind stops after its job: full strength was switched on or off)
      for (let job = this.peek(); job; job = engine.full === usesFull(this.use()) ? this.peek() : undefined) {
        for (const fen of job.fens) this.claimed.add(fen);
        try {
          const generation = this.generation;
          await this.do(engine, job);
          if (generation === this.generation) this.looks[engine.full ? "full" : "lite"]++;
        } finally {
          for (const fen of job.fens) this.claimed.delete(fen);
        }
        this.onUpdate();
      }
    } finally {
      this.busy.delete(engine);
      if (engine.full !== usesFull(this.use()) && this.peek()) this.start(); // (the right kind takes over)
      if (!this.busy.size) this.restSoon();
    }
  }

  /** Once every copy is idle: shut them all down after a while, unless work comes first. */
  private restSoon() {
    window.clearTimeout(this.restTimer);
    this.restTimer = window.setTimeout(() => {
      if (this.busy.size) return;
      for (const engine of this.engines.splice(1)) engine.quit();
      this.restTimer = window.setTimeout(() => {
        if (this.busy.size) return;
        for (const engine of this.engines.splice(0)) engine.quit();
      }, LAST_REST_AFTER_MS - REST_AFTER_MS);
    }, REST_AFTER_MS);
  }

  private async do(engine: Engine, job: Job) {
    // (results from before forget() are dropped: they were for the other depth)
    const generation = this.generation;
    const live = () => generation === this.generation;
    const { think, deep, poison } = this.limits();
    if (job.kind === "eval") {
      const fen = job.fens[0];
      await engine.newGame(); // a clean memory: the same answer whatever was looked at before
      // (the position on screen comes first: its score so far shows in the eval bar)
      const onScreen = this.wanted[0] && fenOf(this.wanted[0]) === fen;
      const lines = await engine.analyse(fen, think.time, 2, undefined, think.depth, onScreen ? (best, depth) => {
        if (!live() || depth < EARLY_DEPTH) return;
        this.early = { fen, score: lineScore(job.position, best) };
        // (a redraw at most every so often)
        if (performance.now() - this.earlyShown >= EARLY_REDRAW_MS) {
          this.earlyShown = performance.now();
          this.onUpdate();
        }
      } : undefined);
      if (this.early?.fen === fen) this.early = null;
      if (live() && (!this.evals.has(fen) || !this.deepDone.has(fen))) this.keep(fen, toEvaluation(job.position, lines));
      return;
    }
    if (job.kind === "deep") {
      const fen = job.fens[0];
      await engine.newGame();
      const lines = await engine.analyse(fen, deep.time, 2, undefined, deep.depth);
      if (!live()) return;
      this.keep(fen, toEvaluation(job.position, lines));
      this.deepDone.add(fen);
      return;
    }
    const pending = job.move;
    const [beforeFen, afterFen] = [fenOf(pending.before), fenOf(pending.after)];
    // the played move, searched from the same position for the same time
    await engine.newGame();
    const [played] = await engine.analyse(beforeFen, deep.time, 1, [standardUci(pending.before, pending.move)], deep.depth);
    if (!live()) return;
    let previous = this.evals.get(afterFen);
    if (!previous?.best && !pending.after.isEnd()) {
      // the position after has no best move yet (its own look hasn't run): find it now
      await engine.newGame();
      previous = toEvaluation(pending.after, await engine.analyse(afterFen, deep.time, 2, undefined, deep.depth));
      if (!live()) return;
      this.deepDone.add(afterFen);
    }
    if (played) {
      const score = lineScore(pending.before, played);
      this.fair.set(afterFen, score);
      this.evals.set(afterFen, previous ? { ...previous, score, own: previous.own ?? previous.score } : { best: undefined, score });
    }
    // A piece offered up: what happens if they take it?
    if (pending.offered !== undefined && played) {
      const takes: string[] = [];
      for (const [from, dests] of pending.after.allDests()) {
        if (!dests.has(pending.offered)) continue;
        const pawn = pending.after.board.get(from)?.role === "pawn";
        const last = (pending.offered >> 3) === 0 || (pending.offered >> 3) === 7;
        takes.push(makeSquare(from) + makeSquare(pending.offered) + (pawn && last ? "q" : ""));
      }
      if (takes.length) {
        await engine.newGame();
        const [taking] = await engine.analyse(afterFen, poison.time, 1, takes, poison.depth);
        if (!live()) return;
        const taker = pending.after.turn;
        const best = winningChance(lineScore(pending.before, played), taker);
        if (taking && best - winningChance(lineScore(pending.after, taking), taker) >= POISON_DROP) {
          this.poisoned.add(`${beforeFen} ${makeUci(pending.move)}`);
        }
      }
    }
    this.judged.add(`${beforeFen} ${makeUci(pending.move)}`);
  }
}

/** A move to look at again: the position before, the move, the position
 *  after, and the square of a piece it offers up (if any). */
export interface DeepMove {
  before: Chess;
  move: NormalMove;
  after: Chess;
  offered?: number;
}

/** A move as Stockfish writes it (castling as the king's two-square step). */
function standardUci(position: Chess, move: NormalMove): string {
  const piece = position.board.get(move.from);
  const target = position.board.get(move.to);
  if (piece?.role === "king" && target?.role === "rook" && target.color === piece.color) {
    const file = move.to > move.from ? 6 : 2;
    return makeSquare(move.from) + makeSquare((move.from & ~7) + file);
  }
  return makeUci(move);
}

/** A line's score from White's point of view (Stockfish gives it for the side to move). */
export function lineScore(position: Chess, line?: AnalysisLine): Score {
  const flip = position.turn === "black" ? -1 : 1;
  if (!line) return { cp: 0 };
  return line.mate !== undefined ? { mate: line.mate * flip } : { cp: (line.cp ?? 0) * flip };
}

/** A line's first move, as a chessops move. */
export function lineMove(position: Chess, line?: AnalysisLine): NormalMove | undefined {
  const parsed = line?.pv[0] ? parseUci(line.pv[0]) : undefined;
  return parsed && "from" in parsed ? (normalizeMove(position, parsed) as NormalMove) : undefined;
}

/** Stockfish's lines turned into an evaluation from White's point of view. */
function toEvaluation(position: Chess, lines: AnalysisLine[]): Evaluation {
  const evaluation: Evaluation = { score: lineScore(position, lines[0]), best: lineMove(position, lines[0]) };
  // (the line it expects, for the coach to say what it wins or loses)
  if (lines[0]?.pv.length) evaluation.line = lines[0].pv.slice(0, 12).join(" ");
  if (lines[1]?.pv.length) {
    evaluation.second = lineMove(position, lines[1]);
    evaluation.secondScore = lineScore(position, lines[1]);
    evaluation.secondLine = lines[1].pv.slice(0, 12).join(" ");
  }
  return evaluation;
}
