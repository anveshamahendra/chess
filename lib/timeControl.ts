// One place for time-control labels and presets so /play/new, the bot board,
// the watch list, and PGN export all describe a game the same way.

export interface TimeControl {
  label: string;
  minutes: number;
  increment: number;
}

export function formatTimeControl(
  minutes: number | null | undefined,
  increment: number | null | undefined
): string {
  if (!minutes || minutes <= 0) return "∞";
  const inc = increment ?? 0;
  return inc > 0 ? `${minutes} | ${inc}` : `${minutes} min`;
}

// PGN [TimeControl] values are seconds: "600+0", "900+10", "-" when untimed.
export function pgnTimeControl(
  minutes: number | null | undefined,
  increment: number | null | undefined
): string {
  if (!minutes || minutes <= 0) return "-";
  return `${Math.round(minutes * 60)}+${Math.round(increment ?? 0)}`;
}

// Shared quick-match / challenge presets. Quick match pairs on an exact
// minutes+increment match, so keep this list small to avoid fragmenting the
// queue into pools nobody's waiting in.
export const TIME_CONTROL_PRESETS: TimeControl[] = [
  { label: "3 min", minutes: 3, increment: 0 },
  { label: "5 min", minutes: 5, increment: 0 },
  { label: "10 min", minutes: 10, increment: 0 },
  { label: "15 | 10", minutes: 15, increment: 10 },
];
