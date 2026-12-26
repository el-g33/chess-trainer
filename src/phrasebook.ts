// The phrasebook: every idea the coach can give for a slip, each with one
// sentence (blanks for the pieces and squares) and one check on the board and
// Stockfish's lines that has to hold before it may be said. Not in the app yet:
// the owner reads it first. The easy ideas (something falls, or mate) are
// checked here; the quiet ones come from `reasons` in futures.ts. Pure.

import { attacks } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import type { NormalMove, Role } from "chessops/types";
import { makeSquare, opposite, parseUci } from "chessops/util";

import { afterMove, isCastling } from "./coach";
import { type Fall, type Future, type Haul, type Looks, type Reason, fates, future, hauls, purpose, reasons, settles, theirs, turned, withFuture, worth } from "./futures";
import { exchangeGain, replyWins } from "./tactics";
import { type Idea as Tactic, countWords, ideaOf, outnumbered } from "./winIdea";

export type Group = "lost" | "missed" | "quiet" | "habit" | "level";
/** `says`: the sentence, its blanks in braces; `proof`: what has to be true first, in plain words;
 * `or`: the same idea's other sentences. Nothing outside these is ever said. */
export interface Phrase { group: Group; title: string; says: string; proof: string; or?: readonly string[] }

export const PHRASES = {
  // What your move cost
  mated: { group: "lost", title: "You allowed checkmate", says: "That lets them checkmate you with {move}.", proof: "After your move Stockfish sees mate in one for them. After the better move it sees no mate." },
  matedSoon: { group: "lost", title: "You allowed a forced mate", says: "That lets them force checkmate, starting with {move}.", proof: "After your move Stockfish sees a forced mate for them. After the better move it sees none." },
  unsafe: { group: "lost", title: "You moved a piece to an unsafe square", says: "Your {piece} isn't safe on {square}: their {taker} can take it.", proof: "Their best reply takes the piece you just moved, and they come out ahead." },
  hanging: { group: "lost", title: "You left a piece hanging", says: "You left your {thing} hanging: their {taker} can take it.", proof: "They could already take it before your move, and their best reply does. The better move saves it." },
  unguarded: { group: "lost", title: "You moved the guard away", says: "Your {guard} was guarding your {thing}. Now their {taker} can take it.", proof: "The piece you moved guarded it, and no longer does. Their best reply takes it." },
  opened: { group: "lost", title: "You exposed a piece", says: "That leaves your {thing} open to attack: their {taker} can take it.", proof: "It was safe before your move. Now their best reply takes it." },
  outnumbered: { group: "lost", title: "More attackers than guards", says: "Your {thing} is {count}, so they can win it.", proof: "Their best reply takes it, and more of their pieces reach that square than yours." },
  badSwap: { group: "lost", title: "A bad swap", says: "That gives up your {piece} for their {paid}.", proof: "Counting every capture on that square, you give up more than you get." },
  forked: { group: "lost", title: "You allowed a fork", says: "That allows {move}, forking your {hits}.", proof: "In Stockfish's line that move hits both pieces, and the same piece then takes one." },
  pinned: { group: "lost", title: "You allowed a pin", says: "That allows {move}, pinning your {piece} to your king.", proof: "The piece can't move without exposing the king, and the line then takes it." },
  skewered: { group: "lost", title: "You allowed a skewer", says: "That allows {move}, attacking your {front} with your {piece} behind it.", proof: "The piece in front has to move, and the line takes the one behind." },
  discovered: { group: "lost", title: "You allowed a discovered attack", says: "That allows {move}, which uncovers an attack on your {thing}.", proof: "One piece moves away, and the piece behind it takes yours." },
  guardTaken: { group: "lost", title: "They can take the guard", says: "They can take the {guard} that guards your {thing}, and then win it.", proof: "The line takes the guard first and then the piece, which was safe until then." },
  trapped: { group: "lost", title: "A piece gets trapped", says: "That lets them trap your {piece} with {move}.", proof: "Every square it could move to loses it as well, and the line takes it." },
  lostSoon: { group: "lost", title: "It falls a few moves on", says: "That loses {thing} a few moves on, starting with {move}.", proof: "It falls in the line after your move, and not in the line after the better one." },
  swapSoon: { group: "lost", title: "A bad swap a few moves on", says: "That loses your {piece} for a {paid} a few moves on, starting with {move}.", proof: "As above, but the captures come later in the line." },
  either: { group: "lost", title: "It falls whichever you play", says: "Your {thing} falls either way, but {move} wins their {back} back, so you lose nothing overall.", proof: "It falls in both lines, and only the better one wins something back." },
  // What you missed
  mate: { group: "missed", title: "You missed checkmate", says: "{Move} was checkmate.", proof: "The better move is checkmate on the board." },
  mateSoon: { group: "missed", title: "You missed a forced mate", says: "You could have forced checkmate in {n}, starting with {move}.", proof: "Stockfish sees a forced mate after the better move, and none after yours." },
  free: { group: "missed", title: "You missed a free piece", says: "Their {thing} was free: your {taker} could take it.", proof: "The better move takes it and they can't win anything back. Yours doesn't take it." },
  weakSpot: { group: "missed", title: "You had more attackers than they had guards", says: "Their {thing} was {count}, so you could win it.", proof: "The better move takes it, and more of your pieces reach that square than theirs." },
  goodSwap: { group: "missed", title: "You missed a good swap", says: "{Move} would have won their {piece} for your {paid}.", proof: "Counting every capture on that square, you get more than you give." },
  fork: { group: "missed", title: "You missed a fork", says: "{Move} would have forked their {hits}.", proof: "The move hits both, and in Stockfish's line the same piece then takes one." },
  pin: { group: "missed", title: "You missed a pin", says: "{Move} would have pinned their {piece} to their king, and won it.", proof: "The piece can't move without exposing the king, and the line then takes it." },
  skewer: { group: "missed", title: "You missed a skewer", says: "{Move} would have attacked their {front}, with their {piece} behind it.", proof: "The piece in front has to move, and the line takes the one behind." },
  discovery: { group: "missed", title: "You missed a discovered attack", says: "{Move} would have uncovered an attack on their {thing}.", proof: "One piece moves away, and the piece behind it takes theirs." },
  takeGuard: { group: "missed", title: "You could take the guard", says: "You could have taken the {guard} that guards their {thing}, and then won it.", proof: "The line takes the guard first and then the piece, which was safe until then." },
  trap: { group: "missed", title: "You missed trapping a piece", says: "{Move} would have trapped their {piece}.", proof: "Every square it could move to loses it as well, and the line takes it." },
  winSoon: { group: "missed", title: "You could have won something a few moves on", says: "{Move} would have won {thing} a few moves on.", proof: "It falls in the line after the better move, and not in the line after yours." },
  retake: { group: "missed", title: "You took with the wrong piece", says: "Better to take with the {piece}.", proof: "Both moves take on the same square, with different pieces." },
  // Quiet moves: nothing falls at once
  stopsIt: { group: "quiet", title: "Their best reply would no longer work", says: "{Move} was better: it means {reply} would lose {prize}.", proof: "Stockfish plays their reply to your move against the better move instead, and it loses something.", or: [
    "{Move} was better: it means {reply} would walk into checkmate.",
    "{Move} was better: it takes their {pawn} before it can queen.",
  ] },
  blocksIt: { group: "quiet", title: "It takes their best move away", says: "{Move} was better: it stops {reply}, which would {aim}.", proof: "Their best reply to your move isn't possible after the better one, and it had a point you can see.", or: [
    "{Move} was better: it stops {reply}.",
    "{Move} was better: it gets there before their {piece}, which would {aim}.",
    "{Move} was better: it gets there first, before {reply}.",
  ] },
  ready: { group: "quiet", title: "It's ready for their plan", says: "{Move} was better: it is ready for {reply}, which {aim}.", proof: "If you did nothing after their reply, they'd win it. After the better move they can't.", or: [
    "{Move} was better: it guards your {thing}, which {reply} goes after.",
  ] },
  threatens: { group: "quiet", title: "It makes a threat", says: "{Move} was better: it threatens to take their {thing}.", proof: "If they did nothing, your next move would win something, and it couldn't before.", or: [
    "{Move} was better: it threatens to take their {thing}, forking {pieces}.",
    "{Move} was better: it threatens to take their {thing}, with checkmate to follow.",
    "{Move} was better: it threatens {next}, forking {pieces}.",
    "{Move} was better: it threatens {next}, winning the {thing}.",
    "{Move} was better: it threatens {next}, with checkmate to follow.",
    "{Move} was better: it goes after their {thing}.",
    "{Move} was better: it threatens {next}, hitting their {piece}.",
  ] },
  tempo: { group: "quiet", title: "It wins time", says: "{Move} was better: it hits their {piece}, and {next} comes next, {aim}.", proof: "They have to move the piece it attacks, and your next move in the line has a point of its own.", or: [
    "{Move} was better: it hits their {piece}, then your {taker} takes their {thing}.",
    "{Move} was better: it hits their {piece}, then takes their {thing}.",
    "{Move} was better: it hits their {piece}, and {next} comes next.",
    "{Move} was better: it gains time: their {piece} has to move, and then your {taker} takes their {thing}.",
    "{Move} was better: it gains time: their {piece} has to move, and then {next} comes next.",
    "{Move} was better: it gains time: their {piece} has to move, and then {next} comes next, {aim}.",
    "{Move} was better: it clears the way to castle, which comes next.",
  ] },
  sentBack: { group: "quiet", title: "It drives a piece back", says: "{Move} was better: it chases their {piece} back to {square}.", proof: "It attacks the piece, and in the line the piece goes home or to the edge.", or: [
    "{Move} was better: it drives their {piece} to the edge, on {square}.",
  ] },
  denies: { group: "quiet", title: "It hits a piece before it can do something", says: "{Move} was better: it hits their {piece} before it can {aim}.", proof: "After your move that piece does it at once. After the better move it has to go elsewhere.", or: [
    "{Move} was better: it hits their {piece} before it can go to {square}, {aim}.",
  ] },
  prepares: { group: "quiet", title: "It prepares your next move", says: "{Move} was better: it gets ready for {next}, {aim}.", proof: "The next move was blocked, unsafe or out of reach before, and it has a point you can see.", or: [
    "{Move} was better: it prepares {next}, {aim}.",
    "{Move} was better: it prepares {next}.",
    "{Move} was better: it makes way for {next}, {aim}.",
    "{Move} was better: it makes way for {next}.",
    "{Move} was better: it gets ready to push on to {square}, {aim}.",
    "{Move} was better: it brings your {piece} to {square}, in the middle, if they take.",
  ] },
  offer: { group: "quiet", title: "They can't just take it", says: "{Move} was better: it works because if their {taker} takes it, {next} comes next, {aim}.", proof: "The move can be taken, and Stockfish's line has a strong answer.", or: [
    "{Move} was better: it works because if their {taker} takes back, {next} comes next, {aim}.",
    "{Move} was better: it works because if their {taker} takes it, your {piece} takes back, {aim}.",
    "{Move} was better: it works because if their {taker} takes back, your {piece} takes back, {aim}.",
    "{Move} was better: it works because if their {taker} takes back, your {piece} takes their {thing} next, {aim}.",
    "{Move} was better: it works because if their {taker} takes it, your {piece} takes their {thing} next, {aim}.",
  ] },
  swap: { group: "quiet", title: "A swap that suits you", says: "{Move} was better: it offers to swap {pieces}, which suits you when you're ahead.", proof: "You're at least two points ahead, or their piece is clearly the more active one.", or: [
    "{Move} was better: it offers your {piece} for their more active one on {square}.",
    "{Move} was better: it offers to swap {pieces}.",
  ] },
  safer: { group: "quiet", title: "It gets a piece out of trouble", says: "{Move} was better: it guards your {thing}, which they're after.", proof: "They're going after the piece, and the better move guards it, moves it away or keeps theirs out.", or: [
    "{Move} was better: it means {reply} doesn't come with check.",
    "{Move} was better: it means taking your {thing} would lose {prize}.",
    "{Move} was better: it leaves {square} free for your {piece}, to guard the {thing}.",
    "{Move} was better: it leaves {square} free for your {piece}, which needs it after {reply}.",
    "{Move} was better: it stops their {taker} taking your {thing}.",
    "{Move} was better: it gets your {piece} away from their {taker}.",
    "{Move} was better: it keeps their {taker} out of {square}.",
    "{Move} was better: it keeps the queens on.",
  ] },
  pawns: { group: "quiet", title: "It leaves the better pawns", says: "{Move} was better: it leaves them a weak pawn on {square}.", proof: "At the end of both lines the doubled, weak or passed pawns differ, and that explains the slip.", or: [
    "{Move} was better: it spares you a weak pawn on {square}.",
    "{Move} was better: it gives them doubled pawns on the {file}-file.",
    "{Move} was better: it leaves them with doubled pawns.",
    "{Move} was better: it spares you doubled pawns.",
    "{Move} was better: it lets your passed pawn run.",
    "{Move} was better: it holds up their passed pawn.",
    "{Move} was better: it keeps your pawns in the centre.",
    "{Move} was better: it stops them building a pawn centre.",
    "{Move} was better: it breaks up the pawns in front of their king.",
  ] },
  kingSafety: { group: "quiet", title: "King safety", says: "{Move} was better: it gets your king safe in time.", proof: "At the end of both lines one king is castled or covered, and in the other it isn't.", or: [
    "{Move} was better: it keeps their king in the middle.",
    "{Move} was better: it keeps the pawns in front of your king.",
    "{Move} was better: it leaves their king with fewer pawns in front.",
    "{Move} was better: it keeps the files by your king closed.",
    "{Move} was better: it opens a file towards their king.",
    "{Move} was better: it brings more pieces at their king.",
    "{Move} was better: it keeps their pieces away from your king.",
  ] },
  activity: { group: "quiet", title: "A better place for a piece", says: "{Move} was better: it gives your {piece} more room.", proof: "At the end of both lines a piece has an open file, a safe square or clearly more room.", or: [
    "{Move} was better: it keeps their {piece} short of squares.",
    "{Move} was better: it keeps your two bishops.",
    "{Move} was better: it takes away their two bishops.",
    "{Move} was better: it gets your {piece} to {square}, where no pawn can chase it.",
    "{Move} was better: it keeps your {piece} on {square}, where no pawn can chase it.",
    "{Move} was better: it gets your rook the {file}-file.",
    "{Move} was better: it keeps their rook off the {file}-file.",
    "{Move} was better: it gets your {piece} off the back row.",
    "{Move} was better: it keeps their {piece} at home.",
    "{Move} was better: it keeps their {piece} out of {square}.",
    "{Move} was better: it starts your king's walk to {square}.",
    "{Move} was better: it brings your king into the game.",
    "{Move} was better: it keeps their king out of the game.",
    "{Move} was better: it gets behind your {file}-pawn, ready to push it to {square}.",
  ] },
  letsThem: { group: "quiet", title: "It lets them do something useful", says: "That lets them play {reply}, {aim}.", proof: "It's their best reply to your move, it has a point you can see, and it isn't their best reply to the better move." },
  // Good habits: true and useful, said only when nothing above holds
  develop: { group: "habit", title: "Bring out a new piece", says: "{Move} was better: it brings out a new piece.", proof: "The better move takes a knight or bishop off the back row, and yours doesn't." },
  castle: { group: "habit", title: "Castle", says: "It was time to castle and get your king safe.", proof: "The better move is castling." },
  centre: { group: "habit", title: "Take space in the centre", says: "{Move} was better: it takes space in the centre.", proof: "The better move puts a pawn on one of the four middle squares." },
  breaks: { group: "habit", title: "Challenge a pawn", says: "{Move} was better: it challenges their {pawn}.", proof: "The better move is a pawn that attacks one of theirs." },
  file: { group: "habit", title: "A rook on an open file", says: "{Move} was better: it takes the open {file}-file.", proof: "No pawn is left on that file, and the rook wasn't on it." },
  attack: { group: "habit", title: "Go after something", says: "{Move} was better: it goes after their {thing}.", proof: "It attacks a piece it didn't attack before, and that piece is worth more or has no guard." },
  king: { group: "habit", title: "Use your king in the endgame", says: "{Move} was better: it brings your king into the game.", proof: "The queens are off, few pieces are left, and the king steps towards the middle." },
  level: { group: "level", title: "Nothing to point at", says: "{Move} was a little more accurate.", proof: "No other check holds." },
} as const satisfies Record<string, Phrase>;
export type PhraseId = keyof typeof PHRASES;
export interface Said { id: PhraseId; words: string; share: number }

