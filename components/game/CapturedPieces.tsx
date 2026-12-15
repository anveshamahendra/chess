"use client";

import { cn } from "@/lib/utils";
import { CapturedPiece } from "@/lib/chess/captured";
import { ChessPieceSvg } from "@/components/board/ChessPieceSvg";

/**
 * Compact row of captured pieces plus optional material advantage (+3),
 * rendered with crisp SVG icons for consistent clarity on dark/light cards.
 */
export function CapturedPieces({
  pieces,
  advantage = 0,
  className,
}: {
  pieces: readonly CapturedPiece[];
  advantage?: number;
  className?: string;
}) {
  if (pieces.length === 0 && advantage <= 0) return null;

  return (
    <div
      className={cn("flex flex-wrap items-center gap-0.5 select-none", className)}
      aria-label="Captured pieces"
    >
      {pieces.map((piece, index) => (
        <span
          key={`${piece.color}${piece.type}-${index}`}
          aria-hidden
          className="inline-flex h-4 w-4 items-center justify-center -ml-0.5 first:ml-0"
        >
          <ChessPieceSvg color={piece.color} type={piece.type} className="h-4 w-4" />
        </span>
      ))}
      {advantage > 0 && (
        <span className="ml-1 text-[11px] font-semibold font-mono text-[#a3a3a3] bg-black/20 dark:bg-white/10 px-1.5 py-0.5 rounded-md leading-none">
          +{advantage}
        </span>
      )}
    </div>
  );
}
