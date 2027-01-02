// The coach's reasons: small positions where we know what the coach should
// spot and say, checked one by one. (A threat they had that the move didn't
// deal with; the weakness a quiet slip made.)
import { headline, readSlip, readingSpeaks } from "../../src/headline";
import { otherLines } from "../../src/otherLines";
import { storyOf } from "../../src/story";
import { missedMove } from "../../src/missedMove";
import { similar } from "../../src/similar";
import { walk } from "../../src/coachRead";
import { ofYourMove } from "../../src/yourMove";
import type { NormalMove } from "chessops/types";
import { parseUci } from "chessops/util";

import { Chess } from "chessops/chess";
import { makeSan, parseSan } from "chessops/san";
import { parseFen } from "chessops/fen";

import { betterCard } from "../../src/better";
import { RATING_COLOUR, badgeSvg } from "../../src/badge";
import { aboutPlayed, betterReason, goodIdea, gradeWords, nothingFalls } from "../../src/grades";
import { RATING_NAMES } from "../../src/ratingNames";
import { materialWords } from "../../src/materialWords";
import { pieceRoute } from "../../src/plans";
import { fenOf, isSacrifice } from "../../src/review";
import { forkOf, freeTake, pinWins, replyWins } from "../../src/tactics";
import { Game } from "../../src/game";
import { asGerund, ignoredThreat, isTrade, midFight, narrateMove, reallyChased, stopsPawn, verdict, whyMove } from "../../src/narrate";
import { mainPoint, slipArrow } from "../../src/pointArrows";
import { makeSquare } from "chessops/util";
import { positionalReason, reasonWords, recaptureReason } from "../../src/reasons";
import type { Evaluation, Review } from "../../src/review";
import { type SetupTry, adviceFrom } from "../../src/sidelines";
import { leftWeak, missedChance, withWeak } from "../../src/missedChance";
import { sidesteps } from "../../src/trades";
import { afterMove } from "../../src/coach";
import { future, hauls, lacksReason, lostBy, lostOutright, withFuture } from "../../src/futures";
import { totals } from "../../src/ledger";
import { asEvent, countWords, hitsPinned, ideaOf, outnumbered, withIdea } from "../../src/winIdea";
import { costWords, playableReply, playableSteps } from "../../src/playable";
import { asksWhy, betterPlan, causeOf, onlyAim, passed, quietWords } from "../../src/quietMove";
import { allowed, wouldHave } from "../../src/whyWorse";
import { turningMove, verdictWords, yourMoveAt } from "../../src/whereWrong";
import { splitToFit } from "../../src/talk";
import { chainFrom, drawingOf } from "../../src/drawings";
import { type Later, failsSteps, laterSteps, mateSteps, nextSteps, tacticSteps, tradeSteps } from "../../src/later";
import { answerSays, courseMoves, pickAnswer, planAfter } from "../../src/whatIf";
import { COURSES } from "../../src/storyLessons";
import { positionKey } from "../../src/coursePlay";
import { type Goal, openingNamed, setupLeft, systemFor } from "../../src/openings";
import { formula } from "../../src/formula";
import { pictureOf } from "../../src/pictures";
import { leadsTo, sequenceSteps, worthPlaying } from "../../src/sequence";
import { laterWords, overPicture, plainWords, spelled } from "../../src/plainWords";
import { emptyReason, whySteps } from "../../src/why";
import { exact } from "../../src/exact";
import { factCheck } from "../../tools/factCheck";
import { nameWords, turnMarks, turnWords } from "../../src/otherSide";
import { PHRASES, type PhraseId, atThatMoment, fits, phrase, showsReply, slipSays, wantsLooks } from "../../src/phrasebook";

const uci = (move: string) => parseUci(move) as NormalMove;

/** The game after these moves, with the last one as the move looked at. */
function at(moves: string[]) {
  const game = new Game();
  for (const move of moves) game.play(uci(move));
  const ply = game.length;
  return { before: game.positionAt(ply - 1), after: game.positionAt(ply), last: ply >= 2 ? uci(moves[ply - 2]) : undefined };
}

