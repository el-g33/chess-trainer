// The phrasebook: every idea the coach can give for a slip, each with one
// sentence (blanks for the pieces and squares) and one check on the board and
// Stockfish's lines that has to hold before it may be said. What the coach says
// about your own slips in a review comes from here (`slipSays`). The easy ideas (something falls, or mate) are
// checked here; the quiet ones come from `reasons` in futures.ts. Pure.

import { attacks, between } from "chessops/attacks";
import type { Chess } from "chessops/chess";
import { SquareSet } from "chessops/squareSet";
import type { Color, NormalMove, Role } from "chessops/types";
import { makeSquare, opposite, parseUci } from "chessops/util";

import { afterMove, isCastling } from "./coach";
import { type Fall, type Future, type Haul, type Looks, type Reason, castled, fates, future, hauls, looksAt, purpose, reasons, settles, theirs, turned, withFuture, worth } from "./futures";
import { winningChance } from "./review";
import { exchangeGain, forkOf, replyWins } from "./tactics";
import { type Idea as Tactic, countWords, hitsPinned, ideaOf, outnumbered } from "./winIdea";

export type Group = "lost" | "missed" | "quiet" | "habit" | "turn" | "level";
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
  badSwap: { group: "lost", title: "A bad trade", says: "That gives up your {piece} for their {paid}.", proof: "Counting every capture on that square, you give up more than you get.", or: [
    "That loses the exchange: your rook for their {paid}.",
  ] },
  forked: { group: "lost", title: "You allowed a fork", says: "That allows {move}, forking your {hits}.", proof: "In Stockfish's line that move hits both pieces, and the same piece then takes one." },
  pinned: { group: "lost", title: "You allowed a pin", says: "That allows {move}, pinning your {piece} to your king.", proof: "The piece can't move without exposing the king, and the line then takes it.", or: [
    "That allows {move}, going after your {piece}, which is pinned to your {behind}.",
  ] },
  skewered: { group: "lost", title: "You allowed a skewer", says: "That allows {move}, skewering your {front} and the {piece} behind it.", proof: "The piece in front has to move, and the line takes the one behind." },
  discovered: { group: "lost", title: "You allowed a discovered attack", says: "That allows {move}, a discovered attack on your {thing}.", proof: "One piece moves away, and the piece behind it takes yours." },
  guardTaken: { group: "lost", title: "They can remove the defender", says: "They can remove the defender: take the {guard} that guards your {thing}, then win it.", proof: "The line takes the guard first and then the piece, which was safe until then." },
  trapped: { group: "lost", title: "A piece gets trapped", says: "That lets them trap your {piece} with {move}.", proof: "Every square it could move to loses it as well, and the line takes it." },
  lostSoon: { group: "lost", title: "It falls a few moves on", says: "That loses {thing} a few moves on, starting with {move}.", proof: "It falls in the line after your move, and not in the line after the better one." },
  swapSoon: { group: "lost", title: "A bad trade a few moves on", says: "That loses your {piece} for a {paid} a few moves on, starting with {move}.", proof: "As above, but the captures come later in the line.", or: [
    "That loses the exchange a few moves on, starting with {move}: your rook for a {paid}.",
  ] },
  either: { group: "lost", title: "It falls whichever you play", says: "Your {thing} falls either way, but {move} wins their {back} back, so you lose nothing overall.", proof: "It falls in both lines, and only the better one wins something back." },
  // What you missed
  mate: { group: "missed", title: "You missed checkmate", says: "{Move} was checkmate.", proof: "The better move is checkmate on the board." },
  mateSoon: { group: "missed", title: "You missed a forced mate", says: "You could have forced checkmate in {n}, starting with {move}.", proof: "Stockfish sees a forced mate after the better move, and none after yours." },
  free: { group: "missed", title: "You missed a free piece", says: "Their {thing} was free: your {taker} could take it.", proof: "The better move takes it and they can't win anything back. Yours doesn't take it." },
  weakSpot: { group: "missed", title: "You had more attackers than they had guards", says: "Their {thing} was {count}, so you could win it.", proof: "The better move takes it, and more of your pieces reach that square than theirs." },
  goodSwap: { group: "missed", title: "You missed a good trade", says: "{Move} would have won their {piece} for your {paid}.", proof: "Counting every capture on that square, you get more than you give.", or: [
    "{Move} would have won the exchange: their rook for your {paid}.",
  ] },
  fork: { group: "missed", title: "You missed a fork", says: "{Move} would have forked their {hits}.", proof: "The move hits both, and in Stockfish's line the same piece then takes one." },
  pin: { group: "missed", title: "You missed a pin", says: "{Move} would have pinned their {piece} to their king, and won it.", proof: "The piece can't move without exposing the king, and the line then takes it.", or: [
    "{Move} would have won their {piece}, which is pinned to their {behind}.",
  ] },
  skewer: { group: "missed", title: "You missed a skewer", says: "{Move} would have skewered their {front} and the {piece} behind it.", proof: "The piece in front has to move, and the line takes the one behind." },
  discovery: { group: "missed", title: "You missed a discovered attack", says: "{Move} would have been a discovered attack on their {thing}.", proof: "One piece moves away, and the piece behind it takes theirs." },
  takeGuard: { group: "missed", title: "You could remove the defender", says: "You could have removed the defender: the {guard} that guards their {thing}.", proof: "The line takes the guard first and then the piece, which was safe until then." },
  trap: { group: "missed", title: "You missed trapping a piece", says: "{Move} would have trapped their {piece}.", proof: "Every square it could move to loses it as well, and the line takes it." },
  winSoon: { group: "missed", title: "You could have won something a few moves on", says: "{Move} would have won {thing} a few moves on.", proof: "It falls in the line after the better move, and not in the line after yours." },
  retake: { group: "missed", title: "You recaptured with the wrong piece", says: "Better to take with the {piece}.", proof: "Both moves take on the same square, with different pieces." },
  // Quiet moves: nothing falls at once
  stopsIt: { group: "quiet", title: "Their best reply no longer works", says: "{Move} was better: it means {reply} would lose {prize}.", proof: "Stockfish plays their reply to your move against the better move instead, and it loses something.", or: [
    "{Move} was better: it means {reply} would walk into checkmate.",
    "{Move} was better: it takes their {pawn} before it can queen.",
  ] },
  covers: { group: "quiet", title: "It guards the square they need", says: "{Move} was better: it guards {square}, so {reply} no longer works.", proof: "Their best reply to your move goes to that square. After the better move Stockfish simply takes there, and it's no good for them.", or: [
    "{Move} was better: it guards {square}, so {reply} check no longer works.",
    "{Move} was better: it guards {square}, so {reply} no longer wins your {thing}.",
    "{Move} was better: it guards {square}, so {reply} check no longer wins your {thing}.",
  ] },
  blocksIt: { group: "quiet", title: "Prophylaxis: it stops their best move", says: "{Move} was better: it stops {reply}, which would {aim}.", proof: "Their best reply to your move isn't possible after the better one, and it had a point you can see.", or: [
    "{Move} was the prophylactic move: it stops {reply}, which would {aim}.",
    "{Move} was the prophylactic move: it stops {reply}.",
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
  tempo: { group: "quiet", title: "It gains a tempo", says: "{Move} was better: it hits their {piece}, and {next} comes next, {aim}.", proof: "They have to move the piece it attacks, and your next move in the line has a point of its own.", or: [
    "{Move} was better: it hits their {piece}, then your {taker} takes their {thing}.",
    "{Move} was better: it hits their {piece}, then takes their {thing}.",
    "{Move} was better: it hits their {piece}, and {next} comes next.",
    "{Move} was better: it gains a tempo: their {piece} has to move, and then your {taker} takes their {thing}.",
    "{Move} was better: it gains a tempo: their {piece} has to move, and then {next} comes next.",
    "{Move} was better: it gains a tempo: their {piece} has to move, and then {next} comes next, {aim}.",
    "{Move} was better: it gains a tempo by chasing their {piece}.",
    "{Move} was better: it clears the way to castle, which comes next.",
  ] },
  sentBack: { group: "quiet", title: "It drives a piece back", says: "{Move} was better: it chases their {piece} back to {square}.", proof: "It attacks the piece, and in the line the piece goes home or to the edge.", or: [
    "{Move} was better: it drives their {piece} to the rim, on {square}.",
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
    "{Move} was better: it brings your {piece} to {square}, in the centre, if they take.",
  ] },
  offer: { group: "quiet", title: "They can't just take it", says: "{Move} was better: it works because if their {taker} takes it, {next} comes next, {aim}.", proof: "The move can be taken, and Stockfish's line has a strong answer.", or: [
    "{Move} was better: it works because if their {taker} takes back, {next} comes next, {aim}.",
    "{Move} was better: it works because if their {taker} takes it, your {piece} takes back, {aim}.",
    "{Move} was better: it works because if their {taker} takes back, your {piece} takes back, {aim}.",
    "{Move} was better: it works because if their {taker} takes back, your {piece} takes their {thing} next, {aim}.",
    "{Move} was better: it works because if their {taker} takes it, your {piece} takes their {thing} next, {aim}.",
  ] },
  swap: { group: "quiet", title: "A trade that suits you", says: "{Move} was better: it offers to trade {pieces}, which suits you when you're ahead.", proof: "You're at least two points ahead, or their piece is clearly the more active one.", or: [
    "{Move} was better: it offers your {piece} for their more active one on {square}.",
    "{Move} was better: it offers to trade {pieces}.",
  ] },
  safer: { group: "quiet", title: "It gets a piece out of trouble", says: "{Move} was better: it guards your {thing}, which they're after.", proof: "They're going after the piece, and the better move guards it, moves it away or keeps theirs out.", or: [
    "{Move} was better: it means {reply} won't come with check.",
    "{Move} was better: it means taking your {thing} would lose {prize}.",
    "{Move} was better: it leaves {square} free for your {piece}, to guard the {thing}.",
    "{Move} was better: it leaves {square} free for your {piece}, which needs it after {reply}.",
    "{Move} was better: it stops their {taker} taking your {thing}.",
    "{Move} was better: it gets your {piece} away from their {taker}.",
    "{Move} was better: it keeps their {taker} out of {square}.",
    "{Move} was better: it keeps the queens on.",
  ] },
  pawns: { group: "quiet", title: "The better pawn structure", says: "{Move} was better: it leaves them an isolated pawn on {square}.", proof: "At the end of both lines the doubled, weak or passed pawns differ, and that explains the slip.", or: [
    "{Move} was better: it leaves them a backward pawn on {square}.",
    "{Move} was better: it spares you an isolated pawn on {square}.",
    "{Move} was better: it spares you a backward pawn on {square}.",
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
    "{Move} was better: it keeps their king in the centre.",
    "{Move} was better: it keeps the pawns in front of your king.",
    "{Move} was better: it leaves their king with fewer pawns in front.",
    "{Move} was better: it keeps the files by your king closed.",
    "{Move} was better: it opens a file towards their king.",
    "{Move} was better: it brings more pieces at their king.",
    "{Move} was better: it keeps their pieces away from your king.",
  ] },
  activity: { group: "quiet", title: "A more active piece", says: "{Move} was better: it makes your {piece} more active.", proof: "At the end of both lines a piece has an open file, a safe square or clearly more room.", or: [
    "{Move} was better: it keeps their {piece} passive.",
    "{Move} was better: it keeps your bishop pair.",
    "{Move} was better: it takes away their bishop pair.",
    "{Move} was better: it gets your {piece} to {square}, an outpost no pawn can chase it from.",
    "{Move} was better: it keeps your {piece} on {square}, an outpost no pawn can chase it from.",
    "{Move} was better: it gets your rook the {file}-file.",
    "{Move} was better: it keeps their rook off the {file}-file.",
    "{Move} was better: it gets your {piece} off the back rank.",
    "{Move} was better: it keeps their {piece} at home.",
    "{Move} was better: it keeps their {piece} out of {square}.",
    "{Move} was better: it starts your king's walk to {square}.",
    "{Move} was better: it brings your king into the game.",
    "{Move} was better: it keeps their king out of the game.",
    "{Move} was better: it gets behind your {file}-pawn, ready to push it to {square}.",
  ] },
  letsThem: { group: "quiet", title: "It lets them do something useful", says: "That lets them play {reply}, {aim}.", proof: "It's their best reply to your move, it has a point you can see, and it isn't their best reply to the better move." },
  leaves: { group: "quiet", title: "It leaves a key square", says: "Your {piece} guarded {square}. Now {reply} can come, {aim}.", proof: "The piece you moved guarded that square and nothing of yours guards it as well now, their move there comes in Stockfish's line, it goes after something, and it doesn't come as soon after the better move." },
  weakness: { group: "quiet", title: "A lasting weakness", says: "That leaves a hole on {square}: no pawn of yours can ever guard it now.", proof: "Your move makes the weakness, and the better move doesn't.", or: [
    "That opens the {file}-file in front of your king.",
    "That leaves a hole on {square}, right in front of your king.",
    "That loosens the pawns in front of your king.",
    "That leaves your {pawn} isolated.",
    "That doubles your pawns on the {file}-file.",
    "That leaves your {pawn} backward.",
    "That brings your queen out early.",
    "That leaves your king in the centre.",
    "That moves your {piece} again before the others are developed.",
    "That blocks your {pawn}.",
    "That puts your knight on the edge.",
  ] },
  withTempo: { group: "quiet", title: "It develops with tempo", says: "{Move} was better: it develops your {piece} with tempo, hitting their {target}.", proof: "The piece leaves its starting square and makes a threat they have to answer: it attacks a piece it could win.", or: [
    "{Move} was better: it develops your {piece} with check, so they have to answer it.",
  ] },
  letTempo: { group: "quiet", title: "It lets them develop with tempo", says: "That lets them develop with tempo: {reply} hits your {piece}.", proof: "Their best reply brings out a knight or bishop and attacks a piece it could win, and it isn't their best reply to the better move.", or: [
    "That lets them develop with tempo: {reply} comes with check.",
  ] },
  lostTempo: { group: "quiet", title: "It loses a tempo", says: "That loses a tempo: it makes no threat, so they get a free move.", proof: "Stockfish scores your move little better than passing, and it's a slow one: a piece moved again, a retreat, or a small push at the side.", or: [
    "That loses a tempo. {Move} develops your {piece}.",
    "That loses a tempo. {Move} takes space in the centre.",
    "That loses a tempo. {Move} is the pawn break, challenging their {pawn}.",
    "That loses a tempo. {Move} takes the open {file}-file.",
    "That loses a tempo. {Move} goes after their {thing}.",
    "That loses a tempo. {Move} brings your king into the game.",
    "That loses a tempo. It was time to castle and get your king safe.",
  ] },
  window: { group: "quiet", title: "The moment for a pawn break", says: "It was the moment for {move}, the pawn break. Now {reply} stops it.", proof: "The better move is a pawn break, and after their best reply to your move it can't be played, or it loses a pawn." },
  linedUp: { group: "quiet", title: "It walks into a line", says: "That lines your {piece} up with their {slider}, so your {blocker} is now pinned.", proof: "One piece stands between them, it wasn't so before your move, and Stockfish's line uses it.", or: [
    "That lines your {piece} up with their {slider}, with only their {blocker} in between.",
  ] },
  freesThem: { group: "quiet", title: "It lets them untangle", says: "That gives them time to castle.", proof: "It's their best reply to your move. The better move stops it, or gives them something else to see to first.", or: [
    "That lets them trade {pieces}, which eases their cramped position.",
  ] },
  pins: { group: "quiet", title: "It pins a piece", says: "{Move} was better: it pins their {piece} to the {front}.", proof: "The piece it attacks can't move without exposing the one behind it." },
  noCastle: { group: "quiet", title: "It stops them castling", says: "{Move} was better: it stops them castling.", proof: "They could castle after your move, and can't after the better one." },
  guards: { group: "quiet", title: "It guards something", says: "{Move} was better: it guards your {thing}.", proof: "The piece is under attack or short of guards, and the better move adds one.", or: [
    "{Move} was better: it guards your {thing} from their {taker}.",
    "{Move} was better: it backs up your {thing}.",
  ] },
  helps: { group: "quiet", title: "It makes room for another piece", says: "{Move} was better: it opens the way for your {piece}.", proof: "The piece behind it can move out now, and in Stockfish's line it does.", or: [
    "{Move} was better: it opens a line for your {piece}.",
    "{Move} was better: it clears the way for you to castle.",
    "{Move} was better: it makes room for your {piece} to come to {square}.",
  ] },
  joins: { group: "quiet", title: "It joins an attack", says: "{Move} was better: it joins the {piece} in attacking {square}.", proof: "Another of your pieces already attacks that square, and something of theirs stands on it.", or: [
    "{Move} was better: it leans on their {pawn}.",
    "{Move} was better: it joins in against their king.",
  ] },
  // Good habits: true and useful, said only when nothing above holds
  develop: { group: "habit", title: "Develop a piece", says: "{Move} was better: it develops your {piece}.", proof: "The better move takes a knight or bishop off the back rank, and yours doesn't." },
  castle: { group: "habit", title: "Castle", says: "It was time to castle and get your king safe.", proof: "The better move is castling." },
  centre: { group: "habit", title: "Take space in the centre", says: "{Move} was better: it takes space in the centre.", proof: "The better move puts a pawn on one of the four middle squares." },
  breaks: { group: "habit", title: "A pawn break", says: "{Move} was better: it's the pawn break, challenging their {pawn}.", proof: "The better move is a pawn that attacks one of theirs." },
  file: { group: "habit", title: "A rook on an open file", says: "{Move} was better: it takes the open {file}-file.", proof: "No pawn is left on that file, and the rook wasn't on it." },
  attack: { group: "habit", title: "Go after something", says: "{Move} was better: it goes after their {thing}.", proof: "It attacks a piece it didn't attack before, and that piece is worth more or has no guard." },
  king: { group: "habit", title: "Use your king in the endgame", says: "{Move} was better: it brings your king into the game.", proof: "The queens are off, few pieces are left, and the king steps towards the middle." },
  turned: { group: "turn", title: "The moment the game turned", says: "{Move} kept you winning. Now they're back in it.", proof: "Nothing above holds, and Stockfish's score drops by a lot: from winning to not.", or: [
    "{Move} kept the game level. Now they're on top.",
    "{Move} kept you ahead. Now they're on top.",
    "{Move} gave you the better chances. Now it's level.",
    "{Move} kept you in the game.",
    "{Move} kept a bigger advantage.",
  ] },
  level: { group: "level", title: "Nothing to point at", says: "{Move} was a little more accurate.", proof: "No other check holds, and the slip changes little." },
} as const satisfies Record<string, Phrase>;
export type PhraseId = keyof typeof PHRASES;
/** `cause`: the piece it's about, when one falls: where it stood, and when and where it's taken in the line. */
export interface Cause { ply: number; role: Role; square: number; from: number; paid?: Role }
export interface Said { id: PhraseId; words: string; share: number; cause?: Cause }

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
export function called(at: Chess, move: NormalMove): string {
  if (isCastling(at, move)) return "castling";
  return `${at.board.get(move.from)!.role} ${at.board.get(move.to) ? "taking on" : "to"} ${makeSquare(move.to)}`;
}
/** "e5 pawn", "knight on f3" (where it stood when you had to decide) */
export const thing = (role: Role, square: number) => (role === "pawn" ? `${makeSquare(square)} pawn` : `${role} on ${makeSquare(square)}`);
const pair = (roles: Role[]) => (roles[0] === roles[1] ? `two ${roles[0]}s` : roles.join(" and "));

interface Case { haul: Haul; from?: number; f: Future; line: string }
/** The piece that falls in one line, for less than it's worth, and not in the other. */
function cases(before: Chess, f: Future, other: Future, line: string, side: "you" | "them", until: number): Case[] {
  const you = before.turn;
  const [winner, loser] = side === "you" ? [opposite(you), you] : [you, opposite(you)];
  // (swapped for as much in the other line: a trade, not the same loss)
  const traded = (t: Fall) => other.falls.some((x) => x.side === winner && x.square === t.square && Math.abs(x.ply - t.ply) === 1 && VALUE[x.role] >= VALUE[t.role]);
  const gone = fates(before, other).filter((t) => t.side === loser && t.ply <= until + 2 && !traded(t));
  return hauls(f, winner, until).map((haul) => ({ haul, f, line, from: fates(before, f).find((t) => t.ply === haul.fall.ply)?.from }))
    .filter((c) => c.from !== undefined && !gone.some((t) => t.from === c.from));
}

/** Did the score drop by anything like a piece? (With one side already winning by a mile, it needn't.) */
function costsPiece({ better, played }: Looks): boolean {
  const [was, is] = [better?.score.cp, played?.score.cp];
  return was === undefined || is === undefined || Math.min(Math.abs(was), Math.abs(is)) >= 400 || Math.abs(was - is) >= 120;
}

/** A bishop or knight that goes for a pawn later on, and costs a good deal less than that: more comes back for it
 *  (another pawn, an attack), so it's given up, not lost. */
function givenUp(h: Haul, f: Future, { better, played }: Looks): boolean {
  const [was, is] = [better?.score.cp, played?.score.cp];
  if (h.paid !== "pawn" || !["knight", "bishop"].includes(h.fall.role) || h.fall.ply <= 2 || was === undefined || is === undefined) return false;
  // (a second pawn taken back on that square as the line ends, where the count stops)
  const last = f.moves.length - 1;
  const more = last >= f.end && last > h.fall.ply && f.moves[last].to === h.fall.square && f.at[last].turn === h.fall.side && f.at[last].board.get(h.fall.square)?.role === "pawn" && exchangeGain(f.at[last], f.moves[last]) >= 1;
  return more || (Math.min(Math.abs(was), Math.abs(is)) < 400 && Math.abs(was - is) < 75 * h.net);
}

/** The captures a count could mean: "your d4 pawn", "their bishop", "a piece". */
function countedFalls(f: Future, side: Color, what = ""): Fall[] {
  const [, on, role, piece] = /^(?:your|their) (?:([a-h][1-8]) )?(pawn|knight|bishop|rook|queen)|^a (piece|pawn)$/.exec(what) ?? [];
  return f.falls.filter((t) => t.side === side && (piece ? (piece === "pawn" ? t.role === "pawn" : ["knight", "bishop"].includes(t.role)) : t.role === role && (!on || makeSquare(t.square) === on)));
}
/** ...the one it names is taken back on the same square, like for like: a trade, not a loss. */
function tradedOff(f: Future, side: Color, what?: string): boolean {
  const [fall, more] = /^(your|their) /.test(what ?? "") ? countedFalls(f, side, what) : [];
  if (!fall || more) return false;
  const back = [1, 3, 5].map((n) => fall.ply + n).find((i) => f.moves[i]?.to === fall.square && f.at[i].board.get(fall.square)?.color === opposite(side));
  return back !== undefined && Math.abs(VALUE[f.at[back].board.get(fall.square)!.role] - VALUE[fall.role]) < 1;
}

/** The piece a count names, when it's taken at that very move (`ply`) and nothing like it falls later: what it comes to on that square. */
export function atThatMoment(f: Future, side: Color, ply: 0 | 1, what: string | undefined): Haul | undefined {
  const on = /^(?:your|their) ([a-h][1-8]) pawn/.exec(what ?? "")?.[1];
  const all = countedFalls(f, side, what);
  if (all[0]?.ply !== ply || (all.length > 1 && !on)) return undefined;
  const fall = all[0];
  const back = f.falls.find((t) => t.side !== side && t.square === fall.square && t.ply > ply && t.ply <= ply + 5);
  return { fall, net: VALUE[fall.role] - (back ? VALUE[back.role] : 0), ...(back ? { paid: back.role } : {}) };
}

/** What the winning side gave up for it a move earlier: the piece whose discovered attack this is, taken where it went. */
function decoy({ haul: { fall }, f, line }: Case): number {
  const given = f.falls.find((t) => t.ply === fall.ply - 1 && t.side !== fall.side && t.square === f.moves[fall.ply - 2]?.to);
  return given && ideaOf(f.at[0], line, fall.ply)?.kind === "uncover" ? VALUE[given.role] : 0;
}

/** The easy ideas: mate, or something that falls in one line and not in the other. (`mine`: only what your own move lost) */
export function easy(before: Chess, played: NormalMove, best: NormalMove, looks: Looks, plain = false, mine = false): Said | undefined {
  const you = before.turn;
  const b = afterMove(before, best);
  const move = called(before, best);
  if (b.isCheckmate() && !mine) return { id: "mate", words: fill("mate", { move }), share: 2 };
  const { better, played: now } = looks;
  if (!better || !now) return undefined;
  const sign = you === "white" ? 1 : -1;
  const mate = (n: number | undefined) => (n === undefined ? 0 : n * sign);
  const worse = future(before, `${uci(played)} ${now.line ?? ""}`);
  const good = future(before, `${uci(best)} ${better.line ?? ""}`);
  const reply = worse.moves[1];
  if (mate(now.score.mate) < 0 && mate(better.score.mate) >= 0 && reply) {
    const id = now.score.mate! * sign === -1 ? "mated" : "matedSoon";
    return { id, words: fill(id, { move: called(worse.at[1], reply) }), share: 2 };
  }
  const n = mate(better.score.mate);
  if (!mine && n > 0 && mate(now.score.mate) <= 0 && n < 6) return { id: "mateSoon", words: fill("mateSoon", { n: ["", "two", "three", "four", "five", "six"][n], move }), share: 2 };
  // (how much of the slip a piece is worth: a pawn isn't why a move costs a rook)
  const down = better.score.cp === undefined || now.score.cp === undefined ? undefined : sign * (better.score.cp - now.score.cp);
  // (a line that ends early never settles: the count at the end will do, when it's a clear one)
  const ends = worth(good, you, good.end) - worth(worse, you, worse.end);
  const when = settles(good, worse, you) ?? (plain && ends >= 1 ? { ply: 8, gap: ends } : undefined);
  const share = (net: number) => (down === undefined ? 1 : Math.min(1.2, (100 * net) / Math.max(down, 60)));
  const until = when ? when.ply : 3;
  // (a piece that costs far less than a piece is worth comes back later in the line: that's a trade, not a loss)
  const real = (h: Haul, f: Future) => (h.net < 2.5 || h.fall.ply <= 1 || costsPiece(looks)) && !givenUp(h, f, looks);
  const least = plain && (down === undefined || down >= 150) ? 0.2 : 0.3;
  const list = [
    ...(down !== undefined && down < 50 ? [] : cases(before, worse, good, uci(played) + " " + (now.line ?? ""), "you", until)).map((c) => ({ ...c, side: "you" as const })),
    ...(down !== undefined && down < 50 ? [] : cases(before, good, worse, uci(best) + " " + (better.line ?? ""), "them", until)).map((c) => ({ ...c, side: "them" as const })),
  ].filter((c) => (when ? c.haul.net - decoy(c) <= when.gap + 1 : false) && share(c.haul.net) >= least && real(c.haul, c.f));
  // what's taken on the spot, even when the line goes on to give something else back
  const onTheSpot = (f: Future, other: Future, text: string, side: "you" | "them", take: NormalMove | undefined, ply: 0 | 1, net: number) => {
    const fall = f.falls.find((t) => t.ply === ply);
    if (!take || !fall || net < 1 || share(VALUE[fall.role]) < least || (down !== undefined && down < 50)) return;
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
  if (!isCastling(before, best) && best.to !== played.to) onTheSpot(good, worse, `${uci(best)} ${better.line ?? ""}`, "them", best, 0, before.board.get(best.to) ? exchangeGain(before, best) : 0);
  if (reply && !isCastling(worse.at[1], reply)) onTheSpot(worse, good, `${uci(played)} ${now.line ?? ""}`, "you", reply, 1, worse.at[1].board.get(reply.to) ? replyWins(before, played, worse.at[1], reply) : 0);
  // (nothing settled: what can simply be taken, and Stockfish takes it)
  if (!list.length && plain) {
    const spot = (f: Future, other: Future, text: string, side: "you" | "them", ply: 0 | 1, net: number) => {
      const fall = f.falls.find((t) => t.ply === ply);
      const from = fall && fates(before, f).find((t) => t.ply === ply)?.from;
      if (fall && from !== undefined && net >= VALUE[fall.role] && share(net) >= least && !fates(before, other).some((t) => t.from === from && t.ply <= ply + 2)) list.push({ haul: { net, fall }, from, f, line: text, side });
    };
    if (reply && !isCastling(worse.at[1], reply) && worse.at[1].board.get(reply.to)) spot(worse, good, `${uci(played)} ${now.line ?? ""}`, "you", 1, replyWins(before, played, worse.at[1], reply));
    if (!isCastling(before, best) && best.to !== played.to && before.board.get(best.to)) spot(good, worse, `${uci(best)} ${better.line ?? ""}`, "them", 0, exchangeGain(before, best));
  }
  // A piece that's pinned already, and the move that goes after it: said before what the line gives up elsewhere because of it
  if (down === undefined || down >= 120) {
    const least = (gain: number) => !list.some((c) => c.haul.net > gain + 1.5) && share(gain) >= 0.2;
    const hit = reply && hitsPinned(worse.at[1], reply);
    if (hit && least(hit.gain) && !(b.isLegal(reply) && hitsPinned(b, reply))) return { id: "pinned", words: `That allows ${called(worse.at[1], reply)}, going after your ${worse.at[1].board.get(hit.square)!.role}, which is pinned to your ${worse.at[1].board.get(hit.behind)!.role}.`, share: share(hit.gain), cause: pinnedCause(worse.at[1].board.get(hit.square)!.role, hit.square, 3) };
    const chance = mine ? undefined : hitsPinned(before, best);
    if (chance && least(chance.gain)) return { id: "pin", words: `${cap(move)} would have won their ${before.board.get(chance.square)!.role}, which is pinned to their ${before.board.get(chance.behind)!.role}.`, share: share(chance.gain), cause: pinnedCause(before.board.get(chance.square)!.role, chance.square, 2) };
  }
  // (the most first; then what happens first)
  list.sort((x, y) => y.haul.net - x.haul.net || x.haul.fall.ply - y.haul.fall.ply);
  for (const c of list) {
    if (mine && c.side !== "you") continue;
    // (a piece that only comes back for one already gone isn't won, or lost)
    const { fall, net } = c.haul;
    if (net >= 2.5 && fall.ply > 1 && (c.side === "you" ? -1 : 1) * worth(c.f, you, fall.ply + 1) < 1) continue;
    const said = c.side === "you" ? lost(before, played, c) : missed(before, best, c);
    if (said) return { ...said, share: share(c.haul.net), cause: causeOf(c) };
  }
  return undefined;
}

const pinnedCause = (role: Role, square: number, ply: number): Cause => ({ ply, role, square, from: square });
const causeOf = ({ haul: { fall, paid }, from }: Case): Cause => ({ ply: fall.ply, role: fall.role, square: fall.square, from: from!, ...(paid ? { paid } : {}) });

function lost(before: Chess, played: NormalMove, { haul: { fall, paid }, from, f, line }: Case): Omit<Said, "share"> | undefined {
  const say = (id: PhraseId, blanks: Record<string, string>) => ({ id, words: fill(id, blanks) });
  // (the piece you moved is named where it stands now)
  const castles = isCastling(before, played);
  const it = thing(fall.role, castles && castled(played)[0] === from ? castled(played)[1] : from === played.from && !castles ? played.to : from!);
  const a = f.at[1];
  if (paid && fall.role === "rook") return fall.ply <= 2 ? { id: "badSwap", words: `That loses the exchange: your rook for their ${paid}.` } : { id: "swapSoon", words: `That loses the exchange a few moves on, starting with ${called(a, f.moves[1])}: your rook for a ${paid}.` };
  if (paid) return fall.ply <= 2 ? say("badSwap", { piece: fall.role, paid }) : say("swapSoon", { piece: fall.role, paid, move: called(a, f.moves[1]) });
  if (fall.ply === 1) {
    const take = f.moves[1];
    const taker = a.board.get(take.from)!.role;
    const how = ideaOf(before, line, 1);
    if (fall.square === played.to || (from === played.from && !castles)) return say("unsafe", { piece: fall.role, square: makeSquare(played.to), taker });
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
  if (paid && fall.role === "rook" && fall.ply === 0) return { id: "goodSwap", words: `${cap(move)} would have won the exchange: their rook for your ${paid}.` };
  if (paid) return fall.ply === 0 ? say("goodSwap", { move, piece: fall.role, paid }) : undefined;
  // (what the better move took on its way isn't won "a few moves on")
  if (fall.ply > 0 && from === best.to) return undefined;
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
    case "held": return mine ? { id: "pinned", words: `That allows ${move}, going after your ${fall.role}, which is pinned to your king.` } : { id: "pin", words: `${cap(move)} would have won their ${fall.role}, which is pinned to their king.` };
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
  if (out(best) && !out(played)) return say("develop", { move, piece: role });
  if (role === "pawn" && !before.board.get(best.to)) {
    const met = [...now].find((s) => b.board.get(s)!.role === "pawn");
    if (met !== undefined) return say("breaks", { move, pawn: thing("pawn", met) });
    if ([27, 28, 35, 36].includes(best.to) && before.board.occupied.diff(before.board.pawn).size() > 8) return say("centre", { move });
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
    case "prevents": return /^guards [a-h][1-8], so /.test(w) ? "covers" : /^means|before it can queen/.test(w) ? "stopsIt" : "blocksIt";
    case "plan": return "ready";
    case "threat": return "threatens";
    case "prepares": return "prepares";
    case "chases": return /trade/.test(w) ? "swap" : "threatens";
    case "next": return /^hits/.test(w) ? "tempo" : "prepares";
    case "taken": return "offer";
    case "gain": return /^(gains a tempo|clears)/.test(w) ? "tempo" : /^(chases|drives)/.test(w) ? "sentBack" : /^hits/.test(w) ? "denies" : /^offers/.test(w) ? "swap" : /^(stops|gets there)/.test(w) ? "blocksIt" : "prepares";
    case "room": return /doubled|breaks up/.test(w) ? "pawns" : /king's walk|behind/.test(w) ? "activity" : "safer";
    case "ledger": return ["castled", "shield", "kingFile", "kingHeat"].includes(r.term!) ? "kingSafety" : ["isolated", "backward", "doubled", "farPassed", "centre"].includes(r.term!) ? "pawns" : "activity";
    default: return undefined;
  }
}
/** What the coach's other checks found (quietMove, trades, reasons), as one of the phrasebook's sentences. */
function found(text: string, move: string, ids: PhraseId[]): Omit<Said, "share"> | undefined {
  const last = text.split(/(?<=\.) (?=[A-Z])/).pop()!;
  const start = cap(move);
  const words = last.startsWith(`${start} `) ? `${start} was better: it ${last.slice(start.length + 1).replace(/^would have stopped/, "stops")}` : last;
  const id = ids.find((i) => fits(i, words));
  return id && { id, words };
}
/** A difference on the board at the end of the lines counts only when the better move (or yours) brings
 *  it about at once: "your king is safe in time" ten moves later isn't what the move is for. */
function atOnce(r: Reason, before: Chess, played: NormalMove, best: NormalMove, good: Future, worse: Future): boolean {
  if (r.kind !== "ledger") return true;
  const you = before.turn;
  const mine = /^(gets|gives|keeps your|keeps the (files|pawns)|spares|lets your|brings)/.test(r.words);
  const [a, b] = [worse.at[1], good.at[1]];
  const takes = (f: Future, side: Color, role: Role, ply: number) => f.falls.some((t) => t.side === side && t.role === role && t.ply <= ply);
  switch (r.term) {
    case "castled": {
      if (mine) return isCastling(before, best) || (!!good.moves[2] && isCastling(good.at[2], good.moves[2]) && !(worse.moves[2] && isCastling(worse.at[2], worse.moves[2])));
      // (they could castle next after your move, and can't after the better one)
      const can = (p: Chess | undefined) => !!p && [...p.board.rook.intersect(p.board[opposite(you)])].some((s) => p.isLegal({ from: p.board.kingOf(opposite(you))!, to: s }));
      return can(a) && !can(b);
    }
    // (kept: by the bishop itself, or because their reply isn't there any more)
    case "bishopPair": return mine ? takes(worse, you, "bishop", 3) && !takes(good, you, "bishop", 3) && (before.board.get(best.from)!.role === "bishop" || !worse.moves[1] || !b.isLegal(worse.moves[1])) : takes(good, opposite(you), "bishop", 2) && !takes(worse, opposite(you), "bishop", 2);
    case "kingActive": return before.board.get(best.from)!.role === "king";
    case "openFile": return before.board.get(best.from)!.role === "rook" && mine;
    case "outpost": { const to = /([a-h][1-8])/.exec(r.words)?.[1]; return !!to && good.moves.some((m, i) => (i === 0 || i === 2) && makeSquare(m.to) === to); }
    // (a file opens when a pawn leaves it by taking)
    case "kingFile": return [[before, played], [before, best], [a, worse.moves[1]], [b, good.moves[1]]].some(([at, m]) => m && (at as Chess).board.get((m as NormalMove).from)?.role === "pawn" && !!(at as Chess).board.get((m as NormalMove).to));
    // (your own pawns, as your move or the better one leaves them)
    case "isolated": case "backward": case "doubled": case "shield":
      // (theirs: only when the better move, or what it takes, does it)
      if (/^(leaves them|gives them|leaves their)/.test(r.words)) return before.board.get(best.from)!.role === "pawn" || !!before.board.get(best.to) || (good.falls[0]?.ply ?? 9) <= 2;
      // (a weak pawn you're spared: by a pawn next to it, or by what's taken at once)
      if (/^spares you an? /.test(r.words)) {
        const spot = /on ([a-h])[1-8]/.exec(r.words)?.[1];
        const near = (m: NormalMove) => before.board.get(m.from)!.role === "pawn" && !!spot && [m.from, m.to].some((s) => Math.abs((s & 7) - "abcdefgh".indexOf(spot)) <= 1);
        // (it was on its own already)
        const file = "abcdefgh".indexOf(spot ?? "");
        if (/isolated/.test(r.words) && ![...before.board.pieces(you, "pawn")].some((q) => Math.abs((q & 7) - file) === 1)) return false;
        if (!near(played) && !near(best)) return (worse.falls[0]?.ply ?? 9) <= 1 || (good.falls[0]?.ply ?? 9) <= 1;
      }
      return before.board.get(played.from)!.role === "pawn" || before.board.get(best.from)!.role === "pawn" || (worse.falls[0]?.ply ?? 9) <= 1 || (good.falls[0]?.ply ?? 9) <= 1;
    case "farPassed": return [before.board.get(best.from)!.role].includes("pawn") || !mine;
    default: return false;
  }
}
/** A knight or bishop brought off its starting square with a threat they must answer: what it hits. */
function withTempo(at: Chess, m: NormalMove): Role | "check" | undefined {
  const side = at.turn;
  const role = at.board.get(m.from)!.role;
  const home = side === "white" ? 0 : 7;
  if (!["knight", "bishop"].includes(role) || at.fullmoves > 20 || m.from >> 3 !== home || m.to >> 3 === home || at.board.get(m.to)) return undefined;
  const then = afterMove(at, m);
  if (then.isCheck()) return "check";
  if (exchangeAgainst(then, m.to)) return undefined;
  const mine = turned(then, side);
  const hit = [...attacks(then.board.get(m.to)!, m.to, then.board.occupied).intersect(then.board[opposite(side)])]
    .filter((s) => !["king", "pawn"].includes(then.board.get(s)!.role) && exchangeGain(mine, { from: m.to, to: s }) >= 1)
    .sort((x, y) => VALUE[then.board.get(y)!.role] - VALUE[then.board.get(x)!.role])[0];
  return hit === undefined ? undefined : then.board.get(hit)!.role;
}
/** Can the side to move win the piece on `square`? */
const exchangeAgainst = (at: Chess, square: number) => [...at.board[at.turn]].some((from) => at.isLegal({ from, to: square }) && exchangeGain(at, { from, to: square }) >= 1);

/** A pawn push that hits a piece which has to move: the piece. */
function chased(at: Chess, push: NormalMove): Role | undefined {
  if (at.board.get(push.from)!.role !== "pawn" || at.board.get(push.to)) return undefined;
  const side = at.turn;
  const then = afterMove(at, push);
  if (exchangeAgainst(then, push.to)) return undefined;
  const mine = turned(then, side);
  return [...attacks({ role: "pawn", color: side }, push.to, then.board.occupied).intersect(then.board[opposite(side)])].filter((s) => !["pawn", "king"].includes(then.board.get(s)!.role) && exchangeGain(mine, { from: push.to, to: s }) >= 1)
    .map((s) => then.board.get(s)!.role).sort((x, y) => VALUE[y] - VALUE[x])[0];
}

/** Your king or a bigger piece put on a line with their bishop, rook or queen, one piece in between, and the line uses it. */
function linedUp(before: Chess, played: NormalMove, worse: Future): string | undefined {
  if (isCastling(before, played)) return undefined;
  const a = worse.at[1];
  const you = before.turn;
  const piece = a.board.get(played.to)!;
  if (!["king", "queen", "rook"].includes(piece.role)) return undefined;
  const one = (at: Chess, s: number, to: number) => { const mid = between(s, to).intersect(at.board.occupied); return mid.size() === 1 ? mid.first() : undefined; };
  for (const s of a.board[opposite(you)]) {
    const slider = a.board.get(s)!;
    if (!["bishop", "rook", "queen"].includes(slider.role) || (piece.role !== "king" && VALUE[slider.role] >= VALUE[piece.role])) continue;
    if (!attacks(slider, s, SquareSet.empty()).has(played.to)) continue;
    const mid = one(a, s, played.to);
    if (mid === undefined || (attacks(slider, s, SquareSet.empty()).has(played.from) && between(s, played.from).intersect(before.board.occupied).size() <= 1)) continue;
    const blocker = a.board.get(mid)!;
    if (blocker.role === "pawn") continue;
    const path = between(s, played.to);
    // (their next moves: they take along the line, or their own piece steps off it)
    if (![1, 3, 5].some((i) => { const m = worse.moves[i]; return m && (blocker.color === you ? m.to === mid : (m.from === mid && !path.has(m.to)) || (m.from === s && m.to === played.to)); })) continue;
    return blocker.color === you ? `That lines your ${piece.role} up with their ${thing(slider.role, s)}, so your ${thing(blocker.role, mid)} is now pinned.`
      : `That lines your ${piece.role} up with their ${thing(slider.role, s)}, with only their ${blocker.role} in between.`;
  }
  return undefined;
}

/** The pawn break you had, which their reply to your move stops. */
function window(before: Chess, a: Chess, best: NormalMove, reply: NormalMove): boolean {
  const you = before.turn;
  const pawn = before.board.get(best.from)!;
  if (pawn.role !== "pawn" || before.board.get(best.to)) return false;
  const met = attacks({ role: "pawn", color: you }, best.to, before.board.occupied).intersect(before.board.pieces(opposite(you), "pawn"));
  const still = turned(a, you);
  if (met.isEmpty() || !still.isLegal(best) || losesPawn(still, best)) return false;
  const then = afterMove(a, reply);
  return !then.isCheck() && (!then.isLegal(best) || losesPawn(then, best));
}
const losesPawn = (at: Chess, push: NormalMove) => exchangeAgainst(afterMove(at, push), push.to);

/** How far a side's pieces reach. */
const scope = (at: Chess, side: Color) => [...at.board[side].diff(at.board.pawn).diff(at.board.king)].reduce((n, s) => n + attacks(at.board.get(s)!, s, at.board.occupied).diff(at.board[side]).size(), 0);

/** A move that spends a turn: a piece moved again, a king step or a small push at the side, with no check, capture or threat. */
function slow(before: Chess, played: NormalMove): boolean {
  const you = before.turn;
  const role = before.board.get(played.from)!.role;
  const a = afterMove(before, played);
  if (before.board.get(played.to) || isCastling(before, played) || a.isCheck()) return false;
  const [home, file] = [you === "white" ? 0 : 7, played.to & 7];
  if (role === "pawn" ? [2, 3, 4, 5].includes(file) || Math.abs(played.to - played.from) > 8 : played.from >> 3 === home && role !== "king") return false;
  const mine = turned(a, you);
  return ![...a.board[you]].some((from) => [...attacks(a.board.get(from)!, from, a.board.occupied).intersect(a.board[opposite(you)])].some((to) => mine.isLegal({ from, to }) && exchangeGain(mine, { from, to }) >= 1));
}

/** The one idea to say about a slip, in the terms players use for it. */
export function phrase(before: Chess, played: NormalMove, best: NormalMove, looks: Looks, old = ""): Said {
  const said = overKing(before, played, best, looks, idea(before, played, best, looks, old));
  const move = cap(called(before, best));
  if (["tempo", "threatens", "attack", "develop"].includes(said.id) && !/taking on|checkmate|threatens|taking|takes/.test(said.words)) {
    const hit = withTempo(before, best);
    const role = before.board.get(best.from)!.role;
    if (hit === "check") return { ...said, id: "withTempo", words: `${move} was better: it develops your ${role} with check, so they have to answer it.` };
    if (hit) return { ...said, id: "withTempo", words: fill("withTempo", { move, piece: role, target: hit }) };
  }
  if (said.id === "blocksIt" && !before.board.get(best.to) && !afterMove(before, best).isCheck()) return { ...said, words: said.words.replace("was better: it stops", "was the prophylactic move: it stops") };
  // (no better than passing: that's a tempo gone)
  if (slow(before, played) && /^(That gains you nothing|That gets you no further|The position asked for more)/.test(old)) {
    if (said.id === "level") return { ...said, id: "lostTempo", words: PHRASES.lostTempo.says };
    if (PHRASES[said.id].group === "habit") return { ...said, id: "lostTempo", words: `That loses a tempo. ${said.words.replace(" was better: it's", " is").replace(" was better: it", "")}` };
  }
  return said;
}
const roleOf = (at: Chess, move: NormalMove) => at.board.get(move.from)!.role;
/** Could you castle as it is? */
const castleNow = (at: Chess): boolean => {
  const king = at.board.kingOf(at.turn)!;
  return [...at.dests(king)].some((to) => isCastling(at, { from: king, to }));
};
/** Two things a quiet reason about the king has to get right. Your move opens the file your king still stands on: that's
 *  the reason. And their best reply goes after something at once: that comes before how safe the king will be later. */
function overKing(before: Chess, played: NormalMove, best: NormalMove, looks: Looks, said: Said): Said {
  if (["lost", "missed"].includes(PHRASES[said.id].group)) return said;
  const you = before.turn;
  const worse = future(before, `${uci(played)} ${looks.played?.line ?? ""}`);
  const good = future(before, `${uci(best)} ${looks.better?.line ?? ""}`);
  const [, a, then] = worse.at;
  const king = before.board.kingOf(you);
  const home = you === "white" ? 0 : 7;
  if (a && then && king !== undefined && king >> 3 === home && [3, 4].includes(king & 7) && a.board.kingOf(you) === king) {
    const seen = (p: Chess) => [...p.board[opposite(you)]].filter((s) => (s & 7) === (king & 7) && ["rook", "queen"].includes(p.board.get(s)!.role) && between(s, king).intersect(p.board.occupied).isEmpty());
    // (a line that opened: the piece on it hasn't just come there)
    const on = seen(then).find((s) => s !== worse.moves[1].to && before.board.get(s)?.color === opposite(you));
    if (on !== undefined && !seen(before).length && !(good.at[2] && seen(good.at[2]).includes(on) && good.at[2].board.kingOf(you) === king)) return { id: "weakness", words: `That opens the ${"abcdefgh"[king & 7]}-file in front of your king.`, share: 0.6 };
  }
  const reply = worse.moves[1];
  // (the square your piece guarded, that they use a little later)
  if ((said.id === "kingSafety" && !isCastling(before, best)) || said.id === "level" || said.id === "turned") {
    const left = leavesSquare(before, played, worse, good);
    if (left) return left;
    if (said.id === "kingSafety") said = { ...said, id: "tempo", words: `${cap(called(before, best))} was better: it clears the way to castle, which comes next.` };
  }
  if (said.id === "kingSafety" && a && reply && !isCastling(a, reply) && (looks.better?.line ?? "").split(" ")[0] !== uci(reply)) {
    const aim = purpose(a, reply);
    if (aim && /^(hitting|chasing|forking)/.test(aim)) return { id: "letsThem", words: fill("letsThem", { reply: called(a, reply), aim: theirs(aim) }), share: 0.6 };
  }
  return said;
}
/** Your piece left a square it guarded, and in Stockfish's line one of theirs soon goes there to hit something. */
function leavesSquare(before: Chess, played: NormalMove, worse: Future, good: Future): Said | undefined {
  const piece = before.board.get(played.from)!;
  const held = attacks(piece, played.from, before.board.occupied);
  for (const i of [1, 3, 5, 7]) {
    const [at, move] = [worse.at[i], worse.moves[i]];
    if (!at || !move || isCastling(at, move)) continue;
    // (the piece you moved still there, and that square let go)
    if (at.board.get(played.to)?.role !== piece.role || !held.has(move.to) || attacks(piece, played.to, at.board.occupied).has(move.to)) continue;
    if (good.moves.some((m, k) => k % 2 === 1 && k <= i + 1 && m && m.to === move.to && good.at[k].board.get(m.from)?.role === at.board.get(move.from)!.role)) continue;
    const aim = purpose(at, move);
    if (aim && /^(hitting|chasing|forking)/.test(aim)) return { id: "leaves", words: fill("leaves", { piece: piece.role, square: makeSquare(move.to), reply: called(at, move), aim: theirs(aim) }), share: 0.5 };
  }
  return undefined;
}
/** The one idea to say about a slip: an easy one when something falls, else the strongest quiet one. */
function idea(before: Chess, played: NormalMove, best: NormalMove, looks: Looks, old: string): Said {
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
  if (count && count.share >= 0.5 && (costsPiece(looks) || !/knight|bishop|rook|queen|piece/.test(count.words) || / for a (knight|bishop|rook)/.test(count.words))) {
    const what = /^(?:wins|doesn't cost you|keeps) (.*?)(?: a few moves on| with .*| by .*|, .*)?$/.exec(count.words)?.[1];
    // (the one the better move takes at once)
    const took = before.board.get(best.to);
    const here = !!what && !!took && what.includes(thing(took.role, best.to));
    if (here && exchangeGain(before, best) >= VALUE[took.role]) return { id: "free", words: fill("free", { thing: thing(took.role, best.to), taker: before.board.get(best.from)!.role }), share: count.share };
    // (a rook that goes for a bishop or a knight)
    const paid = /your rook.*, which goes for a (knight|bishop) otherwise/.exec(count.words)?.[1];
    if (paid && legal) return { id: "swapSoon", words: `That loses the exchange a few moves on, starting with ${called(a, legal)}: your rook for a ${paid}.`, share: count.share };
    // (not a piece you only get back for one of yours)
    const named = /^their (knight|bishop|rook|queen)/.exec(what ?? "")?.[1];
    const line = future(before, `${uci(best)} ${looks.better?.line ?? ""}`);
    const got = named && line.falls.find((t) => t.side !== before.turn && t.role === named);
    const even = !!got && worth(line, before.turn, got.ply + 1) < 1;
    const mine = future(before, `${uci(played)} ${looks.played?.line ?? ""}`);
    const gave = /^your (knight|bishop)/.test(what ?? "") && hauls(mine, opposite(before.turn), 12).some((h) => what!.includes(h.fall.role) && givenUp(h, mine, looks));
    // (gone on the spot, not a few moves on: said as such; a swap isn't a loss)
    const spot = count.kind === "wins" ? atThatMoment(line, opposite(before.turn), 0, what) : atThatMoment(mine, before.turn, 1, what);
    if (spot) {
      const text = count.kind === "wins" ? `${uci(best)} ${looks.better?.line ?? ""}` : `${uci(played)} ${looks.played?.line ?? ""}`;
      const f = count.kind === "wins" ? line : mine;
      const from = fates(before, f).find((t) => t.ply === spot.fall.ply)?.from;
      const c: Case = { haul: spot, from, f, line: text };
      const said = spot.net >= 1 && from !== undefined ? (count.kind === "wins" ? missed(before, best, c) : lost(before, played, c)) : undefined;
      if (said) return { ...said, share: count.share, cause: causeOf(c) };
    }
    // (nothing falls a few moves on, or it's only swapped: the quiet reasons)
    if (spot || (count.kind === "wins" ? tradedOff(line, opposite(before.turn), what) : tradedOff(mine, before.turn, what))) { /* go on */ }
    else if (what && !here && !even && count.kind === "wins") return { id: "winSoon", words: fill("winSoon", { move, thing: what }), share: count.share };
    else if (what && !here && count.kind === "falls" && legal && !gave) return { id: "lostSoon", words: fill("lostSoon", { thing: what, move: called(a, legal) }), share: count.share };
  }
  const [good, worse] = [future(before, `${uci(best)} ${looks.better?.line ?? ""}`), future(before, `${uci(played)} ${looks.played?.line ?? ""}`)];
  // a pawn that chases a piece says more than what the board looks like later, or a next step with no point to name
  const chase = chased(before, best);
  const bare = (r: Reason) => r.kind === "prepares" && !r.words.includes(",");
  let later: Said | undefined;
  // a fork that's there on the board, though Stockfish's line goes another way
  // (a piece they simply take back forks nothing)
  const b = good.at[1];
  const fork = [...b.board[b.turn]].some((from) => b.isLegal({ from, to: best.to }) && exchangeGain(b, { from, to: best.to }) >= (before.board.get(best.from)!.role === "pawn" && !before.board.get(best.to) ? 1 : 0)) ? undefined : forkOf(before, best);
  const forks = (): Said => {
    const hits: string[] = [...(fork!.check ? ["king"] : []), ...fork!.hits.map((h) => h.role)].slice(0, 2);
    return { id: "fork", words: fill("fork", { move, hits: pair(hits as Role[]) }), share: 0.5 };
  };
  // (of two pieces: nothing quiet says more)
  if (fork && fork.hits.filter((h) => h.role !== "pawn").length + (fork.check ? 1 : 0) > 1) return forks();
  for (const r of why) {
    if (!atOnce(r, before, played, best, good, worse)) continue;
    const id = quietId(r);
    if (!id || r.share < (r.kind === "ledger" ? 0.5 : 0.6)) continue;
    const words = `${cap(move)} was better: it ${r.words}.`;
    // (nothing outside the phrasebook)
    if (!fits(id, words)) continue;
    // (your king is safe in time when you castle, or when this is what lets you castle next)
    if (id === "kingSafety" && !isCastling(before, best) && roleOf(before, best) !== "king") {
      const next = good.moves[2];
      if (!next || !isCastling(good.at[2], next) || castleNow(before)) continue;
    }
    if (chase && (r.kind === "ledger" || bare(r) || (r.kind === "chases" && !/trade/.test(r.words)))) break;
    if (bare(r)) { later ??= { id, words, share: r.share }; continue; }
    return { id, words, share: r.share };
  }
  if (chase) return { id: "tempo", words: `${cap(move)} was better: it gains a tempo by chasing their ${chase}.`, share: 0.6 };
  if (fork) return forks();
  // trading the big pieces when you're winning
  const swapped = good.moves[1];
  const big = before.board.get(best.from)!.role;
  if (swapped?.to === best.to && ["queen", "rook"].includes(big) && b.board.get(swapped.from)?.role === big && !before.board.get(best.to) && good.moves[2]?.to === best.to && winningChance(looks.better!.score, before.turn) >= 75) {
    return { id: "swap", words: `${cap(move)} was better: it offers to trade ${big}s, which suits you when you're ahead.`, share: 0.5 };
  }
  // the one that falls whichever you play
  for (const { fall } of hauls(worse, opposite(before.turn), 4)) {
    const from = fates(before, worse).find((t) => t.ply === fall.ply)?.from;
    if (from === undefined || !fates(before, good).some((t) => t.from === from)) continue;
    const words = withFuture(`You left your ${fall.role === "pawn" ? `${makeSquare(from)} pawn` : fall.role} hanging.`, before, played, best, looks);
    if (/falls either way.*nothing overall/.test(words)) return { id: "either", words, share: 0.5 };
  }
  const line = linedUp(before, played, worse);
  if (line) return { id: "linedUp", words: line, share: 0.5 };
  const theirBest = legal && (looks.better?.line ?? "").split(" ")[0] !== uci(legal) ? legal : undefined;
  if (theirBest) {
    const hit = withTempo(a, theirBest);
    if (hit) return { id: "letTempo", words: `That lets them develop with tempo: ${called(a, theirBest)} ${hit === "check" ? "comes with check" : `hits your ${hit}`}.`, share: 0.5 };
    if (window(before, a, best, theirBest)) return { id: "window", words: fill("window", { move, reply: called(a, theirBest) }), share: 0.5 };
  }
  const more = found(old, move, ["weakness", "pins", "noCastle", "guards"]);
  // (a pawn they take at once isn't a weakness that lasts)
  if (more && !(legal?.to === played.to && /doubles your/.test(more.words))) return { ...more, share: 0.5 };
  if (legal && !isCastling(a, legal) && (looks.better?.line ?? "").split(" ")[0] !== uci(legal)) {
    const aim = purpose(a, legal);
    if (aim) return { id: "letsThem", words: fill("letsThem", { reply: called(a, legal), aim: theirs(aim) }), share: 0.5 };
  }
  if (theirBest) {
    // (the better move makes them see to something first)
    const busy = afterMove(before, best).isCheck() || !!before.board.get(best.to) || !!looks.threat && winningChance(looks.threat.score, before.turn) - winningChance(looks.better?.score ?? looks.threat.score, before.turn) > 10;
    if (isCastling(a, theirBest) && (busy || !good.at[1].isLegal(theirBest)) && ![1, 3, 5].some((i) => good.moves[i] && isCastling(good.at[i], good.moves[i]))) return { id: "freesThem", words: PHRASES.freesThem.says, share: 0.4 };
    const [took, taken] = [a.board.get(theirBest.from)!.role, a.board.get(theirBest.to)?.role];
    const them = opposite(before.turn);
    if (taken && taken !== "pawn" && Math.abs(VALUE[taken] - VALUE[took]) < 1 && scope(a, them) <= 0.7 * scope(a, before.turn) && !(good.at[1].isLegal(theirBest) && good.at[1].board.get(theirBest.to))) {
      return { id: "freesThem", words: `That lets them trade ${taken === took ? `${taken}s` : `a ${took} for your ${taken}`}, which eases their cramped position.`, share: 0.4 };
    }
  }
  const [role, other] = [before.board.get(best.from)!.role, before.board.get(played.from)!.role];
  if (best.to === played.to && before.board.get(best.to) && role !== other && !isCastling(before, best)) return { id: "retake", words: fill("retake", { piece: role }), share: 0.4 };
  if (later) return later;
  const small = found(old, move, ["helps", "joins"]);
  if (small) return { ...small, share: 0.3 };
  const habit = habitOf(before, played, best, move);
  if (habit) return { ...habit, share: 0.3 };
  // (nothing to point at, but too much lost for "a little more accurate": what it did to the game)
  const [was, is] = [looks.better, looks.played].map((l) => (l ? winningChance(l.score, before.turn) : 50));
  const how = was - is <= 10 ? undefined : was >= 60 && is >= 60 ? 5 : was >= 60 && is < 40 ? 2 : was >= 70 ? 0 : was >= 60 ? 3 : was >= 40 && is < 40 ? 1 : was >= 15 && was < 40 ? 4 : undefined;
  if (how !== undefined) {
    const { says, or }: Phrase = PHRASES.turned;
    return { id: "turned", words: [says, ...or!][how].replace("{Move}", cap(move)), share: 0 };
  }
  return { id: "level", words: fill("level", { move }), share: 0 };
}

const uci = (m: NormalMove) => `${makeSquare(m.from)}${makeSquare(m.to)}${m.promotion ? { knight: "n", bishop: "b", rook: "r", queen: "q", pawn: "", king: "" }[m.promotion] : ""}`;

const SLIPS = new Set(["Inaccuracy", "Mistake", "Blunder", "Miss", "Missed Win"]);
type Look = NonNullable<Looks["better"]>;
/** The coach's words on your own slip, from the evaluations found so far (none: they aren't in yet, or it wasn't a slip).
 *  `old`: what the coach's other checks said, which some of the ideas use. */
export function slipSays(rating: string, before: Chess, played: NormalMove, was: (Look & { best?: NormalMove }) | undefined, find: (position: Chess) => (Look & { best?: NormalMove }) | undefined, old: string): Said | undefined {
  if (!SLIPS.has(rating) || !was?.best || !before.isLegal(was.best)) return undefined;
  const after = find(afterMove(before, played));
  if (!after) return undefined;
  const looks = looksAt(before, played, was.best, after.best, find);
  // (the look before the move has the better line in it already)
  const better = looks.better ?? { score: was.score, line: (was.line ?? "").split(" ").slice(1).join(" ") };
  return phrase(before, played, was.best, { ...looks, better }, old);
}
/** What your move lost as well, when the coach's reason is all in the better one. */
export function lostToo(before: Chess, played: NormalMove, best: NormalMove, better: Look | undefined, after: Look | undefined): Said | undefined {
  return better && after && easy(before, played, best, { better, played: after }, false, true);
}
/** Does it take more looks (what if you'd passed, what if they had) to tell the reason? */
export const wantsLooks = (said: Said) => !["lost", "missed"].includes(PHRASES[said.id].group);
/** ...and does their best reply show it? (its arrow goes on the board) */
export const showsReply = (said: Said) => (PHRASES[said.id].group === "lost" && said.id !== "either") || ["letsThem", "letTempo", "window", "linedUp"].includes(said.id);
