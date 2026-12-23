// My openings (Training > Openings, and Settings > Repertoire): your score in
// each opening across all your games, and for each one where the points
// slip: your own choices, your opponents' replies, keeping to the setup, and
// a position you keep meeting (Stockfish checks the move the coach points to).

import { Chessground } from "@lichess-org/chessground";
import type { Chess } from "chessops/chess";
import { makeFen } from "chessops/fen";
import type { NormalMove } from "chessops/types";
import { makeUci, parseUci } from "chessops/util";
import { parseSan } from "chessops/san";
import { Game } from "../game";

import { avatarSvg } from "../avatar";
import { type Spar, coachAnalysis, coachLine } from "../main";
import { MASTERED, addMistakes, comesBack, loadMistakes, mistakeId, today as dayNumber } from "../mistakes";
import { type SetPosition, openingStory, practiceSet } from "../openingStory";
import { THEME_WORDS } from "../plan";
import {
  type OpeningCard, type OftenPosition, type Section, type Summary, type SummaryGame, SECTION_TITLES,
  moveWords, openingDetail, sparReplies, sparTarget, summarise, summaryWords,
} from "../openingSummary";
import { currentName, isStartPosition } from "../openings";
import { readPgn } from "../pgn";
import { OPENING_PLIES, STILL_FINE, loadGamePlans, loadRepertoire } from "../repertoire";
import { winningChance } from "../review";

import { element, loadHistory } from "./coach";
import { $, menu, themeBox } from "./dom";
import { keyOfGame, startSpar } from "./matches";
import { startPractice } from "./openingDemos";
import { openRepertoire } from "./repertoireSettings";
import { showMenu } from "./startMenu";
import { showScreen } from "./startScreens";
import { type ComeBack, set } from "./state";
import { refresh } from "./draw";
import { checkGames, loadChecks } from "./gameChecks";
import {
  type Sideline, type SidelineAdvice, adviceKey, candidatesFor, checkSideline, keepAdvice, lineUci, loadAdvice, sidelinesOf,
} from "../sidelines";

const CHECK_SECONDS = 2;

let summary: Summary | null = null;
let summaryFor = "";
let open: OpeningCard | null = null;
let returnTo: "train" | "home" = "train";
let drawing = 0; // the latest draw, so a slow one doesn't overwrite a newer one

// Your games, read once each (by history id): their first moves and positions
const read = new Map<string, SummaryGame | null>();

// Stockfish's word on a position you meet often, by position and opening
const verdicts = new Map<string, Verdict | "checking">();
interface Verdict {
  move?: NormalMove; // the move to practise
  words: string;
}

export function openMyOpenings(from: "train" | "home", card: OpeningCard | null = null) {
  returnTo = from;
  open = card; // (draw finds it again in the latest summary)
  if (from === "home") showMenu();
  for (const section of menu.querySelectorAll<HTMLElement>(".screen")) section.hidden = section.dataset.screen !== "my-openings";
  void draw();
}

/** Where finishing something started from this opening's page comes back to. */
function backTo(card: OpeningCard): ComeBack {
  const from = returnTo;
  return {
    label: `Back to ${card.name}`,
    run: () => {
      showMenu();
      if (from === "train") set.homeChoice("train"); // (its Back goes on to Training)
      openMyOpenings(from, card);
    },
  };
}

export function setupMyOpenings() {
  $("train-my-openings").addEventListener("click", () => openMyOpenings("train"));
  $("mo-back").addEventListener("click", () => {
    if (open) {
      open = null;
      void draw();
      return;
    }
    if (returnTo === "train") showScreen("train");
    else showScreen("welcome");
  });
}

/** Your games, as the summary needs them (read a few at a time, so the screen stays responsive). */
export async function yourGames(): Promise<SummaryGame[]> {
  const plans = loadGamePlans();
  // (not sparring games: their lines were chosen for you)
  const history = loadHistory().filter((g) => g.result && !g.pgn.includes('[Event "Sparring:'));
  const games: SummaryGame[] = [];
  let since = performance.now();
  for (const saved of history) {
    if (!read.has(saved.id)) {
      let game: SummaryGame | null = null;
      const [parsed] = readPgn(saved.pgn);
      if (parsed) {
        const { game: played } = parsed.load();
        if (played.length >= 4 && isStartPosition(played.positionAt(0))) {
          const plies = Math.min(played.length, OPENING_PLIES);
          game = {
            colour: saved.user, result: saved.result, date: saved.date,
            sans: played.moves.slice(0, plies).map((m) => m.san),
            positions: Array.from({ length: plies + 1 }, (_, ply) => played.positionAt(ply)),
            plan: keyOfGame(played),
          };
        }
      }
      read.set(saved.id, game);
      if (performance.now() - since > 40) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        since = performance.now();
      }
    }
    const game = read.get(saved.id);
    // (the key stands in for the plan until here: plans can change)
    if (game) games.push({ ...game, id: saved.id, plan: plans[game.plan ?? ""] ?? undefined });
  }
  return games;
}

