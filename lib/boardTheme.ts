export type BoardThemeId = "classic" | "wood" | "ocean" | "slate";

export interface BoardTheme {
  id: BoardThemeId;
  name: string;
  light: string;
  dark: string;
  lastMoveLight: string;
  lastMoveDark: string;
}

export const BOARD_THEMES: Record<BoardThemeId, BoardTheme> = {
  classic: {
    id: "classic",
    name: "Tournament Green",
    light: "#eeeed2",
    dark: "#769656",
    lastMoveLight: "rgba(246, 246, 105, 0.55)",
    lastMoveDark: "rgba(186, 202, 43, 0.65)",
  },
  wood: {
    id: "wood",
    name: "Walnut Wood",
    light: "#f0d9b5",
    dark: "#b58863",
    lastMoveLight: "rgba(205, 210, 106, 0.6)",
    lastMoveDark: "rgba(170, 162, 58, 0.6)",
  },
  ocean: {
    id: "ocean",
    name: "Ocean Blue",
    light: "#dee3e6",
    dark: "#8ca2ad",
    lastMoveLight: "rgba(155, 199, 0, 0.41)",
    lastMoveDark: "rgba(155, 199, 0, 0.41)",
  },
  slate: {
    id: "slate",
    name: "Midnight Slate",
    light: "#c4cbd6",
    dark: "#687385",
    lastMoveLight: "rgba(246, 246, 105, 0.45)",
    lastMoveDark: "rgba(246, 246, 105, 0.35)",
  },
};

export const BOARD_THEME_LIST: BoardTheme[] = [
  BOARD_THEMES.classic,
  BOARD_THEMES.wood,
  BOARD_THEMES.ocean,
  BOARD_THEMES.slate,
];

const STORAGE_KEY = "chess-board-theme";
export const BOARD_THEME_EVENT = "chess-board-theme-change";

export function getBoardThemeId(): BoardThemeId {
  if (typeof window === "undefined") return "classic";
  const stored = window.localStorage.getItem(STORAGE_KEY);
  if (stored && stored in BOARD_THEMES) return stored as BoardThemeId;
  return "classic";
}

export function setBoardThemeId(id: BoardThemeId) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, id);
  window.dispatchEvent(new CustomEvent(BOARD_THEME_EVENT, { detail: id }));
}
