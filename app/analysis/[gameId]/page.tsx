"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { NavBar } from "@/components/nav/NavBar";
import { PillButton } from "@/components/ui/PillButton";
import { ChessBoard } from "@/components/board/ChessBoard";
import { BoardToolbar } from "@/components/board/BoardToolbar";
import { EvalBar } from "@/components/board/EvalBar";
import { CapturedPieces } from "@/components/game/CapturedPieces";
import { useAuth } from "@/hooks/useAuth";
import { useCapturedPieces } from "@/hooks/useCapturedPieces";
import { materialAdvantageFromFen } from "@/lib/chess/captured";
import { createClient } from "@/lib/supabase/client";
import { analyzeGame, MoveAnalysis, CLASSIFICATION_COLOR } from "@/lib/chess/analyzeGame";
import { EvalGraph } from "@/components/analysis/EvalGraph";
import { buildPgn, downloadPgn } from "@/lib/pgn";
import { botDisplayName } from "@/lib/botDifficulty";
import { cn } from "@/lib/utils";

interface MoveRow {
  id: string;
  move_number: number;
  player_color: string;
  san: string;
  fen_after: string;
}

interface GameRow {
  id: string;
  white_player_id: string | null;
  black_player_id: string | null;
  result: string | null;
  result_reason: string | null;
  pgn: string;
  bot_difficulty: string | null;
  time_control_minutes: number | null;
  time_control_increment: number | null;
}

const CLASSIFICATIONS = new Set<string>(["best", "good", "inaccuracy", "mistake", "blunder"]);

