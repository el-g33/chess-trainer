// The themes and boards (Settings › Appearance). The first five are the logo's own
// colours, violet and teal, in another light; the rest have colours of their own,
// on the same soft pages and cards, each with a piece of its own as the background
// art (soft.css). Colours for the page itself are in themes.css.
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
  stone: { label: "Warm stone", dark: false, bg: "#e6ded6", card: "#faf6f2", accent: "#a4481a", board: "walnut", pieces: "stone" },
  rose: { label: "Rose quartz", dark: false, bg: "#f1dfe5", card: "#fff8fa", accent: "#a3265c", board: "rose", pieces: "rose" },
  classic: { label: "Classic", dark: false, bg: "#e9edf4", card: "#fcfdff", accent: "#0a5cab", board: "wood", pieces: "classic" },
  classicdark: { label: "Classic dark", dark: true, bg: "#20242e", card: "#303644", accent: "#7db9f7", board: "wood", pieces: "classic" },
  forest: { label: "Forest club", dark: true, bg: "#1d3a30", card: "#2c5042", accent: "#e6bf62", board: "green", pieces: "forest" },
  ember: { label: "Midnight ember", dark: true, bg: "#231b22", card: "#3b2d38", accent: "#ff8a66", board: "slate", pieces: "ember" },
};

/** Each board: its name, dark squares and light squares. */
export const BOARDS: Record<string, { label: string; dark: string; light: string }> = {
  lavender: { label: "Lavender", dark: "#8f89cf", light: "#cfcbf0" },
  indigo: { label: "Indigo", dark: "#5d62a6", light: "#b7baea" },
  teal: { label: "Teal", dark: "#4d93a1", light: "#d3e9ec" },
  grey: { label: "Mist", dark: "#8d91ab", light: "#e6e7f1" },
  wood: { label: "Wood", dark: "#b58863", light: "#f0d9b5" },
  walnut: { label: "Cream & walnut", dark: "#b08a6c", light: "#f0dfc8" },
  rose: { label: "Rose", dark: "#c08c9e", light: "#f6e7ec" },
  green: { label: "Forest green", dark: "#578570", light: "#dbe8dc" },
  slate: { label: "Slate", dark: "#6d6478", light: "#bdb4c2" },
};

/** The look to open with: what you saved, and the default for anything that isn't there. */
export function lookFrom(saved: { uiTheme?: string; boardTheme?: string; pieces?: string }): { theme: string; board: string; pieces: string } {
  const theme = THEMES[saved.uiTheme ?? ""] ? saved.uiTheme! : DEFAULT_THEME;
  const own = THEMES[theme];
  if (theme !== saved.uiTheme) return { theme, board: own.board, pieces: own.pieces };
  return { theme, board: BOARDS[saved.boardTheme ?? ""] ? saved.boardTheme! : own.board, pieces: saved.pieces || own.pieces };
}
