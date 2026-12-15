"use client";

import { useEffect, useState } from "react";
import {
  BOARD_THEMES,
  BOARD_THEME_EVENT,
  BoardTheme,
  BoardThemeId,
  getBoardThemeId,
  setBoardThemeId,
} from "@/lib/boardTheme";

export function useBoardTheme(): {
  theme: BoardTheme;
  themeId: BoardThemeId;
  setTheme: (id: BoardThemeId) => void;
} {
  const [themeId, setThemeId] = useState<BoardThemeId>("classic");

  useEffect(() => {
    setThemeId(getBoardThemeId());
    function onChange(e: Event) {
      const detail = (e as CustomEvent<BoardThemeId>).detail;
      if (detail && detail in BOARD_THEMES) {
        setThemeId(detail);
      } else {
        setThemeId(getBoardThemeId());
      }
    }
    window.addEventListener(BOARD_THEME_EVENT, onChange);
    return () => window.removeEventListener(BOARD_THEME_EVENT, onChange);
  }, []);

  return {
    theme: BOARD_THEMES[themeId],
    themeId,
    setTheme: (id: BoardThemeId) => {
      setBoardThemeId(id);
      setThemeId(id);
    },
  };
}
