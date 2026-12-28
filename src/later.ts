// "A few moves later": when what the coach says about a slip only happens later on, the moves are played out on the
// board, a tap at a time. One piece to watch, ringed from the first picture until it falls. Each step shows the board
// after a move of the side that wins it (the other side's answer is played by itself on the way there). A step is
// named after an idea ("They get a fork") only when the board shows it; otherwise it just says the move.

import { attacks, between } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import type { NormalMove, Role } from "chessops/types";
import { makeSquare, makeUci, opposite } from "chessops/util";

import { afterMove, isCastling } from "./coach";
import { type Mark, type Tone, forked, named, target } from "./drawings";
import { type Fall, type Future, castled, fates, future, hauls, lostBy, lostOutright } from "./futures";
import type { Said } from "./phrasebook";
import { forkOf } from "./tactics";
import { type Idea, bearers, ideaOf, stuck } from "./winIdea";

/** A board of the line: the position, the move that led there, and the position that move was played in. */
export interface Shown { position: Chess; last: NormalMove; from: Chess }
export interface Step {
  title: string;
  board?: Shown; // (none: where it starts, the board you see anyway or had to play)
  via?: Shown[]; // seen first, one after the other: the answer to the last step (or all the moves up to this one)
  marks: Mark[];
}
export interface Later { on: "played" | "before" | "better"; steps: Step[] }

const LAST = { lostSoon: 5, winSoon: 6 }; // it falls by their third move, or by your third after the better one
const FURTHEST = 9; // ...or later still: then the moves in between play by themselves
const LONGEST = 24; // letters in a step's name

/** The piece the sentence is about: the one it names, or the only one of its kind that falls. */
function prizeOf(said: Said, before: Chess, moved: NormalMove, f: ReturnType<typeof future>): { from: number; ply: number; role: Role } | undefined {
  const lost = said.id === "lostSoon";
  const side = lost ? before.turn : opposite(before.turn);
  const what = (lost ? /^That loses (.+) a few moves on/ : /would have won (.+) a few moves on\.$/).exec(said.words)?.[1];
  if (!what) return undefined;
  const all = fates(before, f).filter((t) => t.side === side && t.ply > 1);
  const named = /(pawn|knight|bishop|rook|queen) on ([a-h][1-8])|([a-h][1-8]) (pawn)/.exec(what);
  if (named) {
    const square = named[2] ?? named[3];
    // (a piece you moved is named where it stands now)
    const it = all.find((t) => makeSquare(t.from) === square || (lost && (isCastling(before, moved) ? t.from === castled(moved)[0] && makeSquare(castled(moved)[1]) === square : t.from === moved.from && makeSquare(moved.to) === square)));
    return it?.role === (named[1] ?? named[4]) ? it : undefined;
  }
  const role = (/^the exchange/.test(what) ? "rook" : /pawn|knight|bishop|rook|queen/.exec(what)?.[0]) as Role | undefined;
  if (/^a (pawn|piece)$/.test(what)) {
    // (the one that's gone once the swaps are crossed off)
    const [gone, more] = lostOutright(f, side);
    if (gone && !more && (what === "a pawn") === (gone.role === "pawn") && !["rook", "queen"].includes(gone.role)) return all.find((t) => t.ply === gone.ply);
  }
  if (!role || /two|three|pawns/.test(what)) return undefined;
  const same = f.falls.filter((t) => t.side === side && t.role === role);
  // (a pawn for a pawn on the way: no telling which one was won)
  if (same.length !== 1 || (role === "pawn" && f.falls.some((t) => t.side !== side && t.role === "pawn"))) return undefined;
  return all.find((t) => t.ply === same[0].ply);
}

/** A trapped piece, what goes after it, and a cross on each empty square it could go to: it would be taken there too. */
const trapMarks = (at: Chess, by: number, spot: number, tone: Tone): Mark[] =>
  [{ kind: "square", at: spot, tone }, { kind: "arrow", from: by, to: spot, tone }, ...[...at.dests(spot)].filter((s) => !at.board.get(s)).map((s): Mark => ({ kind: "shut", at: s, tone }))];

