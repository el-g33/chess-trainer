// The fact checker: puts every sentence the coach says about a slip to the board, one claim at a time. It works things
// out for itself, from the rules of chess alone: nothing here may ask the code that wrote the sentence (src/).
// Run by tools/fact-check.mjs. For each claim:
//
//   false    is it so on the board it's said over?
//   already  was it so before the move? (a piece that's guarded already gets "another guard", not "a guard")
//   other    is it this move that does it, or another piece?
//   both     is it just as true of the move you played? (then it's no reason to prefer the better one)
//   again    has it been said already, under the same button or the other one?
//
// A sentence with no claim it can check is counted as unread, so what isn't covered shows.
import { attacks, between } from "chessops/attacks";
import { Chess } from "chessops/chess";
import type { Color, NormalMove, Role } from "chessops/types";
import { makeSquare, opposite, parseSquare, squareFile } from "chessops/util";

export type Problem = "false" | "already" | "other" | "both" | "again";
export interface Finding { problem: Problem; claim: string; why: string; text: string }
/** One picture: the words, and the board they're said over (`from`: before the last move). */
export interface Shown { text: string; from: Chess; last: NormalMove; at: Chess }
export interface Asked { before: Chess; played: NormalMove; best: NormalMove; playedLine: string[]; bestLine: string[]; why: Shown[]; bestWhy: Shown[] }

const WORTH: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 100 };
const ROLE = "(?:pawn|knight|bishop|rook|queen|king)";
const SQ = "[a-h][1-8]";

export function play(position: Chess, move: NormalMove): Chess {
  const next = position.clone();
  next.play(move);
  return next;
}
/** The same board with this side to move (as if the other had passed). */
const passed = (position: Chess, side: Color): Chess => {
  if (position.turn === side) return position;
  const next = position.clone();
  next.turn = side;
  next.epSquare = undefined;
  return next;
};
const castles = (at: Chess, m: NormalMove) => at.board.get(m.from)?.role === "king" && (at.board.get(m.to)?.color === at.turn || Math.abs(squareFile(m.from) - squareFile(m.to)) > 1);
/** Where the piece that moved stands now. */
const landed = (from: Chess, m: NormalMove) => (castles(from, m) ? undefined : m.to);
/** Who bears on a square, straight at it (pinned or not). */
const bearing = (at: Chess, side: Color, square: number) => [...at.board[side]].filter((s) => s !== square && attacks(at.board.get(s)!, s, at.board.occupied).has(square));
/** What `side` wins by taking on a square, taking in turn, each free to stop; legal moves only, so pins count. */
export function wins(position: Chess, side: Color, square: number): number {
  const at = passed(position, side);
  const target = at?.board.get(square);
  if (!at || !target || target.color === side) return 0;
  const takers = bearing(at, side, square).filter((s) => at.isLegal({ from: s, to: square, ...(at.board.get(s)!.role === "pawn" && (square < 8 || square > 55) ? { promotion: "queen" as const } : {}) }))
    .sort((a, b) => WORTH[at.board.get(a)!.role] - WORTH[at.board.get(b)!.role]);
  let most = 0;
  for (const from of takers.slice(0, 2)) {
    const up = at.board.get(from)!.role === "pawn" && (square < 8 || square > 55) ? { promotion: "queen" as const } : {};
    most = Math.max(most, Math.min(WORTH[target.role], 100) - wins(play(at, { from, to: square, ...up }), opposite(side), square));
  }
  return most;
}

/** A move, a pawn on the last rank becoming a queen. */
const up = (at: Chess, from: number, to: number): NormalMove => ({ from, to, ...(at.board.get(from)?.role === "pawn" && (to < 8 || to > 55) ? { promotion: "queen" as const } : {}) });

interface Thing { square: number; role: Role; color: Color }
/** "their knight on f6", "your e5 pawn", "their queen" (every one of that role). */
function things(at: Chess, words: string, you: Color): Thing[] | undefined {
  const m = new RegExp(`(your|their) (?:(${SQ}) )?(${ROLE})(?: on (${SQ}))?`).exec(words);
  if (!m) return undefined;
  const color = m[1] === "your" ? you : opposite(you);
  const role = m[3] as Role;
  const named = m[2] ?? m[4];
  const all = [...at.board.pieces(color, role)].map((square) => ({ square, role, color }));
  return named ? all.filter((t) => t.square === parseSquare(named)) : all;
}
const LIST = new RegExp(`(?:your|their) (?:${SQ} )?${ROLE}(?: on ${SQ})?(?: and (?:(?:your|their) )?(?:${SQ} )?${ROLE}(?: on ${SQ})?)?`);
/** "your bishop on f5 and knight on d4" as two. */
const split = (words: string) => {
  const [a, b] = words.split(" and ");
  return b ? [a, /^(your|their)/.test(b) ? b : `${a.split(" ")[0]} ${b}`] : [a];
};

/** The moves of a line, with the boards either side of each. */
function along(before: Chess, line: string[], plies: number): Move[] {
  const all: Move[] = [];
  let from = before;
  for (const u of line.slice(0, plies)) {
    const move = { from: parseSquare(u.slice(0, 2))!, to: parseSquare(u.slice(2, 4))!, ...(u[4] ? { promotion: ({ q: "queen", r: "rook", b: "bishop", n: "knight" } as const)[u[4] as "q"] } : {}) } as NormalMove;
    if (!from.isLegal(move)) break;
    const at = play(from, move);
    all.push({ from, move, at });
    from = at;
  }
  return all;
}
const SLIDERS = ["bishop", "rook", "queen"];
/** The two things a slider of `side` looks at on one line: the first, and the one behind it. */
function rays(at: Chess, side: Color): { by: number; front: number; back: number }[] {
  return [...at.board[side]].filter((s) => SLIDERS.includes(at.board.get(s)!.role)).flatMap((by) =>
    [...attacks(at.board.get(by)!, by, at.board.occupied).intersect(at.board[opposite(side)])].flatMap((front) =>
      [...attacks(at.board.get(by)!, by, at.board.occupied.without(front)).intersect(at.board[opposite(side)])].filter((back) => between(by, back).has(front)).map((back) => ({ by, front, back }))));
}
/** Everything a move newly goes after: hit by the piece that moved, or down a line it opened. */
function fresh(it: Move): { direct: number[]; opened: number[] } {
  const side = it.from.turn;
  const them = opposite(side);
  const on = landed(it.from, it.move);
  const isNew = (by: number, s: number) => !(it.from.board.get(by)?.role === it.at.board.get(by)!.role && attacks(it.from.board.get(by)!, by, it.from.board.occupied).has(s) && by !== on);
  const seen = [...it.at.board[side]].flatMap((by) => [...attacks(it.at.board.get(by)!, by, it.at.board.occupied).intersect(it.at.board[them])].filter((s) => isNew(by, s)).map((s) => [by, s]));
  return { direct: seen.filter(([by]) => by === on).map(([, s]) => s), opened: seen.filter(([by]) => by !== on).map(([, s]) => s) };
}

