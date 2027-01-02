import { readFileSync } from "node:fs";
// What the app keeps on the device: your mistakes and their schedule, the
// Your progress summary, and backups (made, read back, added and replaced).
import { addMistakes, dueMistakes, loadMistakes, MASTERED, recordAttempt, saveLines, today, pickToPractise } from "../../src/mistakes";
import { picture, saveSummary } from "../../src/progress";
import { makeBackup, readBackup, restoreBackup } from "../../src/backup";
import { RELEASES, newSinceLastVisit } from "../../src/whatsNew";
import pkg from "../../package.json";
import { Chess } from "chessops/chess";
import { parseSan } from "chessops/san";
import type { NormalMove } from "chessops/types";
import {
  addToRepertoire, checkOpening, judgeBreak, judgeSetup, setupWords, groupOf, inRepertoire, intendedOpening, loadRepertoire, openingsForSlot,
  removeFromRepertoire, saveRepertoire, setGamePlan, slotOf, whiteOpeningOf,
} from "../../src/repertoire";
import { REPERTOIRE, firstMoveOf, openingNamed } from "../../src/openings";
import { BOARDS, DEFAULT_THEME, THEMES, lookFrom } from "../../src/looks";
import { PALETTES } from "../../src/pieces";
import { openingDetail, openingOfGame, sectionOf, sparReplies, sparTarget, summarise, summaryWords } from "../../src/openingSummary";
import { type GameCheck, gameStory, openingStory, practiceSet } from "../../src/openingStory";
import { groupsFor, testPlan, testWords, weakest, weeklyDue } from "../../src/weakTests";
import { clockFigures, clockSays, clocksOf } from "../../src/clockStats";
import { pgnOpening, ruleFor, whyItHappened } from "../../src/todayGame";
import { buildPlan, clockRule, forkShape, linkWords } from "../../src/todayPlan";
import { parseFen } from "chessops/fen";
import { type DoingGame, basicsFirst, coachSays, howYouDo, speedOf, toCheck } from "../../src/howYouDo";
import { nextUp } from "../../src/nextUp";
import { chanceFigures, chanceRows, chancesOf } from "../../src/chances";
import { choiceTurn, sinceStart } from "../../src/workingOn";
import { nearRating, onLichess, puzzleTarget } from "../../src/puzzleLevel";
import { type StatGame, causeOf, slipKind, topRow, trainRow, yourStats } from "../../src/yourStats";
import { parseUci } from "chessops/util";
import { accuracyLine, endgameTrain, gameAccuracy, outOfOpening, phaseInput, phaseNote, phaseReport, slipRefs } from "../../src/phaseStats";
import { accuracyOf, accuracyRating, gameAccuracy as reviewAccuracy, gaveAway } from "../../src/accuracy";
import type { Score } from "../../src/coach";
import { winningChance } from "../../src/review";