async function currentSummary(): Promise<Summary> {
  const history = loadHistory();
  const id = JSON.stringify([history.length, history[0]?.id, loadRepertoire(), loadGamePlans()]);
  if (summary && summaryFor === id) return summary;
  const games = await yourGames();
  summary = summarise(games, loadRepertoire());
  summaryFor = id;
  return summary;
}

async function draw() {
  const mine = ++drawing;
  const body = $("mo-body");
  $("mo-title").textContent = open ? titleOf(open) : "My openings";
  if (!summary) body.replaceChildren(element("p", "mo-wait", "Going through your games…"));
  const found = await currentSummary();
  if (mine !== drawing) return;
  if (open) {
    // the same opening in the new summary (it may have more games now)
    const again = found.cards.find((c) => c.section === open!.section && c.name === open!.name);
    if (again) {
      open = again;
      body.replaceChildren(...detailView(again));
      body.scrollTop = 0;
      return;
    }
    open = null;
    $("mo-title").textContent = "My openings";
  }
  body.replaceChildren(...overview(found));
}

function titleOf(card: OpeningCard): string {
  return card.section === "e4" || card.section === "d4" ? `${card.name} · against 1.${card.section}` : card.name;
}

function coachRow(words: string): HTMLElement {
  const row = element("div", "rep-coach mo-coach");
  const face = element("span", "mo-face");
  face.innerHTML = avatarSvg("talk", 44);
  row.append(face, element("p", "rep-bubble", words));
  return row;
}

function scoreBar(card: { games: number; won: number; drawn: number; lost: number }): HTMLElement {
  const bar = element("div", "mo-bar");
  bar.setAttribute("aria-hidden", "true");
  for (const [part, kind] of [[card.won, "won"], [card.drawn, "drawn"], [card.lost, "lost"]] as const) {
    const piece = element("span", `mo-${kind}`);
    piece.style.width = `${(100 * part) / Math.max(1, card.games)}%`;
    bar.append(piece);
  }
  return bar;
}

const monthWords = (month?: string) => {
  if (!month) return "";
  const [year, number] = month.split("-").map(Number);
  return `${new Date(year, number - 1, 1).toLocaleString("en-GB", { month: "long" })} ${year}`;
};

function overview(found: Summary): HTMLElement[] {
  const parts: HTMLElement[] = [coachRow(summaryWords(found)), repertoireBox()];
  const sections = [...new Set(found.cards.map((c) => c.section))] as Section[];
  for (const section of sections) {
    parts.push(element("h3", "mo-section", SECTION_TITLES[section]));
    for (const card of found.cards.filter((c) => c.section === section)) parts.push(cardButton(card));
  }
  if (found.cards.length) {
    const notes = ["Your score counts a win as 1 and a draw as a half."];
    if (found.unsettled) notes.push(`${found.unsettled} White game${found.unsettled === 1 ? "" : "s"} didn't settle into one opening by move 12.`);
    const from = monthWords(found.from);
    const to = monthWords(found.to);
    // "March to November 2026", "November 2025 to March 2026"
    const sameYear = from.slice(-4) === to.slice(-4);
    const span = from === to ? from : `${sameYear ? from.slice(0, -5) : from} to ${to}`;
    notes.push(`From ${found.total} games${from ? `, ${span}` : ""}.`);
    parts.push(element("p", "mo-note", notes.join(" ")));
  }
  return parts;
}

const WEAK_GAMES = 5; // games before an opening can be called one that needs work

/** Training's Your openings card: your main opening with White and with Black,
 *  and the one that needs work (the scores fill in once your games are read). */