const VALUE: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 };
const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
/** The sentence with its blanks filled. */
export function fill(id: PhraseId, blanks: Record<string, string>): string {
  return PHRASES[id].says.replace(/\{(\w+)\}/g, (_, key: string) => {
    const word = blanks[key] ?? blanks[key.toLowerCase()];
    if (word === undefined) throw new Error(`${id}: nothing for {${key}}`);
    return /^[A-Z]/.test(key) ? cap(word) : word;
  });
}
/** Whether these words are one of the idea's own sentences (what's in the blanks is the checks' business). */
export function fits(id: PhraseId, words: string): boolean {
  const { says, or = [] }: Phrase = PHRASES[id];
  return [says, ...or].some((form) => new RegExp(`^${form.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{(\w+)\}/g, "[^,]+?")}$`).test(words));
}
/** "knight to e5", "bishop taking on c6", "castling" */
function called(at: Chess, move: NormalMove): string {
  if (isCastling(at, move)) return "castling";
  return `${at.board.get(move.from)!.role} ${at.board.get(move.to) ? "taking on" : "to"} ${makeSquare(move.to)}`;
}
/** "e5 pawn", "knight on f3" (where it stood when you had to decide) */
const thing = (role: Role, square: number) => (role === "pawn" ? `${makeSquare(square)} pawn` : `${role} on ${makeSquare(square)}`);
const pair = (roles: Role[]) => (roles[0] === roles[1] ? `two ${roles[0]}s` : roles.join(" and "));

