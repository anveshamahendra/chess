import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { userRateLimit } from "@/lib/rateLimit";

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  if (!(await userRateLimit(user.id, "resign", 20, 60_000))) {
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
  if (game.status !== "active") return NextResponse.json({ error: "Game not active" }, { status: 400 });

  const isWhite = game.white_player_id === user.id;
  const isBlack = game.black_player_id === user.id;
  if (!isWhite && !isBlack) return NextResponse.json({ error: "Not a participant" }, { status: 403 });

  const result = isWhite ? "0-1" : "1-0";

  // status guard: if a mating move or another resignation finished the game
  // first, this update matches 0 rows and no result (or Elo) is overwritten.
  const { data: updated, error } = await db
    .from("games")
    .update({
      status: "completed",
      result,
      result_reason: "resignation",
      ended_at: new Date().toISOString(),
    })
    .eq("id", params.id)
    .eq("status", "active")
    .select()
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
  if (!updated) {
    return NextResponse.json({ error: "Game already ended" }, { status: 409 });
  }

  if (game.is_rated) {
    const whiteScore = result === "1-0" ? 1 : 0;
    for (let attempt = 0; attempt < 2; attempt++) {
      const { error: eloError } = await db.rpc("apply_elo_update", {
        p_game_id: params.id,
        p_white_score: whiteScore,
        p_black_score: 1 - whiteScore,
      });
      if (!eloError) break;
      console.error(`apply_elo_update failed (attempt ${attempt + 1})`, eloError);
    }
  }

  return NextResponse.json({ game: updated });
}