/** A piece won by a tactic on the very next move: a skewer, a piece trapped, a discovered attack (the piece that moves away,
 *  then the line it opens) or the defender removed (what it guards, then the piece left without it). */
export function tacticSteps(said: Said, before: Chess, played: NormalMove, best: NormalMove, line: string | undefined): Later | undefined {
  const lost = ["skewered", "discovered", "guardTaken", "trapped"].includes(said.id);
  if (!lost && !["skewer", "discovery", "takeGuard", "trap"].includes(said.id)) return undefined;
  const f = future(before, `${makeUci(lost ? played : best)} ${line ?? ""}`);
  const setup = lost ? 1 : 0;
  const side = lost ? before.turn : opposite(before.turn);
  const fall = f.falls.find((t) => t.ply === setup + 2 && t.side === side);
  const idea = fall && ideaOf(before, f.moves.map((m) => makeUci(m)).join(" "), fall.ply);
  if (!fall || !idea) return undefined;
  const [move, , take] = f.moves.slice(setup);
  const [was, then] = [f.at[setup], f.at[setup + 1]];
  const tone: Tone = lost ? "bad" : "good";
  const whose = lost ? "your" : "their";
  const on = lost ? "played" : "better";
  const arrow = (from: number, to: number, how: { thin?: boolean; dashed?: boolean } = {}): Mark => ({ kind: "arrow", from, to, tone, ...how });
  const mark = (kind: "square" | "ring", at: number): Mark => ({ kind, at, tone });
  const shown = (i: number): Shown => ({ position: f.at[i], last: f.moves[i - 1], from: f.at[i - 1] });
  const board = shown(setup + 1);
  const sees = (from: number, to: number) => attacks(then.board.get(from)!, from, then.board.occupied).has(to);
  const spot = take.to;
  const role = fall.role;
  if (!said.words.includes(role === "pawn" ? `${makeSquare(spot)} pawn` : role)) return undefined;
  switch (idea.kind) {
    case "skewer": {
      const front = [...between(move.to, spot).intersect(then.board.occupied)];
      if (!/^skewer/.test(said.id) || front.length !== 1 || then.board.get(front[0])!.role !== idea.front) return undefined;
      return { on, steps: [{ title: `Skewer: ${idea.front}, then ${role}`, board, marks: [mark("square", front[0]), arrow(move.to, spot), mark("ring", spot)] }] };
    }
    case "trap": {
      if (!/^trap/.test(said.id) || !sees(take.from, spot)) return undefined;
      return { on, steps: [{ title: `${cap(whose)} ${role} is trapped`, board, marks: trapMarks(then, take.from, spot, tone) }] };
    }
    case "uncover": case "check": {
      if (!/^discover/.test(said.id)) return undefined;
      const king = then.board.kingOf(side)!;
      if (idea.kind === "check") {
        const from = [...then.ctx().checkers].find((s) => s !== move.to);
        return from === undefined || !sees(move.to, spot) ? undefined : { on, steps: [{ title: "Discovered check", board, marks: [arrow(from, king), mark("ring", king), mark("square", spot), arrow(move.to, spot)] }] };
      }
      if (!sees(take.from, spot)) return undefined;
      const opens: Step = { title: `Discovered attack on ${whose} ${role}`, board, marks: [mark("square", spot), arrow(take.from, spot)] };
      // what the piece in front does as it goes: a check or a capture (else there's only the line to see)
      const check = sees(move.to, king);
      if (!check && !was.board.get(move.to)) return { on, steps: [opens] };
      return { on, steps: [{ title: `${moveName(was, move, "")}${check ? ", check" : ""}`, board, marks: check ? [mark("square", king), arrow(move.to, king)] : [mark("square", move.to)] }, opens] };
    }
    case "guard": {
      if (!/guard/i.test(said.id) || !f.at[setup + 2]) return undefined;
      const now = f.at[setup + 2];
      const alone = !bearers(now, side, spot).length;
      const guards: Mark = { kind: "arrow", from: move.to, to: spot, tone: lost ? "good" : "bad", dashed: true };
      return {
        on: lost ? "played" : "before",
        steps: [
          { title: `The ${idea.guard} guards the ${role}`, marks: [mark("square", move.to), guards, arrow(move.from, move.to)] },
          { title: alone ? `Now nothing guards the ${role}` : `Now the ${role} falls`, board: shown(setup + 2), via: [board], marks: [mark("square", spot), arrow(take.from, spot)] },
        ],
      };
    }
    default: return undefined;
  }
}

