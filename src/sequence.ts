// Play it out: only when the moves teach something. The line has to lead somewhere you can point at (a piece gone,
// checkmate, a passed pawn, an outpost, a king that can't castle, broken pawns), the other move mustn't lead there too,
// and each move on the way has to have a purpose of its own: quiet moves are welcome, moves with nothing to say aren't.
// Whether there's a picture has nothing to do with it: a picture shows one moment, this shows how one leads to the next.
import { attacks } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import type { Color, NormalMove, Role } from "chessops/types";
import { makeSquare, makeUci, opposite, parseUci } from "chessops/util";

import { afterMove, isCastling } from "./coach";
import type { Mark } from "./drawings";
import { WORTH } from "./futures";
import { type Term, items } from "./ledger";
import type { PhraseId } from "./phrasebook";
import type { PlayableStep } from "./playable";
import { mainPoint } from "./pointArrows";

const POINTS: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 };
const MOST = 5; // moves of the winning side: longer than that, nobody follows it on a phone
const cap = (words: string) => words[0].toUpperCase() + words.slice(1);

interface Played { at: Chess[]; moves: NormalMove[] }
function follow(start: Chess, line: string, most: number): Played {
  const out: Played = { at: [start], moves: [] };
  for (const uci of line.split(" ")) {
    const move = parseUci(uci) as NormalMove | undefined;
    const now = out.at[out.at.length - 1];
    if (!move || out.moves.length >= most || !now.isLegal(move)) break;
    out.moves.push(move);
    out.at.push(afterMove(now, move));
  }
  return out;
}
const worth = (at: Chess, side: Color) => (Object.keys(POINTS) as Role[]).reduce((sum, role) => sum + POINTS[role] * at.board.pieces(side, role).size(), 0);
/** Reasons whose picture already shows two moves: the one that goes after it, and the one that takes it. */
const SHOWN = new Set<PhraseId>(["fork", "forked", "skewer", "skewered", "discovery", "discovered", "pin", "pinned", "takeGuard", "guardTaken", "trap", "trapped", "free", "hanging", "unsafe", "unguarded", "opened", "outnumbered", "weakSpot", "threatens", "mate", "mated"]);
/** Reasons about something won or lost: the moves to a small thing (a weak pawn, an outpost) would be another story. */
const FALLS = new Set<PhraseId>([...SHOWN, "lostSoon", "winSoon", "swapSoon", "badSwap", "goodSwap", "mateSoon", "matedSoon"]);
/** Is it worth playing out, next to what the coach has said? Not when it's a small thing after a big one, or the two moves the picture shows. */
export function worthPlaying(it: Sequence | undefined, reason: PhraseId | undefined): it is Sequence {
  if (!it) return false;
  if (!reason) return true;
  const big = it.payoff.kind === "mate" || it.payoff.kind === "queen" || (it.payoff.kind === "material" && it.won >= 3);
  if (reason === "noCastle" && it.payoff.kind === "canCastle") return false; // (that's what it said)
  return big ? it.end - it.from >= 4 || !SHOWN.has(reason) : !FALLS.has(reason);
}
/** Won and lost in words a player would use: a pawn, a rook for a knight; not "4 points for 3". */
const CLEAN = /^You (win|lose) (a pawn|a rook for a (knight|bishop))\.$/;
const lead = (at: Chess, side: Color) => worth(at, side) - worth(at, opposite(side));

/** The pieces a move goes after from where it lands: worth more than it is, or with no guard. */
function threats(at: Chess, by: NormalMove): number[] {
  const it = at.board.get(by.to);
  if (!it) return [];
  const them = opposite(it.color);
  return [...attacks(it, by.to, at.board.occupied).intersect(at.board[them])].filter((square) => {
    const { role } = at.board.get(square)!;
    if (role === "king" || role === "pawn") return false;
    const guarded = [...at.board[them].without(square)].some((from) => attacks(at.board.get(from)!, from, at.board.occupied).has(square));
    return POINTS[role] > POINTS[it.role] || !guarded;
  });
}

/** What a line comes to. `at`: the squares to look at. */
type Payoff = { kind: "mate" } | { kind: "material" } | { kind: "queen" } | { kind: Term; at: number[] };
export interface Sequence { played: Played; from: number; end: number; payoff: Payoff; won: number }

/** Things on the board worth going somewhere for: what the winner gets, and what the other side is left with. */
const GETS: Term[] = ["farPassed", "seventh", "outpost", "passed", "openFile"];
const LEFT: Term[] = ["backward", "isolated", "doubled"];
const of = (at: Chess, side: Color, term: Term) => items(at, side).filter((x) => x.term === term && (term !== "openFile" || x.size === 1)).map((x) => x.square!);
const castled = (at: Chess, side: Color) => items(at, side).some((x) => x.term === "castled");
const canCastle = (at: Chess, side: Color) => items(at, side).some((x) => (x.term === "castled" || x.term === "canCastle") && x.size >= 0.6);

