"use client";

import { useEffect, useState, useCallback, useRef } from "react";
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
  // Monotonic sequence: a fetch started for a previous gameId that resolves
  // late must not write its state (it would strand `loading` forever by
  // resetting loadedGameId to the old id).
  const fetchSeq = useRef(0);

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
    if (seq !== fetchSeq.current) return; // superseded by a newer fetch

    if (gameErr) {
      // Transient/network failure — surface it as retryable instead of the
      // permanent "not available" screen an RLS denial produces.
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
    if (seq !== fetchSeq.current) return; // superseded while loading moves
    setMoves((movesData as MoveRow[]) || []);
    setLoadedGameId(gameId);
  }, [gameId, supabase]);

  useEffect(() => {
    if (!gameId) return;
    fetchInitial();
  }, [gameId, fetchInitial]);

  // Only subscribe once the initial read succeeded: RLS only lets
  // participants read the game, so a null result means subscribing would be
  // pointless — and after joining we want a channel authorized as a
  // participant.
  const canSubscribe = !!game && game.id === gameId;

  useEffect(() => {
    if (!gameId || !canSubscribe) return;

    const channel = supabase
      .channel(`game:${gameId}`)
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
          // A replayed event (or one arriving after the initial fetch already
          // included it) must not duplicate the ply in the move list.
          setMoves((prev) =>
            prev.some((m) => m.id === row.id) ? prev : [...prev, row]
          );
        }
      )
      .on("presence", { event: "sync" }, () => {})
      .subscribe((status) => {
        // If the socket drops, Supabase resubscribes on its own — but any
        // events missed meanwhile are gone. Refetch once per reconnect so a
        // dropped frame can't freeze the board until a manual reload.
        if (status === "SUBSCRIBED") {
          if (retryRef.current > 0) {
            retryRef.current = 0;
            fetchInitial();
          }
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          retryRef.current += 1;
        }
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [gameId, canSubscribe, supabase, fetchInitial]);

  // Derived synchronously so a gameId change never presents stale data as
  // loaded (no flash of the wrong screen between renders).
  const loading = gameId !== "" && loadedGameId !== gameId && !error;

  return { game, moves, loading, error, refetch: fetchInitial };
}
