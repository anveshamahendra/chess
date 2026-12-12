import type { SupabaseClient } from "@supabase/supabase-js";

// Ratings must land exactly once per game. apply_elo_update is idempotent
// (migration 20261206_race_guards), so a retry after a transient failure is
// safe and a double call from racing completion paths is a no-op.
export async function applyElo(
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
