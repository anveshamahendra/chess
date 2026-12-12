import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkTimeout } from "@/lib/chess/timeout";
import { applyElo } from "@/lib/supabase/elo";
import { userRateLimit } from "@/lib/rateLimit";

// Clock watchdog. The move route only checks the clock when a move arrives,
// so a game where the side to move walks away would never end. Either
// participant calls this while the game is on screen; the server re-validates
// and only ever finishes a game whose side-to-move clock has really expired.
export async function POST(_req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  if (!(await userRateLimit(user.id, "flag", 30, 60_000))) {
    return NextResponse.json(
      { error: "Too many requests." },
      { status: 429, headers: { "Retry-After": "60" } },
    );
  }

  const db = createAdminClient() || supabase;

  const { data: game, error: fetchError } = await db
    .from("games")
    .select("*")
    .eq("id", params.id)
    .maybeSingle();
  if (fetchError) {
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
  if (!game) return NextResponse.json({ error: "Game not found" }, { status: 404 });

  const isWhite = game.white_player_id === user.id;
  const isBlack = game.black_player_id === user.id;
  if (!isWhite && !isBlack) return NextResponse.json({ error: "Not a participant" }, { status: 403 });

  // Idempotent: a finished (or not-yet-started) game is simply not timed out.
  if (game.status !== "active") {
    return NextResponse.json({ timedOut: false, game });
  }

  const timeout = checkTimeout(game, Date.now());
  if (!timeout.timedOut) {
    return NextResponse.json({ timedOut: false, game });
  }

  // status guard: only the first completion wins, so Elo can't double-apply.
  const { data: updated, error } = await db
    .from("games")
    .update({
      status: "completed",
      result: timeout.result,
      result_reason: "timeout",
      ended_at: new Date().toISOString(),
      ...(timeout.loser === "white"
        ? { white_time_remaining_ms: 0 }
        : { black_time_remaining_ms: 0 }),
    })
    .eq("id", params.id)
    .eq("status", "active")
    .select()
    .maybeSingle();
  if (error) {
    console.error("flag game failed", error);
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
  if (!updated) {
    // Someone else finished the game between our read and this update.
    return NextResponse.json({ timedOut: false, game });
  }

  if (game.is_rated) {
    await applyElo(db, params.id, timeout.result === "1-0" ? 1 : 0);
  }

  return NextResponse.json({ timedOut: true, game: updated });
}
