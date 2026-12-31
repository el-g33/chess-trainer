// The coach's first words under Why?: what happened, the way a coach says it ("You moved the guard away."). The board
// shows which pieces (src/drawings.ts, src/pictures.ts), and one more tap spells it out (`spelled`, from src/formula.ts).
// Said as if to the side that slipped; src/otherSide.ts turns them round. Pure.
import type { Formula } from "./formula";
import type { PhraseId, Said } from "./phrasebook";

const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

/** `r`: the piece it's about ("knight"). More than one line for the ideas that come up most, so they don't wear out. */
type Line = (r: string) => string;
const NAMED: Partial<Record<PhraseId, Line[]>> = {
  // you lost something
  unsafe: [(r) => `You put your ${r} where it can be taken.`, (r) => `Your ${r} isn't safe there.`, (r) => `Your ${r} has gone to a square they control.`],
  hanging: [(r) => `Your ${r} was in danger, and you left it there.`, (r) => `You left your ${r} hanging.`, (r) => `Your ${r} needed looking after first.`],
  unguarded: [(r) => `You moved the guard away from your ${r}.`, (r) => `Your ${r} has lost its guard.`],
  opened: [(r) => `Your move left your ${r} open to attack.`],
  outnumbered: [(r) => `They attack your ${r} more times than you guard it.`],
  pinned: [(r) => `Your ${r} is pinned, so it can't run.`],
  trapped: [(r) => `Your ${r} has nowhere safe to go.`],
  lostSoon: [(r) => `Your ${r} falls, but only a few moves on.`, (r) => `Look a few moves ahead: your ${r} falls.`],
  swapSoon: [(r) => `A few moves on, your ${r} goes for too little.`],
  either: [(r) => `Your ${r} falls either way, but the better move gets something back.`],
  // you missed something
  free: [(r) => `Their ${r} was free to take.`, (r) => `You could have taken their ${r} for nothing.`],
  weakSpot: [(r) => `You attacked their ${r} more times than they guarded it.`],
  pin: [(r) => `Their ${r} was pinned, so it couldn't run.`],
  trap: [(r) => `Their ${r} had nowhere safe to go.`],
  winSoon: [(r) => `Look a few moves ahead: you could have won a ${r}.`, (r) => `You could have won a ${r}, a few moves on.`],
};
const PLAIN: Partial<Record<PhraseId, string[]>> = {
  unsafe: ["You put a piece where it can be taken."], hanging: ["A piece was in danger, and you left it there."], opened: ["Your move left a piece open to attack."],
  outnumbered: ["They attack it more times than you guard it."], pinned: ["Your piece is pinned, so it can't run."], trapped: ["Your piece has nowhere safe to go."],
  swapSoon: ["A bad trade, a few moves on."],
  mated: ["They can checkmate you next move."], matedSoon: ["They can force checkmate from here."],
  badSwap: ["You gave up more than you got.", "That trade costs you more than them."],
  forked: ["One of their pieces can attack two of yours at once.", "One move, and two of your pieces are in trouble."],
  skewered: ["Two of your pieces are in a line, and they can win the one behind."],
  discovered: ["One of their pieces moves away, and another one attacks."],
  guardTaken: ["They can take the defender, then what it defended."],
  mate: ["You had checkmate on the board."], mateSoon: ["You had a forced checkmate."],
  free: ["There was something free to take."], weakSpot: ["You attacked it more times than they guarded it."], pin: ["Their piece was pinned, so it couldn't run."], trap: ["Their piece had nowhere safe to go."],
  goodSwap: ["There was a trade worth more to you than to them."],
  fork: ["One of your pieces could have attacked two of theirs.", "One move, two targets: you had a fork."],
  skewer: ["Two of their pieces are in a line, and you could win the one behind."],
  discovery: ["One of your pieces moves away, and another one attacks."],
  takeGuard: ["You could have taken the defender, then what it defended."],
  retake: ["Right idea, wrong piece."],
  stopsIt: ["The better move turns their best reply into a mistake."],
  covers: ["The better move takes a key square away from them."],
  blocksIt: ["Stop their idea before it happens.", "Prophylaxis: stop their idea before it happens."],
  ready: ["The better move was ready for their plan."],
  threatens: ["The better move makes a threat they must answer.", "There was a threat to make here."],
  tempo: ["The better move gains time: they have to react."],
  sentBack: ["The better move drives a good piece back."],
  denies: ["The better move hits a piece before it can do harm."],
  prepares: ["The better move gets a stronger one ready.", "The better move is about what comes next."],
  offer: ["It looks like it gives something away, but it doesn't."],
  letsThem: ["You gave them a move they wanted.", "Look at what they can do now."],
  withTempo: ["Bring out a piece and make a threat, in one move."],
  letTempo: ["You let them bring out a piece with a threat."],
  leaves: ["Your move let go of a key square."],
  lostTempo: ["Your move did very little, so they got a free move."],
  window: ["The right moment for the pawn break has gone."],
  develop: ["It was time to bring out another piece."],
  castle: ["It was time to get your king safe."],
  centre: ["It was time to take space in the centre."],
  breaks: ["It was time to challenge their pawns."],
  file: ["Rooks like open files, and one was there to take."],
  attack: ["The better move gives them something to worry about."],
  king: ["In the endgame your king should come out and join in."],
  turned: ["The game turned here."],
  level: ["Only a small difference."],
};