interface Case { haul: Haul; from?: number; f: Future; line: string }
/** The piece that falls in one line, for less than it's worth, and not in the other. */
function cases(before: Chess, f: Future, other: Future, line: string, side: "you" | "them", until: number): Case[] {
  const you = before.turn;
  const [winner, loser] = side === "you" ? [opposite(you), you] : [you, opposite(you)];
  const gone = fates(before, other).filter((t) => t.side === loser && t.ply <= until + 2);
  return hauls(f, winner, until).map((haul) => ({ haul, f, line, from: fates(before, f).find((t) => t.ply === haul.fall.ply)?.from }))
    .filter((c) => c.from !== undefined && !gone.some((t) => t.from === c.from));
}

/** The easy ideas: mate, or something that falls in one line and not in the other. */
export function easy(before: Chess, played: NormalMove, best: NormalMove, looks: Looks, plain = false): Said | undefined {
  const you = before.turn;
  const b = afterMove(before, best);
  const move = called(before, best);
  if (b.isCheckmate()) return { id: "mate", words: fill("mate", { move }), share: 2 };
  const { better, played: mine } = looks;
  if (!better || !mine) return undefined;
  const sign = you === "white" ? 1 : -1;
  const mate = (n: number | undefined) => (n === undefined ? 0 : n * sign);
  const worse = future(before, `${uci(played)} ${mine.line ?? ""}`);
  const good = future(before, `${uci(best)} ${better.line ?? ""}`);
  const reply = worse.moves[1];
  if (mate(mine.score.mate) < 0 && mate(better.score.mate) >= 0 && reply) {
    const id = mine.score.mate! * sign === -1 ? "mated" : "matedSoon";
    return { id, words: fill(id, { move: called(worse.at[1], reply) }), share: 2 };
  }
  const n = mate(better.score.mate);
  if (n > 0 && mate(mine.score.mate) <= 0 && n < 6) return { id: "mateSoon", words: fill("mateSoon", { n: ["", "two", "three", "four", "five", "six"][n], move }), share: 2 };
  // (how much of the slip a piece is worth: a pawn isn't why a move costs a rook)
  const down = better.score.cp === undefined || mine.score.cp === undefined ? undefined : sign * (better.score.cp - mine.score.cp);
  const when = settles(good, worse, you);
  const share = (net: number) => (down === undefined ? 1 : Math.min(1.2, (100 * net) / Math.max(down, 60)));
  const until = when ? when.ply : 3;
  const list = [
    ...(down !== undefined && down < 50 ? [] : cases(before, worse, good, uci(played) + " " + (mine.line ?? ""), "you", until)).map((c) => ({ ...c, side: "you" as const })),
    ...(down !== undefined && down < 50 ? [] : cases(before, good, worse, uci(best) + " " + (better.line ?? ""), "them", until)).map((c) => ({ ...c, side: "them" as const })),
  ].filter((c) => (when ? c.haul.net <= when.gap + 1 : false) && share(c.haul.net) >= 0.3);
  // what's taken on the spot, even when the line goes on to give something else back
  const now = (f: Future, other: Future, text: string, side: "you" | "them", take: NormalMove | undefined, ply: 0 | 1, net: number) => {
    const fall = f.falls.find((t) => t.ply === ply);
    if (!take || !fall || net < 1 || share(VALUE[fall.role]) < 0.3 || (down !== undefined && down < 50)) return;
    const from = fates(before, f).find((t) => t.ply === ply)?.from;
    // (still ahead once the taking stops)
    const kept = (side === "you" ? -1 : 1) * worth(f, you, ply + 3);
    if (from === undefined || kept < 1 || list.some((c) => c.from === from) || fates(before, other).some((t) => t.from === from && t.ply <= ply + 2)) return;
    const back = f.falls.find((t) => t.square === fall.square && t.ply === ply + 1);
    const paid = back && VALUE[fall.role] - net >= 0.5 ? back.role : undefined;
    // (two pieces for a rook: more than one sentence can say)
    if (paid && VALUE[paid] >= VALUE[fall.role]) return;
    list.push({ haul: { net, fall, ...(paid ? { paid } : {}) }, from, f, line: text, side });
  };
  if (!isCastling(before, best) && best.to !== played.to) now(good, worse, `${uci(best)} ${better.line ?? ""}`, "them", best, 0, before.board.get(best.to) ? exchangeGain(before, best) : 0);
  if (reply && !isCastling(worse.at[1], reply)) now(worse, good, `${uci(played)} ${mine.line ?? ""}`, "you", reply, 1, worse.at[1].board.get(reply.to) ? replyWins(before, played, worse.at[1], reply) : 0);
  // (nothing settled: what can simply be taken, and Stockfish takes it)
  if (!list.length && plain) {
    const spot = (f: Future, other: Future, text: string, side: "you" | "them", ply: 0 | 1, net: number) => {
      const fall = f.falls.find((t) => t.ply === ply);
      const from = fall && fates(before, f).find((t) => t.ply === ply)?.from;
      if (fall && from !== undefined && net >= VALUE[fall.role] && share(net) >= 0.3 && !fates(before, other).some((t) => t.from === from && t.ply <= ply + 2)) list.push({ haul: { net, fall }, from, f, line: text, side });
    };
    if (reply && !isCastling(worse.at[1], reply) && worse.at[1].board.get(reply.to)) spot(worse, good, `${uci(played)} ${mine.line ?? ""}`, "you", 1, replyWins(before, played, worse.at[1], reply));
    if (!isCastling(before, best) && best.to !== played.to && before.board.get(best.to)) spot(good, worse, `${uci(best)} ${better.line ?? ""}`, "them", 0, exchangeGain(before, best));
  }
  // (the most first; then what happens first)
  list.sort((x, y) => y.haul.net - x.haul.net || x.haul.fall.ply - y.haul.fall.ply);
  for (const c of list) {
    const said = c.side === "you" ? lost(before, played, c) : missed(before, best, c);
    if (said) return { ...said, share: share(c.haul.net) };
  }
  return undefined;
}