interface Move { from: Chess; move: NormalMove; at: Chess }
/** The move a sentence is about: the one on the board, else the better move or the one played, by its piece and square. */
function moveOf(role: string | undefined, square: string | undefined, step: Shown, asked: Asked): Move | undefined {
  const fits = (from: Chess, m: NormalMove) => (!role || from.board.get(m.from)?.role === role) && (!square || m.to === parseSquare(square));
  if (fits(step.from, step.last)) return { from: step.from, move: step.last, at: step.at };
  for (const m of [asked.best, asked.played]) if (fits(asked.before, m)) return { from: asked.before, move: m, at: play(asked.before, m) };
  for (const line of [asked.playedLine, asked.bestLine]) for (const it of along(asked.before, line, 8)) if (fits(it.from, it.move)) return it;
  return undefined;
}

/** Can `side` play this now, and not simply lose the piece there? */
function works(position: Chess, side: Color, role: Role, square: number): boolean {
  const at = passed(position, side);
  if (!at) return false;
  return [...at.board.pieces(side, role)].some((from) => {
    if (!at.isLegal(up(at, from, square))) return false;
    const won = at.board.get(square) ? WORTH[at.board.get(square)!.role] : 0;
    return wins(play(at, up(at, from, square)), opposite(side), square) <= won;
  });
}
const can = (position: Chess, side: Color, role: Role, square: number) => {
  const at = passed(position, side);
  return !!at && [...at.board.pieces(side, role)].some((from) => at.isLegal(up(at, from, square)));
};

/** Material won by `side` along a line, at its best and worst quiet moments (after two plies at least). */
function tally(before: Chess, line: string[], side: Color): { best: number; worst: number; took: Set<string>; lost: Set<string> } {
  const at = before.clone();
  const count = (p: Chess) => [...p.board.occupied].reduce((sum, s) => { const x = p.board.get(s)!; return x.role === "king" ? sum : sum + (x.color === side ? 1 : -1) * WORTH[x.role]; }, 0);
  const start = count(at);
  const took = new Set<string>();
  const lost = new Set<string>();
  let [best, worst] = [-99, 99];
  const moves = line.map((u) => ({ from: parseSquare(u.slice(0, 2))!, to: parseSquare(u.slice(2, 4))!, ...(u[4] ? { promotion: ({ q: "queen", r: "rook", b: "bishop", n: "knight" } as const)[u[4] as "q"] } : {}) }) as NormalMove);
  for (let i = 0; i < moves.length; i++) {
    if (!at.isLegal(moves[i])) break;
    const goes = castles(at, moves[i]) ? undefined : at.board.get(moves[i].to) ?? (at.board.get(moves[i].from)!.role === "pawn" && (moves[i].from & 7) !== (moves[i].to & 7) ? { role: "pawn", color: opposite(at.turn) } : undefined);
    if (goes) (goes.color === side ? lost : took).add(goes.role);
    at.play(moves[i]);
    const now = count(at) - start;
    if (at.isCheckmate()) return { best: at.turn === side ? -99 : 99, worst: at.turn === side ? -99 : 99, took, lost };
    const next = moves[i + 1];
    if (!next || !at.board.get(next.to) || at.board.get(next.to)!.color === at.turn) { best = Math.max(best, now); worst = Math.min(worst, now); }
  }
  return { best, worst, took, lost };
}

type Say = (problem: Problem, claim: string, why: string) => void;
/** One rule: what a sentence claims, and the questions put to it. True when it had something to check. */
type Rule = [RegExp, (m: RegExpExecArray, step: Shown, asked: Asked, say: Say, first: boolean) => boolean];

const name = (t: Thing) => `${t.role} on ${makeSquare(t.square)}`;
const you = (asked: Asked) => asked.before.turn;

