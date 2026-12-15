"use client";

import { cn } from "@/lib/utils";
import { useClock } from "@/hooks/useClock";
import { CapturedPiece } from "@/lib/chess/captured";
import { CapturedPieces } from "@/components/game/CapturedPieces";

export function ClockDisplay({
  remainingMs,
  isRunning,
  label,
  active,
  captured,
  advantage,
  inCheck,
  turnStartedAtMs,
}: {
  remainingMs: number;
  isRunning: boolean;
  label: string;
  active: boolean;
  captured?: readonly CapturedPiece[];
  advantage?: number;
  inCheck?: boolean;
  turnStartedAtMs?: number | null;
}) {
  const { formatted, isLow } = useClock(remainingMs, isRunning, turnStartedAtMs);

  return (
    <div
      className={cn(
        "rounded-2xl px-4 py-3 flex items-center justify-between transition-colors",
        active ? "bg-white text-[#0a0a0a]" : "bg-card-alt text-[#a3a3a3]"
      )}
    >
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-sm font-medium truncate">{label}</span>
          {inCheck && (
            <span className="text-[11px] font-semibold bg-[#ef4444]/20 text-[#ef4444] px-2 py-0.5 rounded-full shrink-0">
              Check
            </span>
          )}
        </div>
        <CapturedPieces pieces={captured ?? []} advantage={advantage} />
      </div>
      <span className={cn("text-xl font-bold tabular-nums", isLow && active && "text-[#ef4444]")}>
        {formatted}
      </span>
    </div>
  );
}
