"use client";

import { useState, useCallback, useMemo } from "react";
import { Chess, Square } from "chess.js";
import { NavBar } from "@/components/nav/NavBar";
import { PillButton } from "@/components/ui/PillButton";
import { ChessBoard } from "@/components/board/ChessBoard";
import { BoardToolbar } from "@/components/board/BoardToolbar";
import { CapturedPieces } from "@/components/game/CapturedPieces";
import { MoveList } from "@/components/game/MoveList";
import { MoveHistoryNav } from "@/components/game/MoveHistoryNav";
import { Modal } from "@/components/ui/Modal";
import { MoveRow } from "@/hooks/useGameRealtime";
import { usePlyCursor } from "@/hooks/usePlyCursor";
import { useCapturedPieces } from "@/hooks/useCapturedPieces";
import { materialAdvantageFromFen } from "@/lib/chess/captured";
import { getGameStatus } from "@/lib/chess/engine";
import { playSound } from "@/lib/sounds";
import { RotateCcw, Undo2, Users, RefreshCw } from "lucide-react";

export default function PassAndPlayPage() {
  const [chess] = useState(() => new Chess());
  const [fen, setFen] = useState("start");
  const [moves, setMoves] = useState<MoveRow[]>([]);
  const [autoFlip, setAutoFlip] = useState(true);
  const [manualFlip, setManualFlip] = useState(false);
  const [gameOver, setGameOver] = useState<{ result: string; reason: string } | null>(null);
  const [showEndModal, setShowEndModal] = useState(false);

  const history = usePlyCursor(moves.length);
  const captured = useCapturedPieces(moves, history.cursor);

  const viewedMove = history.cursor > 0 ? (moves[history.cursor - 1] ?? null) : null;
  const viewFen = history.atLatest ? fen : viewedMove?.fen_after ?? "start";
  const material = useMemo(() => materialAdvantageFromFen(viewFen), [viewFen]);

  const lastMove = useMemo(() => {
    if (!viewedMove) return null;
    return {
      from: viewedMove.from_square as Square,
      to: viewedMove.to_square as Square,
    };
  }, [viewedMove]);

  const turn = useMemo(() => {
    try {
      const c = viewFen === "start" ? new Chess() : new Chess(viewFen);
      return { color: c.turn(), inCheck: c.inCheck() };
    } catch {
      return { color: "w" as const, inCheck: false };
    }
  }, [viewFen]);

  const baseOrientation = autoFlip ? (turn.color === "w" ? "white" : "black") : "white";
  const boardOrientation = manualFlip
    ? baseOrientation === "white"
      ? "black"
      : "white"
    : baseOrientation;

  const handleMove = useCallback(
    (from: Square, to: Square, promotion?: string) => {
      if (gameOver || !history.atLatest) return;
      try {
        const move = chess.move({ from, to, promotion: promotion ?? "q" });
        if (!move) return;
        const newFen = chess.fen();
        setFen(newFen);
        setMoves((prev) => [
          ...prev,
          {
            id: `local-${prev.length + 1}`,
            game_id: "local",
            move_number: prev.length + 1,
            player_color: move.color === "w" ? "white" : "black",
            san: move.san,
            from_square: move.from,
            to_square: move.to,
            fen_after: newFen,
            time_taken_ms: null,
            created_at: new Date().toISOString(),
          },
        ]);

        const status = getGameStatus(chess);
        if (status.over && status.result) {
          playSound("gameEnd");
          setGameOver({ result: status.result, reason: status.reason ?? "Game over" });
          setShowEndModal(true);
        } else if (chess.inCheck()) {
          playSound("check");
        } else if (move.captured) {
          playSound("capture");
        } else {
          playSound("move");
        }
      } catch {
        // Ignore illegal moves
      }
    },
    [chess, gameOver, history.atLatest]
  );

  const handleUndo = () => {
    if (moves.length === 0 || gameOver) return;
    chess.undo();
    setFen(chess.fen());
    setMoves((prev) => prev.slice(0, -1));
  };

  const handleReset = () => {
    chess.reset();
    setFen("start");
    setMoves([]);
    setGameOver(null);
    setShowEndModal(false);
    setManualFlip(false);
  };

  const topIsWhite = boardOrientation === "black";

  const renderBar = (side: "w" | "b", marginClass: string) => {
    const isWhite = side === "w";
    const isTurn = !gameOver && turn.color === side;
    const isCheck = isTurn && turn.inCheck;
    return (
      <div
        className={`w-full max-w-[560px] flex items-center justify-between bg-card rounded-2xl px-4 py-2.5 ${marginClass}`}
      >
        <div className="flex items-center gap-2">
          <span
            className={`h-3 w-3 rounded-full border border-white/20 ${
              isWhite ? "bg-white" : "bg-[#1a1a1a]"
            }`}
          />
          <span className="text-sm font-semibold text-white">
            {isWhite ? "White" : "Black"}
          </span>
          {isCheck && (
            <span className="text-[11px] font-semibold bg-[#ef4444]/20 text-[#ef4444] px-2 py-0.5 rounded-full">
              Check
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          <CapturedPieces pieces={captured[side]} advantage={material[side]} />
          {isTurn && (
            <span className="text-xs bg-[#22c55e]/20 text-[#22c55e] px-2.5 py-0.5 rounded-full font-medium">
              Turn
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-page">
      <NavBar />
      <div className="flex flex-col lg:flex-row items-start justify-center gap-6 px-4 py-6 max-w-6xl mx-auto">
        <div className="flex flex-col items-center w-full lg:w-auto">
          {renderBar(topIsWhite ? "w" : "b", "mb-3")}
          <ChessBoard
            fen={viewFen}
            onMove={handleMove}
            orientation={boardOrientation}
            interactive={!gameOver && history.atLatest}
            lastMove={lastMove}
          />
          {renderBar(topIsWhite ? "b" : "w", "mt-3")}
          <BoardToolbar
            flipped={boardOrientation === "black"}
            onFlip={() => setManualFlip((f) => !f)}
            className="mt-2"
          />
        </div>

        <div className="w-full max-w-sm flex flex-col gap-3">
          <div className="rounded-2xl bg-card px-4 py-3 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm text-white font-medium">
              <Users className="h-4 w-4 text-[#5b8def]" />
              Pass &amp; Play
            </div>
            <label className="flex items-center gap-2 text-xs text-[#a3a3a3] cursor-pointer">
              <span>Auto-flip</span>
              <input
                type="checkbox"
                checked={autoFlip}
                onChange={(e) => {
                  setAutoFlip(e.target.checked);
                  setManualFlip(false);
                }}
                className="h-4 w-4 accent-[#5b8def]"
              />
            </label>
          </div>

          <MoveList moves={moves} cursor={history.cursor} onSelect={history.goTo} />
          {moves.length > 0 && (
            <MoveHistoryNav
              cursor={history.cursor}
              count={moves.length}
              onGoTo={history.goTo}
              onStep={history.step}
            />
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleUndo}
              disabled={moves.length === 0 || !!gameOver}
              className="flex items-center justify-center gap-2 rounded-2xl bg-card py-3 text-sm font-medium text-white hover:bg-[#181818] disabled:opacity-40 transition-colors"
            >
              <Undo2 className="h-4 w-4" />
              Undo
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="flex items-center justify-center gap-2 rounded-2xl bg-card py-3 text-sm font-medium text-white hover:bg-[#181818] transition-colors"
            >
              <RotateCcw className="h-4 w-4" />
              New game
            </button>
          </div>
        </div>
      </div>

      <Modal open={showEndModal} onClose={() => setShowEndModal(false)}>
        <div className="text-center">
          <h2 className="text-3xl font-bold text-white lowercase mb-2">
            {gameOver?.result === "1-0"
              ? "white wins"
              : gameOver?.result === "0-1"
                ? "black wins"
                : "draw"}
          </h2>
          <p className="text-[#a3a3a3] text-sm mb-6">{gameOver?.reason}</p>
          <PillButton
            variant="primary"
            className="w-full flex items-center justify-center gap-2"
            onClick={handleReset}
          >
            <RefreshCw className="h-4 w-4" />
            Play again
          </PillButton>
        </div>
      </Modal>
    </div>
  );
}