/** A move as a step's name. */
function moveName(at: Chess, move: NormalMove, whose: string): string {
  if (isCastling(at, move)) return `${whose} castle`;
  const role = at.board.get(move.from)!.role;
  const cap = role[0].toUpperCase() + role.slice(1);
  if (move.promotion) return `${whose} promote the pawn`;
  const takes = !!at.board.get(move.to) || (role === "pawn" && (move.from & 7) !== (move.to & 7));
  return `${cap} ${takes ? "takes on" : "to"} ${makeSquare(move.to)}`;
}

/** The idea the winning side's last move brought about, as a step's name (undefined: not one the board shows here). */
function ideaName(idea: Idea | undefined, at: Chess, prize: number, lost: boolean, hit: boolean): string | undefined {
  switch (idea?.kind) {
    case "fork": return lost ? "They get a fork" : "Fork";
    case "skewer": return lost ? "They get a skewer" : "Skewer";
    case "uncover": return "Discovered attack";
    case "check": return "Discovered check";
    case "guard": return "Its guard is gone";
    case "trap": return hit ? "Now it's trapped" : undefined;
    case "pin": case "held": return at.ctx().blockers.has(prize) ? "Now it's pinned" : undefined;
    default: return undefined;
  }
}

/** The steps to what the coach says is lost, or could have been won, later on. `line`: the moves after the first
 *  one (yours when it loses something, the better one when it would have won something). */
export function laterSteps(said: Said, before: Chess, played: NormalMove, best: NormalMove, line: string | undefined): Later | undefined {
  if (said.id !== "lostSoon" && said.id !== "winSoon") return undefined;
  const lost = said.id === "lostSoon";
  const first = lost ? played : best;
  const moves = `${makeUci(first)} ${line ?? ""}`;
  const f = future(before, moves);
  const prize = prizeOf(said, before, first, f);
  if (!prize || prize.ply < 2 || prize.ply > FURTHEST) return undefined;
  // (a pawn isn't worth the longest walk)
  const far = prize.ply > LAST[said.id] - (prize.role === "pawn" && !lost ? 2 : 0);
  const { ply, role } = prize;
  const side = lost ? before.turn : opposite(before.turn);
  // (a pawn pushed to where it's taken: nothing to watch until then)
  if (far && prize.role === "pawn" && f.moves[prize.ply - 1].to === f.moves[prize.ply].to) return undefined;
  // where it stands at each position (anything that loses track of it: no steps)
  const spots: number[] = [];
  let spot = prize.from;
  for (let i = 0; i <= ply; i++) {
    const it = f.at[i].board.get(spot);
    if (it?.role !== role || it.color !== side) return undefined;
    spots.push(spot);
    if (isCastling(f.at[i], f.moves[i]) && castled(f.moves[i])[0] === spot) spot = castled(f.moves[i])[1];
    else if (f.moves[i].from === spot) spot = f.moves[i].to;
  }
  if (f.moves[ply].to !== spots[ply]) return undefined;

  // (a trade says so: "Win a queen for a rook")
  const what = lost ? undefined : /would have won ((?:the|an?) .+) a few moves on\.$/.exec(said.words)?.[1];
  const start = lost ? 1 : 0; // the winning side's first move
  const win = what && `Win ${what}`.length <= LONGEST ? `Win ${what}` : `You could win a ${role}`;
  const steps: Step[] = [{ title: lost ? `Your ${role} falls soon` : win, marks: [{ kind: "ring", at: spots[start], tone: lost ? "bad" : "good" }, goes(f, start, lost ? "bad" : "good")] }];
  steps.push(...walk(f, { ply, role, spots }, start, lost, { far }));
  return { on: lost ? "played" : "before", steps };
}

