import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { userRateLimit } from "@/lib/rateLimit";

const CLASSIFICATIONS = new Set(["best", "good", "inaccuracy", "mistake", "blunder"]);
const MAX_MOVES = 500;

interface AnalysisResult {
  moveId: string;
  evalCp: number | null;
  mateIn: number | null;
  bestMoveSan: string;
  classification: string;
}

function isIntOrNull(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isInteger(value));
}

// Store a completed Stockfish run for a game (replacing any previous run).
// Client DML on game_analysis is revoked, so the analysis page posts here.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  if (!(await userRateLimit(user.id, "save-analysis", 10, 60_000))) {
    return NextResponse.json(
      { error: "Too many requests." },
      { status: 429, headers: { "Retry-After": "60" } },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  const results = (body as { results?: unknown })?.results;
  if (!Array.isArray(results) || results.length === 0 || results.length > MAX_MOVES) {
    return NextResponse.json({ error: "Invalid analysis results" }, { status: 400 });
  }

  const rows: AnalysisResult[] = [];
  for (const entry of results as AnalysisResult[]) {
    if (
      !entry ||
      typeof entry.moveId !== "string" ||
      !CLASSIFICATIONS.has(entry.classification) ||
      !isIntOrNull(entry.evalCp) ||
      !isIntOrNull(entry.mateIn) ||
      typeof entry.bestMoveSan !== "string" ||
      entry.bestMoveSan.length > 32
    ) {
      return NextResponse.json({ error: "Invalid analysis results" }, { status: 400 });
    }
    rows.push(entry);
  }

  const db = createAdminClient() || supabase;

  const { data: game, error: fetchError } = await db
    .from("games")
    .select("id, white_player_id, black_player_id")
    .eq("id", params.id)
    .maybeSingle();
  if (fetchError) {
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
  if (!game) return NextResponse.json({ error: "Game not found" }, { status: 404 });
  if (game.white_player_id !== user.id && game.black_player_id !== user.id) {
    return NextResponse.json({ error: "Not a participant" }, { status: 403 });
  }

  // A finished run covers every move exactly once — anything else is a
  // partial or forged payload, so reject instead of storing a half truth.
  const { data: moveRows, error: movesError } = await db
    .from("moves")
    .select("id")
    .eq("game_id", params.id);
  if (movesError) {
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
  const moveIds = new Set((moveRows ?? []).map((m) => m.id as string));
  if (rows.length !== moveIds.size || rows.some((r) => !moveIds.has(r.moveId))) {
    return NextResponse.json({ error: "Analysis does not match this game's moves" }, { status: 400 });
  }

  // Replace semantics: re-analyzing overwrites the previous run.
  const { error: deleteError } = await db
    .from("game_analysis")
    .delete()
    .eq("game_id", params.id);
  if (deleteError) {
    console.error("clear old analysis failed", deleteError);
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }

  const { error: insertError } = await db.from("game_analysis").insert(
    rows.map((r) => ({
      game_id: params.id,
      move_id: r.moveId,
      eval_centipawns: r.evalCp,
      eval_mate_in: r.mateIn,
      classification: r.classification,
      best_move_san: r.bestMoveSan,
    }))
  );
  if (insertError) {
    console.error("save analysis failed", insertError);
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }

  return NextResponse.json({ count: rows.length });
}