function lost(before: Chess, played: NormalMove, { haul: { fall, paid }, from, f, line }: Case): Omit<Said, "share"> | undefined {
  const say = (id: PhraseId, blanks: Record<string, string>) => ({ id, words: fill(id, blanks) });
  const it = thing(fall.role, from!);
  const a = f.at[1];
  if (paid) return fall.ply <= 2 ? say("badSwap", { piece: fall.role, paid }) : say("swapSoon", { piece: fall.role, paid, move: called(a, f.moves[1]) });
  if (fall.ply === 1) {
    const take = f.moves[1];
    const taker = a.board.get(take.from)!.role;
    const how = ideaOf(before, line, 1);
    if (fall.square === played.to) return say("unsafe", { piece: fall.role, square: makeSquare(fall.square), taker });
    const already = turned(before, a.turn);
    const could = already.isLegal(take) && exchangeGain(already, take) >= 1;
    if (how?.kind === "count") return say("outnumbered", { thing: it, count: countWords(how) });
    if (could) return say("hanging", { thing: it, taker });
    const mover = before.board.get(played.from)!;
    const guards = !isCastling(before, played) && attacks(mover, played.from, before.board.occupied).has(fall.square) && !attacks(mover, played.to, a.board.occupied).has(fall.square);
    if (guards) return say("unguarded", { guard: mover.role, thing: it, taker });
    return say("opened", { thing: it, taker });
  }
  const start = called(a, f.moves[1]);
  const how = ideaOf(before, line, fall.ply);
  return tactic(how, f, fall, "your") ?? say("lostSoon", { thing: fall.role === "pawn" && !fall.still ? "a pawn" : `your ${it}`, move: start });
}

