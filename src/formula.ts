// The formula every reason has to fit: which move, what it does, to what, why that can't be answered, and what it
// costs. Each blank is filled from the board and Stockfish's two lines, never from how a sentence sounds, and the
// same blanks always give the same plain sentence. A blank that can't be filled says what kind of reason is missing:
// `tools/why-check.mjs` counts them over saved positions. Pure.
import { attacks, between } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import type { Color, NormalMove, Role } from "chessops/types";
import { makeSquare, opposite } from "chessops/util";

import { afterMove, isCastling } from "./coach";
import { wasComing } from "./quietMove";
import { ideaWords } from "./better";
import { targetsOf } from "./narrate";
import { type Future, type Looks, fates, future, hauls } from "./futures";
import { type Cause, PHRASES, type Said, called, thing } from "./phrasebook";
import { exchangeGain, forkOf } from "./tactics";
import { bearers, countWords, hitsPinned, outnumbered } from "./winIdea";

export type Blank = "move" | "does" | "target" | "because" | "cost";
export interface Formula {
  about: "allows" | "misses" | "avoids" | "does"; // your move lets them; there was a better one; how that one helps
  move?: string; // "pawn to e4"
  does?: string; // "attacks"
  target?: string; // "your knight on f3"
  because?: string; // "it can't move: your queen is behind it"
  cost?: string; // "a knight for a pawn"
  soft?: true; // true, but of many moves (a good habit), or nothing at all
  missing: Blank[];
  words: string;
}

const VALUE: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 100 };
const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
const lineOf = (move: NormalMove, look?: { line?: string }) => `${makeSquare(move.from)}${makeSquare(move.to)}${move.promotion ? { knight: "n", bishop: "b", rook: "r", queen: "q", pawn: "", king: "" }[move.promotion] : ""} ${look?.line ?? ""}`;

/** Where the piece that falls stands after so many moves of the line. */
function standsAt(f: Future, from: number, ply: number): number {
  let at = from;
  for (let i = 0; i < ply && i < f.moves.length; i++) {
    const m = f.moves[i];
    if (isCastling(f.at[i], m)) {
      if (at === m.from) at = (m.from & ~7) + (m.to > m.from ? 6 : 2);
      else if (at === m.to) at = (m.from & ~7) + (m.to > m.from ? 5 : 3);
    } else if (at === m.from) at = m.to;
  }
  return at;
}

