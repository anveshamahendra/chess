"use client";

import { memo, useState, useMemo, useCallback, useRef, useEffect } from "react";
import { Color, PieceSymbol, Square } from "chess.js";
import { getLegalMoves, createGame } from "@/lib/chess/engine";
import { useBoardTheme } from "@/hooks/useBoardTheme";
import { ChessPieceSvg } from "@/components/board/ChessPieceSvg";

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

interface DragState {
  from: Square;
  piece: { color: Color; type: PieceSymbol };
  startX: number;
  startY: number;
  x: number;
  y: number;
  active: boolean;
  squareSize: number;
  hoverSquare: Square | null;
}

function squareLabel(square: string, piece: { type: string; color: string } | null | undefined): string {
  if (!piece) return `${square}, empty`;
  const color = piece.color === "w" ? "White" : "Black";
  const name = PIECE_NAMES[piece.type] ?? piece.type;
  return `${square}, ${color} ${name}`;
}

function squareFromPoint(clientX: number, clientY: number): Square | null {
  if (typeof document === "undefined") return null;
  const el = document.elementFromPoint(clientX, clientY);
  const sqEl = el?.closest<HTMLElement>("[data-square]");
  const sq = sqEl?.dataset.square;
  return sq ? (sq as Square) : null;
}

export const ChessBoard = memo(function ChessBoard({
  fen,
  onMove,
  orientation = "white",
  lastMove,
  interactive = true,
}: ChessBoardProps) {
  const [selected, setSelected] = useState<Square | null>(null);
  const [markedSquares, setMarkedSquares] = useState<Set<Square>>(new Set());
  const [pendingPromotion, setPendingPromotion] = useState<{ from: Square; to: Square } | null>(null);
  const [focusSquare, setFocusSquare] = useState<Square>("e2");
  const [drag, setDrag] = useState<DragState | null>(null);

  const gridRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressClickRef = useRef(false);
  const { theme } = useBoardTheme();

  const game = useMemo(() => createGame(fen), [fen]);

  // Clear stale selection / drag when position changes or board locks
  useEffect(() => {
    setSelected(null);
    setDrag(null);
    dragRef.current = null;
  }, [fen, interactive]);

  const activeSource = drag?.active ? drag.from : selected;
  const legalTargets = useMemo(() => {
    if (!activeSource) return [];
    return getLegalMoves(game, activeSource).map((m) => m.to);
  }, [activeSource, game]);

  const files = orientation === "white" ? FILES : [...FILES].reverse();
  const ranks = orientation === "white" ? RANKS : [...RANKS].reverse();

  // Escape or backdrop click cancels a pending promotion choice.
  useEffect(() => {
    if (!pendingPromotion) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setPendingPromotion(null);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [pendingPromotion]);

  const tryExecuteMove = useCallback(
    (from: Square, to: Square) => {
      const selectedPiece = game.get(from);
      const isPromotion =
        selectedPiece?.type === "p" &&
        ((selectedPiece.color === "w" && to[1] === "8") ||
          (selectedPiece.color === "b" && to[1] === "1"));
      if (isPromotion) {
        setPendingPromotion({ from, to });
        setSelected(null);
        return;
      }
      onMove(from, to);
      setSelected(null);
      setMarkedSquares(new Set());
    },
    [game, onMove]
  );

  const activateSquare = useCallback(
    (square: Square) => {
      if (!interactive) return;
      if (markedSquares.size > 0) setMarkedSquares(new Set());

      if (selected) {
        if (legalTargets.includes(square)) {
          tryExecuteMove(selected, square);
          return;
        }
        const piece = game.get(square);
        if (piece && piece.color === game.turn() && square !== selected) {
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
    [interactive, selected, legalTargets, game, tryExecuteMove, markedSquares.size]
  );

  // Pointer-based drag-and-drop (works seamlessly for mouse and touch)
  const handleSquarePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, square: Square) => {
      if (!interactive) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;

      const piece = game.get(square);
      if (!piece || piece.color !== game.turn()) return;

      const rect = e.currentTarget.getBoundingClientRect();
      const initial: DragState = {
        from: square,
        piece: { color: piece.color, type: piece.type },
        startX: e.clientX,
        startY: e.clientY,
        x: e.clientX,
        y: e.clientY,
        active: false,
        squareSize: rect.width,
        hoverSquare: square,
      };
      dragRef.current = initial;
    },
    [interactive, game]
  );

  useEffect(() => {
    function onPointerMove(e: PointerEvent) {
      const current = dragRef.current;
      if (!current) return;

      const dx = e.clientX - current.startX;
      const dy = e.clientY - current.startY;
      const movedEnough = current.active || Math.hypot(dx, dy) > 5;
      if (!movedEnough) return;

      const hoverSquare = squareFromPoint(e.clientX, e.clientY);
      const next: DragState = {
        ...current,
        x: e.clientX,
        y: e.clientY,
        active: true,
        hoverSquare,
      };
      dragRef.current = next;
      setDrag(next);
      setSelected(current.from);
    }

    function onPointerUp(e: PointerEvent) {
      const current = dragRef.current;
      if (!current) return;
      dragRef.current = null;

      if (!current.active) {
        setDrag(null);
        return;
      }

      // Suppress the synthetic click right after a real drag drop.
      suppressClickRef.current = true;
      setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);

      const dropSquare = squareFromPoint(e.clientX, e.clientY);
      setDrag(null);

      if (dropSquare && dropSquare !== current.from) {
        const targets = getLegalMoves(game, current.from).map((m) => m.to);
        if (targets.includes(dropSquare)) {
          tryExecuteMove(current.from, dropSquare);
          return;
        }
      }
      // Dropped back on origin or invalid square — keep piece selected for click-to-move
      setSelected(current.from);
    }

    function onPointerCancel() {
      if (!dragRef.current) return;
      dragRef.current = null;
      setDrag(null);
    }

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
    };
  }, [game, tryExecuteMove]);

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
    [files, ranks, focusSquare, activateSquare]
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
        aria-label="Chessboard. Drag pieces or click squares to move. Use arrow keys and Enter for keyboard play."
        onKeyDown={handleGridKeyDown}
        onContextMenu={(e) => e.preventDefault()}
        className="grid grid-cols-8 grid-rows-[repeat(8,minmax(0,1fr))] aspect-square w-full rounded-2xl overflow-hidden shadow-2xl ring-1 ring-black/15 dark:ring-white/10"
        style={{ touchAction: drag?.active ? "none" : "manipulation" }}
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
            const isMarked = markedSquares.has(square);
            const isDragOrigin = drag?.active && drag.from === square;
            const isDragHoverTarget =
              drag?.active && drag.hoverSquare === square && isLegalTarget;
            const isEdgeFile = file === files[0];
            const isEdgeRank = rank === ranks[ranks.length - 1];
            const coordColor = isLight ? theme.dark : theme.light;

            return (
              <div
                key={square}
                data-square={square}
                role="button"
                tabIndex={interactive && square === focusSquare ? 0 : -1}
                aria-label={squareLabel(square, piece)}
                aria-pressed={isSelected}
                onPointerDown={(e) => handleSquarePointerDown(e, square)}
                onClick={() => {
                  if (suppressClickRef.current) return;
                  activateSquare(square);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMarkedSquares((prev) => {
                    const next = new Set(prev);
                    if (next.has(square)) next.delete(square);
                    else next.add(square);
                    return next;
                  });
                }}
                className="relative flex items-center justify-center cursor-pointer select-none min-w-0 min-h-0 overflow-hidden focus-visible:z-30"
                style={{
                  backgroundColor: isLight ? theme.light : theme.dark,
                  touchAction: drag?.active ? "none" : "manipulation",
                }}
              >
                {isLastMove && (
                  <div
                    className="absolute inset-0"
                    style={{
                      backgroundColor: isLight ? theme.lastMoveLight : theme.lastMoveDark,
                    }}
                  />
                )}
                {isSelected && (
                  <div className="absolute inset-0 bg-sky-400/35" />
                )}
                {isMarked && (
                  <div className="absolute inset-0 bg-[#eb6150]/65" />
                )}
                {isDragHoverTarget && (
                  <div className="absolute inset-0 ring-inset ring-4 ring-white/60 z-20" />
                )}
                {isCheck && <div className="check-pulse" />}
                {isLegalTarget && !piece && (
                  <div className="absolute h-[30%] w-[30%] rounded-full bg-black/20 pointer-events-none z-10" />
                )}
                {isLegalTarget && piece && (
                  <div
                    className="absolute inset-[7%] rounded-full border-black/25 pointer-events-none z-10"
                    style={{ borderWidth: "0.75cqw" }}
                  />
                )}
                {isEdgeFile && (
                  <span
                    className="absolute top-[4%] left-[6%] font-bold leading-none z-20 select-none pointer-events-none"
                    style={{ color: coordColor, fontSize: "clamp(9px,1.9cqw,13px)" }}
                  >
                    {rank}
                  </span>
                )}
                {isEdgeRank && (
                  <span
                    className="absolute bottom-[3%] right-[6%] font-bold leading-none z-20 select-none pointer-events-none"
                    style={{ color: coordColor, fontSize: "clamp(9px,1.9cqw,13px)" }}
                  >
                    {file}
                  </span>
                )}
                {piece && (
                  <div
                    className={`relative z-10 w-[86%] h-[86%] flex items-center justify-center pointer-events-none transition-transform duration-75 ${
                      isDragOrigin ? "opacity-25" : interactive && piece.color === game.turn() ? "cursor-grab" : ""
                    }`}
                  >
                    <ChessPieceSvg
                      color={piece.color}
                      type={piece.type}
                      className="w-full h-full"
                    />
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Floating piece following pointer during drag */}
      {drag?.active && (
        <div
          className="fixed pointer-events-none z-50"
          style={{
            left: drag.x,
            top: drag.y,
            width: drag.squareSize * 0.96,
            height: drag.squareSize * 0.96,
            transform: "translate(-50%, -50%) scale(1.08)",
          }}
        >
          <ChessPieceSvg
            color={drag.piece.color}
            type={drag.piece.type}
            className="w-full h-full"
          />
        </div>
      )}

      {pendingPromotion && (
        <div
          className="absolute inset-0 z-20 flex items-center justify-center bg-black/55 rounded-2xl backdrop-blur-[1px]"
          onClick={() => setPendingPromotion(null)}
        >
          <div
            role="dialog"
            aria-label="Choose promotion piece"
            className="flex gap-2 bg-[#141414] border border-white/15 rounded-2xl p-3 shadow-2xl"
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
                className="h-14 w-14 rounded-xl flex items-center justify-center hover:scale-105 transition-transform p-1.5"
                style={{
                  backgroundColor: theme.light,
                }}
              >
                <ChessPieceSvg color={game.turn()} type={p} className="w-full h-full" />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
});