function missed(before: Chess, best: NormalMove, { haul: { fall, paid }, from, f, line }: Case): Omit<Said, "share"> | undefined {
  const say = (id: PhraseId, blanks: Record<string, string>) => ({ id, words: fill(id, blanks) });
  const it = thing(fall.role, from!);
  const move = called(before, best);
  if (paid) return fall.ply === 0 ? say("goodSwap", { move, piece: fall.role, paid }) : undefined;
  if (fall.ply === 0) {
    const how = outnumberedAt(before, best);
    return how ? say("weakSpot", { thing: it, count: how }) : say("free", { thing: it, taker: before.board.get(best.from)!.role });
  }
  const how = ideaOf(before, line, fall.ply);
  return (fall.ply === 2 ? tactic(how, f, fall, "their") : undefined) ?? say("winSoon", { move, thing: fall.role === "pawn" && !fall.still ? "a pawn" : `their ${it}` });
}
function outnumberedAt(at: Chess, take: NormalMove): string | undefined {
  const how = outnumbered(at, take);
  return how && countWords(how);
}

/** A piece that goes by a tactic: which one, from the move that sets it up. */
function tactic(how: Tactic | undefined, f: Future, fall: Fall, whose: "your" | "their"): Omit<Said, "share"> | undefined {
  if (!how || fall.ply < 2) return undefined;
  const mine = whose === "your";
  const setup = fall.ply - 2;
  const move = called(f.at[setup], f.moves[setup]);
  // (said as what your move allows: only when it's their very next one)
  if (mine && setup !== 1) return undefined;
  const say = (id: PhraseId, blanks: Record<string, string>) => ({ id, words: fill(id, blanks) });
  const square = thing(fall.role, fall.square);
  switch (how.kind) {
    case "fork": return say(mine ? "forked" : "fork", { move, hits: pair(how.hits) });
    case "pin": return say(mine ? "pinned" : "pin", { move, piece: fall.role });
    case "skewer": return say(mine ? "skewered" : "skewer", { move, front: how.front, piece: fall.role });
    case "uncover": case "check": return say(mine ? "discovered" : "discovery", { move, thing: square });
    case "guard": return say(mine ? "guardTaken" : "takeGuard", { guard: how.guard, thing: square });
    case "trap": return say(mine ? "trapped" : "trap", { move, piece: fall.role });
    default: return undefined;
  }
}