export async function drawYourOpenings() {
  const lines = $("yo-lines");
  const saved = loadRepertoire();
  const wanted: [Section, string, string][] = [];
  for (const slot of ["white", "white2", "white3"] as const) {
    const choice = saved[slot];
    if (choice) wanted.push(["white", "White", choice.opening]);
  }
  if (saved.e4) wanted.push(["e4", "Against 1.e4", saved.e4.opening]);
  if (saved.d4) wanted.push(["d4", "Against 1.d4", saved.d4.opening]);
  if (saved.other) wanted.push(["other", "Against others", saved.other.opening]);
  const show = (found: Summary | null) => {
    $("yo-all").textContent = wanted.length > 2 ? `All ${wanted.length}` : "Open";
    if (!wanted.length) {
      lines.replaceChildren(element("span", "yo-line unset", "Choose your openings to see how each one scores"));
      return;
    }
    const rows = wanted.map(([section, label, opening]) => {
      const name = currentName(opening);
      const card = found?.cards.find((c) => c.section === section && (c.opening?.name === name || c.name === name));
      return { section, label, name: card?.name ?? name, card };
    });
    type Row = (typeof rows)[number];
    const line = (slot: string, row: Row, className = "yo-line") => {
      const element_ = element("span", className);
      element_.append(element("span", "yo-slot", slot), element("b", "", row.name),
        element("span", "yo-score", row.card ? `${row.card.score}%` : found ? "No games yet" : ""));
      return element_;
    };
    // Your main opening with each colour (the one you've played most), and the one
    // that's scoring worst, when it's losing more than it wins
    const most = (list: Row[]) => list.reduce<Row | undefined>((best, row) => (!best || (row.card?.games ?? 0) > (best.card?.games ?? 0) ? row : best), undefined);
    const white = most(rows.filter((r) => r.section === "white"));
    const black = most(rows.filter((r) => r.section !== "white"));
    // (one of the others: the two above already show their scores)
    const weak = rows.filter((r) => r !== white && r !== black && r.card && r.card.games >= WEAK_GAMES && r.card.score < 50)
      .sort((a, b) => a.card!.score - b.card!.score)[0];
    const shown = [white && line("White", white), black && line("Black", black)].filter((e): e is HTMLElement => !!e);
    if (weak) shown.push(line("Needs work", weak, "yo-line weak"));
    lines.replaceChildren(...shown);
  };
  show(summary);
  if (!wanted.length) return;
  const found = await currentSummary();
  if (!lines.isConnected) return;
  show(found);
}

/** Your repertoire, with the way in to change it. */
function repertoireBox(): HTMLElement {
  const box = element("div", "mo-box mo-rep");
  const text = element("div", "");
  text.append(element("h3", "", "Your repertoire"));
  const list = element("dl", "");
  const saved = loadRepertoire();
  const rows: [string, string[]][] = [
    ["As White", (["white", "white2", "white3"] as const).map((slot) => saved[slot]?.opening).filter((o): o is string => !!o)],
    ["Against 1.e4", saved.e4 ? [saved.e4.opening] : []],
    ["Against 1.d4", saved.d4 ? [saved.d4.opening] : []],
    ["Against others", saved.other ? [saved.other.opening] : []],
  ];
  for (const [label, names] of rows) {
    list.append(element("dt", "", label), element("dd", names.length ? "" : "unset", names.length ? names.map(currentName).join(", ") : "Not set"));
  }
  text.append(list);
  const edit = element("button", "", "Edit");
  edit.type = "button";
  edit.addEventListener("click", () => openRepertoire(() => openMyOpenings(returnTo)));
  box.append(text, edit);
  return box;
}

function cardButton(card: OpeningCard): HTMLElement {
  const button = element("button", `mo-card${card.mine ? " mine" : ""}`);
  button.type = "button";
  const top = element("span", "mo-top");
  const name = element("span", "mo-name");
  name.append(element("b", "", card.name));
  if (card.mine) name.append(element("span", "mo-tag", "In your repertoire"));
  top.append(name, element("span", "mo-score", `${card.score}%`));
  const foot = element("span", "mo-foot");
  foot.append(element("span", "", `${card.games} games · ${card.won} won, ${card.drawn} drawn, ${card.lost} lost`),
    element("span", "mo-more", "See more ›"));
  button.append(top, scoreBar(card), foot);
  button.setAttribute("aria-label", `${card.name}: ${card.score}% from ${card.games} games. See more`);
  button.addEventListener("click", () => {
    open = card;
    void draw();
  });
  return button;
}

// -- One opening -----------------------------------------------------------------------

