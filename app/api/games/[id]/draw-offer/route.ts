import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { applyElo } from "@/lib/supabase/elo";
import { userRateLimit } from "@/lib/rateLimit";

// action: "offer" | "accept" | "decline" | "withdraw"
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  if (!(await userRateLimit(user.id, "draw-offer", 20, 60_000))) {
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
  const action = (body as { action?: unknown })?.action;
  if (action !== "offer" && action !== "accept" && action !== "decline" && action !== "withdraw") {
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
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

  if (action === "offer") {
    if (game.draw_offered_by) {
      return NextResponse.json({ error: "A draw offer is already pending" }, { status: 400 });
    }
    // status + null-offer guards so a concurrent offer/ending can't clobber.
    const { data: updated, error } = await db
      .from("games")
      .update({ draw_offered_by: user.id })
      .eq("id", params.id)
      .eq("status", "active")
      .is("draw_offered_by", null)
      .select()
      .maybeSingle();
    if (error) {
      return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
    }
    if (!updated) {
      return NextResponse.json({ error: "A draw offer is already pending" }, { status: 409 });
    }
    return NextResponse.json({ game: updated });
  }

  if (action === "withdraw") {
    if (!game.draw_offered_by || game.draw_offered_by !== user.id) {
      return NextResponse.json({ error: "You have no active draw offer to withdraw" }, { status: 400 });
    }
    const { data: updated, error } = await db
      .from("games")
      .update({ draw_offered_by: null })
      .eq("id", params.id)
      .eq("status", "active")
      .eq("draw_offered_by", user.id)
      .select()
      .maybeSingle();
    if (error) {
      return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
    }
    if (!updated) {
      return NextResponse.json({ error: "The draw offer is no longer pending" }, { status: 409 });
    }
    return NextResponse.json({ game: updated });
  }

  if (action === "decline") {
    if (!game.draw_offered_by || game.draw_offered_by === user.id) {
      return NextResponse.json({ error: "No incoming draw offer to decline" }, { status: 400 });
    }
    const { data: updated, error } = await db
      .from("games")
      .update({ draw_offered_by: null })
      .eq("id", params.id)
      .eq("status", "active")
      .eq("draw_offered_by", game.draw_offered_by)
      .select()
      .maybeSingle();
    if (error) {
      return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
    }
    if (!updated) {
      return NextResponse.json({ error: "The draw offer is no longer pending" }, { status: 409 });
    }
    return NextResponse.json({ game: updated });
  }

  // accept
  if (!game.draw_offered_by || game.draw_offered_by === user.id) {
    return NextResponse.json({ error: "No draw offer to accept" }, { status: 400 });
  }
  // Guard on the exact offer we read so a withdraw/re-offer race can't be
  // accepted by mistake, and status so Elo can't double-apply.
  const { data: updated, error } = await db
    .from("games")
    .update({
      status: "completed",
      result: "1/2-1/2",
      result_reason: "draw_agreed",
      ended_at: new Date().toISOString(),
      draw_offered_by: null,
    })
    .eq("id", params.id)
    .eq("status", "active")
    .eq("draw_offered_by", game.draw_offered_by)
    .select()
    .maybeSingle();
  if (error) {
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
  if (!updated) {
    return NextResponse.json({ error: "The draw offer is no longer pending" }, { status: 409 });
  }

  if (game.is_rated) {
    await applyElo(db, params.id, 0.5);
  }

  return NextResponse.json({ game: updated });
}
