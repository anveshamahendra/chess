"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";

export interface GameRow {
  id: string;
  room_code: string;
  white_player_id: string | null;
  black_player_id: string | null;
  status: string;
  fen_current: string;
  pgn: string;
  white_time_remaining_ms: number;
  black_time_remaining_ms: number;
  result: string | null;
  result_reason: string | null;
  is_rated: boolean;
  time_control_minutes: number;
  time_control_increment: number;
  draw_offered_by: string | null;
  started_at: string | null;
  last_move_at: string | null;
  created_at: string;
  rematch_game_id: string | null;
  rematch_status: string | null;
  rematch_requested_by: string | null;
}

export interface MoveRow {
  id: string;
  game_id: string;
  move_number: number;
  player_color: string;
  san: string;
  fen_after: string;
  from_square: string;
  to_square: string;
  time_taken_ms: number | null;
  created_at: string;
}

export function useGameRealtime(gameId: string) {
  const [game, setGame] = useState<GameRow | null>(null);
  const [moves, setMoves] = useState<MoveRow[]>([]);
  const [loadedGameId, setLoadedGameId] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const supabase = createClient();
  const retryRef = useRef(0);
  const fetchSeq = useRef(0);
  const channelRef = useRef<RealtimeChannel | null>(null);

  const fetchInitial = useCallback(async () => {
    const seq = ++fetchSeq.current;
    if (!gameId) {
      setGame(null);
      setMoves([]);
      setLoadedGameId(null);
      setError(false);
      return;
    }
    const { data: gameData, error: gameErr } = await supabase
      .from("games")
      .select("*")
      .eq("id", gameId)
      .maybeSingle();
    if (seq !== fetchSeq.current) return;

    if (gameErr) {
      setError(true);
      return;
    }
    setError(false);
    setGame(gameData as GameRow | null);

    const { data: movesData } = await supabase
      .from("moves")
      .select("*")
      .eq("game_id", gameId)
      .order("move_number", { ascending: true });
    if (seq !== fetchSeq.current) return;
    setMoves((movesData as MoveRow[]) || []);
    setLoadedGameId(gameId);
  }, [gameId, supabase]);

  useEffect(() => {
    if (!gameId) return;
    fetchInitial();
  }, [gameId, fetchInitial]);

  // Apply a confirmed move/game snapshot directly (used both for the mover's
  // own HTTP response and fast Realtime broadcast frames so the opponent sees
  // moves in ~100ms without waiting on Postgres WAL replication).
  const applyRemoteMove = useCallback(
    (incomingGame: GameRow, incomingMove?: MoveRow | null) => {
      if (!incomingGame || incomingGame.id !== gameId) return;
      setGame((prev) => {
        if (!prev) return incomingGame;
        // Ignore stale broadcasts from earlier plies or after completion.
        if (prev.status === "completed" && incomingGame.status === "active") return prev;
        return incomingGame;
      });
      if (incomingMove) {
        setMoves((prev) => {
          if (
            prev.some(
              (m) =>
                m.id === incomingMove.id ||
                m.move_number === incomingMove.move_number
            )
          ) {
            return prev;
          }
          return [...prev, incomingMove].sort(
            (a, b) => a.move_number - b.move_number
          );
        });
      }
    },
    [gameId]
  );

  const broadcastMove = useCallback(
    (updatedGame: GameRow, moveRow?: MoveRow | null) => {
      const ch = channelRef.current;
      if (!ch) return;
      void ch.send({
        type: "broadcast",
        event: "move",
        payload: { game: updatedGame, move: moveRow ?? null },
      });
    },
    []
  );

  const broadcastSync = useCallback(() => {
    const ch = channelRef.current;
    if (!ch) return;
    void ch.send({
      type: "broadcast",
      event: "sync",
      payload: { at: Date.now() },
    });
  }, []);

  const canSubscribe = !!game && game.id === gameId;

  useEffect(() => {
    if (!gameId || !canSubscribe) return;

    const channel = supabase
      .channel(`game:${gameId}`, {
        config: { broadcast: { self: false } },
      })
      .on(
        "broadcast",
        { event: "move" },
        ({ payload }) => {
          const p = payload as { game?: GameRow; move?: MoveRow | null } | null;
          if (p?.game) applyRemoteMove(p.game, p.move);
        }
      )
      .on("broadcast", { event: "sync" }, () => {
        void fetchInitial();
      })
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "games", filter: `id=eq.${gameId}` },
        (payload) => setGame(payload.new as GameRow)
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "moves", filter: `game_id=eq.${gameId}` },
        (payload) => {
          const row = payload.new as MoveRow;
          setMoves((prev) =>
            prev.some((m) => m.id === row.id || m.move_number === row.move_number)
              ? prev
              : [...prev, row].sort((a, b) => a.move_number - b.move_number)
          );
        }
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          if (retryRef.current > 0) {
            retryRef.current = 0;
            fetchInitial();
          }
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          retryRef.current += 1;
        }
      });

    channelRef.current = channel;

    return () => {
      if (channelRef.current === channel) channelRef.current = null;
      supabase.removeChannel(channel);
    };
  }, [gameId, canSubscribe, supabase, fetchInitial, applyRemoteMove]);

  // Mobile background/foreground recovery + lightweight fallback sync while
  // waiting/active so a briefly paused mobile socket catches up right away.
  const gameStatus = game?.status;
  useEffect(() => {
    if (!gameId || !canSubscribe) return;
    if (gameStatus !== "waiting" && gameStatus !== "active") return;

    const onVisibility = () => {
      if (document.visibilityState === "visible") void fetchInitial();
    };
    document.addEventListener("visibilitychange", onVisibility);

    const poll = setInterval(() => {
      if (document.visibilityState === "visible") void fetchInitial();
    }, gameStatus === "waiting" ? 2500 : 4000);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      clearInterval(poll);
    };
  }, [gameId, canSubscribe, gameStatus, fetchInitial]);

  const loading = gameId !== "" && loadedGameId !== gameId && !error;

  return {
    game,
    moves,
    loading,
    error,
    refetch: fetchInitial,
    applyRemoteMove,
    broadcastMove,
    broadcastSync,
  };
}