export default async function run() {
  const failures: string[] = [];
  let checks = 0;
  const check = (name: string, got: unknown, want: unknown) => {
    checks++;
    if (JSON.stringify(got) !== JSON.stringify(want)) failures.push(`${name}\nWANT: ${JSON.stringify(want)}\nGOT:  ${JSON.stringify(got)}`);
  };
  const threatOf = (moves: string[], reply: string) => {
    const { before, after, last } = at(moves);
    const found = ignoredThreat(before, after, uci(reply), last);
    return found && { victim: found.victim, taker: found.taker, fresh: found.fresh };
  };

  // Their knight hits the e4 pawn; a3 ignores it
  check("Fresh threat ignored", threatOf(["e2e4", "e7e5", "g1f3", "g8f6", "a2a3"], "f6e4"), { victim: "pawn", taker: "knight", fresh: true });
  // Nc3 guards it: no threat left
  check("Threat dealt with", threatOf(["e2e4", "e7e5", "g1f3", "g8f6", "b1c3"], "f6e4"), null);
  // The bishop walks into the queen's reach itself: that's not a threat they had
  check("Move makes its own problem", threatOf(["d2d4", "e7e5", "c1g5"], "d8g5"), null);
  // Taking back isn't ignoring a threat (busy with a trade): their rook took on e4, the bishop eyes the a4 knight
  const trade = (played: string) => {
    const before = Chess.fromSetup(parseFen("6k1/3b4/8/8/N3r3/8/8/4R1K1 w - - 0 1").unwrap()).unwrap();
    const after = before.clone();
    after.play(uci(played));
    const found = ignoredThreat(before, after, uci("d7a4"));
    return found ? found.victim : null;
  };
  check("Recapture", trade("e1e4"), null);
  check("Same, without taking", trade("g1h1"), "knight");
  // The threat was already there before their last move
  check("Older threat ignored", threatOf(["e2e4", "e7e5", "g1f3", "g8f6", "a2a3", "a7a6", "h2h3"], "f6e4"), { victim: "pawn", taker: "knight", fresh: false });
  // (e5 opens the queen's way to the h4 pawn, which the knight cuts off from its rook)
  check("Discovered threat", threatOf(["h2h4", "a7a6", "g1h3", "e7e5", "a2a3"], "d8h4"), { victim: "pawn", taker: "queen", fresh: true });

  // The bubble says it, from each side
  const { before, after } = at(["e2e4", "e7e5", "g1f3", "g8f6", "a2a3"]);
  const review = { rating: "Mistake" } as Review;
  const evaluation = { score: { cp: -40 }, best: uci("f6e4") };
  check("Bubble, yours", verdict(review, before, after, evaluation, "white", 1), "You left your e4 pawn hanging.");
  check("Bubble, theirs", verdict(review, before, after, evaluation, "black", 1), "They left their e4 pawn hanging!");
  check("Bubble, watching", verdict(review, before, after, evaluation, null, 1, true), "White left the e4 pawn hanging.");

  // The weakness a quiet slip makes that the better move doesn't
  const reasonOf = (start: string[] | string, played: string, best: string) => {
    const before = typeof start === "string" ? Chess.fromSetup(parseFen(start).unwrap()).unwrap() : at([...start, played]).before;
    const found = positionalReason(before, uci(played), uci(best));
    return found ? { kind: found.kind, squares: found.squares, file: found.file } : null;
  };
  const italian = ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5", "e1g1", "g8f6"];
  check("Holes in front of the king", reasonOf(italian, "g2g3", "d2d3"), { kind: "king-hole", squares: [23, 21] });
  check("Cover pawn pushed", reasonOf(italian, "h2h4", "d2d3"), { kind: "shield", squares: [31] });
  check("Open file at the king", reasonOf("6k1/5ppp/8/8/5p2/6P1/5P1P/6K1 w - - 0 1", "g3f4", "g1g2"), { kind: "open-file", squares: [], file: 6 });
  check("Isolated pawn", reasonOf(["e2e4", "e7e5", "d2d4", "e5d4", "c2c3", "d4c3"], "b2c3", "b1c3"), { kind: "isolated", squares: [8, 18], file: 0 });
  check("Doubled pawns", reasonOf(["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5", "b1c3", "g8f6", "d2d3", "c6a5", "e1g1", "a5c4"], "d3c4", "a2a3"),
    { kind: "doubled", squares: [10, 26], file: 2 });
  check("Backward pawn", reasonOf(["e2e4", "c7c5", "g1f3", "d7d6", "d2d4", "c5d4", "f3d4", "g8f6", "b1c3", "e7e6", "f1e2"], "e6e5", "a7a6"),
    { kind: "backward", squares: [43] });
  check("No weakness: a developing move", reasonOf(italian, "b1c3", "d2d3"), null);
  // The pieces: what the move did with them that the better one didn't
  const kindOf = (start: string[] | string, played: string, best: string) => reasonOf(start, played, best)?.kind ?? null;
  check("Queen out early", kindOf(["e2e4", "e7e5"], "d1h5", "g1f3"), "early-queen");
  check("King left in the centre", kindOf(["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5"], "a2a3", "e1g1"), "king-centre");
  check("Queen going home isn't early", kindOf(["e2e4", "d7d5", "e4d5", "d8d5", "b1c3", "d5a5", "d2d4", "c7c6", "g1f3"], "a5d8", "c8f5"), "same-piece");
  check("Same piece again", kindOf(["e2e4", "e7e5", "g1f3", "b8c6"], "f3g5", "f1c4"), "same-piece");
  check("Blocks the d-pawn", kindOf(["e2e4", "e7e5"], "f1d3", "g1f3"), "blocks-pawn");
  check("Blocks it, when the pawn should go there", kindOf(["e2e4", "e7e5", "g1f3", "b8c6"], "f1d3", "d2d3"), "blocks-pawn");
  check("Knight on the edge", kindOf(["e2e4", "e7e5"], "b1a3", "g1f3"), "rim");
  check("Piece does less", reasonOf("r4rk1/ppp2ppp/2n2n2/3p4/3P4/2NB1N2/PPP2PPP/R4RK1 w - - 0 12", "d3e2", "f1e1"),
    { kind: "passive", squares: [12], file: undefined });
  check("Said with its reach", reasonWords({ kind: "passive", squares: [12], role: "bishop", reach: [8, 5] }, "white", "white"),
    "That puts your bishop where it does less: it reaches 5 squares instead of 8.");
  check("Taking back is fine", kindOf(["e2e4", "e7e5", "g1f3", "d7d6", "f1c4", "c8g4", "b1c3", "g4f3"], "d1f3", "g2f3"), null);
  check("Said plainly", reasonWords({ kind: "isolated", squares: [8], file: 0 }, "white", "white"), "That leaves your a-pawn isolated.");
  check("Two isolated", reasonWords({ kind: "isolated", squares: [8, 18], file: 0 }, "white", "white"), "That leaves your a- and c-pawns isolated.");
  check("Said as your chance", reasonWords({ kind: "doubled", squares: [10, 26], file: 2 }, "white", "black"), "They've doubled their pawns on the c-file.");
  check("Said by colour", reasonWords({ kind: "king-hole", squares: [21], file: undefined }, "white", null), "That leaves a hole on f3, right in front of White's king.");

  // The better move, said as a coach would
  check("Gerund", asGerund("it brings the rook into play"), "bringing the rook into play");
  check("Gerund, two verbs", asGerund("it develops your knight and attacks their pawn"), "developing your knight and attacking their pawn");
  check("Gerund, doubling", asGerund("stops their b-pawn coming to b5"), "stopping their b-pawn coming to b5");
  // a4 stops ...b5 chasing the c4 bishop (after ...a6)
  const a4 = at(["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5", "e1g1", "g8f6", "d2d3", "d7d6", "c2c3", "a7a6", "a2a4"]);
  check("Stops their pawn", stopsPawn(a4.before, uci("a2a4"), "white"), "stops their b-pawn coming to b5 to chase your bishop");
  check("Doesn't stop anything", stopsPawn(a4.before, uci("h2h3"), "white"), undefined);
  // Bxe6 fxe6 is a trade, not a win
  const swap = at(["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5", "e1g1", "g8f6", "d2d3", "d7d6", "c2c3", "c8e6"]);
  check("A trade wins nothing", isTrade(swap.after, uci("c4e6")), true);
  check("A free take isn't a trade", isTrade(at(["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "c6a5", "e1g1"]).after, uci("a5c4")), false);
  // A knight going back to make way for a pawn
  const back = at(["e2e4", "e7e5", "g1f3", "b8c6", "h2h3", "a7a6"]);
  check("Knight steps back", narrateMove(back.after, uci("f3h2"), "white"), "Your knight steps back, making way for your f-pawn.");

  // A knight joining the attack on the king (after ...Bh3 chased the rook to e1)
  const sample = ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4", "f8c5", "e1g1", "g8f6", "g2g3", "d7d6", "d2d3", "e8g8", "c2c3", "a7a6",
    "h2h4", "c5a7", "b2b4", "h7h6", "a2a4", "c8h3", "f1e1"];
  check("Joins the attack", narrateMove(at(sample).after, uci("f6g4"), "white"), "Their knight joins the attack, eyeing f2 and h2 next to your king.");

  // A knight's route: d2, then f1, g3 and f5, where no pawn can chase it
  const routeStart = Chess.fromSetup(parseFen("6k1/pp3p1p/3p4/8/4P3/8/PP1N1PPP/6K1 b - - 0 1").unwrap()).unwrap();
  const route = pieceRoute(routeStart, uci("b1d2"), ["d2f1", "a7a6", "f1g3", "a6a5", "g3f5"].map(uci), "white", "white");
  check("Knight route", route?.text, "Your knight is on its way to f5, where no pawn can chase it away.");
  check("Route squares", route?.stops, [1, 11, 5, 22, 37]);
  check("No route for one hop", pieceRoute(routeStart, uci("b1d2"), ["a2a3"].map(uci), "white", "white"), undefined);

  // Which piece takes back: 7...Nxf6 frees the c8 bishop and keeps the queen home (7...Qxf6 can be hit by Bg5)
  const pirc = at(["e2e4", "d7d6", "f1e2", "g8f6", "b1c3", "b8d7", "e2c4", "e7e5", "c3d5", "f6e4", "d2d3", "e4f6", "d5f6"]);
  check("Take back with the knight", recaptureReason(pirc.after, uci("d8f6"), uci("d7f6")),
    { role: "knight", frees: { role: "bishop", square: 58 }, develops: false, queenHome: true });
  check("Same piece, no choice", recaptureReason(pirc.after, uci("d7f6"), uci("d7f6")), undefined);
  // the slower route of the King's Indian knight: g5, then e6
  const kid = Chess.fromSetup(parseFen("r1bq1rk1/pppnn1bp/3p2p1/3Ppp2/2P1P3/2N1BN1P/PP2BPP1/R2Q1RK1 w - - 0 11").unwrap()).unwrap();
  const kidAfter = kid.clone();
  kidAfter.play(uci("f3g5"));
  check("Knight to e6", pieceRoute(kidAfter, uci("f3g5"), ["a7a6", "g5e6"].map(uci), "white", "white")?.text,
    "Your knight is on its way to e6, where no pawn can chase it away.");

  // Tactics, from the Coach Check review of real games
  const fen = (text: string) => Chess.fromSetup(parseFen(text).unwrap()).unwrap();
  const played = (position: Chess, move: string) => { const next = position.clone(); next.play(uci(move)); return next; };
  // a rook trade is not a dropped rook
  const rookTrade = fen("3r1rk1/ppp2pbp/4bnp1/1N2B3/P3P3/1P5P/2P1BPP1/R2R2K1 b - - 0 15");
  check("Rook trade loses nothing", replyWins(rookTrade, uci("d8d1"), played(rookTrade, "d8d1"), uci("a1d1")), 0);
  // the queen out on h4 can just be taken
  check("Free queen", freeTake(fen("rnb1kbnr/pppp1ppp/4p3/8/3P3q/5N2/PPP1PPPP/RNBQKB1R w KQkq - 2 3"), uci("f3h4")),
    { victim: "queen", square: 31, taker: "knight", free: true });
  // forks: the knight on f2, and a pawn taking on e5
  const knightFork = forkOf(fen("rn2k2r/pppbppbp/6p1/1B2P1N1/6n1/2N5/PPP2PPP/R1BK3R b kq - 4 9"), uci("g4f2"));
  check("Knight fork with check", knightFork && { check: knightFork.check, hits: knightFork.hits.map((h) => h.role) }, { check: true, hits: ["rook"] });
  const pawnFork = forkOf(fen("r1bqk2r/ppp2ppp/2nb1n2/4p3/2pP1B2/2N2NP1/PP2PPBP/R2QK2R w KQkq - 0 8"), uci("d4e5"));
  check("Pawn fork", pawnFork?.hits.map((h) => h.role).sort(), ["bishop", "knight"]);
  // a bishop pinning the queen to the king
  const pinned = fen("r4rk1/pp3ppp/n1n1b3/8/6q1/P1NQB1P1/1P3P1P/3R1K1R w - - 3 20");
  check("Pin wins the queen", pinWins(played(pinned, "c3b5"), uci("e6c4"))?.role, "queen");
  // a king move that hits their rook back isn't a sacrifice
  const kingBack = fen("2kr4/p5pp/PpR1b3/5p2/8/8/3rBPPP/4K2R b K - 0 26");
  check("Counter-attack is no sacrifice", isSacrifice(kingBack, uci("c8d7"), played(kingBack, "c8d7")), undefined);

  // Good moves with a better one: how the coach compares them (positions and Stockfish's results from real games)
  const ev = (cp: number, best: string, line: string, secondCp?: number): Evaluation =>
    ({ score: { cp }, best: uci(best), line, ...(secondCp === undefined ? {} : { secondScore: { cp: secondCp } }) });
  const compare = (position: string, move: string, best: string, before: Evaluation, after: Evaluation) => {
    const card = betterCard(fen(position), uci(move), uci(best), before, after, fen(position).turn);
    return { tier: card.tier, texts: card.pages.map((page) => `${page.show}: ${page.text}`) };
  };
  // what your move allowed: their bishop comes to g4 with a hit on your queen, which h3 stops
  check("What it allowed", compare("r1bqkb1r/1pp2pp1/p4n1p/4p3/2B1Pn2/2N1BQ2/PPP2PPP/R3K1NR w KQkq - 2 12", "e3f4", "h2h3",
    ev(45, "h2h3", "h2h3 f4e6 g1e2 c7c5 e1g1", 36), ev(20, "c8g4", "c8g4 f3e3 e5f4 e3f4 f8d6", 274)), { tier: "allowed", texts: [
    "reply: That lets them answer with their bishop to g4: it develops their bishop and attacks your queen.",
    "best: Your pawn to h3 first takes that answer away, and it takes a key square away from their knight and bishop.",
  ] });
  // the queen out early, with the king still at home: the knight first
  check("Better order", compare("rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2", "d1h5", "g1f3",
    ev(22, "g1f3", "g1f3 b8c6 d2d4 e5d4", 16), ev(-28, "b8c6", "b8c6 f1c4 g7g6 h5d1", -23)), { tier: "order", texts: [
    "best: Your king is still in the centre, so your knight to f3 comes first: it develops your knight. Your queen to h5 can wait.",
  ] });
  // taking back with the knight instead of the pawn that frees the bishop
  check("Right piece to take back with", compare("r1bqk1nr/pp2bppp/2Pp4/nB2p3/4P3/5N2/PPP2PPP/RNBQK2R b KQkq - 0 7", "a5c6", "b7c6",
    ev(7, "b7c6", "b7c6 b5d3 a5b7", 5), ev(18, "b5a4", "b5a4 c8e6 b1c3 a7a6", 15)).texts, [
    "best: Your better option was taking back with the pawn. It frees your bishop on c8.",
  ]);
  // a knight trade that looks like winning a piece: no reason that holds up, so none is made up
  check("A little more accurate", compare("r4rk1/p1p1qppp/2p5/3p4/1P2n1b1/P1N2N2/4QPPP/R3KB1R w KQ - 1 16", "c3e4", "e2e3",
    ev(-63, "e2e3", "e2e3 e7f6 a1c1 f8e8", -106), ev(-118, "d5e4", "d5e4 e2e3 e7f6 e3d4 e4f3 d4f6 g7f6", 184)), { tier: "plain", texts: [
    "best: Your queen to e3 was a little more accurate here.",
  ] });
  // within 1%: no card, the other move named as just as good
  const start = new Game();
  const opening = start.positionAt(0);
  const d4 = played(opening, "d2d4");
  const close = { rating: "Excellent", symbol: "", text: "", loss: 0, chanceBefore: 53, chanceAfter: 52.5, bestSan: "e4" } as unknown as Review;
  check("Just as good", verdict(close, opening, d4, ev(22, "g8f6", "g8f6 c2c4"), "white", 1, false, ev(38, "e2e4", "e2e4 e7e5")),
    "Strong, that keeps things going your way. Your pawn to e4 is just as good.");

  // When they leave your line: keep your opening (in its best order) or switch
  const tried = (opening: string, loss: number, words: string[], extra: Partial<SetupTry> = {}): SetupTry =>
    ({ opening, moves: [], line: [], words, have: ["a pawn on d6", "a knight on f6"], loss, ...extra });
  const keep = adviceFrom("Black Lion", [tried("Black Lion", 0.4, ["pawn to c6", "pawn to e5", "bishop to e7"]), tried("Pirc", 1.2, ["pawn to g6"])]);
  check("Sideline: keep, in this order", [keep?.kind, keep?.words],
    ["keep", "Your Black Lion holds level here. In this order: pawn to c6, pawn to e5, bishop to e7."]);
  const near = adviceFrom("Black Lion", [tried("Black Lion", 4.2, ["knight to d7"]), tried("Pirc", 1.8, ["pawn to g6"])]);
  check("Sideline: a small difference keeps your opening", [near?.kind, near?.opening], ["keep", "Black Lion"]);
  const change = adviceFrom("Black Lion", [tried("Black Lion", 7.5, ["pawn to e5"]), tried("King's Indian", 0.6, ["pawn to g6", "bishop to g7", "castling"])]);
  check("Sideline: switch", [change?.kind, change?.words], ["switch",
    "Your King's Indian setup holds level here. You already have a pawn on d6 and a knight on f6. Next: pawn to g6, bishop to g7, castling. Your Black Lion falls a little behind here."]);
  const answer = adviceFrom("Jobava", [tried("Jobava", 9, ["knight to c3"]), tried("Jobava", 2, ["pawn to e4", "knight to c3"], { adapt: true }), tried("London", 1.5, ["bishop to f4"])]);
  check("Sideline: your opening's own answer first", [answer?.kind, answer?.opening, answer?.words], ["keep", "Jobava",
    "Your Jobava holds level here if you start with pawn to e4. In this order: pawn to e4, knight to c3."]);

  // Where did it go wrong: the move that turned the game, and what the coach says about your answer
  const r = (before: number, after: number) => ({ rating: "Good", chanceBefore: before, chanceAfter: after } as Review);
  const moverOf = (ply: number) => (ply % 2 ? "white" : "black") as "white" | "black";
  // white: a small slip at move 3 (ply 5), the game turns at move 7 (ply 13: level to lost)
  const lostGame = Array.from({ length: 20 }, () => r(50, 50));
  lostGame[4] = r(60, 50);
  lostGame[12] = r(55, 15);
  lostGame[16] = r(15, 5);
  check("Where it went wrong: the swing that changed who was better", turningMove(lostGame, "white", moverOf), 13);
  check("Where it went wrong: only your own moves", turningMove(lostGame, "black", moverOf), null);
  check("Where it went wrong: your move at or before the board", [yourMoveAt(14, "white", moverOf), yourMoveAt(0, "white", moverOf)], [13, null]);
  const why = "You left your knight hanging.";
  check("Where it went wrong: spot on", verdictWords(13, 13, [13], why).text, "Spot on: move 7 is where it turned. You left your knight hanging.");
  check("Where it went wrong: close", verdictWords(15, 13, [13], why), { text: "Close: it turned one move earlier, at move 7. You left your knight hanging.", right: true });
  check("Where it went wrong: another slip", verdictWords(17, 13, [13, 17], why).text, "Move 9 hurt too, but the big turn was move 7. You left your knight hanging.");
  check("Where it went wrong: a fine move", verdictWords(5, 13, [13], why, "Good"), { text: "Not this time: your move 3 was fine. It turned at move 7. You left your knight hanging.", right: false });
  check("Where it went wrong: no one move", verdictWords(9, null, [], "").text.startsWith("There wasn't one move that lost it"), true);

  // The end of a line: where material stands, not only what the line wins
  const pos = (fen: string) => Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
  // (White two pawns down at the start: winning two back is level, not "two pawns up")
  check("Line outcome: two pawns back from two down is level", materialWords(pos("4k3/pp6/8/8/8/8/8/4K3 w - - 0 1"), pos("4k3/8/8/8/8/8/8/4K3 w - - 0 1"), "white", "white"),
    "you win the material back, and it's level.");
  check("Line outcome: one back from two down", materialWords(pos("4k3/pp6/8/8/8/8/8/4K3 w - - 0 1"), pos("4k3/p7/8/8/8/8/8/4K3 w - - 0 1"), "white", "white"),
    "you win some of it back, but you are still a pawn down.");
  check("Line outcome: two pawns won from level", materialWords(pos("4k3/pp6/8/8/8/8/PP6/4K3 w - - 0 1"), pos("4k3/8/8/8/8/8/PP6/4K3 w - - 0 1"), "white", "white"),
    "you come out two pawns up.");
  check("Line outcome: a queen each is a trade, and a knight won from level", materialWords(pos("3qk3/8/2n5/8/8/8/8/2NQK3 w - - 0 1"), pos("4k3/8/8/8/8/8/8/2N1K3 w - - 0 1"), "white", "white"),
    "you come out a knight up.");
  check("Line outcome: their queen", materialWords(pos("3qk3/8/8/8/8/8/8/3RK3 w - - 0 1"), pos("4k3/8/8/8/8/8/8/3RK3 w - - 0 1"), "white", null),
    "White wins Black's queen.");
  check("Line outcome: a queen trade wins nothing", materialWords(pos("3qk3/8/8/8/8/8/8/3QK3 w - - 0 1"), pos("4k3/8/8/8/8/8/8/4K3 w - - 0 1"), "white", "white"), undefined);

  // Why a slip was one, when nothing is lost that you can count
  const lets = (fen: string, played: string, best: string, reply: string, bestLine = best, replyLine = reply, cost = 8) => allowed(pos(fen), uci(played), uci(best), uci(reply), bestLine, replyLine, true, cost);
  const instead = (fen: string, played: string, best: string, bestLine = best, cost = 8) => wouldHave(pos(fen), uci(played), uci(best), bestLine, cost);
  const opening0 = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const knights = "rnbqkb1r/ppp1pppp/5n2/3p4/3P4/2N5/PPP1PPPP/R1BQKBNR w KQkq - 0 3";
  const twoPawns = "rnbqkbnr/pp2pppp/8/2pp4/3P4/4PN2/PPP2PPP/RNBQKB1R b KQkq - 0 3";
  check("Why worse: their pawn comes and hits a piece", lets("rnbqkbnr/ppp2ppp/4p3/8/3Pp3/2N5/PPP2PPP/R1BQKBNR b KQkq - 0 4", "d8d5", "g8f6", "c3d5"), undefined);
  check("Why worse: a pawn hits the queen", lets("rnbqkbnr/pp1ppppp/8/2p5/8/5N2/PPPPPPPP/RNBQKB1R b KQkq - 0 2", "d8a5", "b8c6", "b2b4"), "That lets their pawn come to b4 and hit your queen.");
  check("Why worse: your pawn could have been there first", lets("r1bqkbnr/pppp1ppp/2n5/8/4p3/2N2N2/PPPP1PPP/R1BQKB1R b KQkq - 0 4", "a7a6", "d7d5", "d2d4"), undefined);
  check("Why worse: the pressure let go", lets(twoPawns, "c5c4", "g8f6", "b2b3"), "That takes the pressure off their d4 pawn.");
  check("Why worse: the pressure kept", lets(twoPawns, "g8f6", "c5d4", "c2c3"), undefined);
  const eyed = "rn1qkbnr/ppp1pppp/8/3p4/3P2b1/5N2/PPP1PPPP/RNBQKB1R w KQkq - 0 3";
  check("Why worse: doubled pawns", lets(eyed, "a2a3", "f3e5", "g4f3", "f3e5 g4f5", "g4f3 e2f3"), "That lets their bishop double your pawns.");
  check("Why worse: doubled pawns coming anyway", lets(eyed, "a2a3", "h2h3", "g4f3", "h2h3 g4f3 e2f3", "g4f3 e2f3"), undefined);
  check("Why worse: a small thing isn't the reason for a big loss", lets(eyed, "a2a3", "f3e5", "g4f3", "f3e5 g4f5", "g4f3 e2f3", 30), undefined);
  check("Would have: hits the bishop", instead(eyed, "a2a3", "h2h3"), "Pawn to h3 would have hit their bishop.");
  check("Would have: space in the centre", instead(opening0, "a2a3", "e2e4"), "Pawn to e4 would have taken space in the centre.");
  check("Would have: nothing when yours did it too", instead(opening0, "d2d4", "e2e4"), undefined);
  check("Would have: a queen facing a queen is no attack", instead("3qk3/8/8/8/8/8/8/3QK3 w - - 0 30", "e1f1", "d1d2"), undefined);
  check("Would have: a passed pawn", instead("6k1/8/8/8/P7/8/8/6K1 w - - 0 40", "g1f1", "a4a5"), "Your a-pawn could have run on to a5.");
  check("Would have: castling", instead("rnbqk2r/pppp1ppp/5n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4", "a2a3", "e1h1"), "Castling would have got your king safe.");
  check("Would have: stopped them castling", instead("rnbqkb1r/pppp1ppp/8/4p3/2B1n3/8/PPPP1PPP/RNBQK1NR w KQkq - 0 4", "a2a3", "c4f7", "c4f7 e8f7"), "Bishop taking on f7 would have stopped them castling.");
  check("Would have: quiet knights say nothing", instead(knights, "a2a3", "a2a4"), undefined);

  // The main point of a good move: the words, and the arrows that show it
  const point = (fen: string, move: string, listener: "white" | "black" | null, line?: string) => {
    const found = mainPoint(Chess.fromSetup(parseFen(fen).unwrap()).unwrap(), uci(move), listener, line);
    return found && [found.words, ...found.arrows.map((a) => `${a.kind} ${makeSquare(a.from)}${makeSquare(a.to)}`)];
  };
  check("Point: guards a pawn", point("rn2k2r/ppp2ppp/5n2/3pp3/1P5b/N6K/P1PPPq1P/R1BQ2R1 b kq - 0 1", "f6h5", "black"),
    ["Your knight now guards your g7 pawn from their rook.", "threat g1g7", "point h5g7"]);
  check("Point: joins the bishop", point("rnbqkb1r/ppp1pp1p/5np1/3p4/3P1B2/2N5/PPP1PPPP/R2QKBNR w KQkq - 0 4", "c3b5", "white"),
    ["Your knight joins the bishop in attacking c7.", "point f4c7", "point b5c7"]);
  const indian = "r1bq1rk1/ppp1npbp/3p1np1/3Pp3/2P1P3/2N5/PP2BPPP/R1BQNRK1 b - - 2 9";
  check("Point: makes way for the f-pawn", point(indian, "f6d7", "black"), ["Your knight makes way for the f-pawn to push to f5.", "idea f7f5"]);
  check("Point: theirs too", point(indian, "f6d7", "white"), ["Their knight makes way for the f-pawn to push to f5.", "idea f7f5"]);
  check("Point: nothing to make way for", point("rnbqkb1r/pppppppp/5n2/8/8/2N5/PPPPPPPP/R1BQKBNR b KQkq - 0 2", "f6g8", "black"), undefined);
  check("Point: gets away", point("rnbqkbnr/ppp2ppp/8/4p3/2Bp4/2N5/PPPP1PPP/R1BQK1NR w KQkq - 0 4", "c3e4", "white")?.slice(0, 2),
    ["Your knight gets away from their pawn.", "threat d4c3"]);
  check("Point: their attack is the threat", point("rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2", "g1f3", "black"), ["Their knight now attacks your e5 pawn.", "threat f3e5"]);
  check("Point: room for the bishop, when it's coming", point("rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R w KQkq - 0 2", "g2g3", "white", "d7d5 f1g2 g8f6"),
    ["That makes room for your bishop to come to g2.", "idea f1g2"]);
  check("Point: nothing without a plan", point("rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R w KQkq - 0 2", "g2g3", "white", "d7d5 d2d4"), undefined);
  check("Point: a check is no pin", point("4k3/8/2n5/8/8/8/8/3QK3 w - - 0 1", "d1a4", "white"), ["Your queen pins their knight to the king.", "point a4e8"]);
  check("Point: a check is no pin, beside it", point("4k3/3p4/8/8/8/8/8/R3K3 w - - 0 1", "a1a8", "white"), undefined);
  check("Slip: the take the words name", slipArrow(after, uci("f6e4"), "You left your e4 pawn hanging."), [{ from: 45, to: 28, kind: "threat" }]);
  check("Slip: words about something else", slipArrow(after, uci("f6e4"), "Not bad, but there was something stronger."), []);

  // A missed chance: a threat, the right moves in the wrong order, a piece to chase (and nothing when nothing holds)
  const chance = (fen: string, played: string, line: string, cost = 15, reply?: string) =>
    missedChance(pos(fen), uci(played), uci(line.split(" ")[0]), line, reply ? uci(reply) : undefined, cost);
  check("Missed: a piece to go after", chance("r1b1kb1r/pp3ppp/2pP4/8/3BNn2/8/P4PPP/R3KB1R b KQkq - 2 15", "f4e6", "c8f5 f2f3 f5e4 f3e4 f8d6")?.text,
    "Bishop to f5 would have gone after their knight on e4.");
  check("Missed: checkmate threatened", chance("r1b1k1r1/p7/2pp4/4pPq1/P6b/B2P1P2/2P1K3/R2Q1B2 b q - 0 24", "g5f5", "g5g3 e2d2 g3f4 d2c3 a8b8")?.text,
    "Queen to g3 would have threatened checkmate on f2.");
  check("Missed: the order", chance("6k1/2q2ppp/4p3/8/8/5Q2/5PPP/3rR1K1 w - - 0 30", "e1d1", "f3a8 c7d8 e1d1 d8a8")?.text,
    "Right idea, wrong order: the check on a8 first, then your move.");
  check("Missed: the queen drawn out", chance("r1bqkb1r/ppp1pppp/2n2n2/3p4/2PP4/5N2/PP2PPPP/RNBQKB1R w KQkq - 1 4", "b1c3", "c4d5 d8d5 b1c3 d5a5 c1d2")?.text,
    "Pawn taking on d5 would have drawn their queen to d5, for your knight to chase.");
  check("Missed: a file for the rook", chance("r3k2r/pp3ppp/3p2n1/4p3/5P2/3P4/PPP3PP/R4RK1 w kq - 0 18", "h2h3", "f4e5 g6e5 a1e1 e8g8 d3d4", 8)?.text,
    "Pawn taking on e5 would have opened the f-file for your rook.");
  check("Missed: behind the passed pawn", chance("8/2pn4/3r1k1p/5p2/P1B5/8/5PPP/4R1K1 w - - 2 29", "g2g3", "e1a1 d7e5 c4f1 c7c5 a4a5 f5f4 a5a6")?.text,
    "Rook to a1 would have got behind your a-pawn, to help it run.");
  check("Missed: nothing to say", chance("6k1/5ppp/8/8/8/8/5PPP/4R1K1 b - - 1 28", "h7h6", "g7g6 e1a1 g8g7 g1f1 g7f6"), undefined);
  // (what their last move left weak: the queen leaves her knight, or a piece goes where it can be hit)
  const guard = leftWeak(pos("3qk3/8/8/3n4/8/8/4P3/4K1Q1 b - - 0 1"), pos("4k2q/8/8/3n4/8/8/4P3/4K1Q1 w - - 1 2"), uci("e2e4"), 35);
  check("Left weak: stopped guarding", withWeak("Pawn to e4 would have hit their knight.", guard, "pawn to e4 would have hit it"),
    "Their queen stopped guarding the knight on d5. Pawn to e4 would have hit it.");
  const put = leftWeak(pos("4k3/2n5/8/8/8/8/4P3/4K3 b - - 0 1"), pos("4k3/8/8/3n4/8/8/4P3/4K3 w - - 1 2"), uci("e2e4"), 35);
  check("Left weak: put there", withWeak("Pawn to e4 would have hit their knight.", put, "pawn to e4 would have hit it"), "Their knight wasn't safe on d5. Pawn to e4 would have hit it.");
  // Quiet slips: why, from asking what if
  const [r1, r2] = [uci("b5b4"), uci("e6e5")];
  check("Quiet: they had a plan, and it's still on", causeOf({ best: 50, played: 40, passed: 40, without: 45 }, r1, r1), "plan");
  check("Quiet: one answer is the whole trouble", causeOf({ best: 50, played: 40, passed: 44, without: 49 }, r1, r2), "allows");
  check("Quiet: as good as passing", causeOf({ best: 50, played: 40, passed: 41, without: 41 }, r1, r2), "wasted");
  check("Quiet: passing was better, so the move did it", causeOf({ best: 50, played: 40, passed: 49, without: 41 }, r1, r2), "harm");
  check("Quiet: too small, or a bit of each", [causeOf({ best: 50, played: 47 }, r1, r2), causeOf({ best: 50, played: 40, passed: 45, without: 45 }, r1, r2)], [undefined, undefined]);
  check("Quiet: which slips are asked about", ["Inaccuracy", "Mistake", "Miss", "Blunder", "Good"].map(asksWhy), [true, true, true, false, false]);
  check("Quiet: no passing in check", passed(pos("4k3/8/8/8/8/8/4r3/4K3 w - - 0 1")), undefined);
  const look = (cp: number, line: string, second?: number) => ({ score: { cp }, best: uci(line.split(" ")[0]), line, ...(second === undefined ? {} : { secondScore: { cp: second } }) }) as unknown as Evaluation;
  const open9 = pos("6k1/5ppp/8/1p6/2p5/2N5/3B1PPP/6K1 w - - 6 26");
  const plan = quietWords(open9, uci("d2c1"), look(-100, "g1f1 b5b4 c3e4 c4c3"), look(-300, "b5b4 c3e2 c4c3 g1f1", -290), look(-310, "b5b4 c3a4"));
  check("Quiet: their plan, in words and an arrow", [plan?.words, plan?.arrows], ["This doesn't stop their plan: pawn to b4, which chases your knight away.", [{ from: uci("b5b4").from, to: uci("b5b4").to, kind: "threat" }]]);
  const rook = pos("5rk1/pp4pp/3b4/3p4/3P4/3B4/PP4PP/5RK1 b - - 1 26");
  // (castling is possible after the bishop goes anywhere: what only c4 does is cover e6)
  const early = pos("r3k3/pp1b2pp/2p5/5p2/8/8/P4PPP/2R1KB1R b Kq - 0 1");
  check("Quiet: a reason a worse move shares isn't the reason, and castling came a move too soon", quietWords(early, uci("e8a8"), look(-300, "d7e6 f1c4 e6c4 c1c4 e8c8"), look(-120, "f1c4 h7h6 e1g1", -290), undefined)?.words,
    "This lets them play bishop to c4, which covers e6, the square your bishop wanted. Right idea, wrong order: bishop to e6 first, then castle.");
  // Playable: only a quiet reply makes it a slip, and the coach can say what that does
  const [wasLook, isLook] = [look(-240, "d7e6 f1c4 e6c4 c1c4 e8c8"), look(-120, "f1c4 h7h6 e1g1", -290)];
  const reply1 = playableReply(early, uci("e8a8"), wasLook, isLook);
  check("Playable: what their one quiet reply does", reply1, "covers e6, the square your bishop wanted");
  check("Playable: not when another reply is as good", playableReply(early, uci("e8a8"), wasLook, look(-120, "f1c4 h7h6 e1g1", -130)), undefined);
  check("Playable: not when it costs much more", playableReply(early, uci("e8a8"), look(-600, "d7e6 f1c4 e6c4 c1c4 e8c8"), isLook), undefined);
  const steps = playableSteps(early, uci("e8a8"), wasLook, isLook, reply1!);
  check("Playable: the four steps", steps.map((s) => s.text), ["Playable: many players won't find the answer.", "Bishop to c4 keeps your bishop off e6.",
    "You'd still be ahead: one pawn, not two.", "Play bishop to e6 first, then castle."]);
  check("Playable: the better move meets their reply, in arrows", steps[3].arrows, [{ from: uci("f1c4").from, to: uci("f1c4").to, kind: "threat" }, { from: uci("e6c4").from, to: uci("e6c4").to, kind: "point" }]);
  check("Playable: what it costs", [costWords(20, -30), costWords(-110, -210), costWords(-20, -110), costWords(130, 80)], ["The game would be about level.", "You'd be about two pawns behind, not one.", "They'd be better, by about one pawn.", "You'd still be ahead, just by a little less."]);
  const castled = afterMove(early, uci("e8a8"));
  check("Quiet: clearing the way to castle is shared by every bishop move", [onlyAim(castled, uci("f1c4"), undefined, "black", { moves: [], all: true }), onlyAim(castled, uci("f1c4"), undefined, "black", { moves: [], all: false })],
    [undefined, "clears the way for them to castle"]);
  check("Quiet: nothing done, and what the better move does", quietWords(rook, uci("g8h8"), look(-200, "f8e8 g1f2 g7g6"), look(-60, "f1e1 f8c8 g2g3", -50), look(-70, "g2g3 f8c8"))?.words,
    "The position asked for more than that. Rook to e8 takes the open e-file.");
  // Trades that helped them, the wrong piece taking, and what a better quiet move is for
  const said = (fen: string, played: string, best: string, reply: string) => quietWords(pos(fen), uci(played), look(pos(fen).turn === "white" ? 100 : -100, best), look(pos(fen).turn === "white" ? -100 : 100, reply), undefined)?.words;
  check("Trade: it gives them the open file", said("2r3k1/5ppp/4p3/3p4/8/4P3/5PPP/2R2RK1 b - - 1 24", "c8c1", "e6e5 c1c8", "f1c1 g8f8"),
    "That trade helps them: it gives them the open c-file.");
  check("Trade: it brings a piece out", said("rn2k3/pp3ppp/2p5/3P4/8/2N5/PP3PPP/4K1N1 w - - 0 15", "d5c6", "g1f3 c6d5 c3d5", "b8c6 g1f3"),
    "That trade helps them: it develops their knight. Knight to f3 develops your knight.");
  check("Trade: the pawn that takes back hits something", said("4k3/ppp2ppp/8/3p4/2n5/3Q4/3N1PPP/4K3 w - - 0 22", "d2c4", "d2f3 c4d6 f3e5", "d5c4 d3e2"),
    "That trade helps them: it leaves a pawn hitting your queen. Knight to f3 keeps their knight out of e5, where it could hit your queen.");
  check("Trade: the rook should take", said("7k/6pp/4b3/8/8/1Q6/5PPP/4R1K1 w - - 0 21", "b3e6", "e1e6 g7g6", "g7g6 e6e7"),
    "Better to take with the rook: it gives you the open e-file.");
  const plan2 = (fen: string, played: string, best: string) => betterPlan(pos(fen), uci(played), look(0, best));
  check("Plan: behind the pawn that goes next", plan2("6k1/5ppp/8/8/8/4B3/2P2PPP/3R2K1 w - - 0 22", "h2h3", "d1c1 g8f8 c2c4"),
    "There was a better plan. Rook to c1 gets behind your c-pawn, ready to push it to c4.");
  check("Plan: a pawn that challenges theirs", plan2("6k1/5p2/7p/6p1/8/8/5PPP/6K1 w - - 0 31", "g1f1", "h2h4 g5g4 g1f1"),
    "There was a better plan. Pawn to h4 challenges their g5 pawn.");
  check("Plan: an only guard, tied down", plan2("1r4k1/q4ppp/8/8/8/4P3/2Q2PPP/6K1 w - - 0 31", "h2h3", "c2b2 g7g6"),
    "There was a better plan. Queen to b2 ties their queen to guarding the rook on b8.");
  const step = (fen: string, played: string, line: string, wanted: string) => sidesteps(pos(fen), uci(played), uci(line.split(" ")[0]), line, uci(wanted));
  check("Sidestep: before a pawn chases it", step("4k3/8/8/4n3/8/8/5P2/4K3 b - - 0 1", "e8e7", "e5c6 e1e2", "f2f4"), "moves out of the way before their f-pawn can chase it");
  check("Sidestep: kept from a swap", step("4k3/8/8/8/4n3/2B5/8/4K3 w - - 0 1", "e1e2", "c3d4 e8e7", "e4c3"), "keeps your bishop from being swapped for their knight");
  check("Sidestep: a push stopped", step("4k3/8/8/1p6/2p5/1P6/8/4K3 w - - 0 1", "e1e2", "b3c4 b5c4", "b5b4"), "stops their pawn coming to b4");
  check("Sidestep: there first", step("4k3/8/2p5/8/2P5/8/8/4K3 b - - 0 1", "e8e7", "c6c5 e1e2", "c4c5"), "gets there before their c-pawn can");
  check("Sidestep: your move stopped it too", step("4k3/8/2p5/8/2P5/8/8/4K3 b - - 0 1", "c6c5", "c6c5 e1e2", "c4c5"), undefined);
  check("Plan: nothing to say, so nothing said", plan2("4k3/8/8/8/8/8/P7/4K3 w - - 0 1", "e1d1", "e1f1 e8e7"), undefined);
  // The two futures: the reason comes from what Stockfish answers, and only when the board bears it out
  const none = "Playable, but there was a better move.";
  const see = (cp: number, line: string) => ({ score: { cp }, line });
  const loose = pos("6k1/5ppp/8/8/4n3/8/5PPP/3Q2K1 w - - 0 30");
  const threat = { played: see(300, "e4f6 d1d8"), better: see(480, "e4f6 d5a8 f6e8"), threat: see(900, "d5e4 g7g6 e4e8"), idle: see(480, "d1d5 e4f6") };
  check("Futures: what the better move threatens", withFuture(none, loose, uci("h2h3"), uci("d1d5"), threat), "Queen to d5 was better: it threatens to take their knight on e4.");
  check("Futures: words with a reason are left alone", withFuture("You left your g4 pawn hanging.", loose, uci("h2h3"), uci("d1d5"), threat), "You left your g4 pawn hanging.");
  check("Futures: no reason, so none invented", withFuture(none, loose, uci("h2h3"), uci("g1f1"), { played: see(0, "e4f6 d1d8"), better: see(400, "e4f6 d1d8") }), none);
  check("Futures: nearly level and no reason, so that's what it says", withFuture(none, loose, uci("h2h3"), uci("g1f1"), { played: see(0, "e4f6 d1d8"), better: see(60, "e4f6 d1d8") }), "King to f1 was a little more accurate.");
  const guardA = pos("r5k1/5ppp/8/8/8/P7/5PPP/3R2K1 w - - 0 30");
  const keeps = { played: see(-150, "a8a3 g1g2 g7g6 d1d7"), better: see(80, "g8f8 g1f1 f8e7 f1e2") };
  check("Futures: what falls otherwise", withFuture(none, guardA, uci("g2g3"), uci("d1a1"), keeps), "Rook to a1 was better: it keeps your a3 pawn, which falls otherwise.");
  check("Futures: not when the score disagrees", withFuture(none, guardA, uci("g2g3"), uci("d1a1"), { played: see(50, "a8a3 g1g2 g7g6 d1d7"), better: see(95, "g8f8 g1f1 f8e7 f1e2") }), "Rook to a1 was a little more accurate.");
  check("Futures: a swap is no loss", lostBy(future(pos("3rk3/5ppp/8/8/8/8/5PPP/3RK3 w - - 0 30"), "d1d8 e8d8 e1d2"), "black").length, 0);
  // Words that blame a move for something that falls whichever you play
  check("Wrong cause: it falls only after yours, so the words stay", withFuture("You left your a7 pawn hanging.", pos("6k1/p4ppp/8/3r4/8/8/5PPP/R5K1 b - - 0 30"), uci("g8f8"), uci("d5a5"), { played: see(120, "a1a7 h7h6 h2h3"), better: see(-100, "a1b1 h7h6 h2h3") }), "You left your a7 pawn hanging.");
  check("Wrong cause: ...and what the better move gets for it", withFuture("You left your a7 pawn hanging.", pos("6k1/p4ppp/8/3r4/8/8/1P3PPP/R5K1 b - - 0 30"), uci("h7h6"), uci("d5d2"), { played: see(150, "a1a7 d5d2 g1f1 g7g6 f1e1 d2c2"), better: see(0, "a1a7 d2b2 h2h3 h7h6 g1h2 g7g6") }), "Your a7 pawn falls either way, but rook to d2 wins their b2 pawn back, so you lose nothing overall.");
  check("Wrong cause: ...or just that, when they're nearly level", withFuture("You left your a7 pawn hanging.", pos("6k1/p4ppp/8/3r4/8/8/1P3PPP/R5K1 b - - 0 30"), uci("h7h6"), uci("g7g6"), { played: see(150, "a1a7 d5d2 g1f1 g7g6 f1e1 d2c2"), better: see(110, "a1a7 h7h6 h2h3 h6h5 g1h2 h5h4") }), "Your a7 pawn falls either way, but pawn to g6 was a little more accurate.");
  check("Wrong cause: both take it, so it's about which piece does", withFuture("Your pawn taking on d5 would have won their knight.", pos("3q2k1/5ppp/4p3/3N4/8/8/5PPP/6K1 b - - 0 30"), uci("d8d5"), uci("e6d5"), { played: see(-600, "h2h3 h7h6"), better: see(-900, "h2h3 h7h6") }), "Better to take with the pawn.");
  const kingWalk = { played: see(0, "g8f8 h2h3"), better: see(150, "g8f8 f1e2 f8e7 e2d3 e7d7 d3d4") };
  check("Futures: an endgame king on its way", withFuture(none, pos("6k1/5ppp/8/8/8/8/5PPP/6K1 w - - 0 40"), uci("h2h3"), uci("g1f1"), kingWalk), "King to f1 was better: it starts your king's walk to d4.");
  check("Futures: which words lack a reason", [none, "There was a better plan. Bishop to b4 puts your bishop on a better diagonal.", "The position asked for more than that. It was time to swap knights."].map(lacksReason), [true, true, false]);
  check("Ledger: level at the start", Object.values(totals(pos("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"), "white")).every((n) => Math.abs(n) < 1e-9), true);
  // The idea that wins a piece, read off the moves
  const how = (fen: string, line: string, ply: number) => withIdea(ideaOf(pos(fen), line, ply));
  check("Idea: a fork, with the piece taken in it", how("r3k3/5ppp/8/3N4/8/8/5PPP/6K1 w - - 0 30", "d5c7 e8d7 c7a8", 2), " with a fork of king and rook on c7");
  check("Idea: a pin to the king", how("4k3/5ppp/8/4q3/8/8/5PPP/R5K1 w - - 0 30", "a1e1 h7h6 e1e5", 2), " by pinning it to the king");
  check("Idea: a skewer", how("4r3/8/4k3/8/8/8/5PPP/R5K1 w - - 0 30", "a1e1 e6d6 e1e8", 2), " with a skewer through the king");
  check("Idea: a discovered attack", how("3q2k1/5ppp/8/8/8/3B4/5PPP/3R2K1 w - - 0 30", "d3h7 g8h7 d1d8", 2), " with a discovered attack from the rook");
  check("Idea: a discovered check, not a fork", how("4k3/8/8/q7/8/4N3/8/4R1K1 w - - 0 30", "e3c4 e8d8 c4a5", 2), " with a discovered check");
  check("Idea: its guard is gone, so it falls", how("6k1/5ppp/2n5/4b3/8/5N2/5PPP/2R3K1 w - - 0 30", "c1c6 h7h6 f3e5", 2), " by taking the knight that guards it");
  check("Idea: trapped", how("6k1/1p3ppp/2p5/n7/8/3P4/PP3PPP/6K1 w - - 0 30", "b2b4 g8f8 b4a5", 2), ", which has nowhere to go");
  check("Idea: pinned when it was hit, though the king has moved", how("6k1/5ppp/4b3/8/8/3R4/5PPP/5K2 b - - 0 30", "e6c4 f1g1 c4d3", 2), " by pinning it to the king");
  check("Idea: only a capture with nothing behind it", how("6k1/5ppp/8/3p4/8/8/5PPP/3R2K1 w - - 0 30", "d1d5", 0), "");
  check("Idea: said as what happens to it", asEvent({ kind: "uncover", by: "queen", mover: "bishop" }, "your"), "a discovered attack from their queen");
  // The other questions the futures are asked
  const says = (fen: string, played: string, best: string, looks: Parameters<typeof withFuture>[4], text = none) => withFuture(text, pos(fen), uci(played), uci(best), looks);
  check("Futures: checkmate on the spot", says("6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 30", "g1f1", "d1d8", { played: see(500, "g8f8 f1e2") }), "Rook to d8 was better: it is checkmate.");
  check("Futures: what a move prepares", says("6k1/5ppp/8/p7/8/8/PP3PPP/6K1 w - - 0 30", "g1f1", "a2a3", { played: see(0, "g8f8 f1e1"), better: see(70, "g8f8 b2b4"), threat: see(75, "b2b4 a5b4 a3b4") }), "Pawn to a3 was better: it prepares pawn to b4, breaking against their a5 pawn.");
  check("Futures: ...not one that was safe all along", says("6k1/5ppp/8/8/8/8/PP3PPP/6K1 w - - 0 30", "g1f1", "a2a3", { played: see(0, "g8f8 f1e1"), better: see(70, "g8f8 b2b4"), threat: see(75, "b2b4 g8f8 b4b5") }), "Pawn to a3 was a little more accurate.");
  check("Futures: the piece it goes after", says("6k1/5ppp/6b1/8/8/5N2/5PPP/6K1 w - - 0 30", "g1f1", "f3h4", { played: see(-60, "g8f8 f1e1"), better: see(0, "g8f8 g1f1"), threat: see(70, "h4g6 h7g6 g1f1") }), "Knight to h4 was better: it goes after their bishop on g6.");
  const ahead = { played: see(-60, "d8b8 g1f1"), better: see(50, "d8b8 g1f1"), plan: see(-260, "b8b2 g1h2") };
  check("Futures: ready for what they're about to do", says("3r2k1/5ppp/8/8/8/4N3/1P3PPP/6K1 w - - 0 30", "h2h3", "e3d1", ahead), "Knight to d1 was better: it guards your b2 pawn, which rook to b8 goes after.");
  check("Futures: both take the same pawn, so it isn't the reason", says("6k1/5ppp/8/3p4/2P5/2N5/5PPP/6K1 w - - 0 30", "c3d5", "c4d5", { played: see(100, "g8f8 g1f1"), better: see(180, "g8f8 g1f1") }), "Better to take with the pawn.");
  check("Futures: the step it gets ready for", says("6k1/5ppp/6n1/8/8/8/5PPP/6K1 w - - 0 30", "g1f1", "h2h4", { played: see(-60, "g8f8 f1e1"), better: see(10, "g8f8 g1f1"), threat: see(60, "h4h5 g6e7 g1f1"), idle: see(0, "f1e2 g8f8") }), "Pawn to h4 was better: it gets ready for pawn to h5, chasing their knight.");
  check("Futures: ...not when it does nothing you can point at", says("6k1/5ppp/8/8/8/8/5PPP/6K1 w - - 0 30", "g1f1", "h2h4", { played: see(-60, "g8f8 f1e1"), better: see(10, "g8f8 g1f1"), threat: see(60, "h4h5 g8f8 g1f1"), idle: see(0, "f1e2 g8f8") }), "Pawn to h4 was a little more accurate.");
  const chase = { played: see(-60, "g8f8 f1e1"), better: see(60, "g5h6 e4e5 f6d5") };
  check("Futures: what a move that hits something gains", says("6k1/pp3pp1/5n2/6b1/4P3/8/5PPP/2B3K1 w - - 0 30", "g1f1", "h2h4", chase), "Pawn to h4 was better: it hits their bishop, and pawn to e5 comes next, chasing their knight.");
  // A pawn about to queen, and an answer that takes something
  check("Futures: a pawn taken before it queens", says("6k1/8/8/8/8/4N3/p7/2N3K1 w - - 0 50", "e3d5", "c1a2", { played: see(-600, "a2a1q g1f2"), better: see(300, "g8f7 g1f2") }), "Knight taking on a2 was better: it takes their a2 pawn before it can queen.");
  // What hitting a piece gets you
  const hits = "Pawn to d5 would have hit their knight.";
  check("Gain: the piece it hits goes home", says("6k1/5ppp/2n5/8/3P4/8/5PPP/6K1 w - - 0 30", "h2h3", "d4d5", { played: see(0, "g8f8 g1f1"), better: see(90, "c6b8 g1f1") }, hits), "Pawn to d5 was better: it chases their knight back to b8.");
  check("Gain: nothing made up when it just steps aside", says("6k1/5ppp/2n5/8/3P4/8/5PPP/6K1 w - - 0 30", "h2h3", "d4d5", { played: see(0, "g8f8 g1f1"), better: see(90, "c6e5 g1f1") }, hits), hits);
  check("Futures: which pawn, when they trade at different moments", says("r5k1/5ppp/8/8/8/P7/5PPP/3R2K1 w - - 0 30", "g2g3", "g2g4", { played: see(-60, "a8a3 g1g2 g7g6 d1d7"), better: see(60, "g8f8 g1f1 f8e7 f1e2") }), "Pawn to g4 was better: it keeps your a3 pawn, which falls otherwise.");
  const softly = "Rook to a1 would have gone after their rook.";
  check("Futures: a stronger reason takes over from a soft one", withFuture(softly, guardA, uci("g2g3"), uci("d1a1"), { ...keeps, played: { ...keeps.played, score: { cp: -20 } } }), "Rook to a1 was better: it keeps your a3 pawn, which falls otherwise.");
  check("Futures: ...but one that explains too little of the slip is only added", withFuture(softly, guardA, uci("g2g3"), uci("d1a1"), keeps), `${softly} It also keeps your a3 pawn, which falls otherwise.`);
  check("Futures: ...and a soft one stays when there's none", withFuture(softly, guardA, uci("g2g3"), uci("d1a1"), {}), softly);
  // The phrasebook: one sentence for each idea, said only when its check holds
  const book = (fen: string, played: string, best: string, looks: Parameters<typeof phrase>[3]) => phrase(pos(fen), uci(played), uci(best), looks);
  const score = (cp: number, line: string) => ({ score: { cp }, line });
  // (the square their best reply needs, guarded: the plainest reason there is)
  const lateCheck = { played: score(-150, "e5e4 c2c3 e4e5 c3c2"), better: score(0, "e5h2 c2b3 h2e5 b3c2"), meets: score(800, "f3e4 g8f8 c2c3") };
  check("Phrasebook: it guards the square they'd check from", book("6k1/5ppp/8/4q3/8/8/P1K4P/3Q4 w - - 0 30", "h2h3", "d1f3", lateCheck).words, "Queen to f3 was better: it guards e4, so queen to e4 check no longer works.");
  check("Phrasebook: a piece left hanging", book("6k1/5ppp/8/8/7b/8/3N1PPP/r1N3K1 w - - 0 30", "h2h3", "d2b3", { played: score(-600, "a1c1 g1h2 g8f8 h2g1"), better: score(-100, "a1b1 g1f1 g8f8 f1g1") }).id, "hanging");
  check("Phrasebook: a free piece", book("6k1/5ppp/8/3n4/8/8/5PPP/3R2K1 w - - 0 30", "h2h3", "d1d5", { played: score(0, "d5b4 g1h2 g8f8 h2g1"), better: score(500, "g8f8 g1f1 f8e7 f1e2") }).words, "Their knight on d5 was free: your rook could take it.");
  check("Phrasebook: a fork", book("r3k3/5ppp/8/3N4/8/8/5PPP/6K1 w - - 0 30", "h2h3", "d5c7", { played: score(-200, "a8a1 g1h2 a1a2 h2g1"), better: score(300, "e8d7 c7a8 d7c8 g1f1 c8b8 f1e2") }).words, "Knight to c7 would have forked their king and rook.");
  check("Phrasebook: checkmate missed", book("6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 30", "h2h3", "a1a8", {}).words, "Rook to a8 was checkmate.");
  check("Phrasebook: checkmate allowed", book("r5k1/5ppp/8/8/8/8/3R1PPP/6K1 w - - 0 30", "d2d7", "h2h3", { played: { score: { mate: -1 }, line: "a8a1" }, better: score(0, "g8f8 g1h2") }).words, "That lets them checkmate you with rook to a1.");
  check("Phrasebook: nothing to point at", book("6k1/5ppp/8/8/8/8/5PPP/6K1 w - - 0 30", "g1f1", "h2h4", { played: score(-40, "g8f8 f1e1"), better: score(20, "g8f8 g1f1") }).id, "level");
  check("Phrasebook: a big slip nothing explains says what it did to the game", book("6k1/5ppp/8/8/8/8/5PPP/6K1 w - - 0 30", "g1f1", "h2h4", { played: score(-300, "g8f8 f1e1"), better: score(20, "g8f8 g1f1") }).words, "Pawn to h4 kept the game level. Now they're on top.");
  check("Phrasebook: developing a piece", book("4k3/5ppp/8/8/8/8/5PPP/4K1N1 w - - 0 30", "h2h3", "g1e2", { played: score(0, "e8e7 e1e2"), better: score(40, "e8e7 e1d2") }).words, "Knight to e2 was better: it develops your knight.");
  // (a knight given up for two pawns isn't lost for one)
  check("Phrasebook: a knight given up on purpose isn't lost", /loses your knight/.test(book("1n4k1/p5pp/5p2/8/5B2/5N2/P4PPP/6K1 w - - 0 30", "a2a3", "a2a4", { played: score(100, "g7g5 f3g5 a7a6 a3a4 f6g5 g1f1 g8g7 f4g5"), better: score(250, "a7a6 h2h3 b8c6 g1f1 a6a5 f1e2 g8f7 e2d3") }).words), false);
  // (a pawn on the way to a rook: the rook is what it's about)
  check("Phrasebook: a fork that wins a rook, after a pawn on the way", book("4k3/pppppppp/8/8/4P2q/8/PPPP1P1P/RNBQKBNR w KQ - 0 30", "a2a3", "d2d3", { played: score(-500, "h4e4 d1e2 e4h1 g1f3 a7a6 b1c3 h7h6 d2d3"), better: score(0, "a7a6 b1c3 h7h6 g1f3 g7g6 f3h4 g6g5 h4f3") }).words, "That allows queen taking on e4, forking your king and rook.");
  // (a piece is named where it stands now; and one that costs next to nothing comes back later)
  const late = (cp: number) => book("6k1/4pppp/8/8/8/2N5/5PPP/6K1 w - - 0 30", "c3d5", "c3b5", { played: score(cp, "e7e6 h2h3 e6d5 g1f1 g8f8 f1e2 f8e7 e2d3"), better: score(20, "g8f8 g1f1 f8e8 f1e2 e8d7 e2d3 d7c6 b5d4") });
  check("Phrasebook: the piece you moved, where it is now", late(-300).words, "That loses your knight on d5 a few moves on, starting with pawn to e6.");
  check("Phrasebook: ...but not when the score hardly drops", late(-50).id === "lostSoon", false);
  check("Phrasebook: a piece they just take back forks nothing", book("r3k3/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 30", "h2h3", "d1d8", { played: score(-60, "g7g6 g1h2"), better: score(0, "e8d8 g1f1") }).id === "fork", false);
  check("Phrasebook: no \"space in the centre\" in an endgame", book("6k1/5ppp/8/8/8/8/4PPPP/6K1 w - - 0 30", "h2h3", "e2e4", { played: score(-20, "g8f8 g1h2"), better: score(20, "g8f8 g1f1") }).id === "centre", false);
  // (in a review: from the two looks every slip has, before the others are in)
  const free = pos("6k1/5ppp/8/3n4/8/8/5PPP/3R2K1 w - - 0 30");
  const seen = (at: { cp: number; line: string; best: string }) => ({ score: { cp: at.cp }, line: at.line, best: uci(at.best) });
  const is = seen({ cp: 0, line: "d5b4 g1h2 g8f8 h2g1", best: "d5b4" });
  const was = seen({ cp: 500, line: "d1d5 g8f8 g1f1 f8e7 f1e2", best: "d1d5" });
  const inReview = (rating: string) => slipSays(rating, free, uci("h2h3"), was, (p) => (p.turn === "black" && p.board.get(35)?.role === "knight" ? is : undefined), "");
  check("Phrasebook: in a review", `${inReview("Mistake")?.words} ${wantsLooks(inReview("Mistake")!)} ${showsReply(inReview("Mistake")!)}`, "Their knight on d5 was free: your rook could take it. false false");
  check("Phrasebook: ...only for a slip", inReview("Good"), undefined);
  // the terms players use: tempo, prophylaxis, a pawn break in time
  check("Phrasebook: develops with tempo", book("4k3/8/8/3q4/8/8/5PPP/4K1N1 w - - 0 12".replace("4K1N1", "1N2K3"), "h2h3", "b1c3", { played: score(-900, "e8e7 e1e2"), better: score(-840, "d5a5 e1e2") }).words, "Knight to c3 was better: it develops your knight with tempo, hitting their queen.");
  check("Phrasebook: a pawn that chases a piece gains a tempo", book("4k3/8/8/3n4/8/8/2P2PPP/4K3 w - - 0 25", "h2h3", "c2c4", { played: score(-200, "e8e7 e1e2"), better: score(-140, "d5f6 e1e2") }).words, "Pawn to c4 was better: it gains a tempo by chasing their knight.");
  const pages = (text: string) => splitToFit(text, (p) => p.length <= 50).join(" | ");
  check("Bubble: a reason cut in two reads as two sentences", pages("Pawn to e5 was better: it threatens to take their knight on f6."), "Pawn to e5 was better. | It threatens to take their knight on f6.");
  check("Bubble: ...and a list stays as it was", pages("You need three things here now: a rook, two bishops and a queen."), "You need three things here now: | a rook, two bishops and a queen.");
  check("Phrasebook: only its own sentences", [fits("threatens", "Pawn to e4 was better: it threatens to take their knight on d5."), fits("threatens", "Pawn to e4 was better: it looks nice."), fits("activity", "Knight to f4 was better: it makes your knights more active.")].join(), "true,false,true");
  check("Phrasebook: every blank has a name", Object.values(PHRASES).every((p) => p.says && p.proof && !/\{\}/.test(p.says)), true);
  // The reason, drawn: worked out from the board, and nothing drawn that the words don't say
  const drew = (id: PhraseId, words: string, fen: string, played: string, best: string, reply?: string, next?: string) => {
    const it = drawingOf({ id, words, share: 1 }, pos(fen), uci(played), uci(best), reply ? uci(reply) : undefined, next ? uci(next) : undefined);
    return it && `${it.title} (${it.on}): ${it.marks.map((m) => (m.kind === "arrow" ? `${m.dashed ? "dashed " : ""}${m.tone} ${makeSquare(m.from)}-${makeSquare(m.to)}` : `${m.kind} ${[m.at].flat().map((s) => makeSquare(s)).join("-")}`)).join(", ")}`;
  };
  check("Drawing: a hanging piece", drew("hanging", "You left your knight on d5 hanging: their rook can take it.", "3r2k1/5ppp/8/3N4/8/8/5PPP/6K1 w - - 0 30", "h2h3", "d5e3", "d8d5"), "Your knight is hanging (played): square d5, bad d8-d5");
  check("Drawing: attackers and guards counted", drew("outnumbered", "Your d4 pawn is attacked twice and guarded only once, so they can win it.", "3r2k1/3r1ppp/8/8/3P4/8/5PPP/3R2K1 w - - 0 30", "h2h3", "d4d5", "d7d4"), "Attacked 2, guarded 1 (played): square d4, bad d7-d4, bad d8-d4, good d1-d4");
  check("Drawing: a threat to take a piece", drew("threatens", "Rook to d1 was better: it threatens to take their knight on d5.", "6k1/5ppp/8/3n4/8/8/5PPP/R5K1 w - - 0 30", "h2h3", "a1d1", undefined, "d1d5"), "Threat on their knight (better): square d5, good d1-d5");
  check("Drawing: ...not when it isn't the move that comes next", drew("threatens", "Rook to d1 was better: it threatens to take their knight on d5.", "6k1/5ppp/8/3n4/8/8/5PPP/R5K1 w - - 0 30", "h2h3", "a1d1", undefined, "d1d2"), undefined);
  check("Drawing: a fork threatened", drew("threatens", "Knight to d5 was better: it threatens knight to c7, forking king and rook.", "r3k3/5ppp/8/8/8/2N5/5PPP/6K1 w - - 0 30", "h2h3", "c3d5", undefined, "d5c7"), "Threat: a fork (better): good d5-c7, piece c7, good c7-e8, ring e8, good c7-a8, ring a8");
  check("Drawing: what your move lets them chase", drew("letsThem", "That lets them play pawn to a6, chasing your knight.", "6k1/p4ppp/8/1N6/8/8/5PPP/6K1 w - - 0 30", "h2h3", "b5c3", "a7a6"), "They chase your knight (played): square b5, bad a7-a6, piece a6, bad a6-b5");
  check("Drawing: ...or open to them", drew("letsThem", "That lets them play rook to e8, taking the open e-file.", "r5k1/5ppp/8/8/8/8/5PPP/6K1 w - - 0 30", "h2h3", "g1f1", "a8e8"), "They take the e-file (played): bad a8-e8, piece e8, dashed bad e8-e1");
  check("Why: a pawn is named by its square, and the one it guards comes first", whyMove(pos("3qk3/6pQ/8/8/8/8/5PP1/6K1 b - - 0 30"), uci("d8g5"), "black"), "it guards your g7 pawn and puts pressure on their g2 pawn");
  check("Why: ...the pawn beside their king before another", whyMove(pos("3qk3/8/8/8/N7/2P5/5PP1/6K1 b - - 0 30"), uci("d8d2"), "black").includes("f2 pawn"), true);
  check("Why: a king move is only safer when it is", whyMove(pos("4k3/2q2ppp/8/8/8/8/5PPP/3R2K1 b - - 0 30"), uci("e8f8"), "black"), "it moves the king to a safer square");
  check("Why: ...otherwise just where it goes", whyMove(pos("6k1/q4ppp/8/8/8/8/1Q3PPP/3R2K1 b - - 0 30"), uci("g8f8"), "black"), "it moves your king to f8");
  check("Line: a fork just played isn't the end", midFight(pos("4k3/8/8/8/q7/1PN5/5PPP/6K1 b - - 0 30")), true);
  check("Line: nothing hanging: settled", midFight(pos("4k3/5ppp/8/8/8/2P5/5PPP/6K1 b - - 0 30")), false);
  check("Line: a queen doesn't force a guarded knight away", reallyChased(pos("4k3/8/8/8/8/q1N5/8/2R3K1 w - - 0 30"), 16, 18), false);
  check("Line: ...an unguarded one, yes", reallyChased(pos("4k3/8/8/8/8/q1N5/8/6K1 w - - 0 30"), 16, 18), true);
  check("Drawing: a piece chased", drew("tempo", "Pawn to d5 was better: it gains a tempo by chasing their knight.", "6k1/5ppp/2n5/8/3P4/8/5PPP/6K1 w - - 0 30", "h2h3", "d4d5"), "Gains a tempo (better): square c6, good d5-c6");
  check("Drawing: room to castle", drew("tempo", "Bishop to e2 was better: it clears the way to castle, which comes next.", "4k3/5ppp/8/8/8/8/5PPP/4KB1R w K - 0 30", "h2h3", "f1e2"), "Room to castle (better): plan e1-g1, piece g1");
  check("Drawing: the square they need, guarded", drew("covers", "Queen to f3 was better: it guards e4, so queen to e4 check no longer works.", "6k1/5ppp/8/4q3/8/8/P1K4P/3Q4 w - - 0 30", "h2h3", "d1f3", "e5e4"), "Stops the check on e4 (better): dashed plan e5-e4, good f3-e4, stop e4");
  // (a move that takes something isn't about the square it happens to guard)
  check("Phrasebook: ...not when the better move takes something", book("6k1/5ppp/8/4q3/8/5p2/P1K4P/3Q4 w - - 0 30", "h2h3", "d1f3", { ...lateCheck, better: score(0, "e5h2 c2b3 h2e5 b3c2") }).id === "covers", false);
  check("Drawing: what a move prepares", drew("prepares", "Pawn to e4 was better: it gets ready for pawn to e5, chasing their knight.", "6k1/5ppp/5n2/8/8/8/4PPPP/6K1 w - - 0 30", "h2h3", "e2e4"), "Prepares pawn to e5 (better): square f6, plan e4-e5, piece e5, plan e5-f6");
  check("Drawing: what a move makes room for", drew("prepares", "Pawn to e4 was better: it makes way for bishop to d3.", "6k1/5ppp/8/8/8/8/4PPPP/5BK1 w - - 0 30", "h2h3", "e2e4"), "Room for the bishop (better): plan f1-d3, piece d3");
  check("Drawing: ...not when it could be either of two", drew("prepares", "Pawn to e4 was better: it gets ready for rook to d1.", "6k1/5ppp/8/8/8/8/4PPPP/R4RK1 w - - 0 30", "h2h3", "e2e4"), undefined);
  // a few moves later: played out step by step
  const walked = (id: PhraseId, words: string, fen: string, played: string, best: string, line: string) =>
    laterSteps({ id, words, share: 1 }, pos(fen), uci(played), uci(best), line)?.steps.map((s) => `${s.title}${s.via?.[0] ? ` [${makeSquare(s.via[0].last.from)}${makeSquare(s.via[0].last.to)}]` : ""}: ${s.marks.map((m) => (m.kind === "arrow" ? `${makeSquare(m.from)}-${makeSquare(m.to)}` : `${m.kind} ${[m.at].flat().map((q) => makeSquare(q)).join()}`)).join(" ")}`).join(" / ");
  const forkSoon = "r3k3/5ppp/8/8/8/2N5/5PPP/6K1 w - - 0 30";
  check("Later: a rook won by a fork, a step at a time", walked("winSoon", "Knight to d5 would have won their rook on a8 a few moves on.", forkSoon, "h2h3", "c3d5", "h7h6 d5c7 e8d7 c7a8 d7c8 g1f1 c8b8"), "You could win a rook: ring a8 c3-d5 / Knight to d5: ring a8 / Fork [h7h6]: ring a8 c7-a8 c7-e8 / The rook falls [e8d7]: square a8");
  check("Later: ...not when the words name another piece", walked("winSoon", "Knight to d5 would have won their bishop on a8 a few moves on.", forkSoon, "h2h3", "c3d5", "h7h6 d5c7 e8d7 c7a8 d7c8 g1f1 c8b8"), undefined);
  check("Later: ...later on, only the last two moves", walked("winSoon", "Knight to d5 would have won their rook on a8 a few moves on.", forkSoon, "h2h3", "c3d5", "h7h6 g2g3 h6h5 f2f3 g7g6 d5c7 e8d7 c7a8 d7c8 g1f1 c8b8"), "You could win a rook: ring a8 c3-d5 / Fork [c3d5]: ring a8 c7-a8 c7-e8 / The rook falls [e8d7]: square a8");
  check("Later: ...nor when it falls too late", walked("winSoon", "Knight to d5 would have won their rook on a8 a few moves on.", forkSoon, "h2h3", "c3d5", "h7h6 g2g3 h6h5 f2f3 g7g6 g1f1 h5h4 d5c7 e8d7 c7a8 d7c8 f1g1 c8b8"), undefined);
  const fails = (words: string, fen: string, best: string, reply: string, line: string) =>
    failsSteps({ id: "stopsIt", words, share: 1 }, pos(fen), uci(best), uci(reply), line)?.steps.map((s) => `${s.title}: ${s.marks.map((m) => `${m.kind} ${m.kind === "arrow" ? `${makeSquare(m.from)}-${makeSquare(m.to)}` : [m.at].flat().map((q) => makeSquare(q)).join()}`).join(" ")}`).join(" / ");
  // a trade and a checkmate, played out
  const told = (it: Later | undefined) => it && `${it.on}: ${it.steps.map((s) => `${s.title}${s.via?.length ? ` (${s.via.length})` : ""}: ${s.marks.map((m) => (m.kind === "arrow" ? `${makeSquare(m.from)}-${makeSquare(m.to)}` : `${m.kind} ${[m.at].flat().map((q) => makeSquare(q)).join()}`)).join(" ")}`).join(" / ")}`;
  const traded = (id: PhraseId, words: string, fen: string, played: string, best: string, line: string) => told(tradeSteps({ id, words, share: 1 }, pos(fen), uci(played), uci(best), line));
  const givesKnight = "6k1/5ppp/4p3/3p4/8/2N5/5PPP/6K1 w - - 0 30";
  check("Trade: a knight for a pawn, counted", traded("badSwap", "That gives up your knight for their pawn.", givesKnight, "c3d5", "h2h3", "e6d5 g1f1 g8f8 f1e2"), "played: Knight for a pawn: square d5 e6-d5 / 3 points for 1: square d5");
  check("Trade: ...not when the words name other pieces", traded("badSwap", "That gives up your bishop for their pawn.", givesKnight, "c3d5", "h2h3", "e6d5 g1f1 g8f8 f1e2"), undefined);
  check("Trade: the exchange, a few moves on", traded("swapSoon", "That loses the exchange a few moves on, starting with bishop to g5: your rook for a bishop.", "6k1/5ppp/5b2/8/8/1N6/5PPP/2R3K1 w - - 0 30", "h2h3", "c1c8", "f6g5 g1h2 g5c1 b3c1 g8f8 c1d3"), "played: Watch your rook: ring c1 f6-g5 / Rook for a bishop (1): ring c1 g5-c1 / 5 points for 3 (1): square c1");
  check("Trade: one you missed", traded("goodSwap", "Bishop taking on f8 would have won the exchange: their rook for your bishop.", "5rk1/5ppp/3B4/8/8/8/5PPP/6K1 w - - 0 30", "h2h3", "d6f8", "g8f8 g1f1 f8e7"), "before: Rook for a bishop: square f8 d6-f8 / 5 points for 3 (1): square f8");
  // a skewer, a trapped piece, a discovered attack, the defender removed
  const tactic = (id: PhraseId, words: string, fen: string, played: string, best: string, line: string) => told(tacticSteps({ id, words, share: 1 }, pos(fen), uci(played), uci(best), line));
  const skewerFen = "rnbq1rk1/p4ppp/1pp5/8/3P4/5N2/PP3PPP/R1BQ1RK1 w - - 0 12";
  check("Tactic: a skewer, through the queen to the rook", tactic("skewered", "That allows bishop to a6, skewering your queen and the rook behind it.", skewerFen, "d1d3", "f1e1", "c8a6 d3c2 a6f1 g1f1 d8d5"), "played: Skewer: queen, then rook: square d3 a6-f1 ring f1");
  check("Tactic: ...not when the words name another piece", tactic("skewered", "That allows bishop to a6, skewering your queen and the knight behind it.", skewerFen, "d1d3", "f1e1", "c8a6 d3c2 a6f1 g1f1 d8d5"), undefined);
  check("Tactic: a trapped piece, with the squares it can't go to", tactic("trapped", "That lets them trap your bishop with pawn to c4.", "r1bqr1k1/3n1ppp/p2p1n2/1pp5/2B1P3/2N5/PPPQ1PPP/R1B1R1K1 w - - 0 12", "c4b3", "c4f1", "c5c4 d2d6 c4b3 a2b3 c8b7"), "played: Your bishop is trapped: square b3 c4-b3 shut a4");
  check("Tactic: a discovered attack, the check and then the line", tactic("discovered", "That allows bishop taking on h2, a discovered attack on your queen on d4.", "r2q1rk1/ppp2ppp/3b4/8/8/2N5/PPP2PPP/R1BQ1RK1 w - - 0 12", "d1d4", "d1f3", "d6h2 g1h2 d8d4 h2g1"), "played: Bishop takes on h2, check: square g1 h2-g1 / Discovered attack on your queen: square d4 d8-d4");
  check("Tactic: the defender removed", tactic("guardTaken", "They can remove the defender: take the knight that guards your bishop on d4, then win it.", "rn1q1rk1/pp4pp/2p2p2/8/6b1/2B2N2/PPP1QPPP/R4RK1 w - - 0 13", "c3d4", "e2c4", "g4f3 e2f3 d8d4 a1d1"), "played: The knight guards the bishop: square f3 f3-d4 g4-f3 / Now nothing guards the bishop (1): square d4 d8-d4");
  // -- What if? in an opening lesson
  const after_ = (sans: string) => { const at = Chess.default(); for (const san of sans.split(" ")) at.play(parseSan(at, san)!); return at; };
  const answerTo = (sans: string, best: string) => { const at = after_(sans); return answerSays(at, parseSan(at, best) as NormalMove, "").words; };
  check("What if: a free pawn", answerTo("d4 d5 Nc3 Nf6 Bf4 e5", "dxe5"), "Pawn takes on e5. That pawn is free.");
  check("What if: your bishop steps away", answerTo("d4 d5 Nc3 Nf6 Bf4 Nh5", "Be5"), "Bishop to e5. Your bishop gets away from their knight.");
  check("What if: an even trade", answerTo("d4 d5 Nc3 Nf6 Bf4 Ne4", "Nxe4"), "Knight takes on e4. An even trade.");
  check("What if: mate", answerTo("f3 e5 g4", "Qh4"), "Queen to h4 is checkmate!");
  const jobava = COURSES.find((c) => c.id === "jobava")!;
  const lionCourse = COURSES.find((c) => c.id === "lion")!;
  // (a stand-in for Stockfish: every move but the first choice costs `cost`)
  const engineOf = (cost: number) => ({
    analyse: async (at: Chess) => [{ score: { cp: 0 }, pv: [[...at.allDests()].flatMap(([from, to]) => [...to].map((square) => ({ from, to: square })))[0]] }],
    moveScore: async (at: Chess) => ({ cp: at.turn === "white" ? -cost : cost }),
  });
  const before_ = after_("d4 d5 Nc3 Nf6 Bf4");
  const theirs_ = after_("d4 d5 Nc3 Nf6 Bf4 e5");
  const system_ = systemFor(openingNamed("Jobava")!, "d4 d5");
  const top_ = parseSan(theirs_, "dxe5") as NormalMove;
  const picked = async (cost: number) => { const p = await pickAnswer(engineOf(cost), { ...jobava, chapters: [] , id: "jobava" }, before_, after_("d4 d5 Nc3 Nf6 Bf4 b5"), system_, parseSan(after_("d4 d5 Nc3 Nf6 Bf4 b5"), "h4") as NormalMove, { cp: 0 }); return `${makeSan(after_("d4 d5 Nc3 Nf6 Bf4 b5"), p.move)} ${p.yours}`; };
  check("What if: a setup move just as good is the one shown", await picked(5), "e3 true");
  check("What if: ...but not when it costs you", await picked(200), "h4 false");
  const quietLine = (at: Chess) => (at.turn === "white" ? ["Qd3", "Qd4"] : ["a6", "a5"]).map((san) => parseSan(at, san) as NormalMove).filter(Boolean);
  const lionPick = await pickAnswer(engineOf(200), lionCourse, Chess.default(), after_("g4"), systemFor(openingNamed("Black Lion")!, ""), parseSan(after_("g4"), "d5") as NormalMove, { cp: 0 });
  check("What if: d5 on move one isn't the Lion's own", String(lionPick.yours), "false");
  const planOf = (cost: number) => planAfter({ ...engineOf(cost), analyse: async (at: Chess) => {
    const [mine] = quietLine(at);
    const next = at.clone();
    next.play(mine);
    return [{ score: { cp: 0 }, pv: [mine, ...quietLine(next)] }];
  } }, before_, theirs_, system_, top_, "d4e5 f6h5", { cp: 0 });
  check("What if: the setup still works", String(await planOf(5)), "on");
  check("What if: it doesn't", String(await planOf(300)), "change");
  check("What if: the Lion course's own reply to the king's pawn", courseMoves(lionCourse).get(positionKey(after_("e4"))) ?? "", "d7d6");
  const pawnBreak: Goal = ["P", ["e5", "c5"], "break"];
  check("Setup: only the pawn break left", setupLeft("Pirc", [pawnBreak]), "Your Pirc setup was in place. The usual plan from here is a pawn break: e5 or c5.");
  check("Setup: ...and with something else", setupLeft("Pirc", ["O-O", pawnBreak]), "You kept to the Pirc. Missing by move 12: castling kingside.");
  check("Their slip: the words turned round", [turnWords("You left your knight on d5 hanging: their rook can take it."), turnWords("They fork king and rook"), turnWords("That lets them checkmate you with rook to a1.")], ["They left their knight on d5 hanging: your rook can take it.", "You fork king and rook", "That lets you checkmate them with rook to a1."]);
  // Why?: a coach's line first, one more tap spells it out, and always something drawn (made-up positions)
  const plain = (id: PhraseId, words: string, turn = 0) => plainWords({ id, words, share: 1 }, turn);
  check("Plain: the piece is named", plain("lostSoon", "That loses your queen a few moves on, starting with rook to e1."), "Your queen falls, but only a few moves on.");
  check("Plain: ...another way of saying it next time", plain("lostSoon", "That loses your queen a few moves on, starting with rook to e1.", 1), "Look a few moves ahead: your queen falls.");
  check("Plain: ...and not when it's two of them", plain("lostSoon", "That loses two pawns a few moves on, starting with rook to e1.") !== "Your pawn falls, but only a few moves on.", true);
  check("Plain: no reason, and it says so", plain("level", "Rook to e1 was a little more accurate."), "Only a small difference.");
  check("Plain: every idea has one, and it's short", (Object.keys(PHRASES) as PhraseId[]).filter((id) => plain(id, "Rook to e1 was better: it guards your knight.").length > 72), []);
  check("Plain: a game between two others", nameWords("They attack your knight more times than you guard it.", "white"), "Black attacks White's knight more times than White guards it.");
  check("Plain: ...what's past stays past", nameWords("You gave them a move they wanted.", "white"), "White gave Black a move Black wanted.");
  check("Plain: ...and your opponent's slip", turnWords("The better move gets you ready to castle."), "The better move gets them ready to castle.");
  const spell = (move: string, does: string, target = "", cost = "nothing falls yet", because?: string) => spelled({ about: "misses", move, does, target, cost, because, missing: [], words: "" } as unknown as Parameters<typeof spelled>[0]);
  check("Spelled: a piece that takes something", spell("rook taking on d5", "takes", "their knight on d5", "a knight", "nothing guards it"), "Your rook takes their knight on d5. Nothing guards it.");
  check("Spelled: a fork, and what it wins", spell("bishop to d3", "attacks two things at once:", "their king and rook", "a rook"), "Bishop to d3 attacks their king and rook. You win a rook.");
  check("Spelled: the wrong piece took back", spell("rook taking on f2", "takes back with the rook instead of the queen"), "Your rook should take back on f2, not your queen.");
  // Play it out: forcing moves that win something, and nothing else
  const playOut = (fen: string, line: string, other?: string) => {
    const at = Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
    const [first, ...rest] = line.split(" ");
    const it = leadsTo(at, parseUci(first) as NormalMove, rest.join(" "), "white", other ? { move: parseUci(other.split(" ")[0]) as NormalMove, line: other.split(" ").slice(1).join(" ") } : undefined);
    return it ? sequenceSteps(it, "white", "").map((s) => s.text).join(" / ") : undefined;
  };
  const looseRook = "6k1/6pp/8/8/8/8/1r3PPP/3Q2K1 w - - 0 1";
  check("Play it out: a check, a double threat, and the rook falls", playOut(looseRook, "d1d5 g8h8 d5e5 h7h6 e5b2 h8h7 g2g3"), "Your queen goes to d5 with check. / Your queen goes to e5, hitting their rook. / You win a rook.");
  check("Play it out: quiet moves too, when they lead somewhere", playOut("8/pp2kppp/8/4P3/8/2N5/5PPP/4K3 w - - 0 1", "c3b5 a7a6 b5d6 b7b5 h2h3 h7h6"), "Your knight now attacks their a7 pawn. / Your knight has an outpost on d6: no pawn can chase it away.");
  check("Play it out: ...not when a move on the way has nothing to say", playOut(looseRook, "g2g3 h7h6 d1d5 g8h7 d5e5 h7g8 e5b2 g8f7 h2h4"), undefined);
  check("Play it out: ...nor when the other move wins it too", playOut(looseRook, "d1d5 g8h8 d5e5 h7h6 e5b2 h8h7 g2g3", "d1b3 g8f8 b3b2 h7h6 b2b8 f8f7"), undefined);
  check("Play it out: a checkmate the king is driven into", playOut("8/4k3/R7/8/8/8/6P1/1R4K1 w - - 0 1", "b1b7 e7d8 a6a8"), "Your rook goes to b7 with check. / Your rook goes to a8: checkmate.");
  check("Play it out: a fork the picture has shown already isn't", [2, 4].map((end) => worthPlaying({ played: { at: [], moves: [] }, from: 0, end, payoff: { kind: "material" }, won: 3 }, "fork")).join(), "false,true");
  {
    // Why? is about the move you played; the better move is Show best's to tell.
    const at = Chess.fromSetup(parseFen("rn2kbnr/pp1qpppp/8/3p4/4N3/8/PPPP1PPP/RNBQK2R b KQkq - 1 6").unwrap()).unwrap();
    const m = (u: string) => parseUci(u) as NormalMove;
    const said = { id: "threatens" as const, words: "", share: 1 };
    const does = "threatens to take their knight on e4";
    check("Your move: what it gives them time for", ofYourMove(said, at, m("d7b5"), m("d7e6"), { best: m("b1c3"), score: { cp: 10 } }, "d2d3", does)?.text, "Now knight to c3 comes, chasing your queen.");
    check("Your move: not when they'd play it anyway", ofYourMove(said, at, m("d7b5"), m("d7e6"), { best: m("b1c3"), score: { cp: 10 } }, "b1c3", does)?.text, "You missed a chance to go after their knight on e4.");
    const level = { best: m("d2d3"), score: { cp: 12 }, second: m("b1c3") };
    check("Your move: their second choice, as good and easier to see", ofYourMove(said, at, m("d7b5"), m("d7e6"), { ...level, secondScore: { cp: 10 } }, "d2d3", does)?.text, "Now knight to c3 comes, chasing your queen.");
    check("Your move: ...a missed fork matters more", ofYourMove(said, at, m("d7b5"), m("d7e6"), { best: m("b1c3"), score: { cp: 10 } }, "d2d3", "threatens to take their knight on e4, forking king and rook")?.text, "You missed a chance to go after their knight on e4, forking king and rook.");
    check("Your move: ...not when it's worse than their first", ofYourMove(said, at, m("d7b5"), m("d7e6"), { ...level, secondScore: { cp: -60 } }, "d2d3", does)?.text, "You missed a chance to go after their knight on e4.");
    check("Your move: what it doesn't do", ofYourMove(said, at, m("d7b5"), m("d7e6"), undefined, undefined, "guards f4, so queen to f4 no longer works")?.text, "Your move still allows queen to f4.");
    check("Your move: two things at once", ofYourMove(said, at, m("d7b5"), m("d7e6"), undefined, undefined, "guards your d5 pawn and puts pressure on their knight")?.text, "You missed a chance to guard your d5 pawn and put pressure on their knight.");
  }
  check("Their slip: the words turned round", turnWords("Pawn to c4 spares you a backward pawn."), "Pawn to c4 spares them a backward pawn.");
  // one picture, one line: a second tap only when it adds something
  const over = (id: PhraseId, words: string, it: object) => overPicture({ id, words, share: 1 }, { about: "misses", move: "", does: "", target: "", cost: "nothing falls yet", missing: [], words: "", ...it } as unknown as Parameters<typeof overPicture>[1], 0).join(" > ");
  check("One picture: a threat is said once", over("threatens", "Queen to e6 was better: it threatens to take their knight on e5.", { move: "queen to e6", does: "threatens to take their knight on e5" }), "Queen to e6 threatens to take their knight on e5.");
  check("One picture: a piece put where it's taken, once", over("unsafe", "Your knight isn't safe on f7: their king can take it.", { about: "allows", move: "king taking on f7", does: "takes", target: "your knight on f7", because: "nothing guards it", cost: "a knight" }).includes(">"), false);
  check("One picture: ...what a fork wins is new", over("fork", "Knight to c7 was better: it forks their king and rook.", { move: "knight to c7", does: "attacks two things at once:", target: "their king and rook", because: "nothing guards it", cost: "a rook" }), "One of your pieces could have attacked two of theirs. > You win a rook.");
  check("One picture: ...a pin names what's behind", over("pinned", "That lets them pin your knight.", { about: "allows", because: "it can't move: your queen is behind it", cost: "a knight" }), "Your knight is pinned to your queen.");
  check("A few moves later: what falls isn't said twice", laterWords("The pawn falls", "Look a few moves ahead: your pawn falls.", "queen"), "The queen takes it.");
  const marked = (marks: ReturnType<typeof pictureOf>) => marks.map((m) => (m.kind === "arrow" ? `${m.tone} ${makeSquare(m.from)}-${makeSquare(m.to)}` : `${m.kind} ${[m.at].flat().map((s) => makeSquare(s)).join("-")}`)).join(", ");
  check("Picture: what it guards", marked(pictureOf(pos("4k3/8/8/8/8/2N5/8/3BK3 w - - 0 30"), uci("d1f3"), "guards your king on e1", true, "white")), "ring e1");
  check("Picture: the whole file", marked(pictureOf(pos("4k3/8/8/8/8/8/PPP5/R5K1 w - - 0 30"), uci("a1d1"), "takes the open d-file", true, "white")), "path d2-d3-d4-d5-d6-d7-d8");
  check("Picture: nothing named, so the move and the centre it holds", marked(pictureOf(pos("4k3/8/8/8/8/8/PPP5/1N4K1 w - - 0 30"), uci("b1c3"), "develops your knight", true, "white")), "path e4-d5, good b1-c3");
  // (your king still at home, and the file in front of it opens; the square your piece let go of)
  check("Phrasebook: the file in front of your king", book("4q1k1/5ppp/4p3/3p4/4P3/8/PPP2PPP/R3K2R w KQ - 0 14", "e4d5", "e1g1", { played: score(-120, "e6d5 e1f1 d5d4"), better: score(-20, "d5e4 f1e1 f7f5 a2a3") }).words, "That opens the e-file in front of your king.");
  // The formula: which move, what it does, to what, why, and what it costs (made-up positions)
  const filled = (asked: "why" | "bestWhy", fen: string, played: string, best: string, mine: string, better: string, id: PhraseId, words: string, scores = [-300, 0]) =>
    formula(asked, { id, words, share: 1 }, pos(fen), uci(played), uci(best), { played: { score: { cp: scores[0] }, line: mine }, better: { score: { cp: scores[1] }, line: better } });
  const freeRook = ["6k1/5ppp/8/3r4/8/2N5/5PPP/3R2K1 w - - 0 30", "g2g3", "c3d5", "d5d1 c3d1 g8f8", "g8f8 d5c7", "free", "Their rook on d5 was free: your knight could take it."] as const;
  check("Formula: a free piece missed", filled("why", ...freeRook).words, "Misses knight taking on d5. It takes their rook on d5. Nothing guards it. You win a rook.");
  check("Formula: ...and in the better move", filled("bestWhy", ...freeRook).words, "Knight taking on d5. It takes their rook on d5. Nothing guards it. You win a rook.");
  check("Formula: every blank filled", filled("why", ...freeRook).missing.length, 0);
  const smallOne = ["6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 30", "g2g3", "d1d7", "g8f8 g1g2", "g8f8 g1g2"] as const;
  check("Formula: nothing to point at is said to be small", /It's a small difference\.$/.test(filled("why", ...smallOne, "level", "Rook to d7 was a little more accurate.").words), true);
  for (const words of ["Nothing falls. The better move does more.", "You passed up a chance. Tap Show best.", "This way, that doesn't happen.", "Rook to a1 kept you in the game."]) check(`No reason: ${words}`, emptyReason(words), true);
  check("No reason: ...but this is one", emptyReason("Your pinned knight can't run"), false);
  // (a made-up position: the knight in front of the queen, and a pawn that hits it)
  const pinnedFen = "4k3/pp3ppp/8/4p3/6b1/4PN2/PP3PPP/3Q2K1 b - - 0 20";
  const hit = hitsPinned(pos(pinnedFen), uci("e5e4"));
  check("Pinned to the queen: the pawn that hits it", hit && [hit.square, hit.behind, hit.pinner].map(makeSquare).join(" "), "f3 d1 g4");
  check("Pinned: ...not when the bishop can be taken", hitsPinned(pos(pinnedFen.replace("PP3PPP", "PP3PP1").replace("4PN2", "4PN1P")), uci("e5e4")), undefined);
  check("Pinned: ...nor when nothing stands behind it", hitsPinned(pos(pinnedFen.replace("3Q2K1", "Q5K1")), uci("e5e4")), undefined);
  const named: [string, "white" | "black", string][] = [
    ["You left your knight on d5 hanging: their rook can take it.", "white", "White left their knight on d5 hanging: Black's rook can take it."],
    ["That loses a tempo: it makes no threat, so they get a free move.", "black", "That loses a tempo: it makes no threat, so White gets a free move."],
    ["That lets them checkmate you with rook to a1.", "white", "That lets Black checkmate White with rook to a1."],
    ["Queen to d4 kept you winning. Now they're back in it.", "black", "Queen to d4 kept Black winning. Now White is back in it."],
    ["Queen taking on d4 was better: it offers to trade queens, which suits you when you're ahead.", "white", "Queen taking on d4 was better: it offers to trade queens, which suits White when White is ahead."],
    ["What if they take?", "white", "What if Black takes?"], ["They pin your knight", "white", "Black pins White's knight"],
  ];
  for (const [words, mover, want] of named) check(`Two other players: ${words}`, nameWords(words, mover), want);
  check("Their slip: ...and the colours", turnMarks([{ kind: "arrow", from: 0, to: 1, tone: "bad" }, { kind: "stop", at: 1 }]), [{ kind: "arrow", from: 0, to: 1, tone: "good" }, { kind: "stop", at: 1 }]);
  check("Trade: ...and a piece that was trapped for it", traded("swapSoon", "That loses your bishop for a pawn a few moves on, starting with pawn to c4.", "r1bqr1k1/3n1ppp/p2p1n2/1pp5/2B1P3/2N5/PPPQ1PPP/R1B1R1K1 w - - 0 12", "c4b3", "c4f1", "c5c4 b3c4 b5c4 d2d6 a8b8 a1b1"), "played: Your bishop is trapped: square b3 c4-b3 shut a4 / Bishop for a pawn: ring b3 b3-c4 / 3 points for 1 (1): square c4");
  const followed = (id: PhraseId, words: string, fen: string, best: string, line: string) => told(nextSteps({ id, words, share: 1 }, pos(fen), uci(best), line));
  check("Next: ...then your answer, and what it hits", followed("offer", "Rook taking on d5 was better: it works because if their queen takes it, knight to c3 comes next, hitting their queen.", "3q2k1/5ppp/8/3n4/8/8/4NPPP/3R2K1 w - - 0 30", "d1d5", "d8d5 e2c3 d5a5 g1f1"), "better: What if they take?: d8-d5 / Hits their queen (1): square d5 c3-d5");
  check("Next: it hits a piece, then takes a pawn", followed("tempo", "Knight to g5 was better: it hits their queen, then your knight takes their f7 pawn.", "6k1/5ppp/4q3/8/8/5N2/5PPP/6K1 w - - 0 30", "f3g5", "e6d7 g5f7 g8f7 g1f1 f7f6"), "better: Hits their queen: square e6 g5-e6 / Takes the f7 pawn (1): square f7");
  check("Next: it drives a piece back", followed("sentBack", "Pawn to d5 was better: it chases their knight back to b8.", "6k1/5ppp/2n5/8/3P4/8/5PPP/6K1 w - - 0 30", "d4d5", "c6b8 g1f1"), "better: Hits their knight: square c6 d5-c6 / Back to b8: ring b8");
  check("Next: ...not when the line goes another way", followed("sentBack", "Pawn to d5 was better: it chases their knight back to b8.", "6k1/5ppp/2n5/8/3P4/8/5PPP/6K1 w - - 0 30", "d4d5", "c6e5 g1f1"), undefined);
  const mated = (id: PhraseId, words: string, fen: string, played: string, best: string, line: string) => told(mateSteps({ id, words, share: 1 }, pos(fen), uci(played), uci(best), line));
  check("Mate: in one, with the squares the king can't go to", mated("mate", "Rook to a8 was checkmate.", "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 30", "h2h3", "a1a8", ""), "before: Checkmate in one: ring g8 a1-a8 / Checkmate: square g8 shut f8 shut h8 a8-g8");
  check("Mate: in two, a move at a time", mated("mateSoon", "You could have forced checkmate in two, starting with rook to b7.", "7k/8/8/8/8/8/R7/1R4K1 w - - 0 30", "g1f1", "b1b7", "h8g8 a2a8"), "before: Checkmate in two: ring h8 b1-b7 / Rook to a8 (1): ring g8 a2-a8 / Checkmate: square g8 shut f7 shut g7 shut h7 shut f8 shut h8 a8-g8");
  check("Mate: one you allowed", mated("mated", "That lets them checkmate you with rook to a1.", "r5k1/5ppp/8/8/8/3R4/5PPP/6K1 w - - 0 30", "d3h3", "h2h4", "a8a1"), "played: Checkmate next: ring g1 a8-a1 / Checkmate: square g1 shut f1 shut h1 a1-g1");
  check("Mate: ...none when the line doesn't get there", mated("matedSoon", "That lets them force checkmate, starting with rook to a7.", "r5k1/5ppp/8/8/8/8/3R1PPP/6K1 w - - 0 30", "d2d7", "h2h3", "a8a7 d7a7"), undefined);
  const guarded = "3r2k1/5ppp/8/8/8/2P5/5PPP/5NK1 w - - 0 30";
  check("Later: their move tried, and it loses something", fails("Knight to e3 was better: it means rook to d5 would lose a rook.", guarded, "f1e3", "d8d5", "e3d5 g8f8 g1f1 f8e8"), "Rook to d5 fails now: arrow d8-d5 stop d5 / The rook falls: square d5");
  check("Later: ...not when the words mean another move", fails("Knight to e3 was better: it means rook to d2 would lose a rook.", guarded, "f1e3", "d8d5", "e3d5 g8f8 g1f1 f8e8"), undefined);
  check("Later: ...or it's checkmate", fails("Rook to a1 was better: it means pawn to h5 would walk into checkmate.", "6k1/5ppp/8/8/8/8/5PPP/1R4K1 w - - 0 30", "b1a1", "h7h5", "a1a8"), undefined);
  check("Later: checkmate, a move away", fails("Rook to a1 was better: it means pawn to g6 would walk into checkmate.", "6k1/5p1p/5Pp1/8/8/8/5PPP/1R4K1 w - - 0 30".replace("5Pp1", "5P2").replace("5p1p", "5ppp"), "b1a1", "g7g6", "a1a8"), "Pawn to g6 fails now: arrow g7-g6 stop g6 / Checkmate: square g8");
  check("Later: a piece you lose, where it stands after your move", walked("lostSoon", "That loses your knight on d5 a few moves on, starting with pawn to e6.", "6k1/4pppp/8/8/8/2N5/5PPP/6K1 w - - 0 30", "c3d5", "c3b5", "e7e6 h2h3 e6d5 g1f1 g8f8 f1e2 f8e7 e2d3"), "Your knight falls soon: ring d5 e7-e6 / Pawn to e6: ring d5 e6-d5 / The knight falls [h2h3]: square d5");
  const pawnGoes = "6k1/2n2ppp/8/8/8/1P6/5PPP/6K1 w - - 0 30";
  check("Later: far off, the moves in between play by themselves", laterSteps({ id: "lostSoon", words: "That loses your b3 pawn a few moves on, starting with knight to b5.", share: 1 }, pos(pawnGoes), uci("g1f1"), uci("h2h3"), "c7b5 f1e1 b5d4 e1d1 g8f8 d1e1 d4b3 e1e2")?.steps.map((s) => `${s.title} (${s.via?.length ?? 0})`).join(" / "), "Your pawn falls soon (0) / A few moves later (4) / The pawn falls (1)");
  check("Later: a rook that castled is still the same rook", laterSteps({ id: "lostSoon", words: "That loses your rook on f1 a few moves on, starting with bishop to a6.", share: 1 }, pos("2b3k1/5ppp/8/8/8/8/5PPP/4K2R w K - 0 30"), uci("e1g1"), uci("h2h3"), "c8a6 h2h3 a6f1 g1f1 g8f8 f1e1")?.steps.map((s) => s.title).join(" / "), "Your rook falls soon / Bishop to a6 / The rook falls");
  const pawnsGone = future(pos("6k1/3p1ppp/2p5/8/3P4/8/5PPP/3R2K1 b - - 0 30"), "c6c5 d4c5 d7d6 c5d6 g8f8 d1d3 f8e8 d3d1");
  check("Count: pawns lost for nothing", lostOutright(pawnsGone, "black").map((t) => makeSquare(t.square)).join(), "c5,d6");
  const knightTraded = future(pos("6k1/5ppp/8/3b4/8/5N2/5PPP/3R2K1 b - - 0 30"), "d5f3 g2f3 g8f8 g1f1 f8e8 f1e1 e8f8 e1e2");
  check("Count: a trade isn't a loss, even when the count stops in the middle", hauls(knightTraded, "black", 1).length, 0);
  check("Count: ...and nothing is left once it's crossed off", lostOutright(knightTraded, "white").length + lostOutright(knightTraded, "black").length, 0);
  check("Count: taken on the spot, not a few moves on", atThatMoment(future(pos("6k1/5ppp/8/8/7b/8/5PPP/r1N3K1 w - - 0 30"), "h2h3 a1c1 g1h2 g8f8 h2g1 f8e8"), "white", 1, "your knight")?.net, 3);
  check("Count: ...and one that falls later isn't", atThatMoment(future(pos("6k1/5ppp/8/8/7b/8/5PPP/r1N3K1 w - - 0 30"), "h2h3 g8f8 g1h2 a1c1 h2g1 f8e8"), "white", 1, "your knight"), undefined);
  check("Drawing: a free piece, on the board as you had it", drew("free", "Their knight on d5 was free: your rook could take it.", "6k1/5ppp/8/3n4/8/8/5PPP/3R2K1 w - - 0 30", "h2h3", "d1d5"), "Free knight (before): square d5, good d1-d5");
  check("Drawing: a piece of theirs with too few guards", drew("weakSpot", "Their d5 pawn was attacked twice and guarded only once, so you could win it.", "3r2k1/5ppp/8/3p4/8/8/3R1PPP/3R2K1 w - - 0 30", "h2h3", "d2d5"), "Attacked 2, guarded 1 (before): square d5, good d2-d5, good d1-d5, bad d8-d5");
  check("Drawing: a fork", drew("fork", "Knight to c7 would have forked their king and rook.", "r3k3/5ppp/8/3N4/8/8/5PPP/6K1 w - - 0 30", "h2h3", "d5c7"), "Fork: king and rook (better): good c7-e8, ring e8, good c7-a8, ring a8");
  check("Drawing: ...not when the words name something it doesn't hit", drew("fork", "Knight to c7 would have forked their king and queen.", "r3k3/5ppp/8/3N4/8/8/5PPP/6K1 w - - 0 30", "h2h3", "d5c7"), undefined);
  check("Drawing: a pin", drew("pins", "Bishop to b5 was better: it pins their knight to the king.", "4k3/5ppp/2n5/8/8/8/5PPP/4KB2 w - - 0 30", "h2h3", "f1b5"), "Pins their knight (better): square c6, good b5-c6, dashed good c6-e8, ring e8");
  check("Drawing: ...not with something else in between", drew("pins", "Bishop to b5 was better: it pins their knight to the king.", "4k3/3p1ppp/2n5/8/8/8/5PPP/4KB2 w - - 0 30", "h2h3", "f1b5"), undefined);
  check("Drawing: a pawn break, and the chain it hits", drew("breaks", "Pawn to c4 was better: it's the pawn break, challenging their d5 pawn.", "4k3/1p3ppp/2p5/3p4/8/8/2P2PPP/4K3 w - - 0 30", "h2h3", "c2c4"), "Pawn break (better): chain d5-c6-b7, good c4-d5");
  check("Drawing: ...the longest way back", chainFrom(pos("4k3/5p2/2p1p3/3p4/8/8/8/4K3 w - - 0 30"), 35).map(makeSquare).join("-"), "d5-e6-f7");
  check("Drawing: a plan stopped", drew("blocksIt", "Pawn to a4 was the prophylactic move: it stops pawn to b5, which would chase your bishop on c4.", "4k3/1p3ppp/8/8/2B5/8/P4PPP/4K3 w - - 0 30", "h2h3", "a2a4", "b7b5"), "Prophylactic move (better): square c4, dashed plan b5-c4, dashed plan b7-b5, stop b5");
  check("Drawing: a hole", drew("weakness", "That leaves a hole on e3: no pawn of yours can ever guard it now.", "4k3/5ppp/8/8/8/3P4/5PPP/4K3 w - - 0 30", "f2f4", "h2h3"), "Hole on e3: no pawn can guard it (played): ring e3");
  check("Drawing: they develop with tempo", drew("letTempo", "That lets them develop with tempo: knight to c6 hits your queen.", "rn2k3/5ppp/8/8/8/8/3Q1PPP/4K3 w - - 0 12", "d2d4", "h2h3", "b8c6"), "They gain a tempo (played): square d4, bad b8-c6, piece c6, bad c6-d4");
  check("Drawing: nothing to show, nothing drawn", drew("level", "Pawn to h4 was a little more accurate.", "6k1/5ppp/8/8/8/8/5PPP/6K1 w - - 0 30", "g1f1", "h2h4", "g8f8"), undefined);
  // More pieces on it than guard it
  const count = (fen: string, move: string) => outnumbered(pos(fen), uci(move));
  check("Count: a guard that is cheap still counts, and a swap is no win", count("r5k1/5ppp/2p5/3p4/8/2N5/5PPP/6K1 w - - 0 30", "c3d5"), undefined);
  check("Count: a rook behind a rook counts too", count("3r2k1/5ppp/8/3p4/8/8/3R1PPP/3R2K1 w - - 0 30", "d2d5"), { attackers: 2, guards: 1 });
  check("Count: as many guards as attackers", count("3rr1k1/3q1ppp/8/3p4/8/8/3R1PPP/3R2K1 w - - 0 30", "d2d5"), undefined);
  check("Count: nothing guards it, so it's just free", count("6k1/5ppp/8/3p4/8/8/3R1PPP/3R2K1 w - - 0 30", "d2d5"), undefined);
  check("Count: something cheap taking something dear isn't about numbers", count("3r2k1/5ppp/8/3n4/2P5/8/3R1PPP/3R2K1 w - - 0 30", "c4d5"), undefined);
  check("Count: in words", countWords({ attackers: 3, guards: 2 }), "attacked three times and guarded only twice");
  check("Idea: outnumbered by the time it's taken", how("3r2k1/5ppp/8/3p4/8/8/3R1PPP/R5K1 w - - 0 30", "a1d1 g8f8 d2d5", 2), ", which ends up attacked twice and guarded only once");
  check("Idea: nothing guards it", how("6k1/5ppp/8/p7/8/8/5PPP/R5K1 w - - 0 30", "g1f1 h7h6 a1a5", 2), ", which nothing guards");
  // A review's first word: the grade's set line, by what the move did to the game
  const line = (rating: string, was: number, is: number, teller: "yours" | "theirs" | "watching" = "yours", ply = 1) => gradeWords({ rating, symbol: "", chanceBefore: was, chanceAfter: is }, ply, teller);
  check("Grade: a mistake that lets them back", line("Mistake", 70, 55), "That lets them back in the game.");
  check("Grade: ...still winning", line("Blunder", 95, 70), "You're still ahead, but by less.");
  check("Grade: ...turned round", line("Blunder", 70, 20), "That turns the game around.");
  check("Grade: ...from level", line("Mistake", 50, 35), "Now they're on top.");
  check("Grade: ...already worse", line("Mistake", 30, 18), "That makes it harder to hold.");
  check("Grade: ...theirs, said to you", line("Mistake", 50, 35, "theirs"), "Now you're on top.");
  check("Grade: two in a row don't sound alike", line("Best", 50, 50, "yours", 1) === line("Best", 50, 50, "yours", 3), false);
  check("Grade: checkmate", gradeWords({ rating: "Best", symbol: "#", chanceBefore: 100, chanceAfter: 100 }, 1, "yours"), "Checkmate!");
  const graded = Object.keys(RATING_NAMES).filter((r) => r !== "Checking");
  check("Grade: every grade has a line for each listener", graded.filter((r) => (["yours", "theirs", "watching"] as const).some((who) => !line(r, 50, 30, who))), []);
  check("Grade: every grade has a badge", [...Object.keys(RATING_NAMES), "Checkmate"].filter((r) => !RATING_COLOUR[r] || /undefined/.test(badgeSvg(r))), []);
  const idea = (id: string, words: string) => ({ id, words, share: 1 }) as never;
  check("Why?: about the move played", aboutPlayed(idea("hanging", "You left your knight on f3 hanging: their bishop can take it.")), true);
  check("Why?: ...about the better one", aboutPlayed(idea("guards", "Rook to d8 was better: it guards your knight.")), false);
  check("Why?: ...or about both", aboutPlayed(idea("either", "Your e3 pawn falls either way, but rook to f2 wins their f4 pawn back, so you lose nothing overall.")), false);
  check("Why?: the better move's reason, said on its own board", betterReason(idea("guards", "Rook to d8 was better: it guards your knight.")), "It guards your knight.");
  check("Why?: ...it's", betterReason(idea("breaks", "Pawn to d5 was better: it's the pawn break, challenging their e4 pawn.")), "It's the pawn break, challenging their e4 pawn.");
  check("Why?: ...left as it is when it's a whole sentence", betterReason(idea("fork", "Knight to c7 would have forked their king and rook.")), "Knight to c7 would have forked their king and rook.");
  check("Why?: a small difference, said as it is", nothingFalls(idea("level", "Pawn to h4 was a little more accurate."), false), "Just a small difference.");
  check("Why?: a good move isn't only what it gives up", goodIdea("Gives up your knight for a pawn."), "It gives something up, and gets more back a few moves on.");
  // A slip as a headline, and the moves that tell the rest
  const storyTold = (fen: string, played: string, best: string, after: [number, string], better: [number, string], words: string, others?: { yours: string[]; better: string[] }, text = "") => {
    const before = pos(fen);
    const it = readSlip(before, uci(played), uci(best), { played: { score: { cp: after[0] }, line: after[1] }, better: { score: { cp: better[0] }, line: better[1] } })!;
    const loss = 30;
    const story = storyOf(before, it, headline(words, it, loss), readingSpeaks(words, it, loss), `${played} ${after[1]}`, `${best} ${better[1]}`, { text, marks: [] }, 0, others);
    return [story.why, story.best].map((list) => list.map((t) => t.text).join(" > ")).join(" || ");
  };
  const gave = (best: string) => storyTold("6k1/5pp1/7p/8/3N4/8/5PPP/6K1 b - - 0 30", "g7g6", best, [60, "d4c6 g8g7 g1f1"], [0, "g1f1 g8f8"], "The move gives them time.").split(" || ")[0].split(" > ");
  check("Story: no square given up when their piece goes elsewhere", gave("g8f8")[0].startsWith("You gave up"), false);
  const square = (fen: string, best: string) => storyTold(fen, "g6g5", best, [90, "d4f5 g8h7 g1f1"], [0, "g1f1 h7g7"], "The move gives them time.").split(" || ")[0].split(" > ");
  check("Story: the square your pawn was guarding", square("6k1/1p3p2/6pp/8/3N4/8/5PPP/6K1 b - - 0 30", "g8h7").slice(0, 2), ["You gave up the f5 square.", "Your pawn on g6 was guarding f5."]);
  check("Story: ...but not when another pawn guards it", square("6k1/1p3p2/4p1pp/8/3N4/8/5PPP/6K1 b - - 0 30", "g8h7")[0].startsWith("You gave up"), false);
  const kept = (fen: string, played: string, best: string, line: string, piece: string) =>
    formula("bestWhy", { id: "outnumbered", words: `Your move left your ${piece} open to attack.`, share: 1 }, pos(fen), uci(played), uci(best), { played: { score: { cp: 300 }, line }, better: { score: { cp: 0 }, line: "g1h1 h8g8" } });
  const shield = kept("4r2k/6pp/8/5b2/8/3n4/1B3PPP/1Q4K1 b - - 0 30", "d3b2", "e8d8", "b1f5 b2c4 f5d5", "bishop");
  check("Formula: a move that only your own move made possible isn't 'stopped'", [shield.does, shield.target], ["leaves", "your knight on d3, where it shields your bishop on f5"]);
  const taken = kept("4r2k/6pp/8/2n5/8/5P2/3B2PP/1Q4K1 b - - 0 30", "c5e4", "e8d8", "f3e4 e8e4 d2c3", "knight");
  check("Formula: a piece you put where it's taken", [taken.does, taken.target], ["leaves", "your knight on c5, where it was safe"]);
  // The better move is said to do what it does, never what another piece goes on doing
  const stayed = (fen: string, played: string, best: string, line: string) => {
    const before = pos(fen);
    const [reply, better] = [{ score: { cp: 300 }, line, best: uci(line.split(" ")[0]) }, { score: { cp: 0 }, line: "g1h1 h8g8", best: uci("g1h1") }];
    const [now, after] = [{ score: { cp: 0 }, line: `${best} g1h1 h8g8`, best: uci(best) }, fenOf(afterMove(before, uci(played)))];
    const slip = { id: "outnumbered" as const, words: "Your move left your bishop open to attack.", share: 1 };
    return whySteps({ asked: "bestWhy", before, played: uci(played), best: uci(best), now, find: (p) => (fenOf(p) === after ? reply : fenOf(p) === fenOf(afterMove(before, uci(best))) ? better : undefined), viewer: "black", tag: "Top move", text: "", arrows: [], slip })[0].text;
  };
  check("Show best: the move guards the piece that shields another", stayed("3qr2k/6pp/8/5b2/8/3n4/1B1R1PPP/1Q4K1 b - - 0 30", "d3b2", "e8d8", "b1f5 b2c4 f5f7").includes("leaves"), false);
  check("Show best: ...and says who does what", stayed("4rq1k/6pp/8/5b2/4n3/2N5/2Q3BP/6K1 b - - 0 30", "e4c3", "f8b4", "c2f5 c3e2 g1f2"), "Your queen adds another guard to your knight on e4. The knight still shields your bishop on f5.");
  check("Main point: guarded already, so it's one more guard", mainPoint(pos("4rq1k/6pp/8/5b2/4n3/2N5/2Q3BP/6K1 b - - 0 30"), uci("f8b4"), "black")?.words, "Your queen adds another guard to your knight.");
  check("Story: a fork missed", storyTold("r3k3/5ppp/8/3N4/8/8/5PPP/6K1 w q - 0 30", "g1f1", "d5c7", [-200, "e8d7 f1e2 a8a2"], [300, "e8d7 c7a8 g7g6 g1f1"], "One of your pieces could have attacked two of theirs."),
    "You missed a chance to play a fork. || Knight to c7 comes with check and attacks their rook on a8. > Their king to d7 attacks your knight on c7. > Your knight takes their rook on a8. You win a rook.");
  check("Story: a piece left where a pawn takes it", storyTold("4k3/2p2ppp/8/8/8/2N5/5PPP/6K1 w - - 0 30", "c3d5", "c3e4", [300, "c7c6 g1f1 c6d5 f1e2"], [400, "e8e7 g1f1 e7e6"], "Your knight has gone to a square they control.").split(" || ")[0].split(" > ").pop(), "Their pawn takes your knight on d5.");
  const tooFar = storyTold("rnbqkbnr/1ppp1pp1/p6p/4p3/2P5/P5P1/1P1PPP1P/RNBQKBNR b KQkq - 0 4", "e5e4", "c7c6", [130, "f1g2 g8f6 b1c3 c7c6 c3e4 f6e4 g2e4 d7d5 c4d5 c6d5 e4g2 b8c6"], [20, "d2d4 e5d4 d1d4 g8f6 b1c3"], "Now bishop to g2 comes, going after your e4 pawn.").split(" || ")[0].split(" > ");
  check("Story: a pawn pushed too far to hold, not a move nobody could stop", [tooFar[0], tooFar[tooFar.length - 1]], ["You've overextended your pawn.", "They take back. You lose a pawn."]);
  check("Story: a move the better one doesn't stop isn't 'allowed'", storyTold("r5k1/p5pp/2b1p3/1p2P3/1PP1p3/1B1rP3/2K3PP/R5R1 w - - 3 25", "a1a6", "c4c5", [-150, "c6b7 a6a5 a7a6"], [-20, "g8f8 g1d1 d3d1"], "Now bishop to b7 comes, chasing your rook.").split(" > ")[0], "Your rook becomes a target.");
  check("Story: nothing won or lost, so no reason is made up", storyTold("r3kbnr/1pp2pp1/p1n4p/q4b2/8/P1N3P1/1P1PPPBP/R1BQK1NR w KQkq - 0 10", "g2c6", "g1f3", [160, "b7c6 d2d3 g8f6 g1f3 f5h3"], [250, "g8f6 e1g1 f8e7 d2d4 a8d8"], "You missed a chance to castle.").split(" || ")[0], "There was a better move.");
  check("Story: castling later on isn't the reason", storyTold("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", "g2g4", "e2e4", [-120, "d7d5 h2h3 e7e5 f1g2 c7c6 d2d3"], [30, "e7e5 g1f3 b8c6 f1c4 g8f6 e1g1"], "You missed a chance to castle.").split(" || ")[0], "There was a better move.");
  check("Story: a rook swapped isn't a rook lost", storyTold("3r2k1/5ppp/8/8/8/8/3R1PPP/3R2K1 b - - 0 30", "d8d2", "g8f8", [600, "d1d2 g8f8 g1f1"], [100, "g1f1 f8e7"], "Your rook falls, but only a few moves on.").split(" || ")[0], "There was a better move.");
  // Show best only says what helps: not what's as true of your own move, nor a guard nobody needed (made-up positions)
  const shown = (fen: string, played: string, best: string, after: string, better: string, text: string) => storyTold(fen, played, best, [-60, after], [0, better], "The move gives them time.", undefined, text).split(" || ")[1].split(" > ")[0];
  const chased = "4k3/p4ppp/8/4b3/5P2/8/P5PP/4N1K1 b - - 0 30";
  check("Show best: both moves get the piece away, so that isn't the reason", shown(chased, "e5b8", "e5f6", "g1f2 e8e7 f2e3", "g1f2 e8e7 f2e3", "Your bishop gets away from their pawn."), "Both moves get your bishop away, but f6 is a better square than b8.");
  check("Show best: ...it is when yours left it there", shown(chased, "a7a6", "e5f6", "f4e5 e8e7 g1f2", "g1f2 e8e7 f2e3", "Your bishop gets away from their pawn.").includes("Both moves"), false);
  check("Show best: every king move gets out of check", shown("4k3/5ppp/8/8/8/8/5PPP/4R1K1 b - - 0 30", "e8f8", "e8d7", "g1f1 g7g6 f1e2", "g1f1 g7g6 f1e2", "Gets the king out of check."), "You have to get out of check, and d7 is a better square for your king than f8.");
  const calm = (reply: string) => shown("2r3k1/5ppp/8/8/8/8/P4PPP/1N4K1 w - - 0 30", "h2h3", "b1c3", `${reply} g1h2 g7g6`, "g7g6 g1f1 g8g7", "Knight to c3 adds another guard to your a2 pawn.");
  check("Show best: a guard for a pawn nobody is after isn't a reason", calm("g8f8").includes("guard"), false);
  const wanted = (reply: string) => shown("6k1/5ppp/5n2/8/8/8/P4PPP/2R3K1 w - - 0 30", "h2h3", "c1c4", `${reply} g1h2 g7g6`, "g7g6 g1f1 g8g7", "Rook to c4 covers a key square, keeping their knight out.");
  check("Show best: the square their piece wants, by name", wanted("f6e4"), "Rook to c4 guards e4, where their knight wants to go.");
  check("Show best: ...only when it goes there", wanted("g8f8").includes("square"), false);
  // Stockfish's other lines have their say: a pawn that an equal defence keeps isn't lost, nor one that's won straight back (made-up positions)
  const thrown = "3r2k1/p4ppp/8/8/3P4/8/5PPP/3R2K1 w - - 0 30";
  const lostPawn = (line: string, ...others: string[]) => storyTold(thrown, "d1c1", "g2g3", [-250, line], [0, "g7g6 g1g2 g8g7 d1d2"], "You left your d4 pawn hanging.", { yours: others.map((l) => `d1c1 ${l}`), better: [] }).split(" > ")[0].split(" || ")[0];
  check("Lines: a pawn that's gone in all of them is lost", lostPawn("d8d4 g2g3 g7g6 g1g2 g8g7 h2h4", "d8d4 h2h3 g7g6 g1h2 g8g7 h2g3"), "You lose a pawn.");
  check("Lines: ...not one that's won straight back", lostPawn("d8d4 c1c7 g7g6 c7a7 g8g7 g2g3") === "You lose a pawn.", false);
  check("Lines: ...nor one a defence just as good keeps", lostPawn("g7g6 g1f1 d8d4 g2g3 g8g7 f1g2", "g7g6 c1d1 g8g7 g2g3 h7h5 g1g2") === "You lose a pawn.", false);
  const [gone, gone2, kept_] = ["d8d4 g2g3 g7g6 g1g2 g8g7 h2h4", "d8d4 h2h3 g7g6 g1h2 g8g7 h2g3", "g7g6 c1d1 g8g7 g2g3 h7h5 g1g2"];
  check("Lines: two in three say it's lost, so it is", lostPawn(gone, gone2, kept_), "You lose a pawn.");
  check("Lines: ...one in two isn't enough, and the same line twice is still one", [lostPawn(gone, kept_), lostPawn(gone, gone, kept_)].includes("You lose a pawn."), false);
  {
    const [before, one, two] = [pos(thrown), uci("d1c1"), uci("g2g3")];
    const look = (cp: number, line: string, second: number, secondLine: string) => ({ score: { cp }, line, best: uci(line.split(" ")[0]), secondScore: { cp: second }, secondLine });
    const [mine, good] = [afterMove(before, one), afterMove(before, two)];
    const seen = new Map([[fenOf(mine), look(-20, "g7g6 g1f1", 90, "d8d4 g1f1")], [fenOf(afterMove(mine, uci("g7g6"))), look(-20, "g1f1 g8g7", -25, "c1d1 g8g7")], [fenOf(good), look(0, "g7g6 g1g2", 200, "h7h5 g1g2")]]);
    check("Lines: only those as good as the first count", otherLines(before, one, two, (p) => seen.get(fenOf(p)) as never), { yours: ["d1c1 g7g6 g1f1 g8g7", "d1c1 g7g6 c1d1 g8g7"], better: [] });
  }
  // The move beside the better one: right idea, wrong piece (made-up positions)
  const beside = (fen: string, yours: string, better: string) => {
    const it = similar(pos(fen), { mech: "none", say: "" } as never, [walk(pos(fen), yours)] as never, [walk(pos(fen), better)] as never);
    return it && [it.head, ...it.steps.map((x) => x.text)].join(" > ");
  };
  check("Similar: the other rook, and what this one was behind", beside("4k3/p7/8/8/8/8/P4PPP/R4RK1 w - - 0 20", "a1d1 a7a5 g2g3", "f1d1 a7a5 g2g3"), "Right idea, wrong rook > This rook was behind your a2 pawn.");
  check("Similar: the other rook, and what this one was attacking", beside("4k3/p5pp/8/8/8/8/5PPP/R4RK1 w - - 0 20", "a1d1 a7a5 g2g3", "f1d1 g7g6 a1a7"), "Right idea, wrong rook > This rook was attacking their a7 pawn.");
  check("Similar: a capture with the other piece", beside("4k3/8/8/3p4/8/2N5/8/3R2K1 w - - 0 20", "d1d5 e8e7", "c3d5 e8e7"), "You took with the wrong piece");
  check("Similar: two pieces to an empty square is another story", beside("4k3/8/8/8/8/2N5/8/3R2K1 w - - 0 20", "d1d5 e8e7", "c3d5 e8e7"), undefined);
  check("Similar: a check that hands them a move", beside("4k3/8/8/8/8/8/8/3Q2K1 w - - 0 20", "d1e2 e8f7 e2d2 f7f6", "d1d2 e8f7 g1g2"), "Your check gave them a free move > Their king wanted to go to f7 anyway. > Your queen could have gone to d2 at once. Now it's their turn.");
  check("Similar: the same piece to the wrong square", beside("4k3/8/8/2p5/8/8/8/2B3K1 w - - 0 20", "c1b2 e8e7", "c1e3 e8e7 e3c5"), "Your bishop went to the wrong square");
  check("Similar: ...not when it attacks nothing your move doesn't", beside("4k3/8/8/2p5/8/8/8/2B3K1 w - - 0 20", "c1a3 e8e7", "c1e3 e8e7 e3c5"), undefined);
  check("Similar: no rush to take", beside("4k3/8/8/3p4/8/2N5/8/3R1BK1 w - - 0 20", "d1d5 e8e7", "f1e2 e8e7 c3d5"), "There was no rush to take the pawn");
  // What the better move did, when nothing stronger can be said (made-up positions)
  const missed = (fen: string, yours: string, better: string[], loss = 20, said = "") =>
    missedMove(pos(fen), [walk(pos(fen), yours)] as never, better.map((line) => walk(pos(fen), line)) as never, loss, said, () => 0)?.head;
  const PUSH = "4k3/8/5q2/8/4P3/8/8/6K1 w - - 0 20";
  check("Missed: a pawn to attack their queen", missed(PUSH, "g1g2 e8e7", ["e4e5 f6f5 g1g2"]), "You missed a chance to attack their queen");
  check("Missed: ...not for a small slip", missed(PUSH, "g1g2 e8e7", ["e4e5 f6f5 g1g2"], 5), undefined);
  check("Missed: ...not when they can leave it there", missed(PUSH, "g1g2 e8e7", ["e4e5 e8e7 g1g2 e7e8 g2g1"]), undefined);
  check("Missed: two pieces at once", missed("4k3/8/3n1r2/8/4P3/8/8/6K1 w - - 0 20", "g1g2 e8e7", ["e4e5 d6e4 e5f6"]), "You missed a chance to attack two pieces at once");
  check("Missed: the same target, the wrong pawn", missed("4k3/8/5q2/8/4P1P1/8/8/6K1 w - - 0 20", "g4g5 f6g5", ["e4e5 f6f4"]), "Right idea, wrong pawn");
  check("Missed: a check that stops them castling", missed("4k2r/7p/8/8/8/8/5PPP/R5K1 w k - 0 20", "h2h3 e8g8", ["a1a8 e8e7"]), "You missed a chance to stop them castling");
  check("Missed: castling", missed("6k1/8/8/8/8/8/5PPP/4K2R w K - 0 20", "e1e2 g8g7", ["e1h1 g8g7"]), "You missed a chance to castle");
  check("Missed: they get the open file first", missed("r5k1/p4ppp/8/8/8/8/P4PPP/R5K1 w - - 0 20", "h2h3 a8d8", ["a1d1 g7g6"], 5), "They get the open file first");
  check("Missed: the open file", missed("r5k1/p4ppp/8/8/8/8/P4PPP/R5K1 w - - 0 20", "h2h3 a7a5", ["a1d1 g7g6"]), "You missed a chance to take the open file");
  check("Missed: the right moves in the wrong order", missed("6k1/5ppp/8/8/8/8/PP3PPP/2B3K1 w - - 0 20", "a2a4 g7g6", ["b2b3 g7g6 a2a4", "b2b3 h7h6 a2a4"], 5), "Right moves, wrong order");
  check("Missed: bishops to swap", missed("6k1/1p3ppp/2b5/8/8/5B2/5PPP/6K1 w - - 0 20", "h2h3 c6d5", ["f3c6 b7c6"]), "You missed a chance to swap bishops");
  check("Missed: the pawn break", missed("6k1/8/8/3p4/8/2P5/8/6K1 w - - 0 20", "g1g2 g8g7", ["c3c4 g8g7"], 20, "Pawn to c4 is the pawn break, challenging their d5 pawn."), "You missed the pawn break");
  const gaveBack = (fen: string) => storyTold(fen, "d1c1", "g2g3", [0, "d8d4 g2g3 g7g6 g1g2 g8g7 h2h4"], [120, "g7g6 g1g2 g8g7 d1d2"], "You left your d4 pawn hanging.").split(" > ")[0].split(" || ")[0];
  check("Story: your extra pawn given back", gaveBack("3r2k1/5ppp/8/8/3P4/8/5PPP/3R2K1 w - - 0 30"), "You gave back your extra pawn.");
  check("Story: ...not when a knight stands against pawns", gaveBack("3r2k1/5ppp/8/8/3P4/8/5PPP/3R2K1 w - - 0 30".replace("5ppp", "4nppp")) === "You gave back your extra pawn.", false);
  // The last look at a sentence: the verb says exactly what the move adds (made-up positions)
  const exactly = (text: string, fen: string, move: string) => exact(text, pos(fen), uci(move), pos(fen).turn);
  check("Exact: guarded by nobody yet", exactly("Rook to d1 guards your knight on d4.", "4r1k1/5ppp/8/8/3N4/8/5PPP/R5K1 w - - 0 30", "a1d1"), "Rook to d1 guards your knight on d4.");
  check("Exact: guarded already", exactly("Rook to d1 guards your knight on d4.", "4r1k1/5ppp/8/8/3N4/4P3/5PPP/R5K1 w - - 0 30", "a1d1"), "Rook to d1 adds another guard to your knight on d4.");
  check("Exact: guarded by the same piece from its old square", exactly("Rook to d1 guards your knight on d4.", "4r1k1/5ppp/8/8/3N4/8/5PPP/3R2K1 w - - 0 30", "d1d2") && exactly("Rook to d2 guards your knight on d4.", "4r1k1/5ppp/8/8/3N4/8/5PPP/3R2K1 w - - 0 30", "d1d2"), "Rook to d2 keeps guarding your knight on d4.");
  check("Exact: attacked from its old square too", exactly("Rook to d2 attacks their knight on d6.", "4r1k1/5ppp/3n4/8/8/8/5PPP/3R2K1 w - - 0 30", "d1d2"), "Rook to d2 keeps attacking their knight on d6.");
  check("Exact: what another piece goes on doing", exactly("Bishop to g3 keeps your rook guarding your d4 pawn.", "4r1k1/5ppp/8/8/3P3B/8/5PPP/3R2K1 w - - 0 30", "h4g3"), "Your rook still guards your d4 pawn.");
  // The fact checker catches a sentence that isn't so (made-up)
  const facts = (text: string, fen: string, move: string) => {
    const before = pos(fen);
    const [best, played] = [uci(move), uci("g1f1")];
    return factCheck({ before, played, best, playedLine: ["g1f1"], bestLine: [move], why: [], bestWhy: [{ text, from: before, last: best, at: afterMove(before, best) }] }).found.map((f) => f.problem);
  };
  check("Facts: a true sentence passes", facts("Rook to d1 guards your knight on d4.", "4r1k1/5ppp/8/8/3N4/8/5PPP/R5K1 w - - 0 30", "a1d1"), []);
  check("Facts: guarded already", facts("Rook to d1 guards your knight on d4.", "4r1k1/5ppp/8/8/3N4/4P3/5PPP/R5K1 w - - 0 30", "a1d1"), ["already"]);
  check("Facts: it attacks nothing there", facts("Rook to d1 attacks their rook on e8.", "4r1k1/5ppp/8/8/3N4/8/5PPP/R5K1 w - - 0 30", "a1d1"), ["false"]);
  // A check from the piece behind isn't a fork by the one that moves
  check("Fork: a discovered check isn't one", forkOf(pos("4k3/8/8/q7/8/4N3/8/4R1K1 w - - 0 30"), uci("e3c4")), undefined);
  return { name: "Coaching reasons", checks, failures };
}