const POINTS: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 };
const cap = (words: string) => words[0].toUpperCase() + words.slice(1);

/** A trade played out: the piece that goes and what takes it, then the board once every capture on that square is
 *  made, with the count ("3 points for 1"). One that comes later plays its way there first. `line`: as for `laterSteps`. */
export function tradeSteps(said: Said, before: Chess, played: NormalMove, best: NormalMove, line: string | undefined): Later | undefined {
  const lost = said.id === "badSwap" || said.id === "swapSoon";
  if (!lost && said.id !== "goodSwap") return undefined;
  const [, role, , paid] = /(?:your|their) (pawn|knight|bishop|rook|queen) for (a|their|your) (pawn|knight|bishop|rook|queen)/.exec(said.words) ?? [];
  if (!role) return undefined;
  const first = lost ? played : best;
  const f = future(before, `${makeUci(first)} ${line ?? ""}`);
  const side = lost ? before.turn : opposite(before.turn);
  const { fall } = hauls(f, opposite(side), 12).find((h) => h.fall.role === role && h.paid === paid && (said.id === "goodSwap" ? h.fall.ply === 0 : (h.fall.ply > 2) === (said.id === "swapSoon"))) ?? {};
  if (!fall || fall.ply > FURTHEST) return undefined;
  // every capture on that square, one after another: only the two pieces the words name
  const run: Fall[] = [];
  for (const t of f.falls) if (t.square === fall.square && (!run.length || t.ply === run[run.length - 1].ply + 1)) run.push(t); else if (run.length && !run.includes(fall) && t.square === fall.square) run.splice(0, run.length, t);
  if (!run.includes(fall) || run.length !== 2 || !run.some((t) => t.side !== side && t.role === paid)) return undefined;
  const shown = (i: number): Shown => ({ position: f.at[i], last: f.moves[i - 1], from: f.at[i - 1] });
  const upTo = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, n) => shown(from + n));
  const tone: Tone = lost ? "bad" : "good";
  const [open, close] = [run[0].ply, run[1].ply]; // (the first and the last capture)
  const name = `${cap(role)} for a ${paid}`;
  const count: Step = { title: `${POINTS[role as Role]} points for ${POINTS[paid as Role]}`, board: shown(close + 1), marks: [{ kind: "square", at: fall.square, tone }] };
  if (said.id !== "swapSoon") {
    if (close > 3) return undefined;
    const start = lost ? 1 : 0; // (the board it starts on: after your move, or as you had it to play)
    const take = Math.max(open, start);
    // (their move first, when the trade isn't on yet)
    if (take !== start) return undefined;
    return { on: lost ? "played" : "before", steps: [{ title: name, marks: [{ kind: "square", at: fall.square, tone }, goes(f, take, tone)] }, { ...count, via: upTo(start + 1, close + 1) }] };
  }
  // where the piece stands on the way there
  const from = fates(before, f).find((t) => t.ply === fall.ply && t.side === side)?.from;
  if (from === undefined || open < 2) return undefined;
  let spot = from;
  const spots = [spot];
  for (let i = 0; i < open; i++) {
    if (isCastling(f.at[i], f.moves[i]) && castled(f.moves[i])[0] === spot) spot = castled(f.moves[i])[1];
    else if (f.moves[i].from === spot) spot = f.moves[i].to;
    spots.push(spot);
  }
  if ([1, open].some((i) => f.at[i].board.get(spots[i])?.role !== role || f.at[i].board.get(spots[i])?.color !== side)) return undefined;
  // (their first move leaves it nowhere to go: a pawn for it is the best you get)
  const [two, by] = [f.at[2], f.moves[1].to];
  const trapped = role !== "pawn" && !two.isCheck() && two.turn === side && attacks(two.board.get(by)!, by, two.board.occupied).has(spots[2]) && stuck(two, spots[2]);
  return {
    on: "played",
    steps: [
      trapped ? { title: `Your ${role} is trapped`, board: shown(2), marks: trapMarks(two, by, spots[2], tone) } : { title: `Watch your ${role}`, marks: [{ kind: "ring", at: spots[1], tone }, goes(f, 1, tone)] },
      { title: name, board: shown(open), via: upTo(trapped ? 3 : 2, open), marks: [{ kind: "ring", at: spots[open], tone }, goes(f, open, f.at[open].turn === side ? "plan" : tone)] },
      { ...count, via: upTo(open + 1, close + 1) },
    ],
  };
}

