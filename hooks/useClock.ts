"use client";

import { useEffect, useState, useRef } from "react";

export function useClock(serverRemainingMs: number, isRunning: boolean) {
  const [displayMs, setDisplayMs] = useState(serverRemainingMs);
  const lastServerValue = useRef(serverRemainingMs);
  const lastTick = useRef(Date.now());

  useEffect(() => {
    lastServerValue.current = serverRemainingMs;
    setDisplayMs(serverRemainingMs);
    lastTick.current = Date.now();
  }, [serverRemainingMs]);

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