/** Has a pawn of theirs been taken, or taken something, by then? */
const broken = ({ at, moves }: Played, end: number, side: Color) => moves.slice(0, end + 1).some((m, k) => {
  const [it, taken] = [at[k].board.get(m.from), at[k].board.get(m.to)];
  return (taken?.role === "pawn" && taken.color === side && it?.color !== side) || (it?.role === "pawn" && it.color === side && (m.from & 7) !== (m.to & 7));
});

/** What's there on every one of these boards, and not on any of those (`need`: it has to be worth a good part of the slip). */
function gained(now: Chess[], not: Chess[], before: Chess, winner: Color, need: number, broke: boolean): Payoff | undefined {
  const them = opposite(winner);
  if (WORTH.castled! >= need && canCastle(before, them) && !castled(before, them) && not.every((p) => canCastle(p, them)) && now.every((p) => !canCastle(p, them) && p.board.queen.intersects(p.board[winner]))) return { kind: "canCastle", at: [now[0].board.kingOf(them)!] };
  for (const [terms, side] of [[GETS, winner], [LEFT, them]] as const) for (const term of terms) {
    if (terms === LEFT && !broke) continue; // (the moves have to be what broke the pawns)
    const had = of(before, side, term).length;
    if (not.some((p) => of(p, side, term).length > had)) continue;
    // (the same piece, there to stay)
    const kept = of(now[0], side, term).filter((s) => !of(before, side, term).includes(s) && now.every((p) => of(p, side, term).includes(s)));
    const size = items(now[0], side).filter((x) => x.term === term && kept.includes(x.square!)).reduce((sum, x) => sum + x.size, 0);
    if (Math.abs((WORTH[term] ?? 0) * size) >= need && now.every((p) => of(p, side, term).length > had)) return { kind: term, at: kept };
  }
  return undefined;
}

/** What a move is for, said about the board after it (undefined: nothing worth a line). */
function purpose(now: Chess, next: Chess, move: NormalMove, you: Color, line: string): string | undefined {
  const winner = now.turn;
  const { role } = now.board.get(move.from)!;
  const [mine, theirs] = winner === you ? ["Your", "their"] : ["Their", "your"];
  if (isCastling(now, move)) return `${winner === you ? "You castle" : "They castle"}.`;
  const takes = worth(next, opposite(winner)) < worth(now, opposite(winner));
  const does = `${mine} ${role} ${takes ? "takes on" : "goes to"} ${makeSquare(move.to)}${move.promotion ? " and promotes" : ""}`;
  if (next.isCheck()) return `${does} with check.`;
  if (takes || move.promotion) return `${does}.`;
  const hits = threats(next, move);
  if (hits.length) return `${does}, hitting ${theirs} ${[...new Set(hits.map((s) => next.board.get(s)!.role))].slice(0, 2).join(" and ")}.`;
  return mainPoint(now, move, you, line)?.words || undefined;
}

/** The moves that lead to something, after `first` (undefined: there's no such line). `other`: the line had the
 *  other move been played, to see it wouldn't have gone the same way. `cost`: what the slip cost, in hundredths of a pawn. */
export function leadsTo(before: Chess, first: NormalMove, line: string | undefined, winner: Color, other?: { move: NormalMove; line?: string }, cost = 100): Sequence | undefined {
  if (!line) return undefined;
  const rest = follow(afterMove(before, first), line, MOST * 2 + 4);
  const played: Played = { at: [before, ...rest.at], moves: [first, ...rest.moves] };
  const also = other ? [before, ...follow(afterMove(before, other.move), other.line ?? "", MOST * 2 + 4).at] : undefined;
  const from = before.turn === winner ? 0 : 1;
  const was = lead(before, winner);
  for (let i = from, n = 1; i < played.moves.length && n <= MOST; i += 2, n++) {
    const [at, next, move] = [played.at[i], played.at[i + 1], played.moves[i]];
    if (next.isCheckmate()) return n > 1 ? { played, from, end: i, payoff: { kind: "mate" }, won: 0 } : undefined;
    // (there to stay: whatever happens in the moves that follow)
    const after = played.at.slice(i + 1, i + 6);
    if (after.length < 3) return undefined;
    // (the other move's line at about the same time, and where it ends)
    const there = also ? [...also.slice(i + 1, i + 3), also[also.length - 1]].filter(Boolean) : [];
    const won = Math.min(...after.map((p) => lead(p, winner))) - was;
    if (won >= 1) return n > 1 && (won >= 3 || CLEAN.test(result(played.at, i, before.turn))) && !there.some((p) => lead(p, winner) - was >= Math.min(won, 2)) ? { played, from, end: i, payoff: played.moves.slice(from, i + 1).some((m, k) => k % 2 === 0 && m.promotion) ? { kind: "queen" } : { kind: "material" }, won } : undefined;
    if (n > 1 && Math.max(...after.map((p) => lead(p, winner))) - was > -1) {
      const payoff = gained(after, there, before, winner, 0.3 * Math.min(300, cost), broken(played, i + 1, opposite(winner)));
      if (payoff) return { played, from, end: i, payoff, won };
    }
    if (n === MOST || !purpose(at, next, move, before.turn, played.moves.slice(i + 1).map(makeUci).join(" "))) return undefined;
  }
  return undefined;
}

