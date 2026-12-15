"use client";

import { motion } from "framer-motion";

export function EvalBar({
  evalCp,
  mateIn,
  flipped = false,
}: {
  evalCp: number | null;
  mateIn: number | null;
  flipped?: boolean;
}) {
  const clamped = mateIn !== null ? (mateIn > 0 ? 1000 : -1000) : Math.max(-1000, Math.min(1000, evalCp ?? 0));
  const whitePercent = 50 + (clamped / 1000) * 50;

  return (
    <div className="relative w-6 h-full rounded-full overflow-hidden bg-card">
      <motion.div
        animate={{ height: `${whitePercent}%` }}
        transition={{ type: "spring", stiffness: 200, damping: 25 }}
        className={`absolute left-0 right-0 bg-white ${flipped ? "top-0" : "bottom-0"}`}
      />
      <div className="absolute inset-0 flex items-center justify-center text-[10px] font-bold rotate-90">
        {mateIn ? (
          // Sign + contrast: "M3" alone doesn't say *who* mates, and the
          // label sits on whichever color the bar currently is.
          <span style={{ color: mateIn > 0 ? "#111111" : "#f5f5f5" }}>
            {mateIn > 0 ? `+M${mateIn}` : `\u2212M${Math.abs(mateIn)}`}
          </span>
        ) : (
          <span className="text-gray-500">{((evalCp ?? 0) / 100).toFixed(1)}</span>
        )}
      </div>
    </div>
  );
}
