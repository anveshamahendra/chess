import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { Chess } from "chess.js";
import { getGameStatus } from "@/lib/chess/engine";
import { userRateLimit } from "@/lib/rateLimit";

function dbError() {
  return NextResponse.json(
    { error: "Something went wrong saving your move. Try again." },
    { status: 500 },
  );
}

// Ratings must land exactly once per game. apply_elo_update is idempotent
// (migration 20261206), so a retry after a transient failure is safe.
async function applyElo(
  db: SupabaseClient,
  gameId: string,
  whiteScore: number,
) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { error } = await db.rpc("apply_elo_update", {
      p_game_id: gameId,
      p_white_score: whiteScore,
      p_black_score: 1 - whiteScore,
    });
    if (!error) return;
    console.error(`apply_elo_update failed (attempt ${attempt + 1})`, error);
  }
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = createClient();
  // Kick off body parsing while auth round-trips run; tolerate bad JSON.
  const bodyPromise = req.json().catch(() => null);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  if (!(await userRateLimit(user.id, "move", 60, 60_000))) {
    return NextResponse.json(
      { error: "You're moving too quickly." },
      { status: 429, headers: { "Retry-After": "60" } },
    );
  }

  const body = await bodyPromise;
  const from = typeof body?.from === "string" ? body.from : null;
  const to = typeof body?.to === "string" ? body.to : null;
  const promotion = typeof body?.promotion === "string" ? body.promotion : undefined;
  if (!from || !to) {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const db = createAdminClient() || supabase;

  const { data: game, error: fetchError } = await db
    .from("games")
    .select("*")
    .eq("id", params.id)
    .maybeSingle();
  if (fetchError) return dbError();
  if (!game || game.status !== "active") {
    return NextResponse.json({ error: "Game not active" }, { status: 400 });
  }

  const isWhite = game.white_player_id === user.id;
  const isBlack = game.black_player_id === user.id;
  if (!isWhite && !isBlack) {
    return NextResponse.json({ error: "Not a participant" }, { status: 403 });
  }

  // The 3-2-1 countdown is enforced here, not just in the UI.
  if (game.started_at && Date.now() < new Date(game.started_at).getTime()) {
    return NextResponse.json({ error: "Game hasn't started yet" }, { status: 400 });
  }

  // Replay the recorded move history so draw rules that depend on earlier
  // positions (threefold repetition) actually work — a Chess instance rebuilt
  // from the latest FEN alone can never see prior repeats. Falls back to the
  // stored FEN if the history and the FEN have diverged.
  const { data: historyRows, error: historyError } = await db
    .from("moves")
    .select("from_square, to_square")
    .eq("game_id", params.id)
    .order("move_number", { ascending: true });

  let chess: Chess | null = null;
  if (!historyError && historyRows) {
    try {
      const replayed = new Chess();
      for (const row of historyRows) {
        replayed.move({ from: row.from_square, to: row.to_square });
      }
      const expectedFen =
        game.fen_current === "start" ? new Chess().fen() : game.fen_current;
      if (replayed.fen() === expectedFen) chess = replayed;
    } catch {
      chess = null;
    }
  }
  if (!chess) {
    try {
      chess = new Chess(game.fen_current === "start" ? undefined : game.fen_current);
    } catch {
      return dbError();
    }
  }

  const now = Date.now();
  const lastMoveAt = game.last_move_at
    ? new Date(game.last_move_at).getTime()
    : new Date(game.started_at ?? game.created_at).getTime();
  const elapsedMs = Math.max(0, now - lastMoveAt);
  const incrementMs = (game.time_control_increment ?? 0) * 1000;

  // The clock only ever charges the side whose turn it is. If that side has
  // no time left, whoever is calling — the player to move themselves, or the
  // opponent claiming an abandoned game — wins on time.
  const sideToMoveIsWhite = chess.turn() === "w";
  const sideToMoveRemainingBefore = sideToMoveIsWhite
    ? game.white_time_remaining_ms
    : game.black_time_remaining_ms;

  if (sideToMoveRemainingBefore - elapsedMs <= 0) {
    // Timeout loss for the side to move, regardless of move legality.
    const result = sideToMoveIsWhite ? "0-1" : "1-0";
    const updatePayload = {
      status: "completed",
      result,
      result_reason: "timeout",
      ended_at: new Date().toISOString(),
      ...(sideToMoveIsWhite
        ? { white_time_remaining_ms: 0 }
        : { black_time_remaining_ms: 0 }),
    };
    // status guard: only the first completion wins, so Elo can't double-apply.
    const { data: updated, error } = await db
      .from("games")
      .update(updatePayload)
      .eq("id", params.id)
      .eq("status", "active")
      .select()
      .maybeSingle();
    if (error) return dbError();
    if (!updated) {
      return NextResponse.json({ error: "Game already ended" }, { status: 409 });
    }

    if (game.is_rated) {
      await applyElo(db, params.id, result === "1-0" ? 1 : 0);
    }

    return NextResponse.json({ error: "Time out", game: updated }, { status: 400 });
  }

  if (chess.turn() === "w" ? !isWhite : !isBlack) {
    return NextResponse.json({ error: "Not your turn" }, { status: 400 });
  }

  const moverRemainingAfterElapsed = sideToMoveRemainingBefore - elapsedMs;

  let move;
  try {
    move = chess.move({ from, to, promotion });
  } catch {
    return NextResponse.json({ error: "Illegal move" }, { status: 400 });
  }
  if (!move) return NextResponse.json({ error: "Illegal move" }, { status: 400 });

  const status = getGameStatus(chess);
  const moverRemainingAfter = moverRemainingAfterElapsed + incrementMs;

  const updatePayload: Record<string, unknown> = {
    fen_current: chess.fen(),
    pgn: chess.pgn(),
    last_move_at: new Date(now).toISOString(),
    draw_offered_by: null,
    ...(isWhite ? { white_time_remaining_ms: moverRemainingAfter } : { black_time_remaining_ms: moverRemainingAfter }),
  };

  if (status.over) {
    updatePayload.status = "completed";
    updatePayload.result = status.result;
    updatePayload.result_reason = status.reason;
    updatePayload.ended_at = new Date().toISOString();
  }

  // Insert the move first, then advance the game under a concurrency guard:
  // the update only matches if the game is still active AND still on the
  // position we validated against, so two simultaneous moves can't both land.
  const nextMoveNumber = (historyRows?.length ?? 0) + 1;
  const { error: insertError } = await db.from("moves").insert({
    game_id: params.id,
    move_number: nextMoveNumber,
    player_color: isWhite ? "white" : "black",
    san: move.san,
    from_square: move.from,
    to_square: move.to,
    fen_after: chess.fen(),
    time_taken_ms: elapsedMs,
  });

  if (insertError) {
    // Unique violation = a concurrent request already recorded this ply.
    if (insertError.code === "23505") {
      return NextResponse.json({ error: "Move already recorded" }, { status: 409 });
    }
    return dbError();
  }

  const { data: updated, error: updateError } = await db
    .from("games")
    .update(updatePayload)
    .eq("id", params.id)
    .eq("status", "active")
    .eq("fen_current", game.fen_current)
    .select()
    .maybeSingle();

  if (updateError || !updated) {
    // Compensate: pull the move back out so history never diverges from the board.
    await db
      .from("moves")
      .delete()
      .eq("game_id", params.id)
      .eq("move_number", nextMoveNumber);
    if (updateError) return dbError();
    return NextResponse.json(
      { error: "The position changed — try again." },
      { status: 409 },
    );
  }

  if (status.over && game.is_rated) {
    const whiteScore = status.result === "1-0" ? 1 : status.result === "0-1" ? 0 : 0.5;
    await applyElo(db, params.id, whiteScore);
  }

  return NextResponse.json({ game: updated, move });
}
