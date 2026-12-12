// Your repertoire (My openings > Edit): the openings you play, as White and as Black against
// each first move, and the month you took each one up. "Check my past games"
// sorts your saved games into groups (kept to it, drifted into another
// opening, a mix, not clear) so you confirm what you were trying in one go.

import type { Color } from "chessops/types";

import { avatarSvg } from "../avatar";
import { syncDropdowns } from "../dropdown";
import { currentName, firstMoveOf, isStartPosition, openingNamed } from "../openings";
import { readPgn } from "../pgn";
import {
  type GroupKind, type Slot, SLOTS, WHITE_SLOTS, checkOpening, groupOf, intendedOpening, loadGamePlans, loadRepertoire,
  openingsForSlot, saveRepertoire, setGamePlan, slotOf, whiteOpeningOf,
} from "../repertoire";

import { loadHistory } from "./coach";
import { $, menu } from "./dom";
import { keyOfGame } from "./matches";

const NOT_SET = "";

export function setupRepertoireSettings() {
  const face = document.getElementById("rep-face");
  if (face) face.innerHTML = avatarSvg("talk", 52);
  const saved = loadRepertoire();
  for (const slot of SLOTS) {
    const box = document.querySelector<HTMLSelectElement>(`[data-rep-slot="${slot}"]`);
    const since = document.querySelector<HTMLInputElement>(`[data-rep-since="${slot}"]`);
    if (!box || !since) continue;
    box.replaceChildren(new Option("Not set", NOT_SET), ...openingsForSlot(slot).map((o) => new Option(o.name, o.name)));
    const choice = saved[slot];
    box.value = choice ? currentName(choice.opening) : NOT_SET;
    if (box.selectedIndex < 0) box.value = NOT_SET;
    since.value = choice?.since ?? "";
    // "Playing it since" only once an opening is chosen
    const showSince = () => {
      since.hidden = !box.value;
      const label = since.closest(".settings-grid")?.querySelector<HTMLElement>(`label[for="${since.id}"]`);
      if (label) label.hidden = !box.value;
    };
    showSince();
    box.addEventListener("change", () => {
      showSince();
      save(slot, box, since);
    });
    since.addEventListener("change", () => save(slot, box, since));
  }
  showPastButton();
  showWhiteRows();
  $("rep-past-go").addEventListener("click", openPastGames);
  $("rep-detected-use").addEventListener("click", useDetected);
  // What you play as White, worked out when the browser has a moment
  const later = (window as { requestIdleCallback?: (run: () => void) => void }).requestIdleCallback ?? ((run) => setTimeout(run, 1500));
  later(showDetected);
}

/** Your repertoire's page: what you play, and what your games suggest. */
export function openRepertoire(back: () => void) {
  for (const section of menu.querySelectorAll<HTMLElement>(".screen")) section.hidden = section.dataset.screen !== "repertoire";
  $("rep-back").onclick = back;
  showDetected();
  syncDropdowns();
  menu.scrollTop = 0;
}

// -- What you play as White: suggested, never chosen for you ------------------------

const RECENT_WHITE = 100; // your latest games as White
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
  detected = [...counts].map(([name, games]) => ({ name, games })).sort((a, b) => b.games - a.games).slice(0, 3);
  const box = $("rep-detected");
  box.hidden = !detected.length;
  if (!detected.length) return;
  $("rep-detected-text").textContent =
    `From your games: ${detected.map((d, i) => `${d.name} (${d.games}${i ? "" : d.games === 1 ? " game" : " games"})`).join(", ")}.`;
  // Already your choices? Then nothing to offer
  const chosen = WHITE_SLOTS.map((slot) => loadRepertoire()[slot]?.opening).filter(Boolean);
  $<HTMLButtonElement>("rep-detected-use").hidden = detected.every((d) => chosen.includes(d.name)) && chosen.length === detected.length;
}

/** Fill the White choices with what you play (you can still change them). */
function useDetected() {
  WHITE_SLOTS.forEach((slot, i) => {
    const box = document.querySelector<HTMLSelectElement>(`[data-rep-slot="${slot}"]`);
    if (!box) return;
    box.value = detected[i]?.name ?? NOT_SET;
    box.dispatchEvent(new Event("change"));
  });
  showDetected();
}

/** A second White opening once the first is set, a third once the second is. */
function showWhiteRows() {
  const value = (slot: Slot) => document.querySelector<HTMLSelectElement>(`[data-rep-slot="${slot}"]`)?.value ?? "";
  const show = { white2: !!value("white") || !!value("white2"), white3: (!!value("white") && !!value("white2")) || !!value("white3") };
  for (const [slot, on] of Object.entries(show)) {
    for (const node of document.querySelectorAll<HTMLElement>(`[data-rep-row="${slot}"]`)) node.hidden = !on;
    const since = document.querySelector<HTMLInputElement>(`[data-rep-since="${slot}"]`);
    if (since && !on) {
      since.hidden = true;
      const label = document.querySelector<HTMLElement>(`label[for="${since.id}"]`);
      if (label) label.hidden = true;
    }
  }
  syncDropdowns(); // their themed buttons too
}

function save(slot: Slot, box: HTMLSelectElement, since: HTMLInputElement) {
  const repertoire = loadRepertoire();
  if (!box.value) delete repertoire[slot];
  else repertoire[slot] = { opening: box.value, ...(since.value ? { since: since.value } : {}) };
  saveRepertoire(repertoire);
  showPastButton();
  showWhiteRows();
}

function showPastButton() {
  $("rep-past").hidden = !Object.keys(loadRepertoire()).length;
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
  white: "as White", white2: "as White", white3: "as White", e4: "against 1.e4", d4: "against 1.d4", other: "against other first moves",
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
