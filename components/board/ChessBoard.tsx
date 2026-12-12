"use client";

import { memo, useState, useMemo, useCallback, useRef, useEffect } from "react";
import { Square } from "chess.js";
import { getLegalMoves, createGame } from "@/lib/chess/engine";

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];
const RANKS = ["8", "7", "6", "5", "4", "3", "2", "1"];

export const PIECE_UNICODE: Record<string, string> = {
  wp: "♙", wn: "♘", wb: "♗", wr: "♖", wq: "♕", wk: "♔",
  bp: "♟", bn: "♞", bb: "♝", br: "♜", bq: "♛", bk: "♚",
};

const PIECE_NAMES: Record<string, string> = {
  p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king",
};

interface ChessBoardProps {
  fen: string;
  onMove: (from: Square, to: Square, promotion?: string) => void;
  orientation?: "white" | "black";
  lastMove?: { from: Square; to: Square } | null;
  interactive?: boolean;
}

function squareLabel(square: string, piece: { type: string; color: string } | null | undefined, turn: string): string {
  if (!piece) return `${square}, empty`;
  const color = piece.color === "w" ? "White" : "Black";
  const name = PIECE_NAMES[piece.type] ?? piece.type;
  return `${square}, ${color} ${name}`;
}

export const ChessBoard = memo(function ChessBoard({
  fen,
  onMove,
  orientation = "white",
  lastMove,
  interactive = true,
}: ChessBoardProps) {
  const [selected, setSelected] = useState<Square | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{ from: Square; to: Square } | null>(null);
  const [focusSquare, setFocusSquare] = useState<Square>("e2");
  const gridRef = useRef<HTMLDivElement>(null);
  const game = useMemo(() => createGame(fen), [fen]);

  const legalTargets = useMemo(() => {
    if (!selected) return [];
    return getLegalMoves(game, selected).map((m) => m.to);
  }, [selected, game]);

  const files = orientation === "white" ? FILES : [...FILES].reverse();
  const ranks = orientation === "white" ? RANKS : [...RANKS].reverse();

  // The promotion dialog has no default cancel path — Escape (and the
  // backdrop) should back out instead of forcing a choice.
  useEffect(() => {
    if (!pendingPromotion) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setPendingPromotion(null);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [pendingPromotion]);

  const activateSquare = useCallback(
    (square: Square) => {
      if (!interactive) return;

      if (selected) {
        if (legalTargets.includes(square)) {
          const selectedPiece = game.get(selected);
          const isPromotion =
            selectedPiece?.type === "p" &&
            ((selectedPiece.color === "w" && square[1] === "8") ||
              (selectedPiece.color === "b" && square[1] === "1"));
          if (isPromotion) {
            setPendingPromotion({ from: selected, to: square });
            setSelected(null);
            return;
          }
          onMove(selected, square);
          setSelected(null);
          return;
        }
        const piece = game.get(square);
        if (piece && piece.color === game.turn()) {
          setSelected(square);
          return;
        }
        setSelected(null);
        return;
      }

      const piece = game.get(square);
      if (piece && piece.color === game.turn()) {
        setSelected(square);
      }
    },
    [interactive, selected, legalTargets, game, onMove],
  );

  // Keyboard grid: arrows move focus, Enter/Space picks. Roving tabindex keeps
  // the board to a single tab stop instead of 64.
  const handleGridKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      let fi = files.indexOf(focusSquare[0] as (typeof FILES)[number]);
      let ri = ranks.indexOf(focusSquare[1]);
      if (fi < 0) fi = 0;
      if (ri < 0) ri = 0;

      let nextFi = fi;
      let nextRi = ri;
      switch (e.key) {
        case "ArrowLeft": nextFi = Math.max(0, fi - 1); break;
        case "ArrowRight": nextFi = Math.min(files.length - 1, fi + 1); break;
        case "ArrowUp": nextRi = Math.max(0, ri - 1); break;
        case "ArrowDown": nextRi = Math.min(ranks.length - 1, ri + 1); break;
        case "Enter":
        case " ":
          e.preventDefault();
          activateSquare(focusSquare);
          return;
        default:
          return;
      }
      e.preventDefault();
      const next = `${files[nextFi]}${ranks[nextRi]}` as Square;
      setFocusSquare(next);
      const el = gridRef.current?.querySelector<HTMLElement>(`[data-square="${next}"]`);
      el?.focus();
    },
    [files, ranks, focusSquare, activateSquare],
  );

  const inCheckSquare = useMemo(() => {
    if (!game.inCheck()) return null;
    const turn = game.turn();
    for (const rank of RANKS) {
      for (const file of FILES) {
        const sq = `${file}${rank}` as Square;
        const piece = game.get(sq);
        if (piece && piece.type === "k" && piece.color === turn) return sq;
      }
    }
    return null;
  }, [game]);

  return (
    <div className="relative w-[560px] max-w-full" style={{ containerType: "inline-size" }}>
      <div
        ref={gridRef}
        role="group"
        aria-label="Chessboard. Use arrow keys to move between squares, Enter to select."
        onKeyDown={handleGridKeyDown}
        // manipulation kills double-tap zoom on rapid tap-tap moves on phones.
        className="grid grid-cols-8 grid-rows-[repeat(8,minmax(0,1fr))] aspect-square w-full rounded-2xl overflow-hidden shadow-xl"
        style={{ touchAction: "manipulation" }}
      >
        {ranks.map((rank) =>
          files.map((file) => {
            const square = `${file}${rank}` as Square;
            const piece = game.get(square);
            const isLight = (FILES.indexOf(file) + RANKS.indexOf(rank)) % 2 === 0;
            const isSelected = selected === square;
            const isLegalTarget = legalTargets.includes(square);
            const isLastMove =
              lastMove && (lastMove.from === square || lastMove.to === square);
            const isCheck = inCheckSquare === square;
            const isEdgeFile = file === files[0];
            const isEdgeRank = rank === ranks[ranks.length - 1];
            const coordColor = isLight ? "var(--board-dark)" : "var(--board-light)";

            return (
              <div
                key={square}
                data-square={square}
                role="button"
                tabIndex={interactive && square === focusSquare ? 0 : -1}
                aria-label={squareLabel(square, piece, game.turn())}
                aria-pressed={isSelected}
                onClick={() => activateSquare(square)}
                className="relative flex items-center justify-center cursor-pointer select-none min-w-0 min-h-0 overflow-hidden focus-visible:z-30"
                style={{
                  backgroundColor: isLight ? "var(--board-light)" : "var(--board-dark)",
                  touchAction: "manipulation",
                }}
              >
                {isLastMove && <div className="absolute inset-0 bg-yellow-300/30" />}
                {isSelected && <div className="absolute inset-0 bg-blue-400/40" />}
                {isCheck && <div className="check-pulse" />}
                {isLegalTarget && !piece && (
                  <div className="absolute h-[2.6cqw] w-[2.6cqw] rounded-full bg-black/20 dark:bg-white/40" />
                )}
                {isLegalTarget && piece && (
                  <div
                    className="absolute inset-[12%] rounded-full border-black/20 dark:border-white/40"
                    style={{ borderWidth: "0.6cqw" }}
                  />
                )}
                {isEdgeFile && (
                  <span
                    className="absolute bottom-[2%] left-[8%] font-bold leading-none z-20 select-none"
                    style={{ color: coordColor, fontSize: "clamp(8px,1.8cqw,13px)" }}
                  >
                    {rank}
                  </span>
                )}
                {isEdgeRank && (
                  <span
                    className="absolute bottom-[2%] right-[8%] font-bold leading-none z-20 select-none"
                    style={{ color: coordColor, fontSize: "clamp(8px,1.8cqw,13px)" }}
                  >
                    {file}
                  </span>
                )}
                {piece && (
                  <span
                    className="relative z-10"
                    style={{
                      color: piece.color === "w" ? "var(--piece-white)" : "var(--piece-black)",
                      filter: "drop-shadow(0 2px 2px rgba(0,0,0,0.25))",
                      fontSize: "9cqw",
                      lineHeight: 1,
                    }}
                  >
                    {PIECE_UNICODE[`${piece.color}${piece.type}`]}
                  </span>
                )}
              </div>
            );
          })
        )}
      </div>

      {pendingPromotion && (
        <div
          className="absolute inset-0 z-20 flex items-center justify-center bg-black/50 rounded-2xl"
          onClick={() => setPendingPromotion(null)}
        >
          <div
            role="dialog"
            aria-label="Choose promotion piece"
            className="flex gap-2 bg-[#0a0a0a] rounded-2xl p-3"
            onClick={(e) => e.stopPropagation()}
          >
            {(["q", "r", "b", "n"] as const).map((p) => (
              <button
                key={p}
                aria-label={`Promote to ${PIECE_NAMES[p]}`}
                onClick={() => {
                  onMove(pendingPromotion.from, pendingPromotion.to, p);
                  setPendingPromotion(null);
                }}
                className="h-12 w-12 rounded-xl text-3xl flex items-center justify-center hover:brightness-95"
                style={{
                  backgroundColor: "var(--board-light)",
                  color: game.turn() === "w" ? "var(--piece-white)" : "var(--piece-black)",
                }}
              >
                {PIECE_UNICODE[`${game.turn()}${p}`]}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
});