interface Effect { does?: string; target?: string; because?: string }
/** What the move at `ply` does to the piece that falls later on. */
function effect(f: Future, ply: number, cause: Cause, whose: string): Effect {
  const [at, then, move] = [f.at[ply], f.at[ply + 1], f.moves[ply]];
  if (!move || !then) return {};
  const side = at.turn;
  const square = standsAt(f, cause.from, ply + 1);
  const target = `${whose} ${thing(cause.role, square)}`;
  if (ply === cause.ply) return { does: "takes", target: `${whose} ${thing(cause.role, cause.square)}` };
  const piece = then.board.get(square);
  if (!piece || piece.color === side) return {};
  const held = hitsPinned(at, move);
  if (held?.square === square) return { does: "attacks", target, because: `it can't move: ${whose} ${then.board.get(held.behind)!.role} is behind it` };
  const fork = forkOf(at, move);
  const hits = [...(fork?.check ? ["king"] : []), ...(fork?.hits.map((h) => h.role as string) ?? [])];
  const lands = then.board.get(move.to)!;
  const castles = isCastling(at, move);
  const bears = (p: Chess, s: number) => attacks(p.board.get(s)!, s, p.board.occupied).has(square);
  if (fork && hits.length > 1 && (fork.hits.some((h) => h.square === square))) return { does: "attacks two things at once:", target: `${whose} ${hits.slice(0, 2).join(" and ")}` };
  if (!castles && bears(then, move.to)) {
    // (in front of something dearer, and the one behind falls; or the other way about)
    return { does: "attacks", target };
  }
  if (!castles && ["bishop", "rook", "queen"].includes(lands.role)) {
    const front = [...between(move.to, square).intersect(then.board.occupied)];
    if (front.length === 1 && then.board.get(front[0])!.color === piece.color && attacks(lands, move.to, then.board.occupied.without(front[0])).has(square)) {
      return { does: "attacks", target: `${whose} ${then.board.get(front[0])!.role}, with ${whose} ${cause.role} behind it` };
    }
  }
  const opened = [...then.board[side]].find((s) => s !== move.to && ["bishop", "rook", "queen"].includes(then.board.get(s)!.role) && bears(then, s) && at.board.get(s)?.role === then.board.get(s)!.role && !bears(at, s));
  if (opened !== undefined) return { does: `opens the line of the ${then.board.get(opened)!.role} onto`, target };
  const taken = at.board.get(move.to);
  if (taken && !castles && taken.color !== side && attacks(taken, move.to, at.board.occupied).has(square)) return { does: `takes the ${taken.role} that guards`, target };
  // (whatever takes back leaves what it was guarding, or is the piece that falls)
  const back = f.moves[ply + 1];
  const answers = back && then.board.get(back.from);
  if (back && answers && back.to === move.to) {
    if (back.from === square) return { does: `${taken ? "trades" : "gives itself up"} to draw out`, target };
    if (attacks(answers, back.from, then.board.occupied).has(square)) return { does: `draws away the ${answers.role} that guards`, target };
  }
  if (then.isCheck()) return { does: "gives check first, to go after", target };
  if (taken && !castles) return { does: `takes the ${taken.role} first, then goes after`, target };
  // (something else has to be seen to first; or it gets the next move ready)
  const other = castles ? undefined : targetsOf(then, move.to).sort((x, y) => VALUE[then.board.get(y)!.role] - VALUE[then.board.get(x)!.role])[0];
  if (other !== undefined) return { does: `attacks ${whose} ${thing(then.board.get(other)!.role, other)} first, and then goes after`, target };
  const next = f.moves[ply + 2];
  const more = ply + 2 <= cause.ply && next ? effect(f, ply + 2, cause, whose) : {};
  // (a square it could go to at once isn't one it has to get ready for)
  if (next && next.from === move.to && !castles && at.isLegal({ from: move.from, to: next.to })) return { target };
  // (nor taking something that isn't there yet)
  if (next && !isCastling(f.at[ply + 2], next) && f.at[ply + 2].board.get(next.to) && !then.board.get(next.to)) return { target };
  return more.does ? { does: `gets ready for ${called(f.at[ply + 2], next)}, which ${more.does}`, target: more.target } : { target };
}

/** Why the piece falls: what holds when it's taken. */
function because(f: Future, cause: Cause): string | undefined {
  const at = f.at[cause.ply];
  const take = f.moves[cause.ply];
  // (Stockfish wins it another way, or stops there: two things attacked, and only one can move)
  if (!at || !take || take.to !== cause.square) return "only one of them can get away";
  const taker = at.board.get(take.from)!.role;
  if (!at.board.get(take.to)) return "nothing can take back in time"; // (en passant)
  const guards = bearers(at, opposite(at.turn), take.to).length;
  if (!guards) return "nothing guards it";
  if (VALUE[taker] < VALUE[cause.role]) return `a ${cause.role} is worth more than a ${taker}`;
  const count = outnumbered(at, take);
  if (count) return `it's ${countWords(count)}`;
  // (guarded, but the guard is busy: it takes elsewhere, or can't take back)
  return exchangeGain(at, take) >= 1 ? "its guard can't take back" : f.moves[cause.ply + 1]?.to === take.to ? undefined : "its guard is needed elsewhere";
}

/** The piece a sentence without a cause names ("their bishop on d5"), found in the line. */
function findCause(f: Future, before: Chess, side: Color, words: string): Cause | undefined {
  const [, on, role, square] = /(?:your|their) (?:([a-h][1-8]) )?(pawn|knight|bishop|rook|queen)(?: on ([a-h][1-8]))?/.exec(words) ?? (/\ba (pawn)\b/.exec(words) ? ["", undefined, "pawn", undefined] : []);
  const list = fates(before, f).filter((t) => t.side === side && t.role === role);
  const spot = on ?? square;
  const it = (spot && list.find((t) => makeSquare(t.from) === spot || makeSquare(t.square) === spot)) || (spot ? undefined : list[0]);
  // (no square given: the first that goes for nothing, not one swapped for its like)
  const haul = spot ? undefined : hauls(f, opposite(side), 14).find((h) => !role || h.fall.role === role);
  const lost = haul ? fates(before, f).find((t) => t.ply === haul.fall.ply) : it;
  return lost && { ply: lost.ply, role: lost.role, square: lost.square, from: lost.from, ...(haul?.paid ? { paid: haul.paid } : {}) };
}