/** What the better move does by any beginner's book, when yours doesn't. */
function habitOf(before: Chess, played: NormalMove, best: NormalMove, move: string): Omit<Said, "share"> | undefined {
  const say = (id: PhraseId, blanks: Record<string, string>) => ({ id, words: fill(id, blanks) });
  if (isCastling(before, best)) return say("castle", {});
  const you = before.turn;
  const b = afterMove(before, best);
  const role = before.board.get(best.from)!.role;
  const home = you === "white" ? 0 : 7;
  const out = (m: NormalMove) => ["knight", "bishop"].includes(before.board.get(m.from)!.role) && m.from >> 3 === home && m.to >> 3 !== home;
  const now = attacks(b.board.get(best.to)!, best.to, b.board.occupied).intersect(b.board[opposite(you)]);
  const was = attacks(before.board.get(best.from)!, best.from, before.board.occupied);
  const mine = turned(b, you);
  const target = [...now].filter((s) => !was.has(s) && b.board.get(s)!.role !== "king" && !(role === "pawn" && b.board.get(s)!.role === "pawn") && exchangeGain(mine, { from: best.to, to: s }) >= 1).sort((x, y) => exchangeGain(mine, { from: best.to, to: y }) - exchangeGain(mine, { from: best.to, to: x }))[0];
  if (target !== undefined && !b.isCheck() && !before.board.get(best.to)) return say("attack", { move, thing: thing(b.board.get(target)!.role, target) });
  if (out(best) && !out(played)) return say("develop", { move });
  if (role === "pawn" && !before.board.get(best.to)) {
    const met = [...now].find((s) => b.board.get(s)!.role === "pawn");
    if (met !== undefined) return say("breaks", { move, pawn: thing("pawn", met) });
    if ([27, 28, 35, 36].includes(best.to)) return say("centre", { move });
  }
  if (role === "rook" && (best.from & 7) !== (best.to & 7) && ![...b.board.pawn].some((q) => (q & 7) === (best.to & 7))) return say("file", { move, file: "abcdefgh"[best.to & 7] });
  const far = (s: number) => Math.max(Math.abs((s & 7) - 3.5), Math.abs((s >> 3) - 3.5));
  if (role === "king" && before.board.queen.isEmpty() && before.board.occupied.diff(before.board.pawn).size() <= 6 && far(best.to) < far(best.from)) return say("king", { move });
  return undefined;
}