function detailView(card: OpeningCard): HTMLElement[] {
  const detail = openingDetail(card);
  const parts: HTMLElement[] = [];
  // the score, big, and one line from the coach
  const score = element("div", "mo-score");
  score.append(element("b", "", `${card.score}%`),
    element("span", "", `from ${card.games} game${card.games === 1 ? "" : "s"} · ${card.won} won, ${card.drawn} drawn, ${card.lost} lost`));
  const practice = element("div", "mo-story");
  const more = element("div", "mo-folds");
  const folds = element("div", "mo-folds");
  parts.push(score, element("p", "mo-lead", detail.words), practice, folds, more);
  drawStory(card, practice, more);
  startChecking(card, practice, more);
  if (summary) {
    const sides = sidelineBox(card, summary);
    if (sides) folds.append(sides);
  }
  const spars: HTMLElement[] = [];
  for (const table of detail.tables) {
    const box = element("div", "mo-box");
    const [title, after] = table.title.split(", after ");
    if (after) box.append(element("p", "mo-note", `After ${after}`));
    for (const row of table.rows) {
      const line = element("div", "mo-row");
      const head = element("div", "mo-row-head");
      const label = element("span", "", row.name);
      label.append(element("span", "mo-games", ` · ${row.games} game${row.games === 1 ? "" : "s"}`));
      head.append(label, element("b", row.score < 50 ? "mo-low" : "", `${row.score}%`));
      const bar = element("div", "mo-meter");
      const fill = element("span", row.score < 50 ? "low" : "");
      fill.style.width = `${row.score}%`;
      bar.append(fill);
      line.append(head, bar);
      box.append(line);
    }
    const n = table.rows.length;
    const kind = table.whose === "theirs" ? (n === 1 ? "reply" : "replies") : (n === 1 ? "move" : "moves");
    folds.append(fold(title, `${n} ${kind}`, box));
    // The reply you do worst against: spar against it
    const target = sparTarget(table);
    if (target) {
      const spar = element("button", "mo-fold-go");
      spar.type = "button";
      spar.append(element("span", "", `Spar against ${target.name.toLowerCase()}`), element("small", "", `${target.score}%`));
      spar.addEventListener("click", () => {
        startSpar(sparOf(card, [...table.line, target.san], target.name.toLowerCase(), target.score));
        set.comeBack(backTo(card));
      });
      spars.push(spar);
    }
  }
  if (detail.often) folds.append(fold("A position you meet often", `${detail.often.games} games`, oftenBox(card, detail.often)));
  if (detail.kept) {
    const box = element("div", "mo-box");
    for (const row of detail.kept) {
      const line = element("div", "mo-kept");
      line.append(element("span", "", row.name), element("span", "mo-games", `${row.games} game${row.games === 1 ? "" : "s"} · ${row.score}%`));
      box.append(line);
    }
    if (detail.keptNote) box.append(element("p", "mo-say", detail.keptNote));
    folds.append(fold(`Did you keep to the ${card.name}?`, "", box));
  }
  folds.append(...spars);
  return parts;
}

/** A section folded away to one row: tap it to open. */
function fold(title: string, side: string, box: HTMLElement): HTMLElement {
  const details = element("details", "mo-fold");
  const head = element("summary", "");
  head.append(element("span", "", title));
  if (side) head.append(element("small", "", side));
  const chevron = element("span", "mo-fold-chev");
  chevron.setAttribute("aria-hidden", "true");
  head.append(chevron);
  details.append(head, box);
  return details;
}

// -- When they leave your line --------------------------------------------------------

// Checks running now, by advice key (a page drawn again waits for the same one)
const sideChecks = new Map<string, Promise<SidelineAdvice | undefined>>();

/** Each move of theirs that leaves your line: keep your opening (in which
 *  order), or switch to another setup of yours. Stockfish checks each once. */
