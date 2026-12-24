// My repertoire, to edit (Training > Openings > Edit): the openings you play, as White and as
// Black against each first move, and the month you took each one up. "Check my past games"
// sorts your saved games into groups (kept to it, drifted into another
// opening, a mix, not clear) so you confirm what you were trying in one go.

import type { Color } from "chessops/types";

import { avatarSvg } from "../avatar";
import { syncDropdowns } from "../dropdown";
import { firstMoveOf, isStartPosition, openingNamed } from "../openings";
import { readPgn } from "../pgn";
import {
  type Choice, type GroupKind, type Slot, SLOTS, addToRepertoire, checkOpening, groupOf, inRepertoire, intendedOpening,
  loadGamePlans, loadRepertoire, openingsForSlot, removeFromRepertoire, saveRepertoire, setGamePlan, slotOf, whiteOpeningOf,
} from "../repertoire";

import { element, loadHistory } from "./coach";
import { $, menu } from "./dom";
import { keyOfGame } from "./matches";

export function setupRepertoireSettings() {
  const face = document.getElementById("rep-face");
  if (face) face.innerHTML = avatarSvg("talk", 52);
  for (const slot of SLOTS) {
    const box = $<HTMLSelectElement>(`rep-add-${slot}`);
    box.addEventListener("change", () => {
      const opening = openingNamed(box.value);
      if (opening) addToRepertoire(opening, slot);
      drawRepertoire();
    });
  }
  drawRepertoire();
  $("rep-past-go").addEventListener("click", openPastGames);
  $("rep-detected-use").addEventListener("click", useDetected);
  // What you play as White, worked out when the browser has a moment
  const later = (window as { requestIdleCallback?: (run: () => void) => void }).requestIdleCallback ?? ((run) => setTimeout(run, 1500));
  later(showDetected);
}

/** Each group's openings, with the month you took each one up, and the rest to add. */
function drawRepertoire() {
  const repertoire = loadRepertoire();
  for (const slot of SLOTS) {
    const mine = repertoire[slot] ?? [];
    menu.querySelector(`[data-rep-list="${slot}"]`)!.replaceChildren(...mine.map((choice) => choiceRow(slot, choice)));
    const others = openingsForSlot(slot).filter((o) => !mine.some((c) => c.opening === o.name));
    $("rep-add-" + slot).replaceChildren(new Option("+ Add an opening", ""), ...others.map((o) => new Option(o.name, o.name)));
  }
  $("rep-past").hidden = !SLOTS.some((slot) => repertoire[slot]?.length);
  offerDetected();
  syncDropdowns();
}

function choiceRow(slot: Slot, choice: Choice): HTMLElement {
  const row = element("div", "rep-row");
  const since = element("input", "rep-since");
  since.type = "month";
  since.value = choice.since ?? "";
  since.addEventListener("change", () => {
    const repertoire = loadRepertoire();
    const mine = repertoire[slot]?.find((c) => c.opening === choice.opening);
    if (!mine) return;
    if (since.value) mine.since = since.value;
    else delete mine.since;
    saveRepertoire(repertoire);
  });
  const label = element("label", "", "Playing it since ");
  label.append(since);
  const remove = element("button", "rep-remove", "Remove");
  remove.type = "button";
  remove.setAttribute("aria-label", `Remove the ${choice.opening}`);
  remove.addEventListener("click", () => {
    removeFromRepertoire(choice.opening, [slot]);
    drawRepertoire();
  });
  row.append(element("b", "", choice.opening), remove, label);
  return row;
}

/** Your repertoire's page: what you play, and what your games suggest. */
export function openRepertoire(back: () => void) {
  for (const section of menu.querySelectorAll<HTMLElement>(".screen")) section.hidden = section.dataset.screen !== "repertoire";
  $("rep-back").onclick = back;
  drawRepertoire();
  showDetected();
  syncDropdowns();
  menu.scrollTop = 0;
}

// -- What you play as White: suggested, never chosen for you ------------------------

const RECENT_WHITE = 100; // your latest games as White
const PLAYED = 3; // this many of them, and it's one you play
let detected: { name: string; games: number }[] = [];

function showDetected() {
  const counts = new Map<string, number>();
  let seen = 0;
  const newestFirst = loadHistory().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  for (const saved of newestFirst) {
    if (saved.user !== "white" || seen >= RECENT_WHITE) continue;
    const parsed = readPgn(saved.pgn)[0];
    if (!parsed) continue;
    const { game } = parsed.load();
    if (game.length < 6 || !isStartPosition(game.positionAt(0))) continue;
    seen++;
    const positions = Array.from({ length: Math.min(game.length, 24) + 1 }, (_, ply) => game.positionAt(ply));
    const opening = whiteOpeningOf(positions, firstMoveOf(game.positionAt(0), game.moves.map((m) => m.move)));
    if (opening) counts.set(opening.name, (counts.get(opening.name) ?? 0) + 1);
  }
  detected = [...counts].map(([name, games]) => ({ name, games })).filter((d) => d.games >= PLAYED).sort((a, b) => b.games - a.games).slice(0, 3);
  offerDetected();
}

/** The ones you play as White that aren't in your repertoire yet. */
function offerDetected() {
  const repertoire = loadRepertoire();
  const missing = detected.filter((d) => !inRepertoire(d.name, repertoire));
  $("rep-detected").hidden = !missing.length;
  $("rep-detected-text").textContent =
    `You also play: ${missing.map((d, i) => `${d.name} (${d.games}${i ? "" : " games"})`).join(", ")}.`;
}

function useDetected() {
  for (const { name } of detected) {
    const opening = openingNamed(name);
    if (opening && !inRepertoire(name)) addToRepertoire(opening);
  }
  drawRepertoire();
}