/** Their reply was only possible because your piece moved: it stood in the way, or it's the one they take. */
function stays(before: Chess, played: NormalMove, best: NormalMove, reply: NormalMove): Effect | undefined {
  if (wasComing(before, reply) || best.from === played.from || isCastling(before, played)) return undefined;
  const role = before.board.get(played.from)!.role;
  if (between(reply.from, reply.to).has(played.from)) {
    const behind = before.board.get(reply.to);
    return { does: "leaves", target: `your ${role} on ${makeSquare(played.from)}, ${behind?.color === before.turn ? `where it shields your ${thing(behind.role, reply.to)}` : `in the way of their ${before.board.get(reply.from)?.role ?? "piece"}`}` };
  }
  return reply.to === played.to ? { does: "leaves", target: `your ${role} on ${makeSquare(played.from)}, where it was safe` } : undefined;
}

/** How the better move keeps what yours loses. */
function saves(before: Chess, played: NormalMove, best: NormalMove, f: Future, cause: Cause, reply: NormalMove | undefined): Effect {
  const [a, b] = [f.at[1], afterMove(before, best)];
  const it = `your ${thing(cause.role, cause.from)}`;
  // (somewhere it can't just be taken)
  const lost = [...b.board[b.turn]].some((from) => b.isLegal({ from, to: best.to }) && exchangeGain(b, { from, to: best.to }) > 0);
  if (best.from === cause.from && (before.board.get(best.to) || !lost)) return before.board.get(best.to) ? { does: "takes", target: `their ${before.board.get(best.to)!.role} and gets your ${cause.role} away` } : { does: "gets", target: `your ${cause.role} away in time` };
  if (reply && best.to === reply.from) return { does: "takes", target: `their ${a.board.get(reply.from)!.role}, which would do the damage` };
  const lands = isCastling(before, best) ? undefined : b.board.get(best.to)!;
  const over = b.board.occupied;
  // (possible only because of your own move: the better one leaves that piece where it did its job)
  const opened = reply && !b.isLegal(reply) && !b.isCheck() ? stays(before, played, best, reply) : undefined;
  if (opened) return opened;
  if (reply && best.to === reply.to && before.board.get(reply.from)?.role === "pawn" && wasComing(before, reply)) return { does: "blocks", target: `their ${"abcdefgh"[reply.to & 7]}-pawn` };
  if (reply && !b.isLegal(reply) && (b.isCheck() || wasComing(before, reply))) return { does: b.isCheck() ? "gives check, so there's no time for" : "stops", target: called(a, reply) };
  // (where it stands: one that has moved on by the time it falls wasn't lost for want of a guard there)
  if (lands && cause.square === cause.from && attacks(lands, best.to, over).has(cause.from)) return { does: "guards", target: it };
  const taker = f.moves[cause.ply];
  if (lands && taker && attacks(lands, best.to, over).has(taker.from) && b.board.get(taker.from)?.color === b.turn) return { does: "attacks", target: `their ${b.board.get(taker.from)!.role} first` };
  if (before.board.get(best.to) && !isCastling(before, best)) return { does: "takes", target: `their ${before.board.get(best.to)!.role} first` };
  if (b.isCheck()) return { does: "gives check first, to save", target: it };
  const was = before.board.get(played.from)!;
  if (played.from === cause.from) return { does: "leaves", target: `your ${cause.role} on ${makeSquare(cause.from)}, where it was safe` };
  if (best.from !== played.from && attacks(was, played.from, before.board.occupied).has(cause.from) && attacks(was, played.from, over).has(cause.from) && !(a.board.get(played.to) && attacks(a.board.get(played.to)!, played.to, a.board.occupied).has(cause.from))) return { does: `keeps your ${was.role} guarding`, target: it };
  if (reply && lands && attacks(lands, best.to, over).has(reply.to)) return { does: "guards", target: `${makeSquare(reply.to)}, where their ${a.board.get(reply.from)!.role} wants to go` };
  if (was.role === "pawn" && !before.board.get(played.to)) return { does: "leaves", target: `your pawn on ${makeSquare(played.from)}, where it was needed` };
  const hits = lands ? targetsOf(b, best.to).sort((x, y) => VALUE[b.board.get(y)!.role] - VALUE[b.board.get(x)!.role])[0] : undefined;
  if (hits !== undefined) return { does: "attacks", target: `their ${thing(b.board.get(hits)!.role, hits)} first` };
  if (played.from !== best.from && ["knight", "bishop", "rook", "queen"].includes(was.role)) return { does: "leaves", target: `your ${was.role} on ${makeSquare(played.from)}, where it was needed` };
  return {};
}