function sidelineBox(card: OpeningCard, found: Summary): HTMLElement | null {
  const lines = sidelinesOf(card);
  if (!lines.length) return null;
  const box = element("div", "mo-box mo-sides");
  const status = element("p", "mo-note");
  box.append(status);
  const rows = lines.map((sideline) => {
    const candidates = candidatesFor(card, found, sideline);
    const row = element("div", "mo-side");
    box.append(row);
    return { sideline, row, key: adviceKey(sideline, card.opening!.name, candidates), candidates };
  });
  const draw = () => {
    const known = loadAdvice();
    const left = rows.filter((r) => !known[r.key]).length;
    status.textContent = left ? `Checking which of your setups fits each one: ${rows.length - left} of ${rows.length} done…` : "";
    status.hidden = !left;
    for (const r of rows) drawSideline(card, r.sideline, r.row, known[r.key]);
  };
  draw();
  const open = () => box.isConnected && !menu.hidden;
  // (one at a time, after the page has drawn)
  setTimeout(async () => {
    for (const r of rows) {
      if (!open()) return;
      if (loadAdvice()[r.key]) continue;
      let running = sideChecks.get(r.key);
      if (!running) {
        running = checkSideline((position, seconds, first) => coachLine(position, seconds, first), card, r.candidates, r.sideline, () => !open())
          .then((advice) => {
            if (advice) keepAdvice(r.key, advice);
            return advice;
          })
          .catch(() => undefined)
          .finally(() => sideChecks.delete(r.key));
        sideChecks.set(r.key, running);
      }
      await running;
      if (open()) draw();
    }
  }, 400);
  return fold("When they leave your line", `${rows.length} ${rows.length === 1 ? "line" : "lines"}`, box);
}

function drawSideline(card: OpeningCard, sideline: Sideline, row: HTMLElement, advice?: SidelineAdvice) {
  const head = element("div", "mo-row-head");
  const label = element("span", "mo-side-name", sideline.name);
  label.append(element("span", "mo-games", ` · ${sideline.games} game${sideline.games === 1 ? "" : "s"}`));
  head.append(label, element("b", sideline.score < 50 ? "mo-low" : "", `${sideline.score}%`));
  if (!advice) {
    row.replaceChildren(head, element("p", "mo-side-wait", "Checking…"));
    return;
  }
  const tags = element("div", "mo-side-tags");
  const tag = advice.kind === "switch" ? `Switch to your ${advice.opening}` : `Keep the ${advice.opening}`;
  tags.append(element("span", `mo-tag ${advice.kind}`, tag), element("span", "mo-tag checked", "✓ Stockfish-checked"));
  const moves = element("div", "mo-side-moves");
  for (const words of advice.pick.words) moves.append(element("span", "", capital(words)));
  const practise = element("button", "mo-side-practise", advice.kind === "switch" ? "Practise the switch" : "Practise it");
  practise.type = "button";
  practise.addEventListener("click", () => practiseSideline(card, sideline, advice));
  row.replaceChildren(head, tags, element("p", "mo-side-say", advice.words), moves, practise);
}

/** The sideline's position to play: your setup's first move, then sparring on. */
function practiseSideline(card: OpeningCard, sideline: Sideline, advice: SidelineAdvice) {
  const start = card.list[0].positions[0];
  const best = advice.pick.moves[0];
  addMistakes([{
    fen: sideline.fen, best, line: { start: makeFen(start.toSetup()), moves: lineUci(start, sideline.line) },
    kind: "drill", phase: "opening", source: `your ${card.name}`,
  }]);
  const mistake = loadMistakes().find((m) => m.id === mistakeId(sideline.fen, best));
  if (!mistake) return;
  const plan = advice.pick.words.join(", ");
  const cue = advice.kind === "switch"
    ? `Against ${sideline.name.toLowerCase()}, switch to your ${advice.opening} setup: ${plan}. Play the first move.`
    : `Against ${sideline.name.toLowerCase()}, keep your ${advice.opening} in this order: ${plan}. Play the first move.`;
  const title = advice.kind === "switch" ? `Switch to your ${advice.opening}` : `Your ${advice.opening}`;
  startPractice([{ ...mistake, cue }], title, { replies: sparReplies(card, [], OPENING_PLIES) });
  set.comeBack(backTo(card));
  refresh();
}

// -- What Stockfish finds in your games of this opening -------------------------------

const PRACTISE_AT_ONCE = 5;

/** Check this opening's games (newest first) while its page is open, redrawing as each is done. */
function startChecking(card: OpeningCard, host: HTMLElement, more: HTMLElement) {
  const ids = new Set(card.list.map((g) => g.id));
  const games = loadHistory().filter((g) => ids.has(g.id) && !loadChecks()[g.id]);
  if (!games.length) return;
  const open = () => host.isConnected && !menu.hidden;
  // (after the page has drawn)
  setTimeout(() => void checkGames(games, open, () => {
    if (open()) drawStory(card, host, more);
  }), 300);
}

