import { Chess } from "chess.js";

// Shared clock-timeout check used by the move route (on every move) and the
// flag route (watchdog for games where the side to move simply stops moving).
export interface TimeoutGame {
  fen_current: string;
  white_time_remaining_ms: number;
  black_time_remaining_ms: number;
  last_move_at: string | null;
  started_at: string | null;
  created_at: string | null;
}

export type TimeoutCheck =
  | { timedOut: false }
  | { timedOut: true; result: "1-0" | "0-1"; loser: "white" | "black" };

export function checkTimeout(game: TimeoutGame, nowMs: number): TimeoutCheck {
  let sideToMoveIsWhite: boolean;
  try {
    sideToMoveIsWhite =
      new Chess(game.fen_current === "start" ? undefined : game.fen_current).turn() === "w";
  } catch {
    // Corrupt FEN — never flag on a position we can't read.
    return { timedOut: false };
  }

  const lastMoveAt = game.last_move_at
    ? new Date(game.last_move_at).getTime()
    : new Date(game.started_at ?? game.created_at ?? 0).getTime();
  const elapsedMs = Math.max(0, nowMs - lastMoveAt);
  const remaining = sideToMoveIsWhite
    ? game.white_time_remaining_ms
    : game.black_time_remaining_ms;

  if (remaining - elapsedMs > 0) return { timedOut: false };

  return {
    timedOut: true,
    result: sideToMoveIsWhite ? "0-1" : "1-0",
    loser: sideToMoveIsWhite ? "white" : "black",
  };
}
