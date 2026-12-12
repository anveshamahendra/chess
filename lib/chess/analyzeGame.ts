import { Chess } from "chess.js";
import { evaluatePosition } from "./stockfishWorker";

export interface MoveAnalysis {
  moveId: string;
  evalCp: number | null;
  mateIn: number | null;
  bestMoveSan: string;
  classification: "best" | "good" | "inaccuracy" | "mistake" | "blunder";
}

export interface AnalyzeOptions {
  onProgress?: (done: number, total: number) => void;
  onUpdate?: (results: MoveAnalysis[]) => void;
  signal?: AbortSignal;
}

const START_FEN = new Chess().fen();

function classify(swing: number): MoveAnalysis["classification"] {
  if (swing < 20) return "best";
  if (swing < 50) return "good";
  if (swing < 100) return "inaccuracy";
  if (swing < 200) return "mistake";
  return "blunder";
}

function chessFen(fen: string): string {
  return fen === "start" ? START_FEN : fen;
}

// The engine answers in UCI ("e2e4"); the analysis table and any future UI
// want SAN ("e4"), which only exists in the position *before* the move.
function uciToSan(uci: string, fenBefore: string): string {
  if (!uci || uci.length < 4) return uci;
  try {
    const chess = new Chess(fenBefore === "start" ? undefined : fenBefore);
    const move = chess.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci[4],
    });
    return move?.san ?? uci;
  } catch {
    return uci;
  }
}

// UCI scores are from the side to move's perspective; flip to white's so
// consecutive positions are comparable and the eval bar points the right way.
function toWhitePerspective(
  fen: string,
  evalCp: number | null,
  mateIn: number | null
): { whiteCp: number | null; whiteMate: number | null } {
  const sign = fen.split(" ")[1] === "b" ? -1 : 1;
  return {
    whiteCp: evalCp === null ? null : evalCp * sign,
    whiteMate: mateIn === null ? null : mateIn * sign,
  };
}

export async function analyzeGame(
  moves: { id: string; fen_after: string }[],
  options: AnalyzeOptions = {}
): Promise<MoveAnalysis[]> {
  const { onProgress, onUpdate, signal } = options;
  const results: MoveAnalysis[] = [];

  // Baseline: evaluate the starting position once. Its eval replaces the old
  // assumed-zero baseline, and its best move is the best try for move 1.
  const start = await evaluatePosition(START_FEN, 14, signal);
  const startPerspective = toWhitePerspective(START_FEN, start.evalCp, start.mateIn);
  let previousEval =
    startPerspective.whiteCp ?? (startPerspective.whiteMate ? startPerspective.whiteMate * 1000 : 0);
  // Best move for the player about to move, computed from the position
  // before that move: the start eval seeds move 1, and each iteration's
  // "best reply" seeds the next move.
  let pendingBestSan = uciToSan(start.bestMove, "start");

  for (let i = 0; i < moves.length; i++) {
    if (signal?.aborted) {
      const err = new Error("Analysis cancelled");
      err.name = "AbortError";
      throw err;
    }

    const move = moves[i];
    const { evalCp, mateIn, bestMove } = await evaluatePosition(
      chessFen(move.fen_after),
      14,
      signal
    );
    const { whiteCp, whiteMate } = toWhitePerspective(move.fen_after, evalCp, mateIn);

    const currentEval = whiteCp ?? (whiteMate ? whiteMate * 1000 : previousEval);
    const swing = Math.abs(currentEval - previousEval);

    results.push({
      moveId: move.id,
      evalCp: whiteCp,
      mateIn: whiteMate,
      bestMoveSan: pendingBestSan,
      classification: classify(swing),
    });

    previousEval = currentEval;
    // The reply to the played move is the best move for the next player,
    // evaluated in the position that player will face.
    pendingBestSan = uciToSan(bestMove, move.fen_after);
    onProgress?.(i + 1, moves.length);
    onUpdate?.(results.slice());
  }

  return results;
}