// -- Check my past games ---------------------------------------------------------

interface Group {
  opening: string;
  slot: Slot;
  kind: GroupKind;
  into?: string;
  keys: string[];
  pick: string; // the button chosen
}

const SLOT_WORDS: Record<Slot, string> = {
  white: "as White", e4: "against 1.e4", d4: "against 1.d4", other: "against other first moves",
};
const ORDER: GroupKind[] = ["kept", "drift", "mixed", "unclear"];
const KEEP = "mine"; // "yes, my opening"
const NONE = "none"; // not one of my openings: don't judge it

/** Your saved games, grouped by how they went against your openings. */
function sortGames(): Group[] {
  const groups = new Map<string, Group>();
  const plans = loadGamePlans();
  for (const saved of loadHistory()) {
    const parsed = readPgn(saved.pgn)[0];
    if (!parsed) continue;
    const { game } = parsed.load();
    if (game.length < 6 || !isStartPosition(game.positionAt(0))) continue;
    const key = keyOfGame(game);
    if (key in plans) continue; // already decided
    const colour: Color = saved.user;
    const moves = game.moves.map((m) => m.move);
    const first = firstMoveOf(game.positionAt(0), moves);
    const positions = Array.from({ length: game.length + 1 }, (_, ply) => game.positionAt(ply));
    const opening = intendedOpening(colour, first, saved.date, undefined, undefined, {}, positions);
    if (!opening) continue;
    const { kind, into } = groupOf(checkOpening(positions, colour, opening, first));
    const slot = slotOf(colour, first);
    const id = `${opening.name}|${slot}|${kind}|${into ?? ""}`;
    const group = groups.get(id) ?? { opening: opening.name, slot, kind, into, keys: [], pick: kind === "unclear" ? NONE : KEEP };
    group.keys.push(key);
    groups.set(id, group);
  }
  return [...groups.values()].sort((a, b) =>
    a.opening.localeCompare(b.opening) || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || b.keys.length - a.keys.length);
}

function describe(group: Group): { title: string; what: string; ask: string; choices: [string, string][] } {
  const mine: [string, string] = [KEEP, group.opening];
  const none: [string, string] = [NONE, "Don't judge these"];
  // "on purpose" only for an opening the app knows for this colour
  const into = group.into && openingNamed(group.into)?.colour === openingNamed(group.opening)?.colour ? group.into : undefined;
  switch (group.kind) {
    case "kept":
      return { title: `${group.opening} setup`, what: "You kept to the setup.", ask: "You were playing:", choices: [mine, [NONE, "Something else"]] };
    case "drift":
      return {
        title: `Turned into a ${group.into}`, what: `Early on, you played a ${group.into} move.`, ask: `Trying the ${group.opening}?`,
        choices: into ? [mine, [into, `${into} on purpose`], none] : [mine, none],
      };
    case "mixed":
      return { title: "Mixed setup", what: `A bit of both: ${group.opening} and ${group.into}.`, ask: "Usually a mix-up:", choices: [mine, none] };
    default:
      return { title: "Not clear by move 12", what: `Little of the ${group.opening} setup: another opening, or your opponent went elsewhere early.`, ask: "For these:", choices: [mine, none] };
  }
}

function openPastGames() {
  const dialog = $<HTMLDialogElement>("rep-games");
  $("rep-games-face").innerHTML = avatarSvg("talk", 52);
  const groups = sortGames();
  const count = groups.reduce((n, g) => n + g.keys.length, 0);
  $("rep-games-say").textContent = count
    ? `I've sorted ${count} of your games. Just confirm what you were trying.`
    : Object.keys(loadGamePlans()).length
      ? "All your games are sorted. I'll ask about new ones here."
      : "No games to sort yet. Import your games in Game history, or play some, and I'll sort them.";
  $<HTMLButtonElement>("rep-games-save").hidden = !count;
  const box = $("rep-groups");
  box.replaceChildren();
  let heading = "";
  for (const group of groups) {
    const head = `${group.opening} · ${SLOT_WORDS[group.slot]}`;
    if (head !== heading) {
      heading = head;
      const h = document.createElement("h4");
      h.className = "settings-group";
      h.textContent = head;
      box.append(h);
    }
    box.append(groupCard(group));
  }
  dialog.onclose = () => {
    if (dialog.returnValue !== "save") return;
    for (const group of groups) {
      // (confirmed games are stored too, so they aren't asked about again)
      for (const key of group.keys) setGamePlan(key, group.pick === KEEP ? group.opening : group.pick === NONE ? "" : group.pick);
    }
  };
  dialog.showModal();
}

function groupCard(group: Group): HTMLElement {
  const words = describe(group);
  const card = document.createElement("div");
  card.className = "rep-group";
  card.innerHTML = `<div class="rep-group-head"><b></b><span></span></div><p class="rep-group-what"></p><p class="rep-group-ask"></p><div class="rep-group-choices"></div>`;
  card.querySelector("b")!.textContent = words.title;
  card.querySelector(".rep-group-head span")!.textContent = `${group.keys.length} ${group.keys.length === 1 ? "game" : "games"}`;
  card.querySelector(".rep-group-what")!.textContent = words.what;
  card.querySelector(".rep-group-ask")!.textContent = words.ask;
  const choices = card.querySelector(".rep-group-choices")!;
  const draw = () => {
    choices.replaceChildren(...words.choices.map(([value, label]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = value === group.pick ? "on" : "";
      button.setAttribute("aria-pressed", String(value === group.pick));
      button.textContent = value === group.pick ? `✓ ${label}` : label;
      button.addEventListener("click", () => {
        group.pick = value;
        draw();
      });
      return button;
    }));
  };
  draw();
  return card;
}