/** What a move is for ("forking king and pawn", "hitting their queen", "breaking against their d5 pawn"), as a step's
 *  name and the arrows that show it. `at`: the board after it, on `to`. (undefined: the board doesn't show it) */
function aimShown(at: Chess, to: number, aim: string, hits: number[] = []): { title: string; marks: Mark[] } | undefined {
  const them = at.turn;
  const mover = at.board.get(to)!;
  const all = (squares: number[]) => squares.flatMap((s): Mark[] => [{ kind: "arrow", from: to, to: s, tone: "good" }, { kind: "ring", at: s, tone: "good" }]);
  const fork = /^forking (.+)$/.exec(aim)?.[1];
  if (fork) {
    const both = forked(at, to, fork, hits);
    return both && { title: "Fork", marks: all(both) };
  }
  const [, how, role, pawn] = /^(hitting|chasing|going after|breaking against) their (?:([a-h][1-8] pawn)|(\w+))$/.exec(aim)?.map((x, i, m) => (i === 2 ? m[3] : i === 3 ? m[2] : x)) ?? [];
  const spot = pawn ? named(at, pawn, them) : role ? target(at, to, role) : undefined;
  if (spot === undefined || !attacks(mover, to, at.board.occupied).has(spot)) return undefined;
  const title = how === "breaking against" ? "Pawn break" : pawn ? `Goes after the ${pawn}` : how === "chasing" ? `Chases their ${role}` : `Hits their ${role}`;
  return { title, marks: [{ kind: "square", at: spot, tone: "good" }, { kind: "arrow", from: to, to: spot, tone: "good" }] };
}

/** The better move, their answer, and your next move with its point: one they can take ("What if they take?"), or one
 *  that hits a piece, which has to move first. `line`: the moves after the better one. */
export function nextSteps(said: Said, before: Chess, best: NormalMove, line: string | undefined): Later | undefined {
  if (!["offer", "tempo", "sentBack"].includes(said.id) || isCastling(before, best)) return undefined;
  const f = future(before, `${makeUci(best)} ${line ?? ""}`);
  const [, answer, next] = f.moves;
  if (!answer || isCastling(f.at[1], answer)) return undefined;
  const shown = (i: number): Shown => ({ position: f.at[i], last: f.moves[i - 1], from: f.at[i - 1] });
  const theirs = f.at[1].board.get(answer.from)!.role;
  const hit = (role: string): Step | undefined => {
    const spot = target(f.at[1], best.to, role);
    return spot === undefined || spot !== answer.from ? undefined : { title: `Hits their ${role}`, marks: [{ kind: "square", at: spot, tone: "good" }, { kind: "arrow", from: best.to, to: spot, tone: "good" }] };
  };
  if (said.id === "sentBack") {
    const [, role, rim] = /it (?:chases|drives) their (\w+) (?:back to|to the rim, on) ([a-h][1-8])\.$/.exec(said.words) ?? [];
    const first = role && rim === makeSquare(answer.to) ? hit(role) : undefined;
    return first && { on: "better", steps: [first, { title: `Back to ${rim}`.replace("Back", /rim/.test(said.words) ? "Out" : "Back"), board: shown(2), marks: [{ kind: "ring", at: answer.to, tone: "good" }] }] };
  }
  if (!next || isCastling(f.at[2], next)) return undefined;
  const offer = /it works because if their (\w+) takes (?:it|back), (.+)\.$/.exec(said.words);
  const tempo = /it (?:hits their (\w+), (?:and|then)|gains a tempo: their (\w+) has to move, and then) (.+)\.$/.exec(said.words);
  const role = offer?.[1] ?? tempo?.[1] ?? tempo?.[2];
  const then = offer?.[2] ?? tempo?.[3];
  if (!then || role !== theirs || (said.id === "offer") !== !!offer || (offer && answer.to !== best.to)) return undefined;
  const first: Step | undefined = offer ? { title: "What if they take?", marks: [{ kind: "arrow", from: answer.from, to: answer.to, tone: "bad" }] } : hit(role);
  if (!first) return undefined;
  // your next move, as the words have it: on the same square, taking something, or going somewhere
  const mover = f.at[2].board.get(next.from)!.role;
  const prize = f.at[2].board.get(next.to);
  const [step, ...rest] = then.split(", ");
  const thing = prize && (prize.role === "pawn" ? `${makeSquare(next.to)} pawn` : prize.role);
  const fits = step === `your ${mover} takes back` ? next.to === best.to : step.replace(/ next$/, "") === `your ${mover} takes their ${thing}` || step === `${mover} to ${makeSquare(next.to)} comes next`;
  if (!fits) return undefined;
  const point = rest.join(", ").replace("hitting it again", `hitting their ${role}`);
  const aim = point ? aimShown(f.at[3], next.to, point, forkOf(f.at[2], next)?.hits.map((h) => h.square)) : prize ? { title: `Takes the ${thing}`, marks: [{ kind: "square", at: next.to, tone: "good" }] as Mark[] } : undefined;
  if (!aim || aim.title.length > LONGEST) return undefined;
  return { on: "better", steps: [first, { ...aim, ...(rest.includes("hitting it again") ? { title: `Hits the ${role} again` } : {}), board: shown(3), via: [shown(2)] }] };
}

