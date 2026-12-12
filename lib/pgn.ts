// PGN export for finished games. The DB stores the bare move list (chess.js
// pgn() with no headers), so the standard seven-tag roster is added here.

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

function pgnDate(d = new Date()): string {
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}.${mm}.${dd}`;
}

function headerValue(value: string): string {
  // A tag value can't contain a raw double quote or backslash.
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

export function buildPgn(opts: {
  white: string;
  black: string;
  result: string | null;
  movesPgn: string;
}): string {
  const result = opts.result && /^\d+-\d+$|^\d+\/\d+-\d+\/\d+$/.test(opts.result)
    ? opts.result
    : "*";
  const moves = opts.movesPgn.trim();

  const tags = [
    "[Event \"Casual Game\"]",
    "[Site \"chess-app\"]",
    `[Date "${pgnDate()}"]`,
    `[White "${headerValue(opts.white)}"]`,
    `[Black "${headerValue(opts.black)}"]`,
    `[Result "${result}"]`,
  ].join("\n");

  // chess.js omits the trailing result token when no headers are set.
  const body = moves ? `${moves}\n\n${result}` : result;
  return `${tags}\n\n${body}\n`;
}

function safeFilenamePart(name: string): string {
  return name.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "player";
}

export function downloadPgn(white: string, black: string, pgn: string): void {
  const filename = `${safeFilenamePart(white)}-vs-${safeFilenamePart(black)}.pgn`;
  const blob = new Blob([pgn], { type: "application/x-chess-pgn" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