const ROLE = "(pawn|knight|bishop|rook|queen)";
/** The one piece the reason is about (undefined: none, or more than one). */
function pieceOf(said: Said): string | undefined {
  if (/\b(two|three|pawns|a piece|exchange)\b/.test(said.words) && !said.cause) return undefined;
  if (said.cause) return said.cause.role;
  const [, a, b] = new RegExp(`(?:your|their|loses an?|won an?|won the|loses the|loses your) (?:${ROLE}|[a-h][1-8] ${ROLE})\\b`).exec(said.words) ?? [];
  return a ?? b;
}

/** The plain line for an idea. `turn`: any number that stays the same for the move (it picks among an idea's lines). */
export function plainWords(said: Said, turn: number): string {
  const { id, words } = said;
  const some = <T>(list: T[]) => list[turn % list.length];
  // (ideas told by what the better move does: nothing shorter is as clear)
  const does = / was (?:better|the prophylactic move): it('s| is)? (.*)$/.exec(words);
  if (id === "tempo" && /clears the way to castle/.test(words)) return "The better move gets you ready to castle.";
  if (id === "threatens" && /goes after their/.test(words)) return `The better move goes after their ${/their (?:[a-h][1-8] )?(\w+)/.exec(words)![1]}.`;
  if (id === "swap") return /more active one|when you're ahead/.test(words) ? "There was a trade that suits you." : "The better move offers a trade.";
  if (id === "safer" && /it guards your/.test(words)) return "Something of yours needed a guard.";
  if (id === "freesThem") return /castle/.test(words) ? "You gave them time to castle." : "You let them trade, and that frees their game.";
  if (id === "linedUp") return /pinned/.test(words) ? "You walked into a pin." : "Your piece is in line with one of theirs.";
  if (id === "weakness" && /-file in front of your king/.test(words)) return "Your king is still in the middle, and the file in front of it opens.";
  const swap = id === "swapSoon" && new RegExp(`your ${ROLE} for (?:a|an|their) ${ROLE}`).exec(words);
  if (swap) return `Look a few moves ahead: watch your ${swap[1]}.`;
  // (more than one thing, or no telling which: "the exchange", "two pawns", "a piece")
  const many = /^That loses (the exchange.*?|a piece.*?|(?:two|three) \w+) a few moves on|would have won (the exchange.*?|a piece.*?|(?:two|three) \w+) a few moves on\.$/.exec(words);
  if (many) return many[1] ? `You lose ${many[1]}, but only a few moves on.` : `You could have won ${many[2]}, a few moves on.`;
  if (id === "guardTaken" || id === "goodSwap") return some(PLAIN[id]!);
  const role = NAMED[id] ? pieceOf(said) : undefined;
  if (role) return some(NAMED[id]!)(role);
  if (PLAIN[id]) return some(PLAIN[id]!);
  if (does) return `The better move ${does[1] ? "is " : ""}${does[2]}`;
  return words;
}

/** Ideas a picture and a few words can't tell alone: which move, and what it does, is the whole point. Said in full at once. */
const IN_FULL = new Set<PhraseId>(["stopsIt", "covers", "blocksIt", "ready", "threatens", "tempo", "sentBack", "denies", "prepares", "offer", "swap", "safer", "pawns", "kingSafety", "activity", "guards", "helps", "joins", "pins", "noCastle",
  "letsThem", "withTempo", "letTempo", "leaves", "window", "linedUp", "freesThem", "develop", "centre", "breaks", "file", "attack", "retake", "mateSoon"]);
/** ...and ideas that win by the way the pieces stand: who guards what isn't the point. */
const MOVES = new Set<PhraseId>(["fork", "forked", "skewer", "skewered", "discovery", "discovered", "takeGuard", "guardTaken", "trap", "trapped"]);
/** What Why? says over one picture: one line, and a second only when it adds something ("You win a rook."). */
export function overPicture(said: Said, it: Formula | undefined, turn: number): string[] {
  const plain = plainWords(said, turn);
  if (!it) return [plain];
  const full = spelled(it);
  if (said.id === "level" || said.id === "turned") return [`${plain} ${full}`];
  if (said.id === "weakness" ? !/-file in front/.test(said.words) : IN_FULL.has(said.id)) return [said.id === "blocksIt" && /^(Pawn|Knight|Bishop|Rook|Queen|King) /.test(full) ? `Prophylaxis: ${full[0].toLowerCase()}${full.slice(1)}` : full];
  // (what the plain line leaves out: why it can't be helped, and what the idea wins; a piece simply taken is there in the picture)
  const { because = "", cost = "" } = it;
  const behind = /^it can't move: ((?:your|their) \w+) is behind it$/.exec(because)?.[1];
  const pinned = behind && /^((?:Your|Their) \w+) (is|was) pinned,/.exec(plain);
  if (pinned) return [`${pinned[1]} ${pinned[2]} pinned to ${behind}.`];
  if (said.id === "badSwap" || said.id === "goodSwap") return [/ for /.test(cost) ? `You ${said.id === "badSwap" ? "lose" : "could have won"} ${cost}.` : plain];
  const why = MOVES.has(said.id) || /^(nothing guards it|only one of them)/.test(because) || (/more times than/.test(plain) && /^it's attacked/.test(because)) ? "" : because;
  const role = /^an? (\w+)$/.exec(cost)?.[1];
  const wins = !cost || /nothing|the game/i.test(cost) || (role && plain.includes(role)) || /^(castle|king|lostTempo|mate|mated|matedSoon|unsafe|hanging|unguarded|opened|outnumbered|free|weakSpot)$/.test(said.id) ? "" : `You ${it.about === "allows" ? "lose" : it.about === "avoids" ? "keep" : "win"} ${cost}.`;
  const more = [why && `${cap(why)}.`, wins].filter(Boolean).join(" ");
  return more ? [plain, more] : [plain];
}

const AIMS: Record<string, string> = { hitting: "hits", chasing: "chases", going: "goes", breaking: "breaks", taking: "takes", pushing: "pushes" };
/** A step further on in a line that's played out: not what the first one said already. */
export function laterWords(title: string, first: string, taker: string | undefined): string {
  const falls = /^The (\w+) falls$/.exec(title)?.[1];
  if (falls && taker && new RegExp(`\\b${falls}\\b`).test(first)) return `The ${taker} takes it.`;
  return title === "Checkmate" && /checkmate/i.test(first) ? "The king has nowhere to go." : title;
}

/** The formula's blanks as one natural sentence or two: "Your bishop to d3 attacks their king and rook. You win a rook." */
export function spelled({ about, move = "", does = "", target = "", because, cost }: Formula): string {
  const [, role, on] = /^(\w+) taking on ([a-h][1-8])$/.exec(move) ?? [];
  const whose = about === "allows" ? "their" : "your";
  const fork = /^attacks two things at once:/.test(does);
  const what = fork ? "attacks" : does;
  const takes = /^takes (?:their|your|the) (?:pawn|knight|bishop|rook|queen)$/.test(what); // (which one: the square says)
  const back = /^takes back with the (\w+) instead of the (\w+)$/.exec(what);
  if (on && back) return `Your ${back[1]} should take back on ${on}, not your ${back[2]}.`;
  const left = /^can come now that your (\w+) no longer guards ([a-h][1-8]), (.*)$/.exec(what);
  if (left) return `Your ${left[1]} no longer guards ${left[2]}. ${cap(move)} can come, ${left[3]}.`;
  // (it only looks given up: it comes back later in the line)
  const gives = /^gives up your (\w+) for (?:a|an) (\w+)$/.exec(what);
  if (on && gives) return `Your ${gives[1]} takes their ${gives[2]} on ${on}.`;
  const start = role && (what === "takes" || takes) ? cap(`${whose} ${role}`) : role ? `Taking on ${on} with ${whose} ${role}` : cap(move);
  const won = /^an? (\w+)$/.exec(cost ?? "")?.[1];
  // (what it takes is what it wins: once is enough. A fork isn't about guards)
  const told = !!won && /^takes/.test(what) && new RegExp(`\\b${won}\\b`).test(target);
  const why = because && !fork ? ` ${cap(because)}.` : "";
  const result = !cost || /nothing|the game/i.test(cost) || told ? "" : ` You ${about === "allows" ? "lose" : about === "avoids" ? "keep" : "win"} ${cost}.`;
  const body = target ? `${what} ${target}` : what.replace(/^is good for them, (hitting|chasing|going|breaking|taking|pushing)\b/, (_, verb: string) => AIMS[verb]);
  if (role && takes) return `${start} ${what} on ${on}.${why}${result}`;
  // ("develops with tempo: bishop to d6 hits your bishop": the move is said already)
  // (one step after another: where it's going, and what that does)
  const goes = /^gets ready for (?:.*, which gets ready for )?([^,]*), which (.*)$/.exec(body);
  if (goes) return `${start} gets ready for ${goes[1]}. Then ${/^\w+ (?:to|taking)/.test(goes[1]) ? `the ${goes[1].split(" ")[0]}` : "it"} ${goes[2]}.${why}${result}`;
  if (/^moves (?:your|the|their) \w+ to [a-h][1-8]$/.test(body)) return `${start} was a little more accurate.`;
  return `${start} ${body.replace(/^develops with tempo: .*?\b(hits|comes)\b/, (_, verb: string) => (verb === "hits" ? "develops with tempo, and hits" : "develops with tempo, and comes"))}.${why}${result}`;
}
