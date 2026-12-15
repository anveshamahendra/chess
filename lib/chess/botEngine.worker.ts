// Web Worker entry for the built-in minimax bot. Receives { id, fen,
// difficulty }, replies { id, move } or { id, error }. Imports from
// botSearch (not botEngine) so webpack doesn't create a circular worker chunk.

import { getBotMove, BotDifficulty } from "./botSearch";

export type BotWorkerRequest = {
  id: number;
  fen: string;
  difficulty: BotDifficulty;
};

export type BotWorkerResponse =
  | { id: number; move: { from: string; to: string; promotion?: string } | null }
  | { id: number; error: string };

const ctx = self as unknown as Worker;

ctx.onmessage = async (e: MessageEvent<BotWorkerRequest>) => {
  const { id, fen, difficulty } = e.data;
  try {
    const move = await getBotMove(fen, difficulty);
    ctx.postMessage({ id, move } satisfies BotWorkerResponse);
  } catch (err) {
    ctx.postMessage({
      id,
      error: err instanceof Error ? err.message : "Bot search failed",
    } satisfies BotWorkerResponse);
  }
};