/** Which quiet idea a reason belongs to. */
export function quietId(r: Reason): PhraseId | undefined {
  const w = r.words;
  switch (r.kind) {
    case "prevents": return /^means|before it can queen/.test(w) ? "stopsIt" : "blocksIt";
    case "plan": return "ready";
    case "threat": return "threatens";
    case "prepares": return "prepares";
    case "chases": return /swap/.test(w) ? "swap" : "threatens";
    case "next": return /^hits/.test(w) ? "tempo" : "prepares";
    case "taken": return "offer";
    case "gain": return /^(gains time|clears)/.test(w) ? "tempo" : /^(chases|drives)/.test(w) ? "sentBack" : /^hits/.test(w) ? "denies" : /^offers/.test(w) ? "swap" : /^(stops|gets there)/.test(w) ? "blocksIt" : "prepares";
    case "room": return /doubled|breaks up/.test(w) ? "pawns" : /king's walk|behind/.test(w) ? "activity" : "safer";
    case "ledger": return ["castled", "shield", "kingFile", "kingHeat"].includes(r.term!) ? "kingSafety" : ["isolated", "backward", "doubled", "farPassed", "centre"].includes(r.term!) ? "pawns" : "activity";
    default: return undefined;
  }
}
/** The one idea to say about a slip: an easy one when something falls, else the strongest quiet one. */
export function phrase(before: Chess, played: NormalMove, best: NormalMove, looks: Looks): Said {
  const first = easy(before, played, best, looks);
  if (first) return first;
  const move = called(before, best);
  const why = reasons(before, played, best, looks);
  const a = afterMove(before, played);
  const reply = parseUci((looks.played?.line ?? "").split(" ")[0]) as NormalMove | undefined;
  const legal = reply && a.isLegal(reply) ? reply : undefined;
  // (material by the count at the end, when no single piece tells it)
  const taken = easy(before, played, best, looks, true);
  if (taken) return taken;
  const count = why.find((r) => r.kind === "wins" || r.kind === "falls");
  if (count && count.share >= 0.5) {
    const what = /^(?:wins|doesn't cost you|keeps) (.*?)(?: a few moves on| with .*| by .*|, .*)?$/.exec(count.words)?.[1];
    if (what && count.kind === "wins") return { id: "winSoon", words: fill("winSoon", { move, thing: what }), share: count.share };
    if (what && legal) return { id: "lostSoon", words: fill("lostSoon", { thing: what, move: called(a, legal) }), share: count.share };
  }
  for (const r of why) {
    const id = quietId(r);
    if (!id || r.share < (r.kind === "ledger" ? 0.5 : 0.6)) continue;
    const words = `${cap(move)} was better: it ${r.words}.`;
    // (nothing outside the phrasebook)
    if (fits(id, words)) return { id, words, share: r.share };
  }
  // the one that falls whichever you play
  const [good, worse] = [future(before, `${uci(best)} ${looks.better?.line ?? ""}`), future(before, `${uci(played)} ${looks.played?.line ?? ""}`)];
  for (const { fall } of hauls(worse, opposite(before.turn), 4)) {
    const from = fates(before, worse).find((t) => t.ply === fall.ply)?.from;
    if (from === undefined || !fates(before, good).some((t) => t.from === from)) continue;
    const words = withFuture(`You left your ${fall.role === "pawn" ? `${makeSquare(from)} pawn` : fall.role} hanging.`, before, played, best, looks);
    if (/falls either way.*nothing overall/.test(words)) return { id: "either", words, share: 0.5 };
  }
  if (legal && !isCastling(a, legal) && (looks.better?.line ?? "").split(" ")[0] !== uci(legal)) {
    const aim = purpose(a, legal);
    if (aim) return { id: "letsThem", words: fill("letsThem", { reply: called(a, legal), aim: theirs(aim) }), share: 0.5 };
  }
  const [role, other] = [before.board.get(best.from)!.role, before.board.get(played.from)!.role];
  if (best.to === played.to && before.board.get(best.to) && role !== other && !isCastling(before, best)) return { id: "retake", words: fill("retake", { piece: role }), share: 0.4 };
  const habit = habitOf(before, played, best, move);
  if (habit) return { ...habit, share: 0.3 };
  return { id: "level", words: fill("level", { move }), share: 0 };
}

const uci = (m: NormalMove) => `${makeSquare(m.from)}${makeSquare(m.to)}${m.promotion ? { knight: "n", bishop: "b", rook: "r", queen: "q", pawn: "", king: "" }[m.promotion] : ""}`;
