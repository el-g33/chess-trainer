// Does the reason hold in Stockfish's other lines? The coach reads one line after each move; here every reason is put to
// all the lines Stockfish has about level with its first (batch/lines.jsonl, from tools/lines-look.mjs): is the knight
// lost whichever way you defend, is the pawn won whatever they answer, does the queen really have to move, is the pawn
// you should have guarded really in danger? tools/factCheck.ts asks whether a sentence is true; this whether it matters.
import { attacks } from "chessops/attacks";
import { Chess } from "chessops/chess";
import type { Color, NormalMove, Role } from "chessops/types";
import { makeUci, opposite, parseSquare, parseUci } from "chessops/util";

import { afterMove } from "../src/coach";
import { type Score, winningChance } from "../src/review";
import { exchangeGain } from "../src/tactics";
import { slipSteps } from "./factCheckSlips";
import type { Slip } from "./whyCheck";

export interface Line { score: Score; line: string }
export interface Lines { slip: number; reply: string; replies: Line[]; defences: Line[]; answers: Line[] }
/** `holds` in every level line, in `most` (half or more), in `few`, in `none`; `anyway`: it happens after the other move as well. */
export type Verdict = "holds" | "most" | "few" | "none" | "anyway";
export interface Held { asked: "why" | "bestWhy"; claim: string; text: string; verdict: Verdict; note: string; told: string }

const VALUE: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 };
/** Lines this close to the first (winning chance, of 100) are as good. */
const LEVEL = 2.5;
const ROLE = "pawn|knight|bishop|rook|queen|king";
const NUMBER: Record<string, number> = { a: 1, two: 2, three: 3, several: 2, 2: 2, 3: 3 };

/** The lines as good as the first for whoever chooses between them. */
export function level(lines: Line[], chooser: Color): Line[] {
  const chance = (l: Line) => winningChance(flip(l.score, chooser), chooser);
  return lines.filter((l) => chance(lines[0]) - chance(l) <= LEVEL);
}
// (Stockfish's score is for the side to move; the app's for White)
const flip = (s: Score, turn: Color): Score => (turn === "white" ? s : s.mate !== undefined ? { mate: -s.mate } : { cp: -s.cp! }) as Score;

interface Played { taken: { ply: number; side: Color; role: Role; from: number; square: number }[]; net: number; moves: { ply: number; side: Color; from: number; to: number; first: number }[]; end: Chess; mate: boolean }
/** A line played out from `at`: what was taken (and where it stood at the start), and the count for `side`. */
export function playOut(at: Chess, line: string, side: Color): Played {
  let now = at;
  const home = new Map<number, number>([...at.board.occupied].map((s) => [s, s]));
  const it: Played = { taken: [], net: 0, moves: [], end: at, mate: false };
  line.split(" ").filter(Boolean).forEach((u, ply) => {
    const m = parseUci(u) as NormalMove | undefined;
    if (!m || !now.isLegal(m)) return;
    const mover = now.board.get(m.from)!;
    const hit = now.board.get(m.to);
    const passing = mover.role === "pawn" && !hit && (m.from & 7) !== (m.to & 7) ? m.to + (mover.color === "white" ? -8 : 8) : m.to;
    const taken = hit?.color === mover.color ? undefined : now.board.get(passing);
    if (taken && taken.color !== mover.color) {
      it.taken.push({ ply, side: taken.color, role: taken.role, from: home.get(passing) ?? passing, square: passing });
      it.net += (taken.color === side ? -1 : 1) * VALUE[taken.role];
    }
    if (m.promotion) it.net += (mover.color === side ? 1 : -1) * (VALUE[m.promotion] - 1);
    it.moves.push({ ply, side: mover.color, from: m.from, to: m.to, first: home.get(m.from) ?? m.from });
    home.set(m.to, home.get(m.from) ?? m.from);
    home.delete(m.from);
    now = afterMove(now, m);
  });
  // (a line that stops in the middle of an exchange: what the side to move can still take)
  const last = it.taken[it.taken.length - 1];
  if (last && last.ply === it.moves.length - 1) {
    const back = [...now.board[now.turn]].map((from) => ({ from, to: last.square })).filter((m) => now.isLegal(m)).map((m) => exchangeGain(now, m));
    it.net += (now.turn === side ? 1 : -1) * Math.max(0, ...back);
  }
  it.end = now;
  it.mate = now.isCheckmate();
  return it;
}