/** Does this move make its piece bear on that one, and did the piece already? */
const RULES: Rule[] = [
  // "Their queen takes your bishop on f5, with check."
  [new RegExp(`^(Their|Your|The) (${ROLE}) takes (their|your) (${ROLE}) on (${SQ})(, with check)?`), (m, step, asked, say) => {
    const it = moveOf(m[2], m[5], step, asked);
    if (!it) return say("false", "takes", `no ${m[2]} goes to ${m[5]}`), true;
    const mover = it.from.board.get(it.move.from)!;
    const gone = it.from.board.get(it.move.to) ?? (mover.role === "pawn" && (it.move.from & 7) !== (it.move.to & 7) ? { role: "pawn", color: opposite(mover.color) } : undefined);
    const side = m[1] === "Their" ? opposite(you(asked)) : you(asked);
    if (mover.color !== side) say("false", "takes", "the other side's move");
    if (gone?.role !== m[4] || gone.color !== opposite(side)) say("false", "takes", `there's no ${m[4]} on ${m[5]}`);
    if (m[6] && !it.at.isCheck()) say("false", "with check", "it isn't check");
    return true;
  }],
  // "... attacks their rook on a8 and knight on c6"
  [new RegExp(`^(?:(Their|Your) )?(${ROLE}) (?:to|takes on) (${SQ})(.*?) (?:attacks|hits|hitting|chases|goes after) (both )?(${LIST.source})( at once)?(.*)$`, "i"), (m, step, asked, say, first) => {
    const it = moveOf(m[2].toLowerCase(), m[3], step, asked);
    if (!it || /leads to|which|ready for|gets ready|prepares|makes way|threatens|so |next/.test(m[4])) return false;
    const square = landed(it.from, it.move)!;
    const piece = it.at.board.get(square)!;
    const aims = (at: Chess, s: number, on: number) => attacks(at.board.get(s)!, s, at.board.occupied).has(on);
    const old: boolean[] = [];
    for (const words of split(m[6])) {
      const all = things(it.at, words, you(asked))!;
      const hit = all.filter((t) => aims(it.at, square, t.square));
      if (!all.length) say("false", "attacks", `there's no such ${words}`);
      else if (!hit.length) say(all.some((t) => bearing(it.at, piece.color, t.square).length) ? "other" : "false", "attacks", `the ${piece.role} on ${makeSquare(square)} doesn't bear on ${words}`);
      else if (hit.every((t) => t.color === piece.color)) say("false", "attacks", "its own piece");
      else {
        old.push(hit.every((t) => it.from.board.get(t.square)?.role === t.role && aims(it.from, it.move.from, t.square)) && !/again|still/.test(m[0]));
        if (old.length === split(m[6]).length && old.every(Boolean)) say("already", "attacks", `it attacked the ${name(hit[0])} from ${makeSquare(it.move.from)} too`);
        if (first && it.move === asked.best) {
          const other = play(asked.before, asked.played);
          const on = landed(asked.before, asked.played);
          if (on !== undefined && !/check|falls|wins/.test(m[0]) && hit.every((t) => other.board.get(t.square)?.role === t.role && aims(other, on, t.square)) && split(m[6]).length === 1) say("both", "attacks", `the move played attacks the ${name(hit[0])} too`);
        }
      }
      // "..., and it has to move" / "they have to answer"
      if (/has to move|have to answer|can't get out/.test(m[8]) && hit.length && !hit.some((t) => t.role === "king" || wins(it.at, piece.color, t.square) > 0)) say("false", "has to move", `taking the ${name(hit[0])} wins nothing`);
    }
    if (/with check|check/.test(m[4]) && !it.at.isCheck()) say("false", "check", "it isn't check");
    return true;
  }],
  [new RegExp(`(?:^|: )(?:It|it) attacks (${LIST.source})( too| at once)?`), (m, step, asked, say) => {
    const square = landed(step.from, step.last);
    if (square === undefined) return false;
    for (const words of split(m[1])) if (!things(step.at, words, you(asked))?.some((t) => attacks(step.at.board.get(square)!, square, step.at.board.occupied).has(t.square))) say("false", "attacks", `it doesn't bear on ${words}`);
    return true;
  }],
  [new RegExp(`(keeps attacking|adds another attacker to|threatens) (${LIST.source})`), (m, step, asked, say) => {
    const square = landed(step.from, step.last);
    const all = things(step.at, m[2], you(asked)) ?? [];
    if (square === undefined) return false;
    const side = step.from.turn;
    if (m[1] === "threatens" ? !all.some((t) => wins(step.at, side, t.square) > 0) : m[1] === "keeps attacking" ? !all.some((t) => bearing(step.at, side, t.square).includes(square)) : !all.some((t) => bearing(step.at, side, t.square).length)) say("false", m[1], `not so of ${m[2]}`);
    if (m[1] === "threatens" && all.every((t) => step.from.board.get(t.square)?.role === t.role && wins(step.from, side, t.square) > 0)) say("already", "threatens", `${m[2]} could be won before the move`);
    return true;
  }],
  [new RegExp(`keeps guarding (${LIST.source})`), (m, step, asked, say) => {
    const square = landed(step.from, step.last)!;
    if (!(things(step.at, m[1], you(asked)) ?? []).some((t) => bearing(step.at, step.from.turn, t.square).includes(square) && bearing(step.from, step.from.turn, t.square).includes(step.last.from))) say("false", "keeps guarding", "it doesn't");
    return true;
  }],
  // "has to move": it can be won if it stays
  [new RegExp(`^(Their|Your) (${ROLE}) has to move\\.?$`), (m, step, asked, say) => {
    // (said as it moves: it could have been won where it stood)
    const color = m[1] === "Your" ? you(asked) : opposite(you(asked));
    const it = step.from.board.get(step.last.from)!;
    if (it.role !== m[2] || it.color !== color) say("false", "has to move", `it isn't the ${m[2]} that moves`);
    else if (m[2] === "king" ? !step.from.isCheck() : wins(step.from, opposite(color), step.last.from) <= 0) say("false", "has to move", `the ${m[2]} could have stayed`);
    return true;
  }],
  // "opens your rook's line to their queen on d8"
  [new RegExp(`opens (your|their) (${ROLE})'s line to (${LIST.source})`), (m, step, asked, say) => {
    const it = moveOf(undefined, new RegExp(`(?:to|on) (${SQ})`).exec(step.text)?.[1], step, asked) ?? { from: step.from, move: step.last, at: step.at };
    const color = m[1] === "your" ? you(asked) : opposite(you(asked));
    const target = things(it.at, m[3], you(asked)) ?? [];
    const line = [...it.at.board.pieces(color, m[2] as Role)].filter((s) => target.some((t) => attacks(it.at.board.get(s)!, s, it.at.board.occupied).has(t.square)));
    if (!line.length) say("false", "opens a line", `the ${m[2]} doesn't bear on ${m[3]}`);
    else if (line.every((s) => target.some((t) => it.from.board.get(s)?.role === m[2] && attacks(it.from.board.get(s)!, s, it.from.board.occupied).has(t.square)))) say("already", "opens a line", "the line was open before");
    return true;
  }],
  [/checkmate\b/, (m, step, _asked, say) => {
    if (!/is checkmate/.test(m.input)) return false;
    if (!step.at.isCheckmate()) say("false", "checkmate", "it isn't checkmate");
    return true;
  }],
  [new RegExp(`(${ROLE}) (?:to|takes on) (${SQ}) (?:comes with check|is check|gives check)`, "i"), (m, step, asked, say) => {
    const it = moveOf(m[1].toLowerCase(), m[2], step, asked);
    if (!it) return false;
    if (!it.at.isCheck()) say("false", "check", "it isn't check");
    return true;
  }],
  // "guards your knight on e4": it does, it didn't, and nothing else did
  [new RegExp(`(?:^|\\b)(?:(Your|Their) (${ROLE})|(${ROLE}) to (${SQ})|castling|That)(?: now)? (guards|adds another guard to|backs up) (?:your|their) `, "i"), (m, step, asked, say, first) => {
    const words = LIST.exec(m.input.slice(m.index + m[0].length - 5 - (/their $/.test(m[0]) ? 1 : 0)))?.[0];
    if (!words || /ready to push|gets ready|prepares|makes way/.test(m.input)) return false;
    const it = moveOf((m[2] ?? m[3])?.toLowerCase(), m[4], step, asked);
    if (!it) return false;
    const all = things(it.at, words, you(asked)) ?? [];
    const side = it.from.turn;
    const square = landed(it.from, it.move) ?? [...it.at.board.pieces(side, "rook")].find((s) => it.from.board.get(s)?.role !== "rook")!;
    const held = all.filter((t) => t.color === side && attacks(it.at.board.get(square)!, square, it.at.board.occupied).has(t.square));
    if (!held.length) return say("false", "guards", `it doesn't bear on ${words}`), true;
    const [t] = held;
    const were = bearing(it.from, side, t.square);
    if (were.includes(it.move.from) && it.from.board.get(t.square)?.role === t.role) say("already", "guards", `it guarded the ${name(t)} from ${makeSquare(it.move.from)} too`);
    const others = were.filter((s) => s !== it.move.from);
    if (m[5].toLowerCase() === "guards" && others.length) say("already", "guards", `the ${name(t)} is guarded already, by the ${others.map((s) => it.from.board.get(s)!.role).join(" and ")}`);
    if (/another/.test(m[5]) && !others.length) say("false", "another guard", "nothing guarded it");
    if (first && it.move === asked.best) {
      const on = landed(asked.before, asked.played);
      const other = play(asked.before, asked.played);
      if (on !== undefined && other.board.get(t.square)?.role === t.role && attacks(other.board.get(on)!, on, other.board.occupied).has(t.square)) say("both", "guards", `the move played guards the ${name(t)} too`);
    }
    return true;
  }],
  // "keeps your knight guarding your e5 pawn"
  [new RegExp(`keeps your (${ROLE}) guarding (${LIST.source})`), (m, step, asked, say) => {
    const it = play(asked.before, asked.best);
    const all = things(it, m[2], you(asked)) ?? [];
    if (!all.some((t) => bearing(it, you(asked), t.square).some((s) => it.board.get(s)!.role === m[1]))) say("false", "keeps guarding", `no ${m[1]} guards ${m[2]} after the better move`);
    const after = play(asked.before, asked.played);
    const on = landed(asked.before, asked.played);
    if (asked.before.board.get(asked.played.from)?.role === m[1] && on !== undefined && all.some((t) => attacks(after.board.get(on)!, on, after.board.occupied).has(t.square))) say("both", "keeps guarding", "it guards it after the move played too");
    return true;
  }],
  [new RegExp(`Your (?:([a-h])-)?(${ROLE})(?: on (${SQ}))? was guarding (?:the |your )?(?:(${SQ}) (${ROLE})|(${ROLE}) on (${SQ})|(${SQ}))`), (m, step, asked, say) => {
    const square = parseSquare(m[4] ?? m[7] ?? m[8])!;
    const was = bearing(asked.before, you(asked), square).filter((s) => asked.before.board.get(s)!.role === m[2]);
    if (!was.length) return say("false", "was guarding", `no ${m[2]} guarded ${makeSquare(square)}`), true;
    const after = play(asked.before, asked.played);
    if (was.every((s) => (s === asked.played.from ? asked.played.to : s) !== square && after.board.get(s === asked.played.from ? asked.played.to : s)?.role === m[2] && attacks(after.board.get(s === asked.played.from ? asked.played.to : s)!, s === asked.played.from ? asked.played.to : s, after.board.occupied).has(square))) say("false", "was guarding", "it still does");
    return true;
  }],
  // "Nothing guards their e5 pawn."
  [new RegExp(`Nothing (?:guards|was guarding) (${LIST.source})`), (m, step, asked, say) => {
    const boards = [step.at, step.from, asked.before, play(asked.before, asked.played), play(asked.before, asked.best)];
    const [near] = boards.filter((b) => things(b, m[1], you(asked))?.length);
    const [t] = near ? things(near, m[1], you(asked))! : [];
    if (!t) say("false", "nothing guards", `there's no ${m[1]}`);
    else if (boards.every((b) => !things(b, m[1], you(asked))?.length || things(b, m[1], you(asked))!.every((x) => bearing(b, x.color, x.square).length))) say("false", "nothing guards", `the ${name(t)} is guarded`);
    return true;
  }],
  // "stays safe on f6"
  [new RegExp(`Your (${ROLE}) stays safe on (${SQ})`), (m, _step, asked, say) => {
    const at = play(asked.before, asked.best);
    if (at.board.get(parseSquare(m[2])!)?.role !== m[1]) say("false", "stays safe", "it isn't there");
    else if (wins(at, opposite(you(asked)), parseSquare(m[2])!) > 0) say("false", "stays safe", "it can be won there");
    return true;
  }],
  // "gets your knight away in time", "gets away from their pawn"
  [new RegExp(`gets (?:your (${ROLE}) )?away(?: from their (${ROLE}))?`), (m, step, asked, say) => {
    const { from, last, at } = moveOf(undefined, undefined, { ...step }, asked) ? { from: step.from, last: step.last, at: step.at } : step;
    const side = from.turn;
    const square = landed(from, last);
    if (square === undefined) return false;
    const threat = bearing(from, opposite(side), last.from);
    if (m[2] ? !threat.some((s) => from.board.get(s)!.role === m[2]) : false) say("false", "gets away", `their ${m[2]} wasn't after it`);
    if (at.board.get(square)!.role !== "king" && wins(at, opposite(side), square) > (from.board.get(last.to) ? WORTH[from.board.get(last.to)!.role] : 0)) say("false", "gets away", "it can be won where it lands");
    return true;
  }],
  // "pins their knight on f6 to their queen"
  [new RegExp(`pins (${LIST.source}) to (?:the|your|their) (${ROLE})`), (m, step, asked, say) => {
    const it = moveOf(undefined, new RegExp(`(?:to|on) (${SQ}) pins`).exec(m.input)?.[1], step, asked);
    const square = it && landed(it.from, it.move);
    if (!it || square === undefined) return false;
    const pinned = (things(it.at, m[1], you(asked)) ?? []).some((t) => [...it.at.board.pieces(t.color, m[2] as Role)].some((b) => between(square, b).has(t.square) && [...between(square, b).intersect(it.at.board.occupied)].length === 1 && attacks(it.at.board.get(square)!, square, it.at.board.occupied).has(t.square)));
    if (!pinned) say("false", "pins", "nothing is pinned there");
    return true;
  }],
  // "stops queen taking on f5", "Their knight to g4 no longer works", "keeps their bishop out of b4", "guards g4, so knight to g4 no longer works"
  [new RegExp(`(?:stops (${ROLE}) (?:to|taking on) (${SQ})|(?:Their |so )(${ROLE}) (?:to|takes on|taking on) (${SQ}) no longer works|keeps their (${ROLE}) (?:out of|from) (${SQ}))`), (m, step, asked, say) => {
    const role = (m[1] ?? m[3] ?? m[5]) as Role;
    const square = parseSquare(m[2] ?? m[4] ?? m[6])!;
    const them = opposite(you(asked));
    const [was, is] = [asked.before, play(asked.before, asked.best)];
    if (!was.isCheck() && !can(was, them, role, square)) say("other", "stops", `the ${role} couldn't go to ${makeSquare(square)} before either`);
    if (!is.isCheck() && works(is, them, role, square) && m[1]) say("false", "stops", `the ${role} can still go to ${makeSquare(square)}`);
    // ("no longer works": played all the same, it leaves something more to be won than there was)
    if (m[3] && !is.isCheck()) {
      const loot = (at: Chess) => Math.max(0, ...[...at.board[them]].filter((s) => at.board.get(s)!.role !== "king").map((s) => wins(at, you(asked), s)));
      if ([...is.board.pieces(them, role)].some((from) => is.isLegal(up(is, from, square)) && !up(is, from, square).promotion && loot(play(is, up(is, from, square))) <= loot(is))) say("false", "no longer works", "it can still be played, and loses nothing");
    }
    return true;
  }],
  [new RegExp(`Your (${ROLE}) still guards (${LIST.source})`), (m, _step, asked, say) => {
    const at = play(asked.before, asked.best);
    if (!(things(at, m[2], you(asked)) ?? []).some((t) => bearing(at, you(asked), t.square).some((s) => at.board.get(s)!.role === m[1] && s !== landed(asked.before, asked.best)))) say("false", "still guards", `no ${m[1]} guards ${m[2]}`);
    return true;
  }],
  [new RegExp(`(?:The|Your) (${ROLE})(?: on (${SQ}))? still shields (${LIST.source})`), (m, step, asked, say) => {
    const at = play(asked.before, asked.best);
    const all = things(at, m[3], you(asked)) ?? [];
    const them = opposite(you(asked));
    const shields = all.some((t) => [...at.board[them]].some((s) => { const x = at.board.get(s)!; const b = [...between(s, t.square).intersect(at.board.occupied)]; return ["bishop", "rook", "queen"].includes(x.role) && b.length === 1 && at.board.get(b[0])!.role === m[1] && attacks(x, s, at.board.occupied.without(b[0])).has(t.square); }));
    if (!shields) say("false", "shields", "nothing stands between");
    return true;
  }],
  [new RegExp(`Your (?:([a-h])-)?(${ROLE}) was shielding your (${ROLE})`), (m, _step, asked, say) => {
    const [at, by] = [asked.before, asked.played.from];
    const them = opposite(you(asked));
    // (from a piece that comes next, too: their reply goes through the square)
    const answer = asked.playedLine[1];
    if (answer && at.board.get(by)!.role === m[2] && (between(parseSquare(answer.slice(0, 2))!, parseSquare(answer.slice(2, 4))!).has(by)
      || [...at.board.pieces(you(asked), m[3] as Role)].some((t) => between(parseSquare(answer.slice(2, 4))!, t).has(by)))) return true;
    if (at.board.get(by)!.role !== m[2] || ![...at.board.pieces(you(asked), m[3] as Role)].some((t) => [...at.board[them]].some((s) => between(s, t).has(by) && attacks(at.board.get(s)!, s, at.board.occupied.without(by)).has(t)))) say("false", "was shielding", "nothing was behind it");
    return true;
  }],
  // "opens" files, castling, space, developing
  [/^The ([a-h])-file is open/, (m, step, _asked, say) => {
    if ([...step.at.board.pawn].some((s) => squareFile(s) === "abcdefgh".indexOf(m[1]))) say("false", "open file", "there's a pawn on it");
    return true;
  }],
  [/^(You|They) castle\b/, (_m, step, _asked, say) => { if (!castles(step.from, step.last)) say("false", "castles", "that isn't castling"); return true; }],
  [new RegExp(`(?:^Develops|(${ROLE}) to (${SQ}) develops) (your|their) (${ROLE})`, "i"), (m, step, asked, say) => {
    const it = moveOf(m[4], m[2], step, asked);
    if (!it) return false;
    const home = it.from.turn === "white" ? 0 : 7;
    if (it.move.from >> 3 !== home) say("already", "develops", `the ${m[4]} was out already`);
    return true;
  }],
  [new RegExp(`(?:Your|Their) (${ROLE}) becomes a (${ROLE})`), (m, step, _asked, say) => { if (step.last.promotion !== m[2]) say("false", "promotes", "it doesn't"); return true; }],
  [new RegExp(`(Your|Their) pawn is one step from queening`), (m, step, asked, say) => {
    const side = m[1] === "Your" ? you(asked) : opposite(you(asked));
    if (![...step.at.board.pieces(side, "pawn")].some((s) => s >> 3 === (side === "white" ? 6 : 1))) say("false", "one step", "no pawn is that far");
    return true;
  }],
  // A fork named: two things at once, by one piece
  [new RegExp(`(?:threatens|gets ready for|Then) (${ROLE}) to (${SQ})(?:, a fork of| is a fork:) (?:their )?(${ROLE}) and (${ROLE})`), (m, step, asked, say) => {
    // (after their best answer, when it's said of the line)
    let at = passed(play(asked.before, asked.best), you(asked));
    const [, answer, next] = asked.bestLine;
    if (/Then/.test(m[0]) && answer && next?.slice(2, 4) === m[2]) at = play(play(asked.before, asked.best), { from: parseSquare(answer.slice(0, 2))!, to: parseSquare(answer.slice(2, 4))! });
    const to = parseSquare(m[2])!;
    const from = [...at.board.pieces(you(asked), m[1] as Role)].find((s) => at.isLegal({ from: s, to }));
    if (from === undefined) return say("false", "fork", `no ${m[1]} can go to ${m[2]}`), true;
    const then = play(at, { from, to });
    const seen = attacks(then.board.get(to)!, to, then.board.occupied);
    for (const r of [m[3], m[4]]) if (![...then.board.pieces(opposite(you(asked)), r as Role)].some((s) => seen.has(s))) say("false", "fork", `it doesn't bear on their ${r}`);
    return true;
  }],
  [new RegExp(`^(?:Your|Their|The)? ?(${ROLE}) to (${SQ}) takes space in the centre`, "i"), (m, _step, _asked, say) => {
    if (!/[c-f][45]/.test(m[2]) || m[1].toLowerCase() !== "pawn") say("false", "space", "it isn't a pawn in the centre");
    return true;
  }],
  [new RegExp(`(?:puts pressure on|leans on) (${LIST.source})`, "i"), (m, step, asked, say) => {
    const it = { from: asked.before, at: play(asked.before, asked.best) };
    const on = landed(asked.before, asked.best);
    if (step.last !== asked.best && makeSquare(step.last.to) !== makeSquare(asked.best.to)) return false;
    const all = things(it.at, m[1], you(asked)) ?? [];
    // (straight at it, or behind another piece on the same line)
    const presses = (at: Chess, by: number, t: number) => attacks(at.board.get(by)!, by, at.board.occupied.diff(at.board[you(asked)])).has(t) || attacks(at.board.get(by)!, by, at.board.occupied).has(t);
    const hit = on === undefined ? all.filter((t) => bearing(it.at, you(asked), t.square).length) : all.filter((t) => presses(it.at, on, t.square));
    if (!hit.length) say(all.some((t) => bearing(it.at, you(asked), t.square).length) ? "other" : "false", "presses", `the piece that moved doesn't bear on ${m[1]}`);
    else if (on !== undefined && hit.every((t) => attacks(it.from.board.get(asked.best.from)!, asked.best.from, it.from.board.occupied).has(t.square))) say("already", "presses", "it did from where it stood");
    return true;
  }],
  // "makes way for knight to f6, hitting their bishop": the move is possible after it, wasn't before, and does that
  [new RegExp(`(makes way for|gets ready for|prepares|is ready for|threatens) (${ROLE}) (?:to|taking on) (${SQ})(?:, (?:then )?(hitting|chasing|going after|attacking|breaking against|forking) (${LIST.source}))?`), (m, step, asked, say) => {
    const best = play(asked.before, asked.best);
    const boards = [passed(best, you(asked)), ...along(asked.before, asked.bestLine, 7).filter((x) => x.from.turn === you(asked)).slice(1).map((x) => x.from), ...(m[1] === "is ready for" ? [best] : [])];
    const to = parseSquare(m[3])!;
    const reach = (at: Chess) => [...at.board.pieces(at.turn, m[2] as Role)].filter((from) => at.isLegal(up(at, from, to)));
    const able = boards.filter((b) => reach(b).length);
    if (!able.length) say("false", m[1], `no ${m[2]} gets to ${m[3]}`);
    else if (m[5] && !able.some((b) => reach(b).some((from) => { const then = play(b, up(b, from, to)); return (things(then, m[5], you(asked)) ?? []).some((t) => attacks(then.board.get(to)!, to, then.board.occupied).has(t.square)); }))) say("false", m[1], `from ${m[3]} it doesn't bear on ${m[5]}`);
    if (m[1] === "makes way for" && can(asked.before, you(asked), m[2] as Role, to)) say("already", "makes way", `the ${m[2]} could go to ${m[3]} before`);
    return true;
  }],
  [new RegExp(`Your (?:(${SQ}) )?(${ROLE})(?: on (${SQ}))? was already under attack(, with nothing guarding it)?`), (m, _step, asked, say) => {
    const square = parseSquare(m[1] ?? m[3])!;
    if (asked.before.board.get(square)?.role !== m[2]) say("false", "under attack", "it isn't there");
    else if (!bearing(asked.before, opposite(you(asked)), square).length) say("false", "under attack", "nothing attacked it");
    if (m[4] && bearing(asked.before, you(asked), square).length) say("false", "nothing guarding", "something did");
    return true;
  }],
  [new RegExp(`pawn break(?: here)?(?:: it challenges|, challenging) their (${SQ}) pawn`), (m, _step, asked, say) => {
    const at = play(asked.before, asked.best);
    if (!attacks(at.board.get(asked.best.to)!, asked.best.to, at.board.occupied).has(parseSquare(m[1])!)) say("false", "pawn break", `it doesn't meet the ${m[1]} pawn`);
    return true;
  }],
  [new RegExp(`(${ROLE}) (?:to|takes on) (${SQ}) leads to a fork of (?:their |two )(${ROLE})s?(?: and (${ROLE}))?`, "i"), (m, _step, asked, say) => {
    const roles = [m[3], m[4] ?? m[3]];
    const good = along(asked.before, asked.bestLine, 12).some((it) => {
      const on = landed(it.from, it.move);
      if (it.from.turn !== you(asked) || on === undefined) return false;
      const seen = [...attacks(it.at.board.get(on)!, on, it.at.board.occupied).intersect(it.at.board[opposite(you(asked))])].map((s) => it.at.board.get(s)!.role as string);
      return roles[0] === roles[1] ? seen.filter((x) => x === roles[0]).length > 1 : roles.every((x) => seen.includes(x));
    });
    if (!good) say("false", "leads to a fork", "no move in the line attacks both");
    return true;
  }],
  [new RegExp(`^(?:You could have won|Nothing was guarding) .*?(?:: (${ROLE}) takes on (${SQ}))`), (m, _step, asked, say) => {
    if (asked.before.board.get(asked.best.from)!.role !== m[1] || asked.best.to !== parseSquare(m[2])) say("false", "could have won", "that isn't the better move");
    else if (tally(asked.before, asked.bestLine, you(asked)).best <= 0) say("false", "could have won", "the line wins nothing");
    return true;
  }],
  [new RegExp(`^(${ROLE}) (?:to|takes on) (${SQ}) wins (?:their (?:${SQ} )?(${ROLE})|\\d (${ROLE})s|(?:a|an|two|three) (${ROLE})s?)`, "i"), (m, _step, asked, say) => {
    const it = tally(asked.before, asked.bestLine, you(asked));
    if (!it.took.has(m[3] ?? m[4] ?? m[5])) say("false", "wins", `no ${m[3] ?? m[4] ?? m[5]} goes in the line`);
    else if (it.best <= 0) say("false", "wins", "the line wins nothing");
    return true;
  }],
  [new RegExp(`^While they deal with it, your (${ROLE}) takes their (?:(${SQ}) )?(${ROLE})(?: on (${SQ}))?`), (m, _step, asked, say) => {
    if (!along(asked.before, asked.bestLine, 14).some((x) => x.from.turn === you(asked) && x.from.board.get(x.move.from)!.role === m[1] && x.move.to === parseSquare(m[2] ?? m[4]))) say("false", "takes", "not in the line");
    return true;
  }],
  // Headlines that name a tactic: it has to be in the line, early
  [/^You(?: missed a chance to|'ve allowed the opponent to) (?:gain a tempo|gain space with tempo|develop with tempo|play a fork, with tempo)/, (m, _step, asked, say) => {
    const ours = /missed/.test(m[0]);
    const side = ours ? you(asked) : opposite(you(asked));
    const moves = along(asked.before, ours ? asked.bestLine : asked.playedLine, 6).filter((x) => x.from.turn === side);
    if (!moves.some((x) => x.at.isCheck() || [...fresh(x).direct, ...fresh(x).opened].some((s) => wins(x.at, side, s) > 0))) say("false", "tempo", "nothing they have to answer");
    return true;
  }],
  [/^You(?: missed a chance to|'ve allowed(?: the opponent to)?| walk into) (?:attack two (?:pieces|things) at once|(?:play )?a discovered attack|pin a piece|a pin|(?:play )?a skewer)/, (m, _step, asked, say) => {
    const ours = /missed/.test(m[0]);
    const side = ours ? you(asked) : opposite(you(asked));
    const them = opposite(side);
    const moves = along(asked.before, ours ? asked.bestLine : asked.playedLine, 9);
    const mine = moves.filter((x) => x.from.turn === side);
    const boards = [play(asked.before, ours ? asked.best : asked.played), ...moves.map((x) => x.at)];
    const worth = (at: Chess, s: number) => WORTH[at.board.get(s)!.role];
    const ok = /two/.test(m[0]) ? mine.some((x) => { const f = fresh(x); return [...new Set([...f.direct, ...f.opened])].filter((s) => x.at.board.get(s)!.role === "king" || wins(x.at, side, s) >= 0).length > 1; })
      : /discovered/.test(m[0]) ? mine.some((x) => fresh(x).opened.length > 0 || [...x.at.board[side]].some((by) => SLIDERS.includes(x.at.board.get(by)!.role) && [...attacks(x.at.board.get(by)!, by, x.at.board.occupied).intersect(x.at.board[side])].some((mid) => [...attacks(x.at.board.get(by)!, by, x.at.board.occupied.without(mid)).intersect(x.at.board[them])].some((s) => between(by, s).has(mid) && worth(x.at, s) >= 5))))
        : /pin/.test(m[0]) ? boards.some((b) => rays(b, side).some((x) => worth(b, x.back) > worth(b, x.front)))
          : boards.some((b) => rays(b, side).some((x) => worth(b, x.front) >= worth(b, x.back) || wins(b, side, x.back) > 0));
    if (!ok) say("false", "tactic", "it isn't in the line");
    return true;
  }],
  [new RegExp(`^You've allowed (?:their )?(${ROLE}) to (${SQ})`), (m, _step, asked, say) => {
    const reply = along(asked.before, asked.playedLine, 4).filter((x) => x.from.turn !== you(asked));
    if (!reply.some((x) => x.from.board.get(x.move.from)!.role === m[1] && x.move.to === parseSquare(m[2]))) say("false", "allowed", "they don't play it");
    const [r] = reply;
    // (a pawn that could only take there is another matter)
    const lands = play(asked.before, asked.best).board.get(parseSquare(m[2])!);
    if (r && !(m[1] === "pawn" && lands) && !play(asked.before, asked.best).isCheck() && works(play(asked.before, asked.best), opposite(you(asked)), m[1] as Role, parseSquare(m[2])!) && r.move.to === parseSquare(m[2])) say("both", "allowed", "the better move allows it too");
    return true;
  }],
  [new RegExp(`means (${ROLE}) to (${SQ}) won't come with check`), (m, _step, asked, say) => {
    const [a, b] = [asked.best, asked.played].map((move) => { const at = play(asked.before, move); return [...at.board.pieces(at.turn, m[1] as Role)].some((from) => at.isLegal({ from, to: parseSquare(m[2])! }) && play(at, { from, to: parseSquare(m[2])! }).isCheck()); });
    if (a) say("false", "no check", "it still comes with check");
    if (!b) say("other", "no check", "it wasn't check after the move played");
    return true;
  }],
  [/king out of check|blocks the check/i, (_m, _step, asked, say) => { if (!asked.before.isCheck()) say("false", "out of check", "it wasn't check"); return true; }],
  // "Then the rook attacks their f4 pawn": the move after, in the line
  [new RegExp(`^Then the (${ROLE}) attacks (${LIST.source})`), (m, _step, asked, say) => {
    if (!along(asked.before, asked.bestLine, 9).some((x) => x.from.turn === you(asked) && x.from.board.get(x.move.from)!.role === m[1] && (things(x.at, m[2], you(asked)) ?? []).some((t) => attacks(x.at.board.get(x.move.to) ?? { role: "pawn", color: you(asked) }, x.move.to, x.at.board.occupied).has(t.square)))) say("false", "then attacks", "no move in the line does");
    return true;
  }],
  // (what the better move does that yours doesn't: src/missedMove.ts)
  [/^You missed a chance to attack their (queen|rook|bishop|knight)\b/, (m, _step, asked, say) => {
    const [at, other] = [play(asked.before, asked.best), play(asked.before, asked.played)];
    const sees = (now: Chess, from: number) => [...now.board[now.turn]].filter((s) => now.board.get(s)!.role === m[1] && now.board.get(from) && attacks(now.board.get(from)!, from, now.board.occupied).has(s));
    if (!sees(at, asked.best.to).length) say("false", "attacks", `the better move attacks no ${m[1]}`);
    else if (sees(at, asked.best.to).every((s) => sees(other, asked.played.to).includes(s))) say("both", "attacks", "your move attacks it too");
    return true;
  }],
  [/^You missed a chance to swap (?:(\w+?)s|your (\w+) for their (\w+))\.?$/, (m, _step, asked, say) => {
    const [mine, theirs] = [asked.before.board.get(asked.best.from)?.role, asked.before.board.get(asked.best.to)?.role];
    if (mine !== (m[1] ?? m[2]) || theirs !== (m[1] ?? m[3])) say("false", "swap", "those aren't the pieces");
    return true;
  }],
  [/^You missed an exchange sacrifice/, (_m, _step, asked, say) => {
    if (asked.before.board.get(asked.best.from)?.role !== "rook" || !["knight", "bishop"].includes(asked.before.board.get(asked.best.to)?.role ?? "")) say("false", "exchange", "no rook takes a knight or bishop");
    return true;
  }],
  [/^(?:They get the open file first|You missed a chance to take the open file)/, (_m, _step, asked, say) => {
    if (asked.before.board.get(asked.best.from)?.role !== "rook" || [...asked.before.board.pawn].some((s) => (s & 7) === (asked.best.to & 7))) say("false", "open file", "no rook goes to an open file");
    return true;
  }],
  [/^You missed a chance to stop them castling/, (_m, _step, asked, say) => {
    if (!play(asked.before, asked.best).isCheck()) say("false", "castling", "it isn't check");
    return true;
  }],
  [/^The check (?:doesn't lead anywhere|leads nowhere)/, (_m, _step, asked, say) => { if (!play(asked.before, asked.played).isCheck()) say("false", "check", "it isn't check"); return true; }],
  [/^You let their pawn get close to queening/, (_m, _step, asked, say) => {
    const last = you(asked) === "white" ? [1, 2] : [6, 5];
    if (!along(asked.before, asked.playedLine, 10).some((x) => [...x.at.board.pieces(opposite(you(asked)), "pawn")].some((s) => last.includes(s >> 3)))) say("false", "close to queening", "no pawn gets that far");
    return true;
  }],
  [new RegExp(`(?:leaves them with|spares you) an? isolated pawn on (${SQ})`), (m, _step, asked, say) => {
    const file = squareFile(parseSquare(m[1])!);
    const line = /spares/.test(m[0]) ? asked.playedLine : asked.bestLine;
    const side = /spares/.test(m[0]) ? you(asked) : opposite(you(asked));
    if (!along(asked.before, line, 12).some((x) => x.at.board.get(parseSquare(m[1])!)?.role === "pawn" && ![...x.at.board.pieces(side, "pawn")].some((s) => Math.abs(squareFile(s) - file) === 1))) say("false", "isolated", "it has a neighbour");
    return true;
  }],
  // What it comes to: said of a line, checked on the line
  [new RegExp(`^You (lose|win) (.+?)(?: for (.+))?\\.?$`), (m, _step, asked, say) => {
    if (/tempo|more than|time|right to/.test(m[2])) return false;
    const [mine, theirs] = [tally(asked.before, asked.playedLine, you(asked)), tally(asked.before, asked.bestLine, you(asked))];
    const role = new RegExp(ROLE).exec(m[2])?.[0];
    if (m[1] === "lose") {
      if (role && !mine.lost.has(role)) say("false", "you lose", `no ${role} of yours goes in the line`);
      else if (!m[3] && mine.worst >= 0) say("false", "you lose", "the line loses nothing");
    } else {
      if (role && !theirs.took.has(role) && !mine.took.has(role)) say("false", "you win", `no ${role} of theirs goes in the line`);
      else if (!m[3] && Math.max(theirs.best, mine.best) <= 0) say("false", "you win", "the line wins nothing");
    }
    return true;
  }],
  [new RegExp(`^You missed a chance to (?:gain a tempo and )?(?:win|take) (.+?)(?: for (.+))?\\.?$`), (m, _step, asked, say) => {
    const it = tally(asked.before, asked.bestLine, you(asked));
    const role = new RegExp(ROLE).exec(m[1])?.[0];
    if (role && !it.took.has(role)) say("false", "a chance to win", `no ${role} of theirs goes in the line`);
    else if (!m[2] && !/take/.test(m.input) && it.best <= 0) say("false", "a chance to win", "the line wins nothing");
    return true;
  }],
  [/^You('ve allowed| missed a chance to play) a fork/, (m, _step, asked, say) => {
    const allowed = m[1] === "'ve allowed";
    const side = allowed ? opposite(you(asked)) : you(asked);
    let at = asked.before;
    let found = false;
    for (const [i, u] of (allowed ? asked.playedLine : asked.bestLine).slice(0, 8).entries()) {
      const move = { from: parseSquare(u.slice(0, 2))!, to: parseSquare(u.slice(2, 4))! } as NormalMove;
      if (!at.isLegal(move)) break;
      const [turn, on] = [at.turn, landed(at, move)];
      at = play(at, move);
      if (turn === side && i < 8 && on !== undefined && [...attacks(at.board.get(on)!, on, at.board.occupied).intersect(at.board[opposite(side)])].filter((s) => at.board.get(s)!.role === "king" || wins(at, side, s) > 0).length > 1) found = true;
    }
    if (!found) say("false", "fork", "no move in the line attacks two things");
    return true;
  }],
  [/^You('ve allowed| missed a chance to force) checkmate/, (m, _step, asked, say) => {
    const it = tally(asked.before, m[1] === "'ve allowed" ? asked.playedLine : asked.bestLine, you(asked));
    if (Math.abs(it.best) !== 99) return false; // (the line stops short of it)
    if ((m[1] === "'ve allowed") !== (it.best === -99)) say("false", "checkmate", "for the other side");
    return true;
  }],
];

/** Words that claim nothing about the board: a grade, or a headline that only says there was better. */
const NOTHING = /^(There was a better move|Hardly anything between|Only a little more|Just a small|A little more accurate|You take back|They take back|Look after it first|It comes a few moves later)/;

/** Every sentence of one slip, put to the board. */
export function factCheck(asked: Asked): { found: Finding[]; read: number; unread: string[]; idle: number } {
  const found: Finding[] = [];
  const unread: string[] = [];
  let [read, idle] = [0, 0];
  const told = new Map<string, string>();
  for (const [where, steps] of [["why", asked.why], ["best", asked.bestWhy]] as const) {
    steps.forEach((step, i) => {
      for (const text of step.text.split(/(?<=[.!?]) /)) {
        if (NOTHING.test(text)) { idle++; continue; }
        const say: Say = (problem, claim, why) => found.push({ problem, claim, why, text });
        let any = false;
        for (const [pattern, rule] of RULES) {
          const m = pattern.exec(text);
          if (m && rule(m, step, asked, say, i === 0 && where === "best")) any = true;
        }
        if (any) read++; else unread.push(text);
        // (the same words over again: what each side takes back may well be the same)
        const plain = text.replace(/\.$/, "");
        const before = told.get(plain);
        if (before && !/^(You (lose|win|castle)|They castle)|has to move$/.test(plain) && !(before !== where && i > 0)) say("again", "said before", before === where ? "a tap earlier" : "under Why? too");
        told.set(plain, where);
      }
    });
  }
  return { found, read, unread, idle };
}
