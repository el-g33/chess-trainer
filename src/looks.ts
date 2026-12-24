// The themes and boards (Settings › Appearance). Every theme is the logo's own
// colours, violet and teal, in another light: the accent is always teal, the art
// always the queen. Colours for the page itself are in themes.css.
export interface Theme {
  label: string;
  dark: boolean;
  bg: string; // the page, and the phone's bars (also in index.html, for before the app loads)
  card: string;
  accent: string;
  board: string; // the board and pieces that come with it (you can still choose others)
  pieces: string;
}

export const DEFAULT_THEME = "violet";
export const THEMES: Record<string, Theme> = {
  violet: { label: "Violet", dark: true, bg: "#33365e", card: "#3f4277", accent: "#5de0e6", board: "lavender", pieces: "violet" },
  midnight: { label: "Midnight", dark: true, bg: "#191a2e", card: "#25274a", accent: "#5de0e6", board: "indigo", pieces: "violet" },
  slate: { label: "Slate", dark: true, bg: "#2b2c38", card: "#393a4a", accent: "#5de0e6", board: "grey", pieces: "stone" },
  lagoon: { label: "Lagoon", dark: true, bg: "#1d4350", card: "#2a5766", accent: "#5de0e6", board: "teal", pieces: "teal" },
  lilac: { label: "Lilac", dark: false, bg: "#e4e4f5", card: "#f8f8ff", accent: "#0e7480", board: "lavender", pieces: "violet" },
};

/** Each board: its name, dark squares and light squares. */
export const BOARDS: Record<string, { label: string; dark: string; light: string }> = {
  lavender: { label: "Lavender", dark: "#8f89cf", light: "#cfcbf0" },
  indigo: { label: "Indigo", dark: "#5d62a6", light: "#b7baea" },
  teal: { label: "Teal", dark: "#4d93a1", light: "#d3e9ec" },
  grey: { label: "Mist", dark: "#8d91ab", light: "#e6e7f1" },
  wood: { label: "Wood", dark: "#b58863", light: "#f0d9b5" },
};

// The themes, boards and pieces before 3.76, and the nearest one now
const THEME_WAS: Record<string, string> = { stone: "violet", classic: "lilac", rose: "lilac", ember: "midnight", classicdark: "midnight", forest: "lagoon" };
const BOARD_WAS: Record<string, string> = { slate: "indigo", walnut: "wood", green: "teal", rose: "lavender" };
const PIECES_WERE: Record<string, string> = { ember: "stone", forest: "teal", rose: "violet" };

/** The look to open with: what you saved, or the nearest to it now. A theme
 *  that's gone brings the new one's board and pieces (a set you picked yourself stays). */
export function lookFrom(saved: { uiTheme?: string; boardTheme?: string; pieces?: string }, sets: string[]): { theme: string; board: string; pieces: string } {
  const was = saved.uiTheme ?? "";
  const theme = THEMES[was] ? was : THEME_WAS[was] ?? DEFAULT_THEME;
  const own = THEMES[theme];
  const pieces = PIECES_WERE[saved.pieces ?? ""] ?? saved.pieces ?? "";
  if (theme !== was) return { theme, board: own.board, pieces: sets.includes(pieces) ? pieces : own.pieces };
  const board = BOARD_WAS[saved.boardTheme ?? ""] ?? saved.boardTheme ?? "";
  return { theme, board: BOARDS[board] ? board : own.board, pieces: pieces || own.pieces };
}