const share = (list: Played[], holds: (p: Played) => boolean): Verdict => {
  const n = list.filter(holds).length;
  return n === list.length ? "holds" : n * 2 >= list.length ? "most" : n ? "few" : "none";
};

export function holds(slip: Slip, lines: Lines): Held[] {
  const asked = slipSteps(slip);
  if (!asked || !lines.replies.length || !lines.answers.length) return [];
  const { before, played, best } = asked;
  const you = before.turn, they = opposite(you);
  const [a, b] = [afterMove(before, played), afterMove(before, best)];
  const reply = parseUci(lines.reply) as NormalMove;
  const from0 = (move: NormalMove, at: Chess, l: Line[], turn: Color) => level(l, turn).map((x) => playOut(at, `${makeUci(move)} ${x.line}`, you));
  // the whole of each line, from the position before the slip
  const replies = from0(played, before, lines.replies, they);
  const answers = from0(best, before, lines.answers, they);
  const defences = lines.defences.length ? level(lines.defences, you).map((x) => playOut(before, `${makeUci(played)} ${makeUci(reply)} ${x.line}`, you)) : replies.slice(0, 1);
  const mateFor = (l: Line[], good: boolean) => l.length > 0 && l[0].score.mate !== undefined && (good ? l[0].score.mate! > 0 : l[0].score.mate! < 0);
  const out: Held[] = [];
  const say = (side: "why" | "bestWhy", claim: string, text: string, verdict: Verdict, note = "") => out.push({ asked: side, claim, text, verdict, note, told: [asked.why, asked.bestWhy].map((l) => l.map((x) => x.text).join(" > ")).join(" || ") });
  // (a piece named: it's really gone, no piece as good came back for it, and it isn't paid for in pawns; how many pawns came with it matters less)
  const pieces = (p: Played, sign: 1 | -1, role: Role, for_?: string) => {
    if (VALUE[role] < 3 || p.net * sign < 1) return false;
    const net = p.taken.reduce((sum, t) => sum + (t.role === "pawn" ? 0 : (t.side === you ? -1 : 1) * VALUE[t.role]), 0) * sign;
    return net >= VALUE[role] - (for_ && for_ !== "pawn" ? VALUE[for_ as Role] : 0) && p.taken.some((t) => t.role === role && (t.side === you) === (sign < 0));
  };
  const nets = (l: Played[]) => l.map((p) => p.net).join(",");
  const falls = (p: Played, side: Color, role?: string, from?: number) => p.taken.some((t) => t.side === side && (!role || t.role === role) && (from === undefined || t.from === from));

  // --- the headline ---
  // (your extra pawn, or a pawn won back: a pawn lost or won all the same)
  const told = asked.why[0]?.text ?? "";
  const head = told.replace("You gave back your extra pawn", "You lose a pawn").replace("win a pawn back", "win a pawn");
  // what the better move attacks and yours doesn't: it falls, it moves, or they guard it
  const [aim, mine] = [[b, best], [a, played]].map(([at, move]) => [...(at as Chess).board[they]].filter((s) => reaches(at as Chess, (move as NormalMove).to, s) && (at as Chess).board.get(s)!.role !== "king"));
  const fresh = aim.filter((s) => !mine.includes(s));
  const minded = (p: Played) => fresh.some((s) => p.taken.some((t) => t.side === they && t.from === s) || p.moves.slice(0, 7).some((x) => x.side === they && x.first === s)
    || (!!p.moves[1] && guarded(afterMove(b, { from: p.moves[1].from, to: p.moves[1].to }), s, they) > guarded(b, s, they)));
  let m: RegExpExecArray | null;
  if ((m = new RegExp(`^You lose (a|your|two|three|several) (${ROLE})s?(?: for (a|two|three) (${ROLE})s?)?\\.$`).exec(head))) {
    const due = VALUE[m[2] as Role] * (NUMBER[m[1]] ?? 1) - (m[3] ? VALUE[m[4] as Role] * NUMBER[m[3]] : 0);
    const lost = (p: Played) => p.net <= -Math.max(1, due * 0.6) || p.mate || pieces(p, -1, m![2] as Role, m![4]);
    const v = share(defences, lost);
    const same = answers.every(lost) && answers[0].net <= defences[0].net;
    say("why", "you lose", head, v === "holds" && same ? "anyway" : v, `after yours ${nets(defences)}; after the better one ${nets(answers)}`);
  } else if ((m = new RegExp(`^You missed a chance to (?:gain a tempo and )?win (a|two|three|several|their) (${ROLE})s?(?: for (a|two|three) (${ROLE})s?)?\\.$`).exec(head))) {
    const due = VALUE[m[2] as Role] * (NUMBER[m[1]] ?? 1) - (m[3] ? VALUE[m[4] as Role] * NUMBER[m[3]] : 0);
    const won = (p: Played) => p.net >= Math.max(1, due * 0.6) || p.mate || pieces(p, 1, m![2] as Role, m![4]);
    // (won back what they'd just taken counts too: the count against the line after the move played)
    const ahead = (p: Played) => p.net - replies[0].net >= Math.max(1, due * 0.6);
    const v = share(answers, (p) => won(p) || ahead(p));
    say("why", "missed: win", head, v === "holds" && replies.every(won) && replies[0].net >= answers[0].net ? "anyway" : v, `after the better one ${nets(answers)}; after yours ${nets(replies)}`);
  } else if (/went to the wrong square|one piece instead of two/.test(head)) say("why", "wrong square", head, share(answers, minded), `the better one attacks ${fresh.length}`);
  else if (/^You missed a chance to attack/.test(head)) say("why", "missed: attack", head, share(answers, minded), `the better one attacks ${fresh.length}`);
  else if (/take the open file/.test(head)) say("why", "missed: open file", head, share(answers, (p) => !p.taken.some((t) => t.side === you && t.square === best.to && t.ply === 1)));
  else if (/^You missed a chance to swap/.test(head)) say("why", "missed: swap", head, share(answers, (p) => p.taken.some((t) => t.ply <= 3 && t.side === you && t.square === best.to) || p.net > replies[0].net));
  else if (/^You missed a chance to take/.test(head)) say("why", "missed: take", head, share(answers, (p) => p.net >= 0 && p.net >= replies[0].net));
  else if (/^Right moves, wrong order/.test(head)) say("why", "order", head, share(answers, (p) => p.moves.slice(1, 7).some((x) => x.side === you && x.to === played.to && x.first === played.from)));
  else if (/^They get the open file/.test(head)) say("why", "open file", head, share(replies, (p) => p.moves.slice(1, 5).some((x) => x.side === they && (x.to & 7) === (best.to & 7))));
  else if (/stop them castling/.test(head)) say("why", "stop castling", head, share(answers, (p) => p.moves[1]?.from === b.board.kingOf(they)));
  else if (/^(Right idea, wrong|You (?:took|take back|attacked their \w+) with the wrong)/.test(head)) say("why", "wrong piece", head, played.from !== best.from && (played.to === best.to || aim.some((x) => mine.includes(x))) ? "holds" : "none");
  else if (/^There was no rush/.test(head)) say("why", "no rush", head, share(answers, (p) => p.moves.slice(1, 7).some((x) => x.side === you && x.to === played.to) || p.taken.some((t) => t.side === they && t.from === played.to)));
  else if (/gave them a free move/.test(head)) say("why", "free move", head, share(answers.concat(replies), (p) => p.moves.slice(0, 3).some((x) => x.side === you && x.to === best.to)));
  else if (/allowed checkmate/.test(head)) say("why", "allowed mate", head, mateFor(lines.replies, true) ? "holds" : "none", JSON.stringify(lines.replies[0].score));
  else if (/force checkmate/.test(head)) say("why", "missed mate", head, mateFor(lines.answers, false) ? "holds" : "none", JSON.stringify(lines.answers[0].score));
  else if (/^You've allowed |^You walk into|^You let|^Your piece is pinned|^Your pinned|^You move the piece/.test(head)) {
    // the move of theirs it shows is one Stockfish would play: in one of the lines as good as its first, for it's there to be played
    const theirs = asked.why.find((s) => s.last && s.from.turn === they)?.last;
    if (theirs) say("why", head.replace(/^(You\S* \S+ (?:their |the |a |to )?\w+).*/, "$1").slice(0, 34), head, (v => (v === "few" ? "most" : v))(share(replies, (p) => p.moves.some((x) => x.side === they && x.to === theirs.to && x.from === theirs.from && x.ply <= 5))), `${makeUci(theirs)} of ${level(lines.replies, they).map((l) => l.line.split(" ")[0])}`);
  } else if (/tempo|with check/.test(head) && /missed/.test(head)) say("why", "missed: tempo", head, "holds");
  // (a fork or a pin has to come to something: a piece or a pawn more than after your own move)
  else if (/^You missed a chance to .*(fork|pin a|skewer|discovered|two pieces)/.test(head)) say("why", `missed: ${/fork|pin|skewer|discovered|two/.exec(head)![0]}`, head, share(answers, (p) => p.net - replies[0].net >= 1 || p.mate), `after the better one ${nets(answers)}; after yours ${nets(replies)}`);
  else if (/^You lose (more than you win|material)/.test(head)) say("why", "you lose", head, share(defences, (p) => p.net < 0 || p.mate), `after yours ${nets(defences)}; after the better one ${nets(answers)}`);
  else if (/win material/.test(head)) say("why", "missed: win", head, share(answers, (p) => p.net > 0 && p.net > replies[0].net), `after the better one ${nets(answers)}; after yours ${nets(replies)}`);
  else if (/save the game/.test(head)) say("why", "missed: draw", head, share(answers, (p) => p.net >= replies[0].net));
  else if (/passed pawn|new queen/.test(head) && /missed/.test(head) && before.board.get(best.from)?.role === "pawn") say("why", "missed: passed pawn", head, share(answers, (p) => p.moves.filter((x) => x.side === you && x.first === best.from).length >= 2 || p.net > replies[0].net));

  // --- Show best ---
  const text = asked.bestWhy[0]?.text ?? "";
  const list = (s: string) => [...s.matchAll(/([a-h][1-8])/g)].map((x) => parseSquare(x[1])!);
  if ((m = /( attacks| threatens| comes with check and attacks) their (?:(\w+) on )?([a-h][1-8])( pawn)?/.exec(text)) && /has to move|have to answer|deal with it|can't get out/.test(text)) {
    const target = parseSquare(m[3])!;
    const role = b.board.get(target)?.role;
    // they answer it: it moves, the attacker goes, something guards it or comes between; or it's lost
    const answered = (p: Played) => {
      const x = p.moves[1];
      if (!x) return true;
      if (x.from === target || x.to === best.to || b.isCheck()) return true;
      if (falls(p, they, role, target) || p.net > (replies[0]?.net ?? 0)) return true;
      const then = afterMove(b, { from: x.from, to: x.to });
      return then.isCheck() || (!/has to move/.test(text) && guarded(then, target, they) > guarded(b, target, they));
    };
    say("bestWhy", "they have to answer", text, share(answers, answered), `answers ${level(lines.answers, they).map((l) => l.line.split(" ")[0])}`);
  } else if ((m = new RegExp(`(guards|adds another guard to|keeps guarding|stays safe|gets) your (?:(${ROLE}) on ([a-h][1-8])|([a-h][1-8]) pawn)`).exec(text)) || (m = new RegExp(`^(Your (${ROLE}))(?: on ([a-h][1-8]))? (?:stays safe|gets away)`).exec(text))) {
    const at = list(m[0])[0];
    if (at !== undefined && before.board.get(at)?.color === you) {
      const lost = (l: Played[]) => share(l, (p) => falls(p, you, undefined, at));
      const [x, y] = [lost(replies.concat(defences)), lost(answers)];
      // (in danger: it falls after the move played, or it's attacked there more than it's guarded)
      const danger = x !== "none" || (a.board.get(at) !== undefined && guarded(a, at, they) > guarded(a, at, you));
      say("bestWhy", "guards", text, !danger ? "none" : y === "holds" && x === "holds" ? "anyway" : "holds", `falls after yours: ${x}, after the better one: ${y}`);
    }
  } else if (/no longer works|won't come with check|^\S+ to \S+ stops | keeping their |wants to go/.test(text)) {
    const sq = list(text).filter((s) => s !== best.to);
    const wants = (l: Played[]) => share(l, (p) => p.moves.some((x) => x.side === they && x.ply <= 5 && sq.includes(x.to)));
    if (sq.length) {
      const [x, y] = [wants(replies.concat(defences)), wants(answers)];
      say("bestWhy", "stops", text, x === "none" ? "none" : x === "holds" && y === "holds" ? "anyway" : "holds", `they play it after yours: ${x}, after the better one: ${y}`);
    }
  } else if ((m = /(?:gets ready for|makes way for|buys time for|threatens) (?:your )?(?:\w+) (?:to|takes on) ([a-h][1-8])/.exec(text))) {
    const to = parseSquare(m[1])!;
    const v = share(answers, (p) => p.moves.some((x) => x.side === you && x.ply > 0 && x.to === to));
    if (/threatens/.test(text)) return out; // (a threat they stop never comes)
    say("bestWhy", "gets ready for", text, v, `in the lines: ${v}`);
  } else if ((m = /goes after their|and it falls|wins (?:their|a|2|two)|could have won their|leads to a fork/.exec(text))) {
    say("bestWhy", "wins", text, share(answers, (p) => p.net > 0 || p.net > replies[0].net), `after the better one ${nets(answers)}; after yours ${nets(replies)}`);
  } else if ((m = /^\w+ (?:to|takes on) [a-h][1-8] (?:\w[^.]* and )?(?:attacks|puts pressure on|keeps up the pressure on|keeps attacking) their (?:\w+ on )?([a-h][1-8])(?: pawn)?( first)?\.$/.exec(text))) {
    // (an attack they don't mind is no reason: it falls, it moves, they guard it, or they go for the attacker)
    const target = parseSquare(m[1])!;
    say("bestWhy", "attacks", text, share(answers, (p) => falls(p, they, undefined, target) || p.moves.slice(0, 8).some((x) => x.side === they && (x.first === target || x.to === best.to)) || p.net > (replies[0]?.net ?? 0) || b.isCheck()
      || p.moves.slice(1, 6).some((x, k) => x.side === they && k < 5 && !!b.board.get(x.from) && b.board.get(x.from)!.color === they && b.isLegal({ from: x.from, to: x.to }) && guarded(afterMove(b, { from: x.from, to: x.to }), target, they) > guarded(b, target, they))));
  } else if ((m = /out of ([a-h][1-8])(?:,|\.)/.exec(text))) {
    const to = parseSquare(m[1])!;
    const [x, y] = [replies.concat(defences), answers].map((l) => share(l, (p) => p.moves.some((z) => z.side === they && z.ply <= 7 && z.to === to)));
    say("bestWhy", "keeps out", text, x === "none" ? "none" : x === "holds" && y === "holds" ? "anyway" : "holds", `they go there after yours: ${x}, after the better one: ${y}`);
  } else if (/gets you an outpost/.test(text)) {
    const to = list(text)[0];
    say("bestWhy", "outpost", text, share(answers, (p) => p.moves.some((x) => x.side === you && x.to === to) || p.moves.length < 4), "");
  }
  return out;
}

const guarded = (at: Chess, square: number, side: Color): number => {
  let n = 0;
  for (const s of at.board[side]) if (s !== square && at.board.get(s) && reaches(at, s, square)) n++;
  return n;
};
const reaches = (at: Chess, from: number, to: number) => at.board.get(from) !== undefined && attacks(at.board.get(from)!, from, at.board.occupied).has(to); // (castling: nobody stands there)