/** The line a tap at a time: a board after each move of the winning side (the answers play by themselves on the way),
 *  with what the move is for, and what it all came to at the end. Said to the side that slipped. */
export function sequenceSteps({ played: { at, moves }, from, end, payoff }: Sequence, you: Color, tag: string): PlayableStep[] {
  const winner = at[from].turn;
  const tone = winner === you ? "good" : "bad";
  const board = (i: number) => ({ position: at[i + 1], last: moves[i], from: at[i], worth: at[0] });
  const count = (end - from) / 2 + 1;
  return Array.from({ length: count }, (_, n) => {
    const i = from + n * 2;
    const [now, next, move] = [at[i], at[i + 1], moves[i]];
    const last = i === end;
    const line = moves.slice(i + 1).map(makeUci).join(" ");
    const text = last ? cameTo(at, moves[end], end, payoff, you) : purpose(now, next, move, you, line)!;
    const check = next.isCheck();
    const hits = worth(next, opposite(winner)) < worth(now, opposite(winner)) ? [] : threats(next, move).slice(0, 2);
    const spots: number[] = last ? ("at" in payoff ? payoff.at : payoff.kind === "mate" ? [] : [move.to]) : [];
    const point = !last && !check && !hits.length ? mainPoint(now, move, you, line)?.arrows ?? [] : [];
    const marks: Mark[] = [
      ...spots.map((s): Mark => ({ kind: "square", at: s, tone })),
      ...(check ? [{ kind: "arrow", from: move.to, to: next.board.kingOf(opposite(winner))!, tone } as Mark] : []),
      ...(last ? [] : hits.map((to): Mark => ({ kind: "arrow", from: move.to, to, tone, thin: true }))),
      ...point.map((a): Mark => ({ kind: "arrow", from: a.from, to: a.to, tone, thin: true })),
    ];
    return { text, arrows: [], board: board(i), ...(n ? { via: [board(i - 1)] } : {}), drawing: { marks: marks.length ? marks : [{ kind: "square", at: move.to, tone }], tag, at: [n, count] } };
  });
}

/** The last board, in words. */
function cameTo(at: Chess[], move: NormalMove, end: number, payoff: Payoff, you: Color): string {
  const winner = at[end].turn;
  const [mine, theirs, They] = winner === you ? ["your", "their", "You"] : ["their", "your", "They"];
  const Theirs = cap(theirs);
  if (payoff.kind === "mate") return `${cap(mine)} ${at[end].board.get(move.from)!.role} goes to ${makeSquare(move.to)}: checkmate.`;
  if (payoff.kind === "queen") return `${They} get a new queen.`;
  if (payoff.kind === "material") return result(at, end, you);
  const spot = makeSquare(payoff.at[0]);
  const role = at[end + 1].board.get(payoff.at[0])!.role;
  const pawn = `${spot[0]}-pawn`;
  switch (payoff.kind) {
    case "canCastle": return `${Theirs} king has to stay in the middle.`;
    case "seventh": return `${cap(mine)} rook gets in behind ${theirs} pawns.`;
    case "outpost": return `${cap(mine)} ${role} has an outpost on ${spot}: no pawn can chase it away.`;
    case "openFile": return `${cap(mine)} rook has the open ${spot[0]}-file.`;
    case "passed": case "farPassed": return `${They} have a passed ${pawn}: no pawn can stop it.`;
    case "backward": return `${Theirs} ${pawn} is backward: no pawn can guard it.`;
    case "isolated": return `${Theirs} ${pawn} is on its own: no pawn can guard it.`;
    default: return `${Theirs} pawns are doubled on the ${spot[0]}-file.`;
  }
}

/** What it comes to: "You lose a queen.", "You lose a queen for a rook.", or counted in points. */
function result(at: Chess[], end: number, you: Color): string {
  const last = at[Math.min(end + 2, at.length - 1)];
  const gone = (side: Color) => (Object.keys(POINTS) as Role[]).flatMap((role) => Array<Role>(Math.max(0, at[0].board.pieces(side, role).size() - last.board.pieces(side, role).size())).fill(role)).sort((a, b) => POINTS[b] - POINTS[a]);
  const [mine, theirs] = [gone(you), gone(opposite(you))];
  // (the same piece from both sides: swapped, and nobody's gain)
  for (const role of [...mine]) if (theirs.includes(role)) {
    mine.splice(mine.indexOf(role), 1);
    theirs.splice(theirs.indexOf(role), 1);
  }
  const lost = lead(at[0], you) > lead(last, you);
  const [more, less] = lost ? [mine, theirs] : [theirs, mine];
  const says = lost ? "You lose" : "You win";
  if (more.length === 1 && less.length <= 1) return `${says} a ${more[0]}${less.length ? ` for a ${less[0]}` : ""}.`;
  const sum = (roles: Role[]) => roles.reduce((n, role) => n + POINTS[role], 0);
  if (!less.length && more.length === 2) return `${says} a ${more[0]} and a ${more[1]}.`;
  return less.length ? `${says} ${sum(more)} points for ${sum(less)}.` : `${says} ${sum(more)} points.`;
}
