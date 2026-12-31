// The last look at a sentence before it's said: the verb has to say exactly what the move adds. A piece that's guarded
// already gets another guard; one that was attacked from the old square too isn't newly attacked; and when it's another
// piece that does the attacking, the move isn't said to attack. (tools/factCheck.ts asks the same questions on its own.)
import { attacks, between } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import type { Color, NormalMove, Role } from "chessops/types";
import { opposite, parseSquare } from "chessops/util";

import { afterMove, isCastling } from "./coach";
import { exchangeGain } from "./tactics";

const ROLE = "(?:pawn|knight|bishop|rook|queen|king)";
const SQ = "[a-h][1-8]";
const THING = `(?:(${SQ}) )?(${ROLE})(?: on (${SQ}))?`;
const MOVE = `^((?:Your |Their |The )?${ROLE} (?:to|takes on) (${SQ}))`;

const bears = (at: Chess, from: number, to: number) => attacks(at.board.get(from)!, from, at.board.occupied).has(to);

/** `text` said of `move`, played in `before`; `you`: who it's said to. */
export function exact(text: string, before: Chess, move: NormalMove, you: Color): string {
  if (isCastling(before, move) || move.promotion) return text;
  const after = afterMove(before, move);
  const side = before.turn;
  const named = new RegExp(MOVE, "i").exec(text);
  if (named && parseSquare(named[2]) !== move.to) return text;
  const squares = (whose: string, words: string): number[] => {
    const [, a, role, b] = new RegExp(`^${THING}$`).exec(words) ?? [];
    const color = whose === "your" ? you : opposite(you);
    return [...after.board.pieces(color, role as Role)].filter((s) => !(a ?? b) || s === parseSquare(a ?? b));
  };
  const same = (s: number) => before.board.get(s)?.role === after.board.get(s)?.role && before.board.get(s)?.color === after.board.get(s)?.color;

  const won = (at: Chess, s: number) => [...at.board[side]].some((f) => at.isLegal({ from: f, to: s }) && exchangeGain(at, { from: f, to: s }) > 0);

  // what another piece goes on doing isn't the move's own work
  const kept = /keeps your (\w+) guarding (.+)\.$/.exec(text);
  if (named && kept) return `Your ${kept[1]} still guards ${kept[2]}.`;

  // guards
  const guard = new RegExp(`(^|\\b)(now guards|guards) (your|their) (${THING.replace(/\((?!\?)/g, "(?:")})( from their ${ROLE})?`).exec(text);
  if (guard && (named || /^(Your|Their) \w+ (now )?guards/.test(text))) {
    const held = squares(guard[3], guard[4]).filter((s) => after.board.get(s)!.color === side && bears(after, move.to, s));
    if (held.length && held.every(same)) {
      const own = held.every((s) => bears(before, move.from, s));
      const others = held.every((s) => [...before.board[side]].some((f) => f !== move.from && f !== s && bears(before, f, s)));
      if (own || others) return text.replace(guard[0], `${guard[1]}${own ? "keeps guarding" : "adds another guard to"} ${guard[3]} ${guard[4]}`);
    }
  }
  // pressure it was putting on already, and a square their piece couldn't have come to
  const press = new RegExp(`^(.*?)puts pressure on (your|their) (${THING.replace(/\((?!\?)/g, "(?:")})`, "i").exec(text);
  if (press) {
    const hit = squares(press[2].toLowerCase(), press[3]).filter((s) => bears(after, move.to, s));
    if (hit.length && hit.every((s) => same(s) && bears(before, move.from, s))) return text.replace(/puts pressure on/i, (w) => (w[0] === "P" ? "Keeps up the pressure on" : "keeps up the pressure on"));
  }
  const shut = new RegExp(`keeps their (${ROLE}) out of (${SQ})\\.$`).exec(text);
  if (named && shut && ![...before.board.pieces(opposite(side), shut[1] as Role)].some((s) => bears(before, s, parseSquare(shut[2])!)) && bears(after, move.to, parseSquare(shut[2])!)) return text.replace(shut[0], `guards ${shut[2]}.`);
  // a threat that was there already
  const threat = new RegExp(`^(.*?)threatens (your|their) (${THING.replace(/\((?!\?)/g, "(?:")})`).exec(text);
  if (named && threat) {
    if (squares(threat[2], threat[3]).some((s) => same(s) && won(before, s))) return text.replace(/threatens/, "keeps up the threat to").replace(/, and (?:it has|they have) to .*$/, ".");
  }
  // attacks
  const attack = new RegExp(`^(.*?)(attacks|goes after) (your|their) (${THING.replace(/\((?!\?)/g, "(?:")})(?! at once)(?! and ${ROLE})(?! and (?:your|their) )(?! and ${SQ})(.*)$`).exec(text);
  if (named && attack && !/gets ready|ready for|prepares|makes way|leads to|which|threatens|Then/.test(attack[1]) && attack[1].startsWith(named[1])) {
    const [, lead, , whose, words, rest] = attack;
    const all = squares(whose, words).filter((s) => after.board.get(s)!.color !== side);
    const hit = all.filter((s) => bears(after, move.to, s));
    if (hit.length && hit.every((s) => same(s) && bears(before, move.from, s))) return / and $/.test(lead) ? `${lead.replace(/ and $/, "")}${/^[.,]/.test(rest) ? "." : rest}` : `${lead}keeps attacking ${whose} ${words}${rest}`;
    if (all.length && !hit.length) {
      // (behind another piece of its own, on the same line: one more attacker)
      const mover = after.board.get(move.to)!;
      const lined = all.some((s) => [...between(move.to, s).intersect(after.board.occupied)].every((b) => after.board.get(b)!.color === side && bears(after, b, s))
        && between(move.to, s).intersect(after.board.occupied).nonEmpty() && attacks(mover, move.to, after.board.occupied.diff(between(move.to, s))).has(s));
      if (lined) return `${lead}adds another attacker to ${whose} ${words}${rest}`;
      const next = after.clone();
      next.turn = side;
      const there = all.filter((s) => won(next, s));
      if (there.length) return there.every((s) => same(s) && won(before, s)) ? `${lead}keeps up the threat to ${whose} ${words}${rest.replace(/^, and (?:it has|they have) to .*$/, ".")}` : `${lead}threatens ${whose} ${words}${rest}`;
    }
  }
  return text;
}
