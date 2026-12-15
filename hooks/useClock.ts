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
  const lastServerValue = useRef(serverRemainingMs);
  const lastTick = useRef(Date.now());

  useEffect(() => {
    const elapsed =
      isRunning && turnStartedAtMs ? Math.max(0, Date.now() - turnStartedAtMs) : 0;
    lastServerValue.current = Math.max(0, serverRemainingMs - elapsed);
    setDisplayMs(lastServerValue.current);
    lastTick.current = Date.now();
  }, [serverRemainingMs, isRunning, turnStartedAtMs]);

  // The countdown only ticks while it's your turn. When the turn changes the
  // server value for *this* clock usually hasn't changed (only the mover's
  // clock is written), so without re-basing lastTick here the interval would
  // subtract the opponent's entire thinking time from your clock.
  useEffect(() => {
    lastTick.current = Date.now();
    if (isRunning) setDisplayMs(lastServerValue.current);
  }, [isRunning]);

  useEffect(() => {
    if (!isRunning) return;
    const interval = setInterval(() => {
      const elapsed = Date.now() - lastTick.current;
      setDisplayMs(Math.max(0, lastServerValue.current - elapsed));
    }, 100);
    return () => clearInterval(interval);
  }, [isRunning]);

  const minutes = Math.floor(displayMs / 60000);
  const seconds = Math.floor((displayMs % 60000) / 1000);
  const formatted = `${minutes}:${seconds.toString().padStart(2, "0")}`;

  return { displayMs, formatted, isLow: displayMs < 10000 };
}
