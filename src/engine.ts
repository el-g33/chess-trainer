// Stockfish running in a Web Worker in the browser. It speaks UCI, the
// standard chess-engine text protocol: we send commands like "go movetime
// 1000" and read lines like "bestmove e2e4".

import { engineAddress, fullFailed, LITE_ENGINE_JS, type EngineUse } from "./fullEngine";

// Full strength that hasn't answered by then is taken to have failed (it
// normally starts in a few seconds; a phone short of memory may never answer)
const FULL_START_LIMIT_MS = 45_000;

export interface SearchLimits {
  skill?: number; // Stockfish "Skill Level", 0-20
  depth?: number; // how many moves deep it may look (undefined: no limit)
  movetime: number; // milliseconds it may think
}

export interface AnalysisLine {
  cp?: number; // centipawns, from the side to move's point of view
  mate?: number; // or moves to mate (negative: the side to move gets mated)
  pv: string[]; // the moves Stockfish expects, in UCI form
}

export class Engine {
  private worker: Worker;
  private listeners: ((line: string) => void)[] = [];
  // One search at a time: each request waits for the one before to finish.
  private queue: Promise<unknown>;
  /** Full-strength Stockfish (downloaded in Settings), or the built-in Lite. */
  full: boolean;
  // The commands of the search under way, to send again to Lite if full strength fails
  private sent: string[] = [];
  private startLimit = 0;

  /** `use`: what this copy is for, which decides full strength or Lite
   *  (playing against you is always Lite, whose levels are tuned). */
  constructor(use: EngineUse = "play") {
    const { url, full } = engineAddress(use);
    this.full = full;
    this.worker = this.startWorker(url);
    this.queue = this.waitFor("uciok", "uci").then(() => this.waitFor("readyok", "isready"));
    if (full) {
      this.startLimit = window.setTimeout(() => this.fallBack(), FULL_START_LIMIT_MS);
      void this.queue.then(() => window.clearTimeout(this.startLimit));
    }
  }

  private startWorker(url: string): Worker {
    const worker = new Worker(url);
    worker.onmessage = (event: MessageEvent) => {
      const line = String(event.data);
      for (const listener of [...this.listeners]) listener(line);
    };
    if (this.full) {
      worker.onerror = (event) => {
        event.preventDefault();
        this.fallBack();
      };
    }
    return worker;
  }

  /** Full strength failed (most often: the phone ran short of memory): the
   *  built-in Lite takes over, carrying on with the search under way. */
  private fallBack() {
    if (!this.full) return;
    window.clearTimeout(this.startLimit);
    this.full = false;
    this.worker.terminate();
    fullFailed();
    this.worker = this.startWorker(LITE_ENGINE_JS);
    for (const command of this.sent) this.worker.postMessage(command);
  }

  get ready(): Promise<void> {
    return this.queue.then(() => {});
  }

  private send(command: string) {
    // (a new search starts the list again; the handshake is part of the first)
    if (command.startsWith("ucinewgame") || command.startsWith("setoption name Skill")) this.sent = [];
    this.sent.push(command);
    this.worker.postMessage(command);
  }

  /** Sends a command and resolves with the first line starting with `prefix`. */
  private waitFor(prefix: string, command?: string): Promise<string> {
    return new Promise((resolve) => {
      const listener = (line: string) => {
        if (line.startsWith(prefix)) {
          this.listeners = this.listeners.filter((l) => l !== listener);
          resolve(line);
        }
      };
      this.listeners.push(listener);
      if (command) this.send(command);
    });
  }

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const result = this.queue.then(job, job);
    this.queue = result.catch(() => {});
    return result;
  }

  /** Forget the previous game (Stockfish keeps notes between positions). */
  newGame(): Promise<void> {
    return this.enqueue(async () => {
      this.send("ucinewgame");
      await this.waitFor("readyok", "isready");
    });
  }

  /** Stockfish's chosen move (in UCI form, e.g. "e2e4") for a FEN position. */
  bestMove(fen: string, limits: SearchLimits): Promise<string> {
    return this.enqueue(async () => {
      this.send(`setoption name Skill Level value ${limits.skill ?? 20}`);
      this.send(`position fen ${fen}`);
      const depth = limits.depth ? ` depth ${limits.depth}` : "";
      const line = await this.waitFor("bestmove", `go${depth} movetime ${Math.round(limits.movetime)}`);
      return line.split(" ")[1];
    });
  }

  /** Stockfish's top `lines` moves for a position, each with its score from
   *  the point of view of the side to move and the line it expects. */
  analyse(fen: string, movetimeMs: number, lines = 2, onlyMoves?: string[], depth?: number,
    onDepth?: (best: AnalysisLine, depth: number) => void): Promise<AnalysisLine[]> {
    return this.enqueue(async () => {
      this.send("setoption name Skill Level value 20");
      this.send(`setoption name MultiPV value ${lines}`);
      this.send(`position fen ${fen}`);
      // Only these moves (standard UCI, castling as e1g1) are looked at
      const searchmoves = onlyMoves?.length ? ` searchmoves ${onlyMoves.join(" ")}` : "";
      const found = new Map<number, AnalysisLine>();
      const collect = (line: string) => {
        // e.g. "info depth 14 seldepth 18 multipv 1 score cp 32 nodes ... pv e2e4 e7e5 g1f3"
        if (!line.startsWith("info ") || !line.includes(" pv ")) return;
        if (line.includes(" lowerbound") || line.includes(" upperbound")) return; // not a final score
        const words = line.split(" ");
        const at = (key: string) => words.indexOf(key);
        const multipv = at("multipv") >= 0 ? Number(words[at("multipv") + 1]) : 1;
        const kind = words[at("score") + 1];
        const value = Number(words[at("score") + 2]);
        found.set(multipv, {
          cp: kind === "cp" ? value : undefined,
          mate: kind === "mate" ? value : undefined,
          pv: words.slice(at("pv") + 1),
        });
        // (the search so far, as it goes deeper: for a first look while it finishes)
        if (multipv === 1 && onDepth) onDepth(found.get(1)!, Number(words[at("depth") + 1]));
      };
      this.listeners.push(collect);
      // A fixed depth gives the same answer every time, on any device (the time
      // is then only a safety limit); otherwise it thinks for the time given
      const limit = depth ? `depth ${depth} movetime ${Math.round(movetimeMs)}` : `movetime ${Math.round(movetimeMs)}`;
      await this.waitFor("bestmove", `go ${limit}${searchmoves}`);
      this.listeners = this.listeners.filter((l) => l !== collect);
      this.send("setoption name MultiPV value 1");
      return [...found.keys()].sort((a, b) => a - b).map((k) => found.get(k)!);
    });
  }

  quit() {
    this.worker.terminate();
  }
}
