"use client";

import { useEffect, useState, useRef } from "react";

// `serverRemainingMs` is the stored clock as of that side's *last move*, but
// the side to move has already been burning time since `turnStartedAtMs`
// (last_move_at / started_at). Without feeding that in, a page reload
// mid-turn would show the pre-turn value ticking from now — the display runs
// ahead of the server by the whole turn's elapsed time.
export function useClock(
  serverRemainingMs: number,
  isRunning: boolean,
  turnStartedAtMs?: number | null
) {
  const [displayMs, setDisplayMs] = useState(serverRemainingMs);
  const displayMsRef = useRef(serverRemainingMs);
  const lastServerValue = useRef(serverRemainingMs);
  const lastTick = useRef(Date.now());
  const prevServerRef = useRef(serverRemainingMs);
  const prevRunningRef = useRef(isRunning);

  useEffect(() => {
    const serverChanged = prevServerRef.current !== serverRemainingMs;
    const justStopped = prevRunningRef.current && !isRunning && !serverChanged;

    prevServerRef.current = serverRemainingMs;
    prevRunningRef.current = isRunning;

    // When a game ends by resignation/checkmate, the non-mover's DB clock
    // column isn't re-written — freezing displayMs keeps the clock stopped
    // where it was instead of jumping backward to the pre-turn value.
    if (justStopped) {
      lastServerValue.current = displayMsRef.current;
      lastTick.current = Date.now();
      return;
    }

    const elapsed =
      isRunning && turnStartedAtMs ? Math.max(0, Date.now() - turnStartedAtMs) : 0;
    const next = Math.max(0, serverRemainingMs - elapsed);
    lastServerValue.current = next;
    displayMsRef.current = next;
    setDisplayMs(next);
    lastTick.current = Date.now();
  }, [serverRemainingMs, isRunning, turnStartedAtMs]);

  useEffect(() => {
    if (!isRunning) return;
    lastTick.current = Date.now();
    const interval = setInterval(() => {
      const elapsed = Date.now() - lastTick.current;
      const next = Math.max(0, lastServerValue.current - elapsed);
      displayMsRef.current = next;
      setDisplayMs(next);
    }, 100);
    return () => clearInterval(interval);
  }, [isRunning]);

  const minutes = Math.floor(displayMs / 60000);
  const seconds = Math.floor((displayMs % 60000) / 1000);
  const formatted = `${minutes}:${seconds.toString().padStart(2, "0")}`;

  return { displayMs, formatted, isLow: displayMs < 10000 };
}