/** When a practised position comes back, in a word. */
function statusOf(position: SetPosition): { label: string; kind: string } {
  const saved = loadMistakes().find((m) => m.id === mistakeId(position.fen, position.best));
  if (!saved) return { label: "New", kind: "new" };
  if (saved.stage >= MASTERED) return { label: "Learnt", kind: "learnt" };
  if (saved.due <= dayNumber()) return { label: "Due", kind: "due" };
  return { label: cap(comesBack(saved)), kind: "later" };
}

const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Practise these positions, each played out. */
function practiseSet(card: OpeningCard, list: SetPosition[]) {
  // your move there (the most common one that cost you), for the coach to explain first
  const playedOf = (p: SetPosition) => {
    const move = parseSan(new Game(p.fen).position, p.played) as NormalMove | undefined;
    return move ? makeUci(move) : undefined;
  };
  addMistakes(list.map((p) => ({
    fen: p.fen, best: p.best, played: playedOf(p), line: { start: p.start, moves: p.moves },
    kind: "miss" as const, phase: "opening" as const, source: `your ${card.name}`,
  })));
  const saved = loadMistakes();
  // (with how one of those games went on: the story says what happened in your game)
  const mistakes = list.flatMap((p) => saved.filter((m) => m.id === mistakeId(p.fen, p.best))
    .map((m) => ({ ...m, played: m.played ?? playedOf(p), then: p.then })));
  if (!mistakes.length) return;
  startPractice(mistakes, `Your ${card.name}`, { replies: sparReplies(card, [], OPENING_PLIES) });
  set.comeBack(backTo(card));
  refresh();
}

function drawStory(card: OpeningCard, host: HTMLElement, more: HTMLElement) {
  const checks = loadChecks();
  const total = card.list.filter((g) => g.id).length;
  const checked = card.list.filter((g) => g.id && checks[g.id]).length;
  const positions = practiceSet(card, checks);
  const parts: HTMLElement[] = [];
  const folded: HTMLElement[] = [];

  // Practise your ...: the positions where a move cost you points
  const box = element("div", "mo-box mo-set");
  const head = element("div", "mo-row-head");
  head.append(element("h3", "", `Practise your ${card.name}`));
  if (positions.length) head.append(element("span", "mo-games", `${positions.length} position${positions.length === 1 ? "" : "s"}`));
  box.append(head);
  if (checked < total && !positions.length) {
    box.append(element("p", "mo-note", `Checking your games: ${checked} of ${total}…`));
  } else if (!positions.length) {
    box.append(element("p", "mo-note", "None of your moves in the first 12 cost you points here. Nothing to practise."));
  }
  const statuses = positions.map(statusOf);
  if (positions.length) {
    const due = statuses.filter((st) => st.kind === "due").length;
    const learnt = statuses.filter((st) => st.kind === "learnt").length;
    const said = [due ? `${due} due` : "", learnt ? `${learnt} learnt` : ""].filter(Boolean).join(" · ");
    const still = checked < total ? ` More may come: ${checked} of ${total} games checked.` : "";
    box.append(element("p", "mo-note", `Moves from your own games that cost you points${said ? ` (${said})` : ""}.${still}`));
  }
  if (positions.length) {
    const ready = positions.filter((_, i) => statuses[i].kind === "due" || statuses[i].kind === "new").slice(0, PRACTISE_AT_ONCE);
    const chosen = ready.length ? ready : positions.slice(0, PRACTISE_AT_ONCE);
    const go = element("button", "mo-practise mo-practise-big accent", ready.length ? `Practise ${chosen.length} now` : `Practise ${chosen.length} again`);
    go.type = "button";
    go.addEventListener("click", () => practiseSet(card, chosen));
    box.append(go);
  }
  parts.push(box);

  // How your games go, and when they fell apart
  const story = openingStory(card, checks);
  if (story) {
    const meter = (label: string, count: number, of: number, note?: string, low = false) => {
      const line = element("div", "mo-row");
      const top = element("div", "mo-row-head");
      top.append(element("span", "", label), element("b", "", of ? `${count} of ${of}` : "0"));
      const bar = element("div", "mo-meter");
      const fill = element("span", low ? "low" : "");
      fill.style.width = `${of ? (100 * count) / of : 0}%`;
      bar.append(fill);
      line.append(top, bar);
      if (note) line.append(element("small", "mo-games", note));
      return line;
    };
    const how = element("div", "mo-box");
    if (story.setupOf) how.append(meter(`Kept to the ${card.name} setup`, story.setupIn, story.setupOf));
    how.append(meter("Still level or better at move 20", story.level, story.checked));
    folded.push(fold("How your games go", `${story.checked} game${story.checked === 1 ? "" : "s"}`, how));

    const fell = story.fell;
    if (fell.games) {
      const apart = element("div", "mo-box");

      const themes = fell.themes.slice(0, 2).map(([theme, n]) => `${THEME_WORDS[theme].toLowerCase()} (${n})`).join(", ");
      if (fell.opening) apart.append(meter("In the opening (moves 1 to 10)", fell.opening, fell.games, undefined, true));
      if (fell.middlegame) apart.append(meter("In the middlegame", fell.middlegame, fell.games, themes ? `Mostly: ${themes}` : undefined, true));
      if (fell.endgame) apart.append(meter("In the endgame", fell.endgame, fell.games, undefined, true));
      if (fell.slowly) apart.append(meter("Slowly, with no one big slip", fell.slowly, fell.games, undefined, true));
      folded.push(fold("When things fell apart", `${fell.games} game${fell.games === 1 ? "" : "s"}`, apart));
    }

    if (story.kept.length) {
      const kept = element("div", "mo-box mo-kept-box");

      for (const p of story.kept) {
        kept.append(element("p", "mo-say", `${p.after ? `After ${p.after}, you` : "You"} played ${p.playedWords} in ${p.lost} games, and scored ${p.score}%. ` +
          `Here, ${p.bestWords} was stronger.`));
      }
      const go = element("button", "mo-practise accent", `Practise ${story.kept.length === 1 ? "this one" : `these ${story.kept.length}`}`);
      go.type = "button";
      go.addEventListener("click", () => practiseSet(card, story.kept));
      kept.append(go);
      folded.push(fold("Where you kept to the setup but shouldn't have", `${story.kept.length}`, kept));
    }
  }
  host.replaceChildren(...parts);
  // (keep the folds that were open)
  const opened = new Set([...more.querySelectorAll("details[open] > summary > span:first-child")].map((s) => s.textContent ?? ""));
  for (const f of folded) if (opened.has(f.querySelector("summary > span")?.textContent ?? "")) f.setAttribute("open", "");
  more.replaceChildren(...folded);
}

