"use client";

import { useEffect, useState } from "react";
import { Sun, Moon } from "lucide-react";
import { Theme, getTheme, setTheme } from "@/lib/theme";

export function ThemeToggle() {
  // Render nothing until mounted: the server doesn't know the stored theme,
  // so showing the default icon first would flash the wrong one for dark-mode
  // users (and hydrate as a mismatch).
  const [theme, setThemeState] = useState<Theme>("light");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setThemeState(getTheme());
    setMounted(true);
  }, []);

  function toggle() {
    const next: Theme = theme === "light" ? "dark" : "light";
    setThemeState(next);
    setTheme(next);
  }

  return (
    <button
      onClick={toggle}
      className="h-11 w-11 flex items-center justify-center rounded-full text-gray-600 hover:bg-black/5 hover:text-black dark:text-gray-400 dark:hover:bg-white/10 dark:hover:text-white"
      aria-label="Toggle theme"
      aria-pressed={mounted ? theme === "dark" : undefined}
    >
      {mounted && (theme === "light" ? <Sun size={18} /> : <Moon size={18} />)}
    </button>
  );
}
