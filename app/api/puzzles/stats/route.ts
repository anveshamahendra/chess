import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { userRateLimit } from "@/lib/rateLimit";

interface PuzzleStatsBody {
  rating: number;
  solved: number;
  failed: number;
  streak: number;
  bestStreak: number;
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 10_000_000;
}

function fromRow(row: Record<string, number>) {
  return {
    rating: row.rating,
    solved: row.solved,
    failed: row.failed,
    streak: row.streak,
    bestStreak: row.best_streak,
  };
}

// GET returns the caller's saved stats, or null when the account has no row
// yet — the client then seeds the row from any localStorage progress.
export async function GET() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const { data, error } = await supabase
    .from("puzzle_stats")
    .select("rating, solved, failed, streak, best_streak")
    .eq("player_id", user.id)
    .maybeSingle();
  if (error) {
    if (error.code === "PGRST205" || error.code === "42P01") {
      return NextResponse.json({ stats: null, localOnly: true });
    }
    console.error("load puzzle stats failed", error);
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
  return NextResponse.json({ stats: data ? fromRow(data) : null });
}

// Full-state save (last write wins), mirroring what localStorage did — the
// client computes the deltas, this route only validates and upserts.
export async function POST(req: NextRequest) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  if (!(await userRateLimit(user.id, "puzzle-stats", 60, 60_000))) {
    return NextResponse.json(
      { error: "Too many requests." },
      { status: 429, headers: { "Retry-After": "60" } },
    );
  }

  let body: Partial<PuzzleStatsBody>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const { rating, solved, failed, streak, bestStreak } = body ?? {};
  if (
    typeof rating !== "number" ||
    !Number.isInteger(rating) ||
    rating < 400 ||
    rating > 4000 ||
    !isCount(solved) ||
    !isCount(failed) ||
    !isCount(streak) ||
    !isCount(bestStreak)
  ) {
    return NextResponse.json({ error: "Invalid stats" }, { status: 400 });
  }

  const db = createAdminClient() || supabase;
  const { data, error } = await db
    .from("puzzle_stats")
    .upsert(
      {
        player_id: user.id,
        rating,
        solved,
        failed,
        streak,
        best_streak: bestStreak,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "player_id" },
    )
    .select("rating, solved, failed, streak, best_streak")
    .single();
  if (error || !data) {
    if (error?.code === "PGRST205" || error?.code === "42P01") {
      return NextResponse.json({
        stats: { rating, solved, failed, streak, bestStreak },
        localOnly: true,
      });
    }
    console.error("save puzzle stats failed", error);
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }

  return NextResponse.json({ stats: fromRow(data) });
}