/** Sparring against a line: the coach plays your opponents' moves from your games. */
function sparOf(card: OpeningCard, line: string[], move: string, score: number): Spar {
  const colour = card.list[0].colour;
  const opening = card.opening ?? null;
  const against = opening ? `against your ${opening.name}` : `when you answer with ${card.name.toLowerCase()}`;
  return {
    title: `${card.name} against ${move}`,
    about: `I'll play the ${move} line the way your opponents have ${against}, then carry on at your level. You've scored ${score}% against it so far. Let's change that.`,
    cue: opening ? `Here's the ${move}. Keep to your ${opening.name} setup.` : `Here's the ${move} that's cost you points.`,
    opening, user: colour, line, replies: sparReplies(card, line),
  };
}

function oftenBox(card: OpeningCard, often: OftenPosition): HTMLElement {
  const box = element("div", "mo-box");
  const row = element("div", "mo-often");
  const board = element("div", `mo-board ${themeBox.value}`);
  board.setAttribute("role", "img");
  board.setAttribute("aria-label", `The position after ${often.line.join(" ")}`);
  const kinds = often.played.length;
  row.append(board, element("p", "", `You've had this ${often.games} times and played ${kinds === 2 ? "two" : kinds === 3 ? "three" : kinds === 4 ? "four" : kinds} different moves here.`));
  box.append(row);
  requestAnimationFrame(() => Chessground(board, {
    fen: often.fen, orientation: card.list[0].colour, viewOnly: true, coordinates: false,
    drawable: { enabled: false, visible: false },
  }));
  for (const move of often.played) {
    const line = element("div", "mo-kept");
    line.append(element("span", "", move.name), element("span", "mo-games", `${move.games} game${move.games === 1 ? "" : "s"}`));
    box.append(line);
  }
  const say = element("p", "mo-say");
  const practise = element("button", "mo-practise", "Practise this position");
  practise.type = "button";
  practise.hidden = true;
  box.append(say, practise);
  const show = (verdict: Verdict | "checking") => {
    if (verdict === "checking") {
      say.textContent = "Checking with Stockfish which of these holds up…";
      return;
    }
    say.textContent = verdict.words;
    const move = verdict.move;
    practise.hidden = !move;
    if (!move) return;
    practise.onclick = () => {
      // what you usually played instead
      const played = often.played
        .map((p) => parseSan(often.position, p.san) as NormalMove | undefined)
        .find((m) => m && makeUci(m) !== makeUci(move));
      const start = card.list[0].positions[0];
      addMistakes([{
        fen: often.fen, best: makeUci(move), played: played ? makeUci(played) : undefined,
        line: { start: makeFen(start.toSetup()), moves: uciLine(start, often.line) },
        kind: "miss", phase: "opening", source: `your ${card.name}`,
      }]);
      const mistake = loadMistakes().find((m) => m.fen === often.fen && m.best === makeUci(move));
      if (!mistake) return;
      startPractice([mistake], `Your ${card.name}`, { replies: sparReplies(card, [], OPENING_PLIES) });
      set.comeBack(backTo(card));
      refresh();
    };
  };
  const id = `${often.fen}|${card.name}`;
  const known = verdicts.get(id);
  show(known ?? "checking");
  if (!known) {
    verdicts.set(id, "checking");
    judge(card, often)
      .then((verdict) => verdicts.set(id, verdict))
      .catch(() => verdicts.set(id, { words: "Try each of these against the coach and see which you like." }))
      .finally(() => {
        const verdict = verdicts.get(id);
        if (verdict && say.isConnected) show(verdict);
      });
  }
  return box;
}