export default async function run() {
  const failures: string[] = [];
  let checks = 0;
  const expect = (what: string, ok: boolean, detail = "") => {
    checks++;
    if (!ok) failures.push(`${what}${detail ? `: ${detail}` : ""}`);
  };
  localStorage.clear();

  // -- Your mistakes: added once, due at once, then 1, 3, 7, 21 days, then mastered
  const fen = "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3";
  const base = { fen, best: "g8f6", kind: "mistake" as const, phase: "opening" as const, source: "a test" };
  expect("a mistake is added", addMistakes([base]) === 1);
  expect("the same mistake isn't added twice", addMistakes([base]) === 0);
  expect("a deeper look's better move updates it, not adds it", addMistakes([{ ...base, best: "f8c5" }]) === 0 &&
    loadMistakes().length === 1 && loadMistakes()[0].best === "f8c5");
  addMistakes([base]); // and back, for the checks below
  expect("a new mistake is due today", dueMistakes().length === 1);
  const id = loadMistakes()[0].id;
  const gaps: number[] = [];
  for (let i = 0; i < 4; i++) gaps.push(recordAttempt(id, true)!.due - today());
  expect("right answers space it out 1, 3, 7, 21 days", JSON.stringify(gaps) === "[1,3,7,21]", JSON.stringify(gaps));
  expect("a fifth right answer masters it", recordAttempt(id, true)!.stage === MASTERED);
  expect("a mastered mistake isn't due", dueMistakes().length === 0);
  const wrong = recordAttempt(id, false)!;
  expect("a wrong answer starts it again tomorrow", wrong.stage === 0 && wrong.due - today() === 1);
  // How the game got there: kept with a new one, and found later for an older one
  const line = { start: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", moves: ["e2e4", "e7e5"] };
  addMistakes([{ ...base, fen: "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2", best: "g1f3", line }]);
  expect("the moves before a mistake are kept", loadMistakes().find((m) => m.best === "g1f3")?.line?.moves.length === 2);
  saveLines(new Map([[id, line]]));
  expect("moves found for an older one are kept", loadMistakes().find((m) => m.id === id)?.line?.moves.join() === "e2e4,e7e5");

  // -- Your progress: the picture from game summaries
  const game = (key: string, accuracy: number, middlegame: number, slips: ("hanging" | "fork" | "other")[], result: "win" | "loss") =>
    saveSummary({ key, day: today(), colour: "white", opponent: "x", result, accuracy, phases: { opening: 90, middlegame, endgame: 80 }, slips, opening: "Italian Game" });
  game("g1", 60, 50, ["hanging", "hanging"], "loss");
  game("g2", 70, 60, ["hanging", "fork"], "win");
  game("g3", 80, 70, ["other"], "win");
  game("g3", 82, 72, ["other"], "win"); // reviewed again: replaces the old one
  const seen = picture();
  expect("a game reviewed again is counted once", seen.games === 3, String(seen.games));
  expect("the trend follows the games", JSON.stringify(seen.trend) === "[60,70,82]", JSON.stringify(seen.trend));
  expect("the weakest phase is found", seen.weakest === "middlegame" && seen.strongest === "opening", `${seen.weakest} / ${seen.strongest}`);
  expect("slips count once per game, most common first", seen.slips[0]?.kind === "hanging" && seen.slips[0]?.games === 2);
  expect("positional slips come last", seen.slips[seen.slips.length - 1]?.kind === "other");
  expect("openings add up", seen.openings[0]?.games === 3 && seen.openings[0]?.wins === 2);

  // -- Backups: made, read back, added (nothing lost) and replaced
  localStorage.setItem("chess-trainer-history", JSON.stringify([{ id: "a", date: "2026-10-01" }]));
  localStorage.setItem("chess-trainer-settings", JSON.stringify({ soundOn: true }));
  const { text } = makeBackup();
  const backup = readBackup(text);
  expect("a backup reads back", typeof backup !== "string");
  expect("a file that isn't a backup is refused", typeof readBackup("{\"hello\":1}") === "string");
  if (typeof backup !== "string") {
    localStorage.setItem("chess-trainer-history", JSON.stringify([{ id: "b", date: "2026-10-05" }]));
    localStorage.setItem("chess-trainer-settings", JSON.stringify({ soundOn: false }));
    expect("adding works", restoreBackup(backup, "add"));
    const games = JSON.parse(localStorage.getItem("chess-trainer-history")!).map((g: { id: string }) => g.id);
    expect("adding keeps what's here and brings in what's missing, newest first", JSON.stringify(games) === '["b","a"]', JSON.stringify(games));
    expect("adding keeps this device's settings", JSON.parse(localStorage.getItem("chess-trainer-settings")!).soundOn === false);
    expect("replacing works", restoreBackup(backup, "replace"));
    const after = JSON.parse(localStorage.getItem("chess-trainer-history")!).map((g: { id: string }) => g.id);
    expect("replacing makes it match the backup", JSON.stringify(after) === '["a"]', JSON.stringify(after));
  }
  // -- What's new: once after an update, never on a first visit, and written for each version
  localStorage.clear();
  expect("what's new: nothing on a first visit", newSinceLastVisit("3.2").length === 0);
  expect("what's new: nothing again on the same version", newSinceLastVisit("3.2").length === 0);
  localStorage.setItem("chess-trainer-seen-version", "3.0");
  expect("what's new: every version you skipped, newest first", newSinceLastVisit("3.2").map((r) => r.version).join() === "3.2,3.1");
  localStorage.clear();
  localStorage.setItem("chess-trainer-settings", "{}");
  expect("what's new: someone from before it was added sees 3.2", newSinceLastVisit("3.2").map((r) => r.version).join() === "3.2");
  const version = pkg.version.split(".").slice(0, 2).join(".");
  expect("what's new: the version being published has its notes", RELEASES[0].version === version,
    `package.json is ${version}; add a "${version}" entry at the top of RELEASES in src/whatsNew.ts`);
  // -- My repertoire: which opening a game is judged against, and drifts out of it
  localStorage.clear();
  const positionsOf = (sans: string) => {
    const list = [Chess.default()];
    const moves = [];
    for (const san of sans.split(" ")) {
      const next = list[list.length - 1].clone();
      const move = parseSan(next, san)!;
      moves.push(move);
      next.play(move);
      list.push(next);
    }
    return { list, moves: moves as never, first: firstMoveOf(Chess.default(), moves as never) };
  };
  const lion = openingNamed("Black Lion")!;
  const pirc = positionsOf("e4 d6 d4 Nf6 Nc3 g6 Nf3 Bg7");
  const pircCheck = checkOpening(pirc.list, "black", lion, pirc.first);
  expect("repertoire: ...g6 in a Black Lion is a drift into the Pirc", pircCheck.drift?.ply === 6 && pircCheck.drift.into === "Pirc",
    JSON.stringify(pircCheck.drift));
  expect("repertoire: the Lion goals reached are counted", pircCheck.reached.length === 2, String(pircCheck.reached.length));
  const real = positionsOf("e4 d6 d4 Nf6 Nc3 Nbd7 Nf3 e5 Bc4 Be7 O-O O-O a4 c6");
  const realCheck = checkOpening(real.list, "black", lion, real.first);
  expect("repertoire: a real Black Lion has no drift and the whole setup", !realCheck.drift && realCheck.missing.length === 0,
    JSON.stringify(realCheck.missing));
  const kid = positionsOf("d4 Nf6 c4 d6 Nc3 g6");
  expect("repertoire: ...g6 in a Lion against 1.d4 is a King's Indian", checkOpening(kid.list, "black", lion, kid.first).drift?.into === "King's Indian");
  expect("repertoire: the slots", slotOf("black", "e4 d6") === "e4" && slotOf("black", "c4 e5") === "other" && slotOf("white", "d4 d5") === "white");
  const forE4 = openingsForSlot("e4").map((o) => o.name);
  expect("repertoire: Black's choices against 1.e4", forE4.includes("Black Lion") && forE4.includes("Pirc") && !forE4.includes("King's Indian"),
    forE4.join(", "));
  saveRepertoire({ e4: [{ opening: "Black Lion (Philidor, Hanham)", since: "2026-10" }] });
  expect("repertoire: a game in your opening's time is judged against it", intendedOpening("black", "e4 d6", "2026.11.05")?.name === "Black Lion");
  expect("repertoire: an older game isn't", intendedOpening("black", "e4 d6", "2026.09.30") === undefined);
  expect("repertoire: not against another first move", intendedOpening("black", "d4 d5", "2026.11.05") === undefined);
  expect("repertoire: groups", groupOf(pircCheck).kind === "drift" && groupOf(realCheck).kind === "kept" &&
    groupOf(checkOpening(positionsOf("e4 d6 d4 Nf6 Nc3 Nbd7 Nf3 e5 Be2 g6 O-O Bg7 a4 O-O").list, "black", lion, "e4 d6")).kind === "mixed");
  // (as it was stored before 3.72: a choice for each slot)
  localStorage.setItem("chess-trainer-repertoire", JSON.stringify({ white: { opening: "London" }, white2: { opening: "Jobava" } }));
  expect("repertoire: the older way of storing it still reads", JSON.stringify(loadRepertoire()) === '{"white":[{"opening":"London"},{"opening":"Jobava"}]}',
    JSON.stringify(loadRepertoire()));
  // A pawn break that never came: Stockfish's word on it (a stand-in here, scoring the break and the rest)
  const quiet = positionsOf("e4 d6 d4 Nf6 Nc3 g6 Nf3 Bg7 Be2 O-O O-O a6 h3 b6 Re1 h6");
  const slow = checkOpening(quiet.list, "black", REPERTOIRE.find((o) => o.name === "Pirc")!, quiet.first);
  const standIn = (push: number, other: number) => ({
    analyse: async () => [{ score: { cp: Math.min(push, other) }, pv: [] }],
    moveScore: async (_: unknown, move: { to: number }) => ({ cp: move.to === 36 ? push : move.to === 34 ? 400 : other }),
  });
  const onBreak = (push: number, other: number) => judgeBreak(standIn(push, other), quiet.list, quiet.moves, slow);
  expect("break: only the break is missing", slow.missing.length === 1 && !slow.drift);
  const moment = await onBreak(0, 80);
  expect("break: better than what you played", moment.kind === "moment" && moment.move === 6 && moment.square === "e5", JSON.stringify(moment));
  expect("break: as good as what you played", (await onBreak(20, 20)).kind === "good");
  expect("break: not right yet", (await onBreak(300, 20)).kind === "early");
  expect("break: only just playable", (await onBreak(55, 20)).kind === "playable");
  // ...and on the rest of a setup: castling here, and the bishop to g7 with the g-pawn still at home
  const slower = positionsOf("e4 d6 d4 Nf6 Nc3 a6 Nf3 h6 Be2 b6 O-O Bb7 Re1 Nbd7 a3 a5 h3 c6");
  const part = checkOpening(slower.list, "black", REPERTOIRE.find((o) => o.name === "Pirc")!, slower.first);
  const steps = async (g6: number, cost?: number) => judgeSetup({
    analyse: async () => [{ score: { cp: Math.min(g6, 100) }, pv: [] }],
    moveScore: async (_: unknown, move: { to: number }) => ({ cp: move.to === 46 ? g6 : 100 }),
  }, slower.list, slower.moves, part, () => ({ cost }));
  const crossed = (said: Awaited<ReturnType<typeof steps>>) => said.steps.filter((s) => s.kind === "moment").map((s) => JSON.stringify(s.goal)).join();
  const missed = await steps(0);
  expect("setup: a step better than what you played is a miss, and what it held up with it", crossed(missed) === '["P",["g6"]],["B",["g7"]]', crossed(missed));
  expect("setup: ...in words", setupWords(part, missed) === "Only part of the Pirc setup by move 12. Move 1 was a good moment for pawn to g6.", setupWords(part, missed));
  expect("setup: too costly there, so not a miss", crossed(await steps(400)) === "");
  expect("setup: your moves were as good, so not a miss", crossed(await steps(0, 0.5)) === "");
  const jobava = positionsOf("d4 d5 Nc3 Nf6 Bf4 e6 e3 Bd6 Nf3 O-O Bd3 c5");
  const london = positionsOf("d4 d5 Bf4 Nf6 e3 e6 Nf3 Bd6 c3 O-O Bd3 c5");
  expect("repertoire: with two White openings, a Jobava game is judged as the Jobava",
    intendedOpening("white", jobava.first, undefined, undefined, undefined, undefined, jobava.list)?.name === "Jobava");
  expect("repertoire: and a London game as the London",
    intendedOpening("white", london.first, undefined, undefined, undefined, undefined, london.list)?.name === "London");
  const kia = positionsOf("Nf3 d5 g3 Nf6 Bg2 e6 O-O Be7 d3 O-O Nbd2 c5");
  expect("repertoire: a King's Indian Attack isn't a Catalan", whiteOpeningOf(kia.list, kia.first)?.name !== "Catalan",
    String(whiteOpeningOf(kia.list, kia.first)?.name));
  expect("repertoire: what you play as White is found", whiteOpeningOf(jobava.list, jobava.first)?.name === "Jobava" &&
    whiteOpeningOf(london.list, london.first)?.name === "London");
  expect("repertoire: White's choices", openingsForSlot("white").every((o) => o.colour === "white"));
  const named = (name: string) => REPERTOIRE.find((o) => o.name === name)!;
  for (const name of ["Black Lion", "Pirc", "King's Indian", "Anti-English", "Pirc"]) addToRepertoire(named(name), undefined, new Date(2026, 8, 5));
  const added = loadRepertoire();
  expect("repertoire: an opening goes under the first move it answers, once", added.e4?.map((c) => c.opening).join() === "Black Lion,Pirc" &&
    added.d4?.[0].opening === "King's Indian" && added.other?.[0].opening === "Anti-English" && added.e4[0].since === "2026-09", JSON.stringify(added));
  const judged = (sans: string) => {
    const { list, first } = positionsOf(sans);
    return intendedOpening("black", first, "2026.11.05", undefined, undefined, undefined, list)?.name;
  };
  expect("repertoire: with the Lion and the Pirc, each game is judged as the one it shows",
    judged("e4 d6 d4 Nf6 Nc3 Nbd7 Nf3 e5 Be2 Be7 O-O O-O a4 c6") === "Black Lion" && judged("e4 d6 d4 Nf6 Nc3 g6 Nf3 Bg7 Be2 O-O O-O c6") === "Pirc");
  removeFromRepertoire("Pirc");
  expect("repertoire: taken out", !inRepertoire("Pirc") && inRepertoire("Black Lion"));
  saveRepertoire({ e4: [{ opening: "Black Lion (Philidor, Hanham)", since: "2026-10" }] });
  setGamePlan("g1", "Pirc");
  setGamePlan("g2", "");
  expect("repertoire: a game marked as something else", intendedOpening("black", "e4 d6", "2026.11.05", "g1")?.name === "Pirc");
  expect("repertoire: a game marked as none of yours", intendedOpening("black", "e4 d6", "2026.11.05", "g2") === undefined);
  // -- My openings: your games by opening, and one opening closer
  const played = (sans: string, colour: "white" | "black", result: "win" | "draw" | "loss", plan?: string) => {
    const { list } = positionsOf(sans);
    return { colour, result, date: "2026-11-01", sans: sans.split(" "), positions: list, plan };
  };
  const lionGames = [
    ...Array.from({ length: 7 }, () => played("e4 d6 d4 Nf6 Nc3 Nbd7 Nf3 e5 Bc4 Be7 O-O O-O", "black", "win")),
    ...Array.from({ length: 5 }, () => played("e4 d6 Nf3 Nf6 Nc3 Nbd7 d4 e5 Bc4 Be7 O-O O-O", "black", "loss")),
    ...Array.from({ length: 3 }, () => played("e4 d6 Nf3 Nf6 Nc3 g6 d4 Bg7 Be2 O-O O-O c6", "black", "loss")),
  ];
  const others = [
    ...Array.from({ length: 4 }, () => played("e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O O-O", "black", "draw")),
    ...Array.from({ length: 3 }, () => played("d4 d5 Nc3 Nf6 Bf4 e6 e3 Bd6 Nf3 O-O Bd3 c5", "white", "win")),
    played("Nf3 d5 g3 Nf6 Bg2 e6 O-O Be7 d3 O-O Nbd2 c5", "white", "win"),
  ];
  const summary = summarise([...lionGames, ...others], { e4: [{ opening: "Black Lion" }] });
  // One rule for naming a game: the Lion or the Pirc by what was played, whatever month you took them up
  const both = { e4: [{ opening: "Black Lion", since: "2026-10" }, { opening: "Pirc", since: "2026-12" }], d4: [{ opening: "King's Indian" }] };
  const nameOf = (sans: string, rep: Parameters<typeof openingOfGame>[1] = both) => openingOfGame({ ...played(sans, "black", "win"), date: "2026.09.01" }, rep)?.name;
  // The looks: violet by default, everything in place, and what you chose stays
  const look = (saved: Parameters<typeof lookFrom>[0]) => Object.values(lookFrom(saved)).join();
  expect("looks: violet for anyone new", DEFAULT_THEME === "violet" && look({}) === "violet,lavender,violet", look({}));
  expect("looks: every theme has a board and pieces", Object.values(THEMES).every((l) => BOARDS[l.board] && PALETTES[l.pieces]));
  expect("looks: a theme that isn't there is violet", look({ uiTheme: "gone", boardTheme: "gone", pieces: "forest" }) === "violet,lavender,violet");
  expect("looks: the older themes keep their boards and pieces", look({ uiTheme: "forest", boardTheme: "green", pieces: "forest" }) === "forest,green,forest" &&
    look({ uiTheme: "ember", boardTheme: "slate", pieces: "staunty" }) === "ember,slate,staunty");
  expect("looks: your own board stays", look({ uiTheme: "violet", boardTheme: "wood", pieces: "classic" }) === "violet,wood,classic");
  const styles = readFileSync("src/themes.css", "utf8");
  expect("looks: every theme and board has its colours", Object.keys(THEMES).every((id) => id === DEFAULT_THEME || styles.includes(`[data-ui="${id}"]`)) &&
    Object.keys(BOARDS).every((id) => ["wood", "grey"].includes(id) || styles.includes(`.${id} cg-board`)));
  const page = readFileSync("index.html", "utf8");
  expect("looks: the page opens in the theme's own colour", Object.entries(THEMES).every(([id, l]) => page.includes(`${id}: "${l.bg}"`)));
  expect("naming: 1...d5 against 1.e4 is the Scandinavian, whatever comes next", nameOf("e4 d5 e5 Nc6 d4 f6") === "Scandinavian" && nameOf("e4 d5 d3 dxe4", {}) === "Scandinavian");
  expect("naming: against 1.d4, the pawn that backs up d5 first names it", nameOf("d4 d5 c4 c6 Nf3 Nf6 Nc3 e6") === "Slav" &&
    nameOf("d4 d5 Nf3 Nf6 Bg5 e6 e3 c6") === "Queen's Gambit Declined" && nameOf("d4 Nf6 c4 e6 Nc3 d5 Bg5 Be7 e3 O-O") === "Queen's Gambit Declined");
  expect("naming: a pawn on d5 with nothing behind it is neither", nameOf("d4 d5 e3 Nf6 Bd3 g6 Nf3 Bg7 O-O O-O") === undefined &&
    nameOf("d4 d5 c4 dxc4 Nc3 Nc6 e3 e6") === "Queen's Gambit Accepted" && nameOf("d4 d5 Nc3 Nf6 Bg5 Nbd7 e3 g6") === undefined && nameOf("d4 d5 e3 Nf6 Bd3 g6", { d4: [{ opening: "Slav" }] }) === undefined);
  expect("naming: an older Pirc", nameOf("e4 d6 d4 Nf6 Nc3 g6 Nf3 Bg7 Be2 O-O O-O c6") === "Pirc");
  expect("naming: an older Lion", nameOf("e4 d6 d4 Nf6 Nc3 Nbd7 Nf3 e5 Be2 Be7 O-O O-O") === "Black Lion");
  expect("naming: 1...Nf6 without the d-pawn isn't a Pirc", nameOf("e4 Nf6 e5 Nd5 c4 Nb6 d4 Nc6 Nf3 e6 Nc3 Bb4") === undefined);
  expect("naming: a King's Indian that starts with the d-pawn", nameOf("d4 d6 c4 Nf6 Nc3 g6 Nf3 Bg7 e4 O-O Be2 e5", {}) === "King's Indian");
  expect("naming: the same opening in another order", nameOf("d4 e6 e4 d5 e5 c5 c3 Nc6 Nf3 Qb6", {}) === "French" && nameOf("d4 d6 e4 Nf6 Nc3 Nbd7 Nf3 e5") === "Black Lion" &&
    nameOf("Nf3 d6 Nc3 e5 e4 Nf6 d4 Nbd7") === "Black Lion" && nameOf("d4 Nf6 Nc3 g6 e4 d6 Nf3 Bg7") === "Pirc" && nameOf("d4 c6 Nc3 d5 e4 dxe4 Nxe4 Bf5", {}) === "Caro-Kann",
    ["d4 e6 e4 d5 e5 c5 c3 Nc6 Nf3 Qb6", "d4 d6 e4 Nf6 Nc3 Nbd7 Nf3 e5", "Nf3 d6 Nc3 e5 e4 Nf6 d4 Nbd7", "d4 Nf6 Nc3 g6 e4 d6 Nf3 Bg7", "d4 c6 Nc3 d5 e4 dxe4 Nxe4 Bf5"].map((g) => nameOf(g)).join(", "));
  const lionOrders = summarise([...lionGames, ...Array.from({ length: 4 }, () => played("d4 d6 e4 Nf6 Nc3 Nbd7 Nf3 e5 Bc4 Be7 O-O O-O", "black", "win"))], { e4: [{ opening: "Black Lion" }] })
    .cards.find((c) => c.name === "Black Lion")!;
  expect("my openings: another order sits with its opening, and in its tables", lionOrders.games === 19 && openingDetail(lionOrders).tables.every((t) => t.line[0] === "e4"),
    JSON.stringify(openingDetail(lionOrders).tables.map((t) => t.title)));
  const asWhite = (sans: string) => openingOfGame(played(sans, "white", "win"), {})?.name;
  expect("naming: as White, the order you played first, then the usual one", asWhite("d4 d5 Nc3 c6 Bf4 Nf6 e4 dxe4") === "Jobava" && asWhite("Nf3 d5 d4 Nf6 c4 e6 g3 Be7 Bg2 O-O") === "Catalan" &&
    asWhite("e4 e6 d4 d5 Nc3 Bb4 Bb5+ c6 Bd3") === undefined && asWhite("e4 e5 Nf3 Nc6 Bb5 a6") === "Ruy Lopez" && asWhite("Nf3 Nc6 e4 e5 Bc4 Bc5") === "Italian");
  expect("naming: the Alapin, not a Smith-Morra, a Caro-Kann or an Open Sicilian", asWhite("e4 c5 c3 d5 exd5 Qxd5 d4 Nf6") === "Alapin" && asWhite("e4 c5 Nf3 d6 c3 Nf6 Be2") === "Alapin" &&
    asWhite("c3 c5 e4 Nc6 d4 cxd4 cxd4 e6") === "Alapin" && asWhite("e4 c5 d4 cxd4 c3 dxc3 Nxc3 Nc6") === undefined && asWhite("e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6") === undefined &&
    asWhite("e4 c6 c3 d5 exd5 cxd5 d4") === undefined && asWhite("e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6") === "Italian");
  expect("naming: the Vienna, not a Four Knights or an Italian", asWhite("e4 e5 Nc3 Nf6 f4 exf4 e5 Ng8") === "Vienna" && asWhite("e4 e5 Nc3 Nc6 Bc4 Nf6 d3 Bc5 Nf3 d6 O-O") === "Vienna" &&
    asWhite("Nc3 e5 e4 Nf6 Bc4 Bc5") === "Vienna" && asWhite("e4 e5 Bc4 Nf6 Nc3 Bc5 d3 Nc6") === "Vienna" && asWhite("e4 e5 Nf3 Nc6 Nc3 Nf6 Bc4 Bc5") === "Italian" && asWhite("e4 c5 Nc3 Nc6 f4 g6") === undefined);
  expect("naming: the Advance French, not an Exchange or a Caro-Kann", asWhite("e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6") === "Advance French" && asWhite("d4 e6 e4 d5 e5 c5") === "Advance French" &&
    asWhite("e4 e6 d4 d5 exd5 exd5 Nf3 Nf6") === undefined && asWhite("e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5") !== "Advance French" && asWhite("e4 e6 d4 d5 Nc3 Nf6 e5 Nfd7") === undefined);
  expect("naming: White against the Scandinavian", asWhite("e4 d5 exd5 Qxd5 Nc3 Qa5 d4 c6") === "Anti-Scandinavian" && asWhite("e4 d5 exd5 Nf6 d4 Nxd5") === "Anti-Scandinavian" &&
    asWhite("e4 d5 e5 Bf5 d4 e6") !== "Anti-Scandinavian" && asWhite("e4 c6 d4 d5 exd5 cxd5") !== "Anti-Scandinavian");
  expect("naming: the Advance Caro-Kann, not an Exchange", asWhite("e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5") === "Advance Caro-Kann" && asWhite("e4 c6 d4 d5 e5 c5 Nf3 Nc6") === "Advance Caro-Kann" &&
    asWhite("e4 c6 d4 d5 exd5 cxd5 Nf3 Nc6") === undefined && asWhite("e4 c6 Nc3 d5 e5 Bf5 d4 e6") === undefined);
  expect("naming: the Dutch, in any set-up", nameOf("d4 f5 c4 Nf6 Nc3 g6 Nf3 Bg7") === "Dutch" && nameOf("d4 f5 Nc3 d5 Bf4 e6 Nf3 Nf6") === "Dutch" && nameOf("d4 e6 c4 f5 Nc3 Nf6") === "Dutch" &&
    nameOf("d4 Nf6 c4 g6 Nc3 Bg7 e4 d6") !== "Dutch");
  expect("naming: the Anti-Pirc against 1...d6 and 1...g6", asWhite("e4 d6 d4 Nf6 Nc3 g6 Be3 Bg7 Qd2 O-O") === "Anti-Pirc" && asWhite("e4 g6 d4 Bg7 Nc3 d6 Be3 a6") === "Anti-Pirc" &&
    asWhite("e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3") === undefined && asWhite("e4 d6 d4 Nf6 Nc3 g6 f4 Bg7 Nf3 O-O") === undefined);
  expect("naming: the Philidor, and the Black Lion with a knight on d7", nameOf("e4 e5 Nf3 d6 d4 exd4 Nxd4 Nf6 Nc3 Be7") === "Philidor" && nameOf("e4 e5 Nf3 d6 Bc4 Be7 O-O Nf6 d3 O-O") === "Philidor" &&
    nameOf("e4 e5 Nf3 d6 d4 Nf6 Nc3 Nbd7 Bc4 Be7") === "Black Lion" && nameOf("e4 e5 Nf3 Nc6 Bb5 d6") !== "Philidor");
  expect("naming: the Petroff, not a Stafford Gambit or a Four Knights", nameOf("e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4") === "Petroff" && nameOf("e4 e5 Nf3 Nf6 d4 Nxe4 Bd3 d5") === "Petroff" &&
    nameOf("e4 e5 Nf3 Nf6 Nxe5 Nc6 Nxc6 dxc6") !== "Petroff" && nameOf("e4 e5 Nf3 Nf6 Nc3 Nc6 Bc4 Bc5") !== "Petroff");
  expect("naming: the King's Gambit, not a Vienna or an Italian", asWhite("e4 e5 f4 exf4 Nf3 d6 Bc4 Nf6") === "King's Gambit" && asWhite("e4 e5 f4 d5 exd5 e4 d3") === "King's Gambit" &&
    asWhite("e4 e5 Nc3 Nf6 f4 exf4") === "Vienna" && asWhite("e4 e5 Bc4 Nf6 f4 exf4") !== "King's Gambit" && asWhite("e4 c5 f4 Nc6") === undefined);
  expect("naming: the Queen's Gambit Accepted, not a Slav or a Declined that takes later", nameOf("d4 d5 c4 dxc4 e3 e5 Bxc4 exd4") === "Queen's Gambit Accepted" && nameOf("d4 d5 Nf3 Nf6 c4 dxc4 e3 e6") === "Queen's Gambit Accepted" &&
    nameOf("d4 d5 c4 c6 Nf3 dxc4 e3 b5") === "Slav" && nameOf("d4 d5 c4 e6 Nc3 dxc4 e4 c5") === "Queen's Gambit Declined");
  expect("naming: the Kan, not another Sicilian with a pawn on a6", nameOf("e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6 Nc3 Qc7") === "Kan Sicilian" && nameOf("e4 c5 Nf3 e6 Nc3 a6 Bc4 b5") === "Kan Sicilian" &&
    nameOf("e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6") !== "Kan Sicilian" && nameOf("e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6 Nc3 a6") !== "Kan Sicilian" && nameOf("e4 c5 Nf3 Nc6 Bb5 a6") !== "Kan Sicilian");
  expect("naming: the Benoni, not a King's Indian or a Queen's Gambit with an early c-pawn", nameOf("d4 Nf6 c4 c5 d5 e6 Nc3 exd5 cxd5 d6") === "Benoni" && nameOf("d4 c5 d5 Nf6 c4 e6 Nc3 exd5") === "Benoni" &&
    nameOf("d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 c5 d5 e6") !== "Benoni" && nameOf("d4 d5 c4 e6 Nc3 c5 cxd5 exd5") !== "Benoni");
  expect("naming: ...and listed with the first move it belongs to", sectionOf(played("d4 e6 e4 d5 e5 c5", "black", "win")) === "e4" && sectionOf(played("d4 Nf6 c4 g6 Nc3 d6 e4 Bg7", "black", "win")) === "d4");
  const lionCard = summary.cards.find((c) => c.name === "Black Lion");
  expect("my openings: your Black Lion games, as yours", lionCard?.section === "e4" && lionCard.mine && lionCard.games === 15 &&
    lionCard.won === 7 && lionCard.score === 47, JSON.stringify(lionCard && { ...lionCard, list: undefined }));
  expect("my openings: 1...e5 isn't the Lion", summary.cards.some((c) => c.name === "Open Game" && c.games === 4 && c.score === 50));
  expect("my openings: White games by opening, the rest counted apart",
    summary.cards.some((c) => c.section === "white" && c.name === "Jobava" && c.games === 3) && summary.unsettled === 1);
  expect("my openings: the coach's line", summaryWords(summary).startsWith("As Black, the Black Lion") ||
    summaryWords(summary).includes("Black Lion"), summaryWords(summary));
  const lionDetail = openingDetail(lionCard!);
  const theirs = lionDetail.tables.find((t) => t.whose === "theirs");
  expect("my openings: White's second move, best first", theirs?.title === "White's second move, after 1.e4 d6" &&
    theirs.rows.map((r) => `${r.name} ${r.score}`).join(", ") === "Pawn to d4 100, Knight to f3 0",
    JSON.stringify(theirs));
  expect("my openings: the coach names the reply to work on", lionDetail.words.includes("Knight to f3 (0%) is the one to work on"), lionDetail.words);
  expect("my openings: keeping to the Lion", lionDetail.kept?.[0]?.name === "Kept to the Black Lion" && lionDetail.kept[0].games === 12 &&
    lionDetail.kept.some((r) => r.name === "Mixed in Pirc moves" && r.games === 3), JSON.stringify(lionDetail.kept));
  expect("my openings: the position you answer in different ways", lionDetail.often?.games === 8 &&
    lionDetail.often.played.map((p) => `${p.name} ${p.games}`).join(", ") === "Knight to d7 5, Pawn to g6 3" &&
    !!lionDetail.often.setupMove, JSON.stringify(lionDetail.often && { ...lionDetail.often, position: undefined }));
  const target = sparTarget(theirs!);
  expect("sparring: against the reply you do worst against", target?.name === "Knight to f3", JSON.stringify(target));
  const replies = sparReplies(lionCard!, [...theirs!.line, target!.san]);
  const startKey = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -";
  const afterD6 = Object.entries(replies).find(([, moves]) => "Nf3" in moves || "d4" in moves)?.[1];
  expect("sparring: their moves come from your games down that line", replies[startKey]?.e4 === 8 && afterD6?.Nf3 === 8 && !("d4" in afterD6),
    JSON.stringify(replies).slice(0, 300));
  expect("sparring: no target when you do well", sparTarget({ ...theirs!, rows: theirs!.rows.filter((r) => r.score >= 50) }) === undefined);
  // -- Once Stockfish has checked them: a practice practice, how your games go, one game's story
  const checked: Record<string, GameCheck> = {};
  lionGames.forEach((g, i) => {
    const id = `lion${i}`;
    (g as { id?: string }).id = id;
    const nf3 = g.sans[2] === "Nf3" && g.sans[5] === "Nbd7";
    checked[id] = {
      len: g.sans.length,
      chances: g.sans.map((_, ply) => (nf3 && ply >= 6 ? 38 : 50)).concat([nf3 ? 38 : 50]),
      best: nf3 ? { 5: "e7e5" } : {},
      slips: [],
    };
  });
  const checkedCard = summarise([...lionGames, ...others], { e4: [{ opening: "Black Lion" }] }).cards.find((c) => c.name === "Black Lion")!;
  const practice = practiceSet(checkedCard, checked);
  expect("practice practice: the position where your move cost you points", practice.length === 1 && practice[0].lost === 5 && practice[0].reached === 8 &&
    practice[0].best === "e7e5" && practice[0].playedWords === "knight to d7" && practice[0].bestWords === "pawn to e5" && practice[0].after === "knight to c3" &&
    practice[0].move === 3 && practice[0].score === 0 && practice[0].setup && practice[0].moves.length === 5, JSON.stringify(practice));
  const story = openingStory(checkedCard, checked);
  expect("opening story: setup, level at move 20, where it fell apart", !!story && story.checked === 15 && story.setupOf === 15 &&
    story.setupIn === 12 && story.level === 7 && story.fell.games === 5 && story.fell.opening === 5 && story.kept.length === 1,
    JSON.stringify(story && { ...story, kept: story.kept.length }));
  expect("opening story: not until a few games are checked", openingStory(checkedCard, { lion0: checked.lion0 }) === undefined);
  const one = lionGames[7];
  const oneStory = gameStory(one.positions, one.sans, "black", lion, checked.lion7.chances, checked.lion7.best,
    [{ ply: 6, theme: "fork", phase: "middlegame", drop: 20 }]);
  expect("one game's story: kept to the setup, where it fell apart", oneStory.kept?.ply === 5 && oneStory.kept.better === "pawn to e5" &&
    oneStory.fell?.ply === 6 && oneStory.fell.theme === "fork", JSON.stringify(oneStory));
  const full = played("e4 d6 d4 Nf6 Nc3 Nbd7 Nf3 e5 Bc4 Be7 O-O c6 a4 O-O", "black", "win");
  const fullStory = gameStory(full.positions, full.sans, "black", lion, full.positions.map(() => 50), {}, []);
  expect("one game's story: the move the setup was complete", fullStory.setup?.met === 7 && fullStory.setup.move === 7 && !fullStory.kept && !fullStory.fell, JSON.stringify(fullStory));
  const said = summarise(Array.from({ length: 3 }, () => played("e4 d6 d4 Nf6 Nc3 g6 Nf3 Bg7 Be2 O-O O-O c6", "black", "win", "Pirc")), { e4: [{ opening: "Black Lion" }] });
  expect("my openings: a game you marked goes under that opening", said.cards[0]?.name === "Pirc");

  // -- How you're doing: each time control apart, your latest games against the ones before
  expect("speed: the source's word", speedOf({ speed: "Bullet", timeControl: "600" }) === "Bullet" && speedOf({ speed: "correspondence" }) === "Daily");
  expect("speed: from the clock", speedOf({ timeControl: "120+1" }) === "Bullet" && speedOf({ timeControl: "180+2" }) === "Blitz" &&
    speedOf({ timeControl: "900+10" }) === "Rapid" && speedOf({ timeControl: "none" }) === "Untimed");
  expect("speed: from the PGN, for games brought in earlier", speedOf({ source: "chesscom", pgn: '[TimeControl "300"]' }) === "Blitz" &&
    speedOf({ source: "chesscom", pgn: '[TimeControl "600"]' }) === "Rapid" && speedOf({ pgn: '[TimeControl "1/86400"]' }) === "Daily" &&
    speedOf({ pgn: '[TimeControl "-"]' }) === "Untimed");
  const day = (i: number) => new Date(Date.UTC(2026, 0, 1) + i * 86400000).toISOString();
  const doing: DoingGame[] = [];
  const doingChecks: Record<string, GameCheck> = {};
  const slip = (theme: GameCheck["slips"][number]["theme"], phase: GameCheck["slips"][number]["phase"], drop: number) => ({ ply: 21, theme, phase, drop });
  for (let i = 0; i < 50; i++) {
    // bullet: the latest 30 leave a piece loose in a third of games; the 20 before blunder more
    const id = `b${i}`;
    doing.push({ id, date: day(i), speed: "Bullet", result: i % 2 ? "win" : "loss" });
    const latest = i >= 20;
    const slips = latest ? (i % 3 === 0 ? [slip("hung", "middlegame", 30)] : [slip("lost-other", "opening", 12)])
      : [slip("hung", "middlegame", 30), slip("fork", "endgame", 40)];
    doingChecks[id] = { len: 80, chances: [], best: {}, slips, v: 2, mid: 24, end: latest ? undefined : 60 };
  }
  for (let i = 0; i < 4; i++) {
    doing.push({ id: `r${i}`, date: day(100 + i), speed: "Rapid", result: "draw" });
    doingChecks[`r${i}`] = { len: 90, chances: [], best: {}, slips: [slip("missed-fork", "middlegame", 15)], v: 2, mid: 30, end: 70 };
  }
  doing.push({ id: "r9", date: day(200), speed: "Rapid", result: "win" }); // not checked yet
  const reports = howYouDo(doing, doingChecks);
  const bullet = reports.find((r) => r.speed === "Bullet")!;
  const rapid = reports.find((r) => r.speed === "Rapid")!;
  expect("how you're doing: each time control apart, bullet first", reports.length === 2 && reports[0] === bullet && reports[1] === rapid && bullet.total === 50 && rapid.total === 5 && rapid.checked === 4);
  expect("how you're doing: the latest 30 against the 20 before", bullet.recent?.games === 30 && bullet.earlier?.games === 20);
  expect("how you're doing: blunders and mistakes a game", bullet.recent!.blunders === 10 / 30 && bullet.recent!.mistakes === 20 / 30 &&
    bullet.earlier!.blunders === 2, JSON.stringify(bullet.recent));
  expect("how you're doing: slips a game, in the games that got to the endgame", bullet.recent!.phases.endgame.reached === 0 &&
    bullet.earlier!.phases.endgame.reached === 20 && bullet.earlier!.phases.endgame.slips === 1);
  expect("how you're doing: what keeps happening", bullet.recent!.habits.find((h) => h.theme === "hung")?.games === 10);
  expect("how you're doing: tactics missed, and too few rapid games to compare", rapid.recent!.tactics === 1 && !rapid.earlier && rapid.recent!.score === 50);
  const coachLine = coachSays(bullet);
  expect("the coach: blunders down, and the habit to work on", coachLine.startsWith("Your blunders are down, from 2 to 0.3 a game.") &&
    coachLine.includes("In 10 of your last 30 bullet games: a piece left where it could be taken."), coachLine);
  expect("the coach: still checking", coachSays({ ...rapid, recent: undefined }).startsWith("I'm going through your rapid games: 0 of 5"));
  expect("the coach: no games yet", coachSays(undefined).startsWith("Bring in your games"));
  expect("Auto: the basics while they decide a quarter of your games", bullet.recent!.basics === 10 && basicsFirst(bullet) === true &&
    basicsFirst(rapid) === undefined && basicsFirst({ ...bullet, recent: { ...bullet.recent!, basics: 5 } }) === false);
  const many: DoingGame[] = Array.from({ length: 400 }, (_, i) => ({ id: `m${i}`, date: day(i), speed: "Blitz", result: "win" }));
  expect("checking: the whole history, newest first", toCheck(many, {}).length === 400 && toCheck(many, {})[0].id === "m399" && toCheck(many, {})[30].id === "m369");
  const next = toCheck(doing, doingChecks, "Rapid");
  expect("checking: only games not checked yet, your chosen time control first", next.length === 1 && next[0].id === "r9");
  const old = { ...doingChecks, b49: { ...doingChecks.b49, v: undefined } };
  expect("checking: an older check is done again (it didn't keep the phases)", toCheck(doing, old).map((g) => g.id).join() === "r9,b49" ||
    toCheck(doing, old).map((g) => g.id).join() === "b49,r9");

  // -- Your clock: from the PGN's clock comments
  const clocked = (id: string, user: "white" | "black", result: "win" | "loss", seconds: number[], lostOnTime = false, control = "120+1") => ({
    id, date: day(Number(id.slice(1))), user, result,
    pgn: `[TimeControl "${control}"]\n[Termination "${lostOnTime ? "Black won on time" : "Black won by checkmate"}"]\n\n` +
      seconds.map((s, i) => `${i % 2 === 0 ? `${i / 2 + 1}. ` : ""}Nf3 {[%clk 0:${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}]}`).join(" ") + " 0-1",
  });
  expect("clocks: read after each move", JSON.stringify(clocksOf(clocked("c0", "white", "win", [118, 119, 100, 90]).pgn)) === "[118,119,100,90]");
  expect("clocks: a move without one", JSON.stringify(clocksOf("1. e4 {[%clk 0:00:59]} e5 2. Nf3 *")) === "[59,null,null]");
  // white: 20 moves each; in the 4 lost on time your clock runs down to 8 seconds
  const timeline = (low: boolean) => Array.from({ length: 40 }, (_, i) => (i % 2 === 0 ? (low ? Math.max(8, 120 - 6 * (i / 2 + 1)) : 120 - 2 * (i / 2 + 1)) : 110));
  const clockGames = [
    ...Array.from({ length: 4 }, (_, i) => clocked(`c${i + 1}`, "white" as const, "loss" as const, timeline(true), true)),
    ...Array.from({ length: 4 }, (_, i) => clocked(`c${i + 5}`, "white" as const, "loss" as const, timeline(false))),
    ...Array.from({ length: 4 }, (_, i) => clocked(`c${i + 9}`, "white" as const, "win" as const, timeline(false))),
    clocked("c13", "white", "win", timeline(false), false, "60+0"),
  ];
  const slipCheck = (plies: number[]): GameCheck => ({ len: 40, chances: [], best: 0, v: 2, slips: plies.map((ply) => ({ ply, theme: "hung", phase: "middlegame", drop: 25 })) });
  const clockChecks: Record<string, GameCheck> = Object.fromEntries(clockGames.map((g) => [g.id, slipCheck(Number(g.id.slice(1)) <= 4 ? [3, 37, 39] : [3])]));
  const clock = clockFigures(clockGames, clockChecks)!;
  expect("clocks: the control you play most, and losses on time", clock.control === "120+1" && clock.games === 12 && clock.losses === 8 && clock.lostOnTime === 4,
    JSON.stringify(clock));
  expect("clocks: your first 10 moves' share, and games down to the last 15 seconds", Math.round(clock.openingShare! * 100) === 33 && clock.lowGames === 4 && clock.low === 15,
    `${clock.openingShare} ${clock.lowGames}`);
  expect("clocks: time left after move 10 and 20", clock.left[0].move === 10 && Math.round(clock.left[0].seconds) === 87 && clock.left[1].move === 20,
    JSON.stringify(clock.left));
  expect("clocks: slips with time to spare, and in the low time", clock.slips!.spare === 1 && clock.slips!.lowSlips === 2 && clock.slips!.lowGames === 4,
    JSON.stringify(clock.slips));
  const clockLine = clockSays(clock, "bullet")!;
  expect("the coach on your clock: losses on time and the opening", clockLine.startsWith("Your clock is losing you bullet games: 4 of your 8 losses were on time.") &&
    clockLine.includes("Your first 10 moves take 33% of your time"), clockLine);
  expect("the coach on your clock: slips when it's low", (clockSays({ ...clock, lostOnTime: 0, openingShare: 0.1 }, "bullet") ?? "").startsWith(
    "Your slips pile up when the clock is low: 2 a game in the last 15 seconds, against 1 with time to spare."));
  expect("the coach on your clock: too few games", clockSays({ ...clock, games: 3 }, "bullet") === undefined);

  // -- Tests aimed at your weak spots
  const habitsSeen = [{ theme: "missed-tactic" as const, games: 6 }, { theme: "hung" as const, games: 5 }, { theme: "pawn" as const, games: 4 }];
  expect("tests: your habits' ideas first", groupsFor(habitsSeen).slice(0, 2).join() === "tactics,loose");
  const lastCopy = { date: "2026-12-01T10:00:00Z", speed: "Bullet", kind: "weekly" as const, right: 6, total: 10, groups: { tactics: [4, 4] as [number, number], loose: [1, 3] as [number, number], yours: [1, 3] as [number, number] } };
  expect("tests: the idea you did worst in last time comes first", weakest(lastCopy) === "loose" && groupsFor(habitsSeen, lastCopy)[0] === "loose");
  expect("tests: 4, 3 and 3 of your own", JSON.stringify(testPlan("weekly", ["loose", "forks"], 9)) === '[["loose",4],["forks",3],["yours",3]]');
  expect("tests: puzzles in place of your own when there are too few", JSON.stringify(testPlan("weekly", ["loose", "forks"], 1)) === '[["loose",5],["forks",4],["yours",1]]' &&
    JSON.stringify(testPlan("weekly", ["loose", "forks"], 0)) === '[["loose",5],["forks",5]]');
  expect("tests: one idea, 6 positions", JSON.stringify(testPlan("forks", ["loose"], 3)) === '[["forks",6]]');
  const now = { ...lastCopy, date: "2026-12-08T10:00:00Z", right: 8 };
  expect("tests: the words after", testWords(now, lastCopy).startsWith("8 of 10, up from 6 last time. Loose pieces come first"), testWords(now, lastCopy));
  expect("tests: weekly, due after 7 days", !weeklyDue([lastCopy], "Bullet", Date.parse("2026-12-05T10:00:00Z")) &&
    weeklyDue([lastCopy], "Bullet", Date.parse("2026-12-08T10:00:00Z")) && weeklyDue([lastCopy], "Blitz", Date.parse("2026-12-05T10:00:00Z")));

  // -- Today: one of your games
  const lostCheck = (ply: number, theme: GameCheck["slips"][number]["theme"], drop = 20): GameCheck => {
    const chances = Array.from({ length: 41 }, (_, i) => (i < ply ? 50 : 10));
    return { len: 40, chances, best: {}, slips: [{ ply, theme, phase: "middlegame", drop }] };
  };
  const openingCheck = (): GameCheck => ({ len: 40, chances: Array.from({ length: 41 }, (_, i) => (i < 9 ? 50 : 30)), best: {}, slips: [] });
  const planChecks: Record<string, GameCheck> = {
    g1: lostCheck(21, "hung"), g2: lostCheck(23, "hung"), g3: { ...lostCheck(21, "hung"), chances: Array.from({ length: 41 }, () => 60) },
    g4: lostCheck(25, "fork"), g5: lostCheck(27, "fork"), g6: openingCheck(), g7: openingCheck(),
  };
  const clocks = (lowAt: number) => Array.from({ length: 40 }, (_, i) => (i === lowAt ? 10 : 100));
  const planGames = [
    { id: "g1", date: "2026-12-10", result: "loss" as const, clocks: clocks(18), base: 120 },
    { id: "g2", date: "2026-12-09", result: "loss" as const, clocks: clocks(20), base: 120 },
    { id: "g3", date: "2026-12-08", result: "win" as const },
    { id: "g4", date: "2026-12-07", result: "loss" as const },
    { id: "g5", date: "2026-12-06", result: "loss" as const },
    { id: "g6", date: "2026-12-05", result: "loss" as const },
    { id: "g7", date: "2026-12-04", result: "loss" as const },
  ];
  const planColours = Object.fromEntries(planGames.map((g) => [g.id, "white" as const]));
  const plan = buildPlan(planGames, planChecks, planColours);
  expect("today's plan: the themes, most often first", plan.map((i) => `${i.theme}:${i.games}`).join() === "hung:3,fork:2,opening:2,clock:2", plan.map((i) => `${i.theme}:${i.games}`).join());
  expect("today's plan: a lost game for each (not a win)", plan[0].picks.map((p) => p.id).join() === "g1,g2" && plan[1].picks.map((p) => p.id).join() === "g4,g5");
  expect("today's plan: the opening's costliest move", plan[2].picks[0].ply === 9 && plan[2].picks[0].drop === 20);
  expect("today's plan: slips with the clock low", plan[3].low === 15 && plan[3].picks[0].clock === 10);
  const forkAt = Chess.fromSetup(parseFen("4k3/8/8/8/3n4/8/8/R3K3 b - - 0 1").unwrap()).unwrap();
  const fork = forkShape(forkAt, "white");
  expect("today: a fork's shape", fork?.words === "their knight hitting your king and rook", JSON.stringify(fork));
  const otherShape = { ...fork!, key: "fork:knight:queen+rook" };
  expect("today: linked to your other fork games", linkWords("fork", fork, [fork, fork, otherShape]) === "It's the same shape as 2 of your other 3 fork games: their knight hitting your king and rook." &&
    linkWords("fork", fork, [fork, otherShape, otherShape]) === "It's the same shape as 3 of your other 3 fork games: their knight forking two of your pieces." &&
    linkWords("fork", fork, [fork]) === "");
  expect("today: the clock rule", clockRule(120, 1) === "By move 10, keep at least 1:30 on the clock.");
  const whyPositions = [Chess.default()];
  const whyMoves: NormalMove[] = [];
  for (const san of ["d4", "d6", "Nf3", "a6", "Ne5", "a5", "d5"]) {
    const move = parseSan(whyPositions[whyPositions.length - 1], san) as NormalMove;
    const next = whyPositions[whyPositions.length - 1].clone();
    next.play(move);
    whyMoves.push(move);
    whyPositions.push(next);
  }
  const reply = parseSan(whyPositions[7], "dxe5") as NormalMove;
  const why = whyItHappened(whyPositions, whyMoves, "white", 7, reply);
  expect("today: why it happened, the pawn that guarded the knight moved off", why?.ply === 7 && why.move === "pawn to d5" && why.square === "e5" && why.piece === "knight", JSON.stringify(why));
  // (a knight that only arrived with the turning move: no earlier guard to blame)
  const late = [Chess.default()];
  const lateMoves: NormalMove[] = [];
  for (const san of ["d4", "d6", "d5", "a6", "Nf3", "a5", "Ne5"]) {
    const move = parseSan(late[late.length - 1], san) as NormalMove;
    const next = late[late.length - 1].clone();
    next.play(move);
    lateMoves.push(move);
    late.push(next);
  }
  const onto = whyItHappened(late, lateMoves, "white", 7, parseSan(late[7], "dxe5") as NormalMove);
  expect("today: a piece that only arrived with the turning move: put where nothing guarded it", onto?.onto === true && onto.move === "knight to e5" && onto.ply === 7, JSON.stringify(onto));
  expect("today: no reason without a reply", whyItHappened(whyPositions, whyMoves, "white", 7, undefined) === undefined);
  expect("today: the rule", ruleFor("hung", why) === "Before a pawn moves: what was it guarding?" && ruleFor("fork") .includes("two of your pieces"));
  expect("today: the opening's name from the game", pgnOpening('[ECOUrl "https://www.chess.com/openings/Grob-Opening-1...d5-2.h3"]') === "Grob Opening" &&
    pgnOpening('[Opening "London System"]') === "London System" &&
    pgnOpening('[ECOUrl "https://www.chess.com/openings/Kings-Indian-Attack...3.d4-Bf5"]') === "Kings Indian Attack" &&
    pgnOpening('[ECOUrl "https://www.chess.com/openings/Pirc-Defense-Modern-Defense-Geller-Variation"]') === "Pirc Defense");

  // Your stats: how a piece fell, and the nine questions
  const at = (fen: string) => Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
  const uci = (text: string) => parseUci(text) as NormalMove;
  const forked = slipKind(at("r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1"), uci("b5c7"), "hung", "black");
  expect("your stats: a knight check that hits the rook is a fork", forked.kind === "fork" && forked.by === "knight", JSON.stringify(forked));
  const loose = slipKind(at("4k3/8/8/3b4/8/8/8/3RK3 w - - 0 1"), uci("d1d5"), "hung", "black");
  expect("your stats: taken on their very next move: a loose piece", loose.kind === "loose" && loose.role === "bishop", JSON.stringify(loose));
  const pinned = slipKind(at("k7/8/8/3b4/8/8/8/4K2Q w - - 0 1"), uci("h1d5"), "hung", "black");
  expect("your stats: a pinned piece taken counts as a pin", pinned.kind === "pin" && pinned.role === "bishop", JSON.stringify(pinned));
  const mated = slipKind(at("4k3/8/8/8/8/8/8/4K3 w - - 0 1"), undefined, "mated", "black", at("4R1k1/5ppp/8/8/8/8/8/4K3 b - - 0 1"));
  expect("your stats: mated behind your own pawns: back rank", mated.kind === "backrank");
  expect("your stats: a slip their reply didn't punish keeps its theme", slipKind(at("4k3/8/8/8/8/8/8/4K3 w - - 0 1"), uci("e1e2"), "fork", "black").kind === "fork");
  const statGame = (i: number, result: StatGame["result"], extra: Partial<StatGame> = {}): StatGame => ({
    id: `s${i}`, date: new Date(Date.UTC(2026, 10, 1, 10, 0) + i * 10 * 60000).toISOString(), colour: "white", result, onTime: false,
    chances: Array(60).fill(50), slips: [], taken: [], missed: [], rating: 1000, theirs: 1000, ...extra,
  });
  const forkSlip = { ply: 31, theme: "fork" as const, drop: 40, kind: "fork" as const, by: "knight" as const };
  const statGames: StatGame[] = [];
  for (let i = 0; i < 20; i++) {
    const lost = i % 2 === 0;
    statGames.push(statGame(i, lost ? "loss" : "win", lost ? { slips: i < 10 ? [forkSlip] : [], missed: i < 6 ? [21] : [], taken: [25] } : { taken: [25] }));
  }
  statGames.push(statGame(20, "loss", { onTime: true }));
  const stats = yourStats({ speed: "bullet", games: statGames, all: statGames.map((g) => ({ date: g.date, result: g.result })) });
  const row = (key: string) => stats.find((r) => r.key === key)!;
  expect("your stats: how you lose, by what decided it", row("lose").stack?.find((b) => b.label === "A tactic")?.value === 5 && row("lose").stack?.find((b) => b.label === "On time")?.value === 1,
    JSON.stringify(row("lose").stack));
  expect("your stats: on time, from a position you could still play", causeOf(statGames[20]).cause === "time");
  expect("your stats: the tactic that catches you out, with what to do", row("tactics").answer === "Forks, in 5 games" && row("tactics").tone === "bad" &&
    !!row("tactics").todo?.includes("knight"), JSON.stringify(row("tactics")));
  expect("your stats: free pieces missed of those there were", row("free").answer === "You missed 3 of 23", row("free").answer);
  expect("your stats: Home's card shows the top orange row", topRow(stats)?.key === "tactics");
  expect("your stats: no clock times, nothing said", row("clock").tone === "none");
  expect("your stats: a Train set for the tactic, from each of your slips", row("tactics").train?.key === "fork" && row("tactics").train?.positions.length === 5 &&
    row("tactics").train?.take === false && row("tactics").train?.themes.includes("fork") === true);
  expect("your stats: free pieces train the other way round: take it", row("free").train?.take === true && row("free").train?.positions.length === 3);
  expect("your stats: how you lose trains what decides it", row("lose").train?.key === "fork");
  const slipped = statGame(30, "draw", { chances: [...Array(20).fill(50), ...Array(20).fill(90), ...Array(20).fill(55)], slips: [{ ply: 40, theme: "lost-other", drop: 35, kind: "other" }] });
  const wonRow = yourStats({ speed: "blitz", games: [slipped, statGame(31, "win", { chances: Array(60).fill(90) })], all: [] }).find((r) => r.key === "won")!;
  expect("your stats: won games that got away train the move that let them go", wonRow.answer === "1 of 2 got away" && wonRow.train?.key === "won" &&
    JSON.stringify(wonRow.train.positions) === JSON.stringify([{ id: "s30", ply: 40 }]), JSON.stringify(wonRow.train));
  expect("your stats: Home trains the question most worth working on", trainRow(stats)?.key === "tactics");

  // Home by phase
  expect("phases: a move that keeps your chance is accurate; a big drop is not", accuracyOf([gaveAway(50, 50)]) === 100 && accuracyOf([gaveAway(70, 20)])! < 20 && accuracyOf([gaveAway(50, 60)]) === 100);
  const phased = statGames.map((g, i) => ({ ...g, mid: 20, end: 45, ...(i >= 17 ? { chances: [...Array(20).fill(50), ...Array(40).fill(20)] } : {}) }));
  const report = phaseReport(phased);
  const [op, mg, eg] = report.phases;
  expect("phases: the losses decided in the middlegame (the forks at ply 31); behind out of the opening: the opening", mg.decided.length === 5 && mg.tone === "bad" && op.decided.every((r) => r.id === "s18" || r.id === "s20"), JSON.stringify(op.decided));
  expect("phases: how you come out of the opening", op.out?.behind.length === 4 && op.out.level.length === 17 && outOfOpening(phased[0]) === 50, JSON.stringify(op.out));
  expect("phases: every game got to the endgame here", eg.games === 21 && report.results.loss === 11);
  expect("phases: the coach says where your games turn", report.coach.includes("middlegame") && report.coach.includes("5 of your 11"), report.coach);
  expect("phases: the slips a game, in the phase they came", mg.blunders > 0 && op.blunders === 0 && eg.blunders === 0);
  {
  // Home's "Today's training"
  const row = (key: string, train: string, games: number, tone = "bad") => ({ key, train: train ? { key: train } : undefined, tone, answer: "Jobava (White): you score 46%",
    games: Array.from({ length: games }, (_, i) => ({ id: `${key}${i}` })) }) as unknown as Parameters<typeof nextUp>[0][number]["rows"][number];
  const seen = [{ speed: "Blitz", games: 50, rows: [row("tactics", "fork", 9), row("loose", "loose:knight", 8), row("opening", "", 11, "mid"), row("lose", "", 20)] },
    { speed: "Rapid", games: 30, rows: [row("free", "free", 9), row("tactics", "pin", 2)] }];
  const noon = Date.parse("2026-11-05T12:00:00Z");
  const did = (key: string, day: number) => ({ key, date: new Date(noon - day * 86_400_000).toISOString() });
  expect("training: what costs you most often, at any time control", nextUp(seen, [], noon)?.why === "You missed something free in 9 of your last 30 rapid games", nextUp(seen, [], noon)?.why);
  expect("training: trained lately, the next one", nextUp(seen, [did("free", 1)], noon)?.why === "Forks caught you out in 9 of your last 50 blitz games");
  expect("training: ...and it comes round again", nextUp(seen, [did("free", 4)], noon)?.speed === "Rapid");
  const lately = [did("free", 1), did("fork", 1), did("loose:knight", 0)];
  expect("training: all trained: the opening that lets you down, if it has a course", nextUp(seen, lately, noon, () => true)?.why === "Jobava: you score 46% in blitz"
    && nextUp(seen, lately, noon) === undefined, nextUp(seen, lately, noon, () => true)?.why);
  expect("training: winning games that weren't won", nextUp([{ speed: "Rapid", games: 20, rows: [row("tactics", "fork", 5), row("won", "won", 6)] }], [], noon)?.why
    === "You were winning, but didn't win, in 6 of your last 20 rapid games");
  // How hard the puzzles are
  const met = (rating: number, chesscom = true) => Array.from({ length: 5 }, () => ({ rating, chesscom }));
  expect("puzzles: chess.com ratings moved onto the puzzles' scale, the gap closing higher up", onLichess(400) === 750 && onLichess(1500) === 1750 && onLichess(2900) === 2900);
  expect("puzzles: Lichess ratings as they are, a middling start with none", puzzleTarget(met(1400, false), []) === 1400 && puzzleTarget([], []) === 1050);
  expect("puzzles: harder after good sets, easier after bad ones, within limits", puzzleTarget(met(1400, false), [{ puzzles: [5, 6] }]) === 1450
    && puzzleTarget(met(1400, false), [{ puzzles: [2, 6] }]) === 1350 && puzzleTarget(met(1400, false), Array(20).fill({ puzzles: [6, 6] })) === 1700
    && puzzleTarget(met(1400, false), [{ puzzles: [1, 1] }]) === 1400);
  expect("puzzles: those near you, or the nearest few", nearRating([600, 900, 1000, 1100, 1500], (r) => r, 1000, 2).join() === "1000,900,1100"
    && nearRating([600, 700, 1500], (r) => r, 1200, 2).join() === "1500,700");
  expect("training: nothing to work on", nextUp([{ speed: "Blitz", games: 50, rows: [row("tactics", "fork", 9, "good")] }], [], noon) === undefined);
  }
  // The chances their slips give you
  {
    const line = (sans: string) => {
      const position = Chess.default();
      const positions = [position.clone()];
      const moves = sans.split(" ").map((san) => {
        const move = parseSan(position, san) as NormalMove;
        position.play(move);
        positions.push(position.clone());
        return move;
      });
      return { positions, moves };
    };
    const given = (sans: string, chances: number[], best: Record<number, string> = {}, slips: { ply: number; theme: string }[] = []) => {
      const { positions, moves } = line(sans);
      return JSON.stringify(chancesOf(positions, moves, "white", { len: moves.length, chances, best, slips } as unknown as Parameters<typeof chancesOf>[3]).map((c) => `${c.ply} ${c.kind} ${c.taken}`));
    };
    // 1.e4 e5 2.Nf3 Qg5: the queen is there for nothing
    expect("chances: a free queen, taken", given("e4 e5 Nf3 Qg5 Nxg5", [52, 52, 52, 52, 98, 98]) === '["5 free true"]', given("e4 e5 Nf3 Qg5 Nxg5", [52, 52, 52, 52, 98, 98]));
    expect("chances: ...or missed", given("e4 e5 Nf3 Qg5 Nc3", [52, 52, 52, 52, 98, 55], { 4: "f3g5" }, [{ ply: 5, theme: "missed-free" }]) === '["5 free false"]');
    expect("chances: taking back is no chance to spot", given("e4 d5 Nc3 dxe4 Nxe4", [52, 52, 50, 50, 62, 62]) === "[]");
    expect("chances: a checkmate missed", given("e4 e5 Bc4 Nc6 Qh5 Nf6 Qf3", [52, 52, 52, 52, 52, 52, 100, 50], { 6: "h5f7" }, [{ ply: 7, theme: "missed-mate" }]) === '["7 mate false"]');
    expect("chances: a small gift is none", given("e4 e5 Nf3 a6 Nxe5", [52, 52, 52, 52, 60, 60]) === "[]");
    const with_ = (id: number, kind: string, taken: boolean) => ({ ...statGame(id, "win", {}), chancesGiven: [{ ply: 9, kind, taken }] }) as Parameters<typeof chanceFigures>[0][number];
    const lot = [1, 2, 3, 4, 5, 6].map((i) => with_(i, "fork", i > 3));
    const figures = chanceFigures([...lot, with_(7, "quiet", false)]);
    expect("chances: how many you took, low ones marked", figures.given === 7 && figures.taken === 3 && figures.kinds[0].kind === "fork" && figures.kinds[0].low && !figures.kinds[1].low);
    const rows = chanceRows(lot);
    expect("chances: forks you missed can be trained: take it", rows.length === 1 && rows[0].train?.take === true && rows[0].train.positions.length === 3 && chanceRows([with_(7, "quiet", false)]).length === 0);
    expect("chances: ...and Today's training says so", nextUp([{ speed: "Blitz", games: 6, rows }], [], Date.now())?.why === "You missed a fork in 3 of your last 6 blitz games");
  }
  // A practice set takes a few of your positions, and only those join Your mistakes
  {
    const at = (n: number) => ({ fen: `8/8/8/8/8/8/8/${n}K${7 - n} w - - 0 1` });
    const kept = (n: number, due: number, stage: number) => ({ ...at(n), due, stage }) as unknown as Parameters<typeof pickToPractise>[1][number];
    const picked = pickToPractise([at(1), at(2), at(3), at(4), at(5)], [kept(2, 105, 2), kept(3, 90, 1), kept(4, 80, 5)], 3, 100);
    expect("practice sets: overdue first, then new, then the rest; never a mastered one", picked.map((p) => p.fen[14]).join("") === "315", picked.map((p) => p.fen[14]).join(""));
    expect("practice sets: ...those not due only when there's room", pickToPractise([at(2), at(1)], [kept(2, 105, 2)], 1, 100)[0].fen === at(1).fen);
  }
  // What you've chosen to work on
  {
    const now = Date.parse("2026-12-25T12:00:00Z");
    const ago = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
    const on = { opening: "Catalan", since: ago(200) };
    expect("your choice: goes first", choiceTurn(on, [], now));
    expect("your choice: ...then what your games say", !choiceTurn({ ...on, did: ago(1) }, [{ date: ago(2), key: "fork" }], now));
    expect("your choice: ...and back once that's trained, or a day later", choiceTurn({ ...on, did: ago(3) }, [{ date: ago(2), key: "fork" }], now) && choiceTurn({ ...on, did: ago(25) }, [], now));
    expect("your choice: its own sets don't count as your games'", !choiceTurn({ skill: "endgame", since: ago(200), did: ago(3) }, [{ date: ago(2), key: "endgame" }], now));
    const split = sinceStart([{ date: "2026-12-01T10:00:00Z" }, { date: "2026-12-25T01:00:00Z" }], ago(0));
    expect("your choice: games before and since", split.before.length === 1 && split.since.length === 1);
  }
  // The accuracy screens
  const steady = { ...phased[0], colour: "white" as const, chances: Array(21).fill(50), slips: [] };
  const poor = { ...steady, chances: Array.from({ length: 21 }, (_, k) => (k % 2 ? 30 : 50)) };
  expect("accuracy: one game's own", gameAccuracy(steady) === 100 && gameAccuracy(poor)! < 50 && gameAccuracy({ ...steady, chances: [-1, -1] }) === undefined);
  // (the same game, on Home and in its review, a blunder and a checkmate at the end included)
  const scored = [30, 30, 60, 60, 10, 10, -400, -400, -380, -380, -900].map((cp): Score => ({ cp }));
  const ended: Score[] = [...scored, { mate: -1 }];
  expect("accuracy: Home and the review say the same", gameAccuracy({ ...steady, chances: ended.map((s) => winningChance(s, "white")) }) === Math.round(reviewAccuracy("white", ended).white!));
  expect("accuracy: one blunder doesn't sink a long game", accuracyOf([50, ...Array(29).fill(1)])! > 70);
  expect("accuracy: colours: an ordinary game is plain, never a blunder's red", accuracyRating(73) === "Good" && accuracyRating(85) === "Best" && accuracyRating(10) === "Mistake");
  const few = accuracyLine([poor, steady, steady]);
  expect("accuracy: a few games, a point each, oldest first", few.each === 1 && few.points.length === 3 && few.points[0] === 100 && few.points[2] < 50 && few.lately === undefined);
  const plenty = accuracyLine([...Array(10).fill(steady), ...Array(13).fill(poor)]);
  expect("accuracy: many games, five to a point, and the last ten", plenty.each === 5 && plenty.points.length === 4 && plenty.points[3] === 100 && plenty.points[0] < 50 && plenty.lately === 100, JSON.stringify(plenty));
  expect("how you play: a note for each phase", phaseNote(report, mg) === "Where most of your slips happen" && !!phaseNote(report, eg), report.phases.map((f) => phaseNote(report, f)).join(" | "));
  expect("how you play: the games behind a figure, each once", slipRefs(phased, "blunders").length > 0 &&
    new Set(slipRefs(phased, "blunders").map((r) => r.id)).size === slipRefs(phased, "blunders").length && slipRefs([steady], "misses").length === 0);
  const mgInput = phaseInput({ speed: "bullet", games: phased, all: [] }, "middlegame");
  const opInput = phaseInput({ speed: "bullet", games: phased, all: [] }, "opening");
  expect("phases: a phase's own questions see only its slips", mgInput.games[0].slips.length === 1 && opInput.games[0].slips.length === 0 && opInput.games[0].missed.length === 0);
  expect("phases: the endgame trains endgames", endgameTrain(phased).themes.includes("rookEndgame") && endgameTrain(phased).positions.length === 0);

  localStorage.clear();
  return { name: "Your mistakes, progress and backups", checks, failures };
}