/** What the better move takes, or forks, when Stockfish's line stops too soon to show it. */
function atOnce(before: Chess, best: NormalMove): Cause | undefined {
  const taken = isCastling(before, best) ? undefined : before.board.get(best.to);
  if (taken) return { ply: 0, role: taken.role, square: best.to, from: best.to };
  const hit = forkOf(before, best)?.hits.sort((x, y) => VALUE[y.role] - VALUE[x.role])[0];
  return hit && { ply: 2, role: hit.role, square: hit.square, from: hit.square };
}

const CONCRETE = /\b((?:pawn|knight|bishop|rook|queen|king)s?|castl\w+|centre|[a-h][1-8]|[a-h]-file|back rank|check(?:mate)?)\b/;
const NOTHING = "nothing falls yet";
/** The reason with its blanks filled: for the move played ("why"), or for the better one ("bestWhy"). */
export function formula(asked: "why" | "bestWhy", said: Said | undefined, before: Chess, played: NormalMove, best: NormalMove, looks: Looks): Formula {
  const better = called(before, best);
  const worse = future(before, lineOf(played, looks.played));
  const good = future(before, lineOf(best, looks.better));
  const reply = worse.moves[1];
  const group = said ? PHRASES[said.id].group : "level";
  const you = before.turn;
  const done = (about: Formula["about"], blanks: Omit<Formula, "about" | "missing" | "words">, needs: Blank[]): Formula => {
    const missing = needs.filter((b) => !blanks[b]);
    const { move = "a move", does, target, because: why, cost } = blanks;
    const lead = about === "allows" ? `Allows ${move}.` : about === "misses" ? `Misses ${move}.` : `${cap(move)}.`;
    const it = does && target ? ` It ${does} ${target}.` : does ? ` It ${does}.` : "";
    const result = !cost || cost === NOTHING ? "" : ` ${about === "allows" ? "You lose" : about === "avoids" ? "You keep" : "You win"} ${cost}.`;
    return { about, ...blanks, missing, words: `${lead}${it}${why ? ` ${cap(why)}.` : ""}${result}` };
  };
  const price = (cause: Cause) => (cause.paid ? `a ${cause.role} for a ${cause.paid}` : `a ${cause.role}`);

  if (said && group === "lost" && said.id !== "either") {
    if (!reply) return done("allows", {}, ["move", "does", "target", "cost"]);
    if (said.id === "mated" || said.id === "matedSoon") {
      const mate = said.id === "mated" ? "the game" : "the game";
      if (asked === "why") return done("allows", { move: called(worse.at[1], reply), does: said.id === "mated" ? "checkmates" : "starts a forced checkmate of", target: "your king", cost: mate }, ["move", "does", "target", "cost"]);
      const b = afterMove(before, best);
      const kept = b.isLegal(reply) ? undefined : stays(before, played, best, reply);
      if (kept) return done("avoids", { move: better, ...kept, cost: "your king safe" }, ["move", "does", "target", "cost"]);
      return done("avoids", { move: better, does: b.isLegal(reply) ? "gets out of" : "stops", target: b.isLegal(reply) ? "the checkmate" : called(worse.at[1], reply), cost: "your king safe" }, ["move", "does", "target", "cost"]);
    }
    const cause = said.cause ?? findCause(worse, before, you, said.words);
    if (!cause) return done("allows", { move: called(worse.at[1], reply) }, ["move", "does", "target", "because", "cost"]);
    if (asked === "bestWhy") return done("avoids", { move: better, ...saves(before, played, best, worse, cause, reply), cost: `the ${cause.role}` }, ["move", "does", "target", "cost"]);
    const hit = effect(worse, 1, cause, "your");
    return done("allows", { move: called(worse.at[1], reply), ...hit, because: hit.because ?? because(worse, cause), cost: price(cause) }, ["move", "does", "target", "because", "cost"]);
  }
  const about = asked === "why" ? "misses" as const : "does" as const;
  if (said && group === "missed" && said.id !== "retake") {
    if (said.id === "mate" || said.id === "mateSoon") return done(about, { move: better, does: said.id === "mate" ? "checkmates" : "starts a forced checkmate of", target: "their king", cost: "the game" }, ["move", "does", "target", "cost"]);
    const sure = said.cause ?? findCause(good, before, opposite(you), said.words);
    const cause = sure ?? atOnce(before, best);
    // (nothing falls in the line: what it does, not what it wins)
    if (!sure && cause && !before.board.get(best.to)) return done(about, { move: better, ...effect(good, 0, cause, "their") }, ["move", "does", "target"]);
    if (!cause) return done(about, { move: better }, ["move", "does", "target", "because", "cost"]);
    const hit = effect(good, 0, cause, "their");
    // (won back at once, all told: what it goes after, not what it wins)
    const worth = (at: Chess) => [...at.board.occupied].reduce((sum, s) => sum + (at.board.get(s)!.color === you ? 1 : -1) * (at.board.get(s)!.role === "king" ? 0 : VALUE[at.board.get(s)!.role]), 0);
    const wins = good.at.slice(1).some((at) => worth(at) > worth(before) && at.turn === you) || worth(good.at.at(-1)!) > worth(before);
    return done(about, { move: better, ...hit, because: hit.because ?? because(good, cause), cost: wins ? price(cause) : NOTHING }, ["move", "does", "target", "because", "cost"]);
  }
  // Nothing falls: what the better move does, or what yours does wrong
  const general = (): Formula => done(about, { move: better, does: ideaWords(before, best, you).replace(/\.$/, "").replace(/^./, (c) => c.toLowerCase()), target: "", soft: true }, ["move", "does"]);
  if (!said || said.id === "level") {
    const it = general();
    return { ...it, words: `${it.words} It's a small difference.` };
  }
  if (said.id === "turned") return general();
  const quiet = (move: string, does: string, how: Formula["about"] = about): Formula =>
    done(how, { move, does, ...(CONCRETE.test(does) ? { target: "" } : {}), cost: NOTHING, ...(group === "habit" ? { soft: true as const } : {}) }, CONCRETE.test(does) ? ["move", "does"] : ["move", "does", "target"]);
  const why = / was (?:better|the prophylactic move): it('s| is)? (.*)\.$/.exec(said.words);
  if (why) return quiet(better, `${why[1] ? "is " : ""}${why[2]}`);
  if (said.id === "castle") return quiet(better, "gets your king safe");
  if (said.id === "retake") return quiet(better, `takes back with the ${before.board.get(best.from)!.role} instead of the ${before.board.get(played.from)!.role}`);
  const moment = /, the pawn break\. Now (.*) stops it\.$/.exec(said.words);
  if (moment) return quiet(better, `is the pawn break, and after your move ${moment[1]} stops it`);
  if (said.id === "lostTempo") {
    return asked === "why" ? done("does", { move: called(before, played), does: "makes no threat, so they get a free move", target: "", cost: NOTHING, soft: true }, ["move", "does"]) : general();
  }
  const left = /^Your (\w+) guarded ([a-h][1-8])\. Now (.*) can come, (.*)\.$/.exec(said.words);
  if (left) return asked === "why" ? quiet(left[3], `can come now that your ${left[1]} no longer guards ${left[2]}, ${left[4]}`, "allows") : general();
  // (about your own move: "That lets them play rook to e8, hitting your rook")
  const lets = /^That lets them play ([^,]*), (.*)\.$/.exec(said.words) ?? /^That lets them (develop with tempo): (.*)\.$/.exec(said.words);
  if (asked === "why") {
    if (lets) return quiet(reply ? called(worse.at[1], reply) : lets[1], lets[1] === "develop with tempo" ? `develops with tempo: ${lets[2]}` : `is good for them, ${lets[2]}`, "allows");
    const does = /^That (?:move )?(.*)\.$/.exec(said.words)?.[1];
    return does ? quiet(called(before, played), does, "does") : quiet(better, said.words.replace(/\.$/, "").replace(/^./, (c) => c.toLowerCase()));
  }
  const kept = reply && !afterMove(before, best).isLegal(reply) ? stays(before, played, best, reply) : undefined;
  if (kept) return done("avoids", { move: better, ...kept }, ["move", "does", "target"]);
  if (reply && !afterMove(before, best).isLegal(reply) && wasComing(before, reply)) return done("avoids", { move: better, does: "stops", target: called(worse.at[1], reply) }, ["move", "does", "target"]);
  return general();
}