/** The king that's mated, the pieces that check it, and a cross on every square it can't go to. */
export function mateMarks(at: Chess, tone: Tone): Mark[] {
  const king = at.board.kingOf(at.turn)!;
  const room = [...attacks({ role: "king", color: at.turn }, king, at.board.occupied)].filter((s) => at.board.get(s)?.color !== at.turn);
  const checks = [...at.ctx().checkers];
  return [
    { kind: "square", at: king, tone },
    ...room.filter((s) => !checks.includes(s)).map((s): Mark => ({ kind: "shut", at: s, tone })),
    ...checks.map((s): Mark => ({ kind: "arrow", from: s, to: king, tone })),
  ];
}

/** Checkmate played out: the move that starts it, then the mate (a long one plays its way there by itself). */
export function mateSteps(said: Said, before: Chess, played: NormalMove, best: NormalMove, line: string | undefined): Later | undefined {
  const lost = said.id === "mated" || said.id === "matedSoon";
  if (!lost && said.id !== "mate" && said.id !== "mateSoon") return undefined;
  const tone: Tone = lost ? "bad" : "good";
  const f = future(before, `${makeUci(lost ? played : best)} ${said.id === "mate" ? "" : line ?? ""}`);
  const shown = (i: number): Shown => ({ position: f.at[i], last: f.moves[i - 1], from: f.at[i - 1] });
  const start = lost ? 1 : 0; // the mating side's first move
  if (!f.moves[start]) return undefined;
  const end = f.at.findIndex((p) => p.isCheckmate()); // (positions, so one more than the move)
  // (the line has to get there, and by the mating side's move)
  if (end < 0 || (end - start) % 2 !== 1) return undefined;
  const n = (end - start + 1) / 2;
  const king = (i: number): Mark => ({ kind: "ring", at: f.at[i].board.kingOf(opposite(f.at[start].turn))!, tone });
  const mate = { title: "Checkmate", board: shown(end), marks: mateMarks(f.at[end], tone) };
  if (said.id === "mate") return { on: "before", steps: [{ title: "Checkmate in one", marks: [king(0), goes(f, 0, tone)] }, mate] };
  const steps: Step[] = [{ title: n === 1 ? "Checkmate next" : lost ? `They mate in ${NUMBER[n] ?? n}` : `Checkmate in ${NUMBER[n] ?? n}`, marks: [king(start), goes(f, start, tone)] }];
  if (said.id === "mateSoon" && !said.words.includes(` in ${NUMBER[n]},`)) return undefined;
  // up to mate in three: each of their moves (or yours) is a step, the answer to the last one played first
  if (n <= 3) for (let i = start + 2; i < end; i += 2) steps.push({ title: moveName(f.at[i], f.moves[i], lost ? "They" : "You"), board: shown(i), via: [shown(i - 1)], marks: [king(i), goes(f, i, tone)] });
  steps.push({ ...mate, ...(n > 3 ? { via: Array.from({ length: end - start - 1 }, (_, k) => shown(start + 1 + k)) } : {}) });
  return { on: lost ? "played" : "before", steps };
}
const NUMBER = ["", "one", "two", "three", "four", "five", "six"];

