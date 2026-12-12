// Settings remembered between visits (only on this device)

import type { Mode } from "../main";

import {
  arrowStyleBox, chesscomUserBox, clockTickBox, coachFocusBox, coachSpeedBox, colourBox, evalCheck, levelBox, lichessUserBox, myOpeningBox,
  opponentBox, piecesBox,
  planModeBox, playerNameBox, rateMovesBox, reviewDepthBox, sfOpeningBox, soundOn, soundStyleBox, soundVolume,
  tcIncrement, tcMinutes, themeBox, timeControlBox, uiThemeBox,
} from "./dom";
import { menuMode } from "./startMenu";
import { puzzleLevel } from "./state";

export const SETTINGS_KEY = "chess-trainer-settings";

export interface Settings {
  mode?: Mode;
  opponent?: number;
  level?: number;
  colour?: string;
  sfOpening?: string;
  myOpening?: string;
  rateMoves?: boolean;
  evalBar?: boolean;
  boardTheme?: string;
  planMode?: string;
  reviewDepth?: string;
  arrowStyle?: string;
  coachSpeed?: string;
  coachFocus?: string;
  puzzleLevel?: string;
  soundOn?: boolean;
  soundVolume?: number;
  soundStyle?: string;
  playerName?: string;
  lichessUser?: string;
  chesscomUser?: string;
  uiTheme?: string;
  pieces?: string;
  timeControl?: string;
  tcMinutes?: number;
  tcIncrement?: number;
  clockTick?: boolean;
}

export function loadSettings(): Settings {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}");
  } catch {
    return {};
  }
}

export function saveSettings() {
  const settings: Settings = {
    mode: menuMode(),
    opponent: opponentBox.selectedIndex,
    level: levelBox.selectedIndex,
    colour: colourBox.value,
    sfOpening: sfOpeningBox.value,
    myOpening: myOpeningBox.value,
    rateMoves: rateMovesBox.checked,
    evalBar: evalCheck.checked,
    boardTheme: themeBox.value,
    planMode: planModeBox.value,
    reviewDepth: reviewDepthBox.value,
    arrowStyle: arrowStyleBox.value,
    coachSpeed: coachSpeedBox.value,
    coachFocus: coachFocusBox.value,
    puzzleLevel,
    soundOn: soundOn.checked,
    soundVolume: Number(soundVolume.value),
    soundStyle: soundStyleBox.value,
    playerName: playerNameBox.value.trim(),
    lichessUser: lichessUserBox.value.trim(),
    chesscomUser: chesscomUserBox.value.trim(),
    uiTheme: uiThemeBox.value,
    pieces: piecesBox.value,
    timeControl: timeControlBox.value,
    tcMinutes: Number(tcMinutes.value),
    tcIncrement: Number(tcIncrement.value),
    clockTick: clockTickBox.checked,
  };
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // private browsing or storage blocked: the choices just aren't remembered
  }
}

// -- The Settings tabs: Appearance, Gameplay and Repertoire (it opens on the last one used).
// Both panels share one space (the other is only made invisible), so Settings
// keeps one size whichever tab is showing.

export type SettingsTab = "appearance" | "gameplay" | "repertoire";
const TAB_KEY = "chess-trainer-settings-tab";

export function showSettingsTab(tab: SettingsTab) {
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-settings-tab]")) {
    const on = button.dataset.settingsTab === tab;
    button.classList.toggle("on", on);
    button.setAttribute("aria-selected", String(on));
  }
  for (const panel of document.querySelectorAll<HTMLElement>("[data-settings-panel]")) {
    const off = panel.dataset.settingsPanel !== tab;
    panel.classList.toggle("inactive", off);
    panel.setAttribute("aria-hidden", String(off));
  }
  document.querySelector("#settings-dialog .settings-panels")?.scrollTo({ top: 0 }); // each tab from its top
  try {
    localStorage.setItem(TAB_KEY, tab);
  } catch {
    // storage blocked: it just opens on Appearance next time
  }
}

export function setupSettingsTabs() {
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-settings-tab]")) {
    button.addEventListener("click", () => showSettingsTab(button.dataset.settingsTab as SettingsTab));
  }
  let last: string | null = null;
  try {
    last = localStorage.getItem(TAB_KEY);
  } catch {
    // storage blocked
  }
  showSettingsTab(last === "gameplay" || last === "repertoire" ? last : "appearance");
}