function uciLine(start: Chess, sans: string[]): string[] {
  const moves: string[] = [];
  let position = start.clone();
  for (const san of sans) {
    const move = parseSan(position, san) as NormalMove | undefined;
    if (!move) break;
    moves.push(makeUci(move));
    position = position.clone();
    position.play(move);
  }
  return moves;
}

/** Which move to point to here, checked by Stockfish: your usual move if it
 *  holds up (and which of your others don't); else your opening's move if
 *  it's fine, else the best of your others, else the strongest move. */
async function judge(card: OpeningCard, often: OftenPosition): Promise<Verdict> {
  const position = often.position;
  const colour = position.turn;
  const unsure = { words: "Try each of these against the coach and see which you like." };
  const [best] = await coachAnalysis.analyse(position, CHECK_SECONDS);
  if (!best) return unsure;
  const bestChance = winningChance(best.score, colour);
  const lossOf = async (move: NormalMove) => {
    if (best.pv[0] && makeUci(best.pv[0]) === makeUci(move)) return 0;
    if (!coachAnalysis.moveScore) return Infinity;
    return Math.max(0, bestChance - winningChance(await coachAnalysis.moveScore(position, move, CHECK_SECONDS), colour));
  };
  const yours: { move: NormalMove; loss: number }[] = [];
  for (const played of often.played) {
    const move = parseSan(position, played.san) as NormalMove | undefined;
    if (move) yours.push({ move, loss: await lossOf(move) });
  }
  if (!yours.length) return unsure;
  const [usual] = yours;
  const name = card.opening?.name;
  if (usual.loss <= STILL_FINE) {
    const weak = yours.filter((y) => y.loss > STILL_FINE).map((y) => moveWords(position, y.move));
    const others = weak.length ? ` ${capital(weak.join(" and "))} ${weak.length === 1 ? "doesn't" : "don't"} hold up as well.` : "";
    return { move: usual.move, words: `Your usual ${moveWords(position, usual.move)} holds up here: keep playing it.${others}` };
  }
  const setup = often.setupMove;
  if (setup && makeUci(setup) !== makeUci(usual.move) && (await lossOf(setup)) <= STILL_FINE) {
    return { move: setup, words: `Your usual ${moveWords(position, usual.move)} isn't the best here. The ${name} move, ${moveWords(position, setup)}, is stronger.` };
  }
  const better = yours.slice(1).filter((y) => y.loss <= STILL_FINE).sort((a, b) => a.loss - b.loss)[0];
  if (better) {
    return { move: better.move, words: `Your usual ${moveWords(position, usual.move)} isn't the best here. Your other choice, ${moveWords(position, better.move)}, holds up better.` };
  }
  const strongest = best.pv[0] ? (parseUci(makeUci(best.pv[0])) as NormalMove) : undefined;
  if (!strongest) return unsure;
  return { move: strongest, words: `None of your moves here is quite right: ${moveWords(position, strongest)} is stronger.` };
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