/** A move of the line as an arrow (castling: the king's). */
function goes(f: Future, i: number, tone: Tone): Mark {
  const { from, to } = f.moves[i];
  return { kind: "arrow", from, to: isCastling(f.at[i], f.moves[i]) ? (from & ~7) + (to > from ? 6 : 2) : to, tone };
}

/** The boards after each move of the winning side (its first at `start`), until the piece falls. `spots`: where it stands at each position.
 *  `far`: only the last two, the moves up to them played by themselves. */
function walk(f: Future, { ply, role, spots }: { ply: number; role: Role; spots: number[] }, start: number, lost: boolean, { far = false, answered = false } = {}): Step[] {
  const side = f.at[start + 1].turn; // (the side that loses it)
  const steps: Step[] = [];
  const tone: Tone = lost ? "bad" : "good";
  const whose = lost ? "They" : "You";
  const arrow = (from: number, to: number, thin = false): Mark => ({ kind: "arrow", from, to, tone, ...(thin ? { thin } : {}) });
  const ring = (at: number): Mark => ({ kind: "ring", at, tone });
  const shown = (i: number): Shown => ({ position: f.at[i], last: f.moves[i - 1], from: f.at[i - 1] });

  const idea = ideaOf(f.at[0], f.moves.map((m) => makeUci(m)).join(" "), ply);
  for (let i = far ? ply - 2 : start; i <= ply; i += 2) {
    const skipped = far && i < ply ? Array.from({ length: i - start }, (_, n) => shown(start + 1 + n)) : [shown(i)];
    const via = i > start || answered ? { via: skipped } : {};
    const at = f.at[i + 1];
    if (i === ply) {
      steps.push({ title: `The ${role} falls`, board: shown(i + 1), ...via, marks: [{ kind: "square", at: spots[ply], tone }] });
      break;
    }
    const target = spots[i + 1];
    const setup = i === ply - 2;
    // the piece that will take it, when it's already looking at it
    const taker = f.moves[ply].from;
    const it = at.board.get(taker);
    const hit = setup && it !== undefined && it.color !== side && target === spots[ply] && attacks(it, taker, at.board.occupied).has(target);
    const landed = f.moves[i].to;
    // (a skewer the piece in front didn't run from at once is still one on the board)
    const through = !(setup && /^(fork|skewer|uncover|check)$/.test(idea?.kind ?? "")) && taker === landed && target === spots[ply] && role !== "pawn" ? [...between(landed, target).intersect(at.board.occupied)] : [];
    const front = through.length === 1 ? at.board.get(through[0]) : undefined;
    const skewer = front?.color === side && POINTS[front.role] > POINTS[role] && it !== undefined && attacks(it, landed, at.board.occupied).has(through[0]);
    const name = skewer ? ideaName({ kind: "skewer", by: it.role, front: front.role }, at, target, lost, hit) : setup ? ideaName(idea, at, target, lost, hit) : undefined;
    const marks: Mark[] = [ring(target)];
    const fork = name && idea?.kind === "fork" ? forkOf(f.at[i], f.moves[i]) : undefined;
    if (name && (skewer || idea?.kind === "skewer")) {
      const front = [...between(landed, target).intersect(at.board.occupied)][0];
      marks.push(arrow(landed, front), { ...arrow(front, target), dashed: true, bare: true } as Mark);
    } else if (fork && idea?.kind === "fork") {
      const king = fork.check ? at.board.kingOf(side) : undefined;
      const others = fork.hits.map((h) => h.square).filter((s) => s !== target && at.board.get(s)?.role === idea.hits[0]).slice(0, 1);
      for (const s of [target, ...(king !== undefined ? [king] : others)]) marks.push(arrow(landed, s, true));
    } else if (hit) marks.push(arrow(taker, target, true));
    steps.push({ title: name ?? (far ? "A few moves later" : undefined) ?? moveName(f.at[i], f.moves[i], whose), board: shown(i + 1), ...via, marks });
  }
  return steps;
}

