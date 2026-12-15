"use client";

import { ArrowUpDown } from "lucide-react";
import { BOARD_THEME_LIST } from "@/lib/boardTheme";
import { useBoardTheme } from "@/hooks/useBoardTheme";
import { cn } from "@/lib/utils";

/**
 * Compact Lichess/Chess.com-style bar for picking board colors and flipping
 * board orientation without cluttering gameplay.
 */
export function BoardToolbar({
  onFlip,
  flipped,
  className,
}: {
  onFlip?: () => void;
  flipped?: boolean;
  className?: string;
}) {
  const { themeId, setTheme } = useBoardTheme();

  return (
    <div
      className={cn(
        "w-full max-w-[560px] flex items-center justify-between gap-2 px-1 py-1",
        className
      )}
    >
      <div className="flex items-center gap-1.5" role="group" aria-label="Board theme">
        <span className="text-[11px] font-medium text-gray-500 dark:text-[#a3a3a3] mr-1">
          Board:
        </span>
        {BOARD_THEME_LIST.map((t) => {
          const active = t.id === themeId;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTheme(t.id)}
              title={t.name}
              aria-label={`${t.name} board theme`}
              aria-pressed={active}
              className={cn(
                "h-6 w-6 rounded-md overflow-hidden grid grid-cols-2 grid-rows-2 transition-transform",
                active
                  ? "ring-2 ring-[#5b8def] ring-offset-2 ring-offset-transparent scale-105"
                  : "opacity-75 hover:opacity-100"
              )}
            >
              <span style={{ backgroundColor: t.light }} />
              <span style={{ backgroundColor: t.dark }} />
              <span style={{ backgroundColor: t.dark }} />
              <span style={{ backgroundColor: t.light }} />
            </button>
          );
        })}
      </div>

      {onFlip && (
        <button
          type="button"
          onClick={onFlip}
          title="Flip board"
          aria-label="Flip board"
          aria-pressed={flipped}
          className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-medium text-gray-700 bg-black/5 hover:bg-black/10 dark:text-[#d4d4d4] dark:bg-white/10 dark:hover:bg-white/15 transition-colors"
        >
          <ArrowUpDown className="h-3.5 w-3.5" />
          Flip
        </button>
      )}
    </div>
  );
}