export default function AnalysisPage() {
  const { gameId } = useParams<{ gameId: string }>();
  const router = useRouter();
  const supabase = createClient();
  const { isAuthed, loading: authLoading } = useAuth();

  const [game, setGame] = useState<GameRow | null>(null);
  const [gameLoaded, setGameLoaded] = useState(false);
  const [moves, setMoves] = useState<MoveRow[]>([]);
  const [movesLoaded, setMovesLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [names, setNames] = useState<{ white: string; black: string }>({ white: "White", black: "Black" });
  const [cursor, setCursor] = useState(0); // 0 = start position
  const [analysis, setAnalysis] = useState<MoveAnalysis[] | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  // Higher depth = sharper but much slower in WASM; the pick only applies to
  // the next run, and saved runs restore regardless of their original depth.
  const [depth, setDepth] = useState(14);
  const [boardFlipped, setBoardFlipped] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const analyzingRef = useRef(false);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  // Arrow keys step through the game — the buttons advertise arrows, so the
  // keyboard should actually work.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "ArrowLeft") setCursor((c) => Math.max(0, c - 1));
      if (e.key === "ArrowRight") setCursor((c) => Math.min(moves.length, c + 1));
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [moves.length]);

  useEffect(() => {
    let active = true;
    // RLS only lets participants read the game; null means unknown id or
    // no access.
    setGameLoaded(false);
    setMovesLoaded(false);
    setLoadError(null);

    (async () => {
      try {
        const colsWithBot =
          "id, white_player_id, black_player_id, result, result_reason, pgn, bot_difficulty, time_control_minutes, time_control_increment";
        const colsBase =
          "id, white_player_id, black_player_id, result, result_reason, pgn, time_control_minutes, time_control_increment";
        let { data, error } = await supabase
          .from("games")
          .select(colsWithBot)
          .eq("id", gameId)
          .maybeSingle();
        if (error?.code === "42703") {
          ({ data, error } = await supabase
            .from("games")
            .select(colsBase)
            .eq("id", gameId)
            .maybeSingle());
        }
        if (error) throw error;
        if (active) setGame((data as GameRow) || null);
      } catch {
        if (active) setLoadError("Couldn't load this game. Check your connection and try again.");
      } finally {
        if (active) setGameLoaded(true);
      }
    })();

    (async () => {
      try {
        const { data, error } = await supabase
          .from("moves")
          .select("id, move_number, player_color, san, fen_after")
          .eq("game_id", gameId)
          .order("move_number", { ascending: true });
        if (error) throw error;
        if (active) setMoves((data as MoveRow[]) ?? []);
      } catch {
        if (active) setLoadError("Couldn't load this game's moves. Check your connection and try again.");
      } finally {
        if (active) setMovesLoaded(true);
      }
    })();

    return () => {
      active = false;
    };
  }, [gameId, supabase]);

  useEffect(() => {
    if (!game) return;
    async function loadNames() {
      // In vs-bot games the bot side has no profile — label it from the
      // stored difficulty instead of leaving a generic color name.
      let whiteName = botDisplayName(game?.bot_difficulty ?? null) ?? "White";
      let blackName = botDisplayName(game?.bot_difficulty ?? null) ?? "Black";
      if (game?.white_player_id) {
        const { data } = await supabase.from("profiles").select("username, display_name").eq("id", game.white_player_id).maybeSingle();
        if (data) whiteName = data.display_name ?? data.username;
      }
      if (game?.black_player_id) {
        const { data } = await supabase.from("profiles").select("username, display_name").eq("id", game.black_player_id).maybeSingle();
        if (data) blackName = data.display_name ?? data.username;
      }
      setNames({ white: whiteName, black: blackName });
    }
    loadNames();
  }, [game, supabase]);

  // Restore a previously saved run so revisiting this page skips the engine.
  useEffect(() => {
    if (!movesLoaded || moves.length === 0) return;
    let active = true;
    (async () => {
      try {
        const { data, error } = await supabase
          .from("game_analysis")
          .select("move_id, eval_centipawns, eval_mate_in, classification, best_move_san")
          .eq("game_id", gameId);
        if (error || !active || !data || data.length !== moves.length) return;
        const byId = new Map(data.map((r) => [r.move_id as string, r]));
        const restored: MoveAnalysis[] = [];
        for (const m of moves) {
          const r = byId.get(m.id);
          if (!r || typeof r.classification !== "string" || !CLASSIFICATIONS.has(r.classification)) {
            return; // Partial or unknown run — treat as absent.
          }
          restored.push({
            moveId: m.id,
            evalCp: (r.eval_centipawns as number | null) ?? null,
            mateIn: (r.eval_mate_in as number | null) ?? null,
            bestMoveSan: (r.best_move_san as string | null) ?? "",
            classification: r.classification as MoveAnalysis["classification"],
          });
        }
        // A run that just started would be clobbered by this restore.
        if (active && !analyzingRef.current) setAnalysis(restored);
      } catch {
        // No saved analysis — the Run button stays available.
      }
    })();
    return () => {
      active = false;
    };
  }, [movesLoaded, moves, gameId, supabase]);

  async function runAnalysis() {
    const controller = new AbortController();
    abortRef.current = controller;
    analyzingRef.current = true;
    setAnalyzing(true);
    setAnalysisError(null);
    setAnalysis(null);
    setProgress({ done: 0, total: moves.length });
    try {
      const result = await analyzeGame(
        moves.map((m) => ({ id: m.id, fen_after: m.fen_after })),
        {
          depth,
          signal: controller.signal,
          onProgress: (done, total) => setProgress({ done, total }),
          onUpdate: (partial) => setAnalysis(partial),
        }
      );
      setAnalysis(result);
      // Persist through the API (client DML on game_analysis is revoked);
      // failing to save is non-fatal — the result still shows for this visit.
      fetch(`/api/games/${gameId}/analysis`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ results: result }),
      })
        .then((res) => {
          if (!res.ok) console.warn("could not save analysis", res.status);
        })
        .catch(() => {});
    } catch (err) {
      if (!(err instanceof Error && err.name === "AbortError")) {
        setAnalysisError(
          "The chess engine couldn't start. Try again — if it keeps failing, your browser may not support WebAssembly."
        );
      }
    } finally {
      analyzingRef.current = false;
      setAnalyzing(false);
      setProgress(null);
    }
  }

  const currentFen = cursor === 0 ? "start" : moves[cursor - 1]?.fen_after ?? "start";
  const currentAnalysis = cursor > 0 ? analysis?.[cursor - 1] : null;
  const captured = useCapturedPieces(moves, cursor);
  const material = useMemo(() => materialAdvantageFromFen(currentFen), [currentFen]);

  if (!gameLoaded || authLoading) {
    return (
      <div className="min-h-screen bg-page">
        <NavBar />
        <div className="px-4 py-10 text-center text-gray-500 dark:text-gray-400">Loading…</div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-screen bg-page">
        <NavBar />
        <div className="px-4 py-10 text-center">
          <p className="text-gray-600 dark:text-gray-400 mb-4">{loadError}</p>
          <PillButton variant="secondary" onClick={() => window.location.reload()}>
            Retry
          </PillButton>
        </div>
      </div>
    );
  }

  if (!game) {
    // RLS returns no row for unknown ids and for games you're not in.
    const signedOut = !isAuthed;
    return (
      <div className="min-h-screen bg-page">
        <NavBar />
        <div className="px-4 py-10 text-center">
          <p className="text-gray-600 dark:text-gray-400 mb-4">
            {signedOut ? "Sign in to view this game." : "This game isn't available to you."}
          </p>
          <PillButton
            variant="secondary"
            onClick={() => router.push(signedOut ? "/sign-in" : "/")}
          >
            {signedOut ? "Sign in" : "Back home"}
          </PillButton>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-page">
      <NavBar />
      <div className="px-4 md:px-8 py-8">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-8">
          <div>
            <h1 className="text-3xl font-bold lowercase text-[#0a0a0a] dark:text-[#f5f5f5] mb-1">analysis</h1>
            <p className="text-gray-500 dark:text-gray-400">
              {names.white} vs {names.black}
              {game?.result ? ` · ${game.result}${game.result_reason ? ` (${game.result_reason})` : ""}` : ""}
            </p>
          </div>
          {game.pgn.trim() && (
            <PillButton
              variant="secondary"
              className="!px-4 !py-2 text-sm"
              onClick={() =>
                downloadPgn(
                  names.white,
                  names.black,
                  buildPgn({
                    white: names.white,
                    black: names.black,
                    result: game.result,
                    movesPgn: game.pgn,
                    timeControlMinutes: game.time_control_minutes,
                    timeControlIncrement: game.time_control_increment,
                  }),
                )
              }
            >
              Download PGN
            </PillButton>
          )}
        </div>

        <div className="flex flex-col lg:flex-row items-start justify-center gap-6">
          <div className="flex flex-col items-center w-full lg:w-auto">
            <div className="flex w-full lg:w-auto items-stretch gap-3">
              {analysis && (
                <EvalBar
                  evalCp={currentAnalysis?.evalCp ?? 0}
                  mateIn={currentAnalysis?.mateIn ?? null}
                  flipped={boardFlipped}
                />
              )}
              <ChessBoard
                fen={currentFen}
                onMove={() => {}}
                orientation={boardFlipped ? "black" : "white"}
                interactive={false}
              />
            </div>
            <BoardToolbar
              flipped={boardFlipped}
              onFlip={() => setBoardFlipped((f) => !f)}
              className="mt-2"
            />
          </div>

          <div className="w-full max-w-sm flex flex-col gap-3">
            {/* Players, in the order they sit on the board */}
            <div className="rounded-2xl bg-card overflow-hidden">
              <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                <span className="text-sm font-medium text-white truncate">
                  {boardFlipped ? names.white : names.black}
                </span>
                <CapturedPieces
                  pieces={boardFlipped ? captured.w : captured.b}
                  advantage={boardFlipped ? material.w : material.b}
                />
              </div>
              <div className="h-px bg-white/5" />
              <div className="flex items-center justify-between gap-3 px-4 py-2.5">
                <span className="text-sm font-medium text-white truncate">
                  {boardFlipped ? names.black : names.white}
                </span>
                <CapturedPieces
                  pieces={boardFlipped ? captured.b : captured.w}
                  advantage={boardFlipped ? material.b : material.w}
                />
              </div>
            </div>

            <div className="flex gap-2">
              <PillButton variant="secondary" className="!px-4" onClick={() => setCursor((c) => Math.max(0, c - 1))}>
                ←
              </PillButton>
              <PillButton
                variant="secondary"
                className="!px-4"
                onClick={() => setCursor((c) => Math.min(moves.length, c + 1))}
              >
                →
              </PillButton>
              {!analysis || analyzing ? (
                <PillButton
                  variant="primary"
                  className="flex-1"
                  onClick={runAnalysis}
                  disabled={analyzing || !movesLoaded || moves.length === 0}
                >
                  {analyzing
                    ? `Analyzing… ${progress?.done ?? 0}/${progress?.total ?? moves.length}`
                    : "Run analysis"}
                </PillButton>
              ) : (
                <PillButton variant="secondary" className="flex-1" onClick={runAnalysis}>
                  Re-run
                </PillButton>
              )}
            </div>

            <div className="flex items-center justify-between rounded-2xl bg-card px-4 py-2.5">
              <label htmlFor="engine-depth" className="text-xs text-[#a3a3a3]">
                Engine depth
              </label>
              <select
                id="engine-depth"
                value={depth}
                onChange={(e) => setDepth(Number(e.target.value))}
                disabled={analyzing}
                className="bg-white/5 rounded-lg px-2 py-1 text-white text-xs outline-none disabled:opacity-50"
              >
                {[12, 14, 16, 18].map((d) => (
                  <option key={d} value={d} className="bg-card text-white">
                    {d}
                    {d === 14 ? " (default)" : ""}
                  </option>
                ))}
              </select>
            </div>

            {analysis && (
              <EvalGraph analysis={analysis} cursor={cursor} onSeek={setCursor} />
            )}

            {movesLoaded && moves.length === 0 && !loadError && (
              <p className="text-[#a3a3a3] text-sm">This game has no moves to analyze.</p>
            )}

            {analysisError && <p className="text-[#ef4444] text-sm">{analysisError}</p>}

            <div className="rounded-2xl bg-card p-4 max-h-80 overflow-y-auto">
              <p className="text-[#a3a3a3] text-sm mb-3">Moves</p>
              <div className="space-y-1">
                {moves.map((m, i) => {
                  const a = analysis?.[i];
                  return (
                    <button
                      key={m.id}
                      onClick={() => setCursor(i + 1)}
                      className={cn(
                        "w-full flex items-center justify-between px-2 py-3 rounded-lg text-left text-[15px] transition-colors",
                        cursor === i + 1 ? "bg-white/10" : "hover:bg-white/5"
                      )}
                    >
                      <span className="text-white">
                        {m.player_color === "white" ? `${m.move_number}. ` : ""}
                        {m.san}
                      </span>
                      {a && (
                        <span
                          className="text-xs font-medium capitalize"
                          style={{ color: CLASSIFICATION_COLOR[a.classification] }}
                        >
                          {a.classification}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