/** "It means their move would lose something": their move tried on the board after the better one, and your answers until
 *  the piece falls (or it's checkmate). `reply`: their move; `line`: what follows it. */
export function failsSteps(said: Said, before: Chess, best: NormalMove, reply: NormalMove | undefined, line: string | undefined): Later | undefined {
  if (said.id !== "stopsIt" || !reply || !line) return undefined;
  const better = afterMove(before, best);
  const what = / would (?:lose (.+)|walk into (checkmate))\.$/.exec(said.words);
  const mover = better.board.get(reply.from);
  if (!what || !mover || !better.isLegal(reply) || isCastling(better, reply)) return undefined;
  const takes = !!better.board.get(reply.to);
  if (!said.words.includes(takes ? "it means taking your " : `it means ${mover.role} to ${makeSquare(reply.to)} would`)) return undefined;
  const f = future(better, `${makeUci(reply)} ${line}`);
  const them = better.turn;
  const title = takes ? `Taking on ${makeSquare(reply.to)} fails now` : `${mover.role[0].toUpperCase()}${mover.role.slice(1)} to ${makeSquare(reply.to)} fails now`;
  const steps: Step[] = [{ title, marks: takes ? [goes(f, 0, "plan")] : [{ ...goes(f, 0, "plan"), dashed: true, bare: true } as Mark, { kind: "stop", at: reply.to }] }];
  const shown = (i: number): Shown => ({ position: f.at[i], last: f.moves[i - 1], from: f.at[i - 1] });
  if (what[2]) {
    const end = f.at.findIndex((p) => p.isCheckmate()); // (positions, so one more than the move)
    if (end < 2 || end > 6) return undefined;
    for (let i = 1; i < end; i += 2) {
      const king = f.at[i + 1].board.kingOf(them)!;
      steps.push({ title: i === end - 1 ? "Checkmate" : moveName(f.at[i], f.moves[i], "You"), board: shown(i + 1), via: [shown(i)], marks: i === end - 1 ? [{ kind: "square", at: king, tone: "good" }] : [{ kind: "ring", at: king, tone: "good" }] });
    }
    return { on: "better", steps };
  }
  const [, role, on] = /^(?:an?|the)(?: ([a-h][1-8]))? (pawn|knight|bishop|rook|queen)$/.exec(what[1])?.map((x, i, all) => (i === 1 ? all[2] : i === 2 ? all[1] : x)) ?? [];
  if (!role) return undefined;
  // (the piece they moved, taken at once: that's the one)
  const fall = f.falls.find((t) => t.ply === 1 && t.side === them && t.square === reply.to && t.role === role && (!on || makeSquare(t.square) === on)) ?? lostBy(f, them).find((t) => t.role === role && (on ? makeSquare(t.square) === on : role !== "pawn" || (t.ply === 1 && t.square === reply.to)));
  if (!fall || fall.ply < 1 || fall.ply > 5) return undefined;
  // back from where it falls to where it stood
  const spots: number[] = [];
  let spot = fall.square;
  for (let i = fall.ply; i >= 0; i--) {
    if (i < fall.ply && f.moves[i].to === spot) spot = f.moves[i].from;
    const it = f.at[i].board.get(spot);
    if (it?.color !== them || (it.role !== fall.role && it.role !== "pawn")) return undefined;
    spots[i] = spot;
  }
  steps.push(...walk(f, { ply: fall.ply, role: fall.role, spots }, 1, false, { answered: true }));
  return { on: "better", steps };
}
