import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { generateRoomCode } from "@/lib/roomCode";
import { userRateLimit } from "@/lib/rateLimit";

// action: "offer" | "accept" | "decline"
//
// Rematch runs on the finished game's row: offer creates the follow-up game
// (colors swapped, same settings) and points the old row at it, accept flips
// rematch_status to "accepted" so both clients navigate over the realtime
// UPDATE they already receive, decline/withdraw clears the deal.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  if (!(await userRateLimit(user.id, "rematch", 20, 60_000))) {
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
  if (action !== "offer" && action !== "accept" && action !== "decline") {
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

  const isWhite = game.white_player_id === user.id;
  const isBlack = game.black_player_id === user.id;
  if (!isWhite && !isBlack) return NextResponse.json({ error: "Not a participant" }, { status: 403 });
  if (game.status !== "completed") {
    return NextResponse.json({ error: "Rematch is only available after a finished game." }, { status: 400 });
  }

  const opponentId = isWhite ? game.black_player_id : game.white_player_id;

  if (action === "offer") {
    if (game.rematch_status) {
      return NextResponse.json({ error: "A rematch is already arranged." }, { status: 409 });
    }
    if (!opponentId) {
      return NextResponse.json({ error: "This game had no opponent to rematch." }, { status: 400 });
    }

    // Create the follow-up game first so the old row only ever points at a
    // game that exists. Colors are swapped relative to the finished game.
    const minutes = game.time_control_minutes ?? 10;
    let newGame: { id: string; room_code: string } | null = null;
    let lastError: { message?: string; code?: string } | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data, error } = await db
        .from("games")
        .insert({
          room_code: generateRoomCode(),
          white_player_id: opponentId,
          black_player_id: user.id,
          status: "active",
          is_rated: game.is_rated,
          time_control_minutes: minutes,
          time_control_increment: game.time_control_increment ?? 0,
          white_time_remaining_ms: minutes * 60000,
          black_time_remaining_ms: minutes * 60000,
          started_at: new Date(Date.now() + 3000).toISOString(),
        })
        .select("id, room_code")
        .maybeSingle();
      if (!error && data) {
        newGame = data;
        break;
      }
      lastError = error;
      if (error?.code !== "23505") break; // not a unique violation — retrying won't help
    }
    if (!newGame) {
      console.error("rematch create game failed", lastError);
      return NextResponse.json({ error: "Could not start the rematch. Try again." }, { status: 500 });
    }

    // Claim the deal: only one offer can win, so two simultaneous offers
    // can't create two rematch games.
    const { data: updated, error } = await db
      .from("games")
      .update({
        rematch_game_id: newGame.id,
        rematch_status: "pending",
        rematch_requested_by: user.id,
      })
      .eq("id", params.id)
      .eq("status", "completed")
      .is("rematch_status", null)
      .select()
      .maybeSingle();
    if (error || !updated) {
      // Lost the race (or the row changed) — remove the game nobody will join.
      await db.from("games").delete().eq("id", newGame.id).eq("status", "active");
      if (error) {
        console.error("rematch claim failed", error);
        return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
      }
      return NextResponse.json({ error: "A rematch is already pending." }, { status: 409 });
    }

    return NextResponse.json({ game: updated, roomCode: newGame.room_code });
  }

  if (action === "accept") {
    if (game.rematch_status !== "pending" || !game.rematch_game_id) {
      return NextResponse.json({ error: "No rematch to accept" }, { status: 400 });
    }
    if (game.rematch_requested_by === user.id) {
      return NextResponse.json({ error: "Waiting for your opponent to accept." }, { status: 400 });
    }

    // The follow-up game was created when the offer went out — its clock
    // would otherwise start counting from that moment (last_move_at is null,
    // so timeouts measure from started_at). Reset it here, at accept time.
    const { error: clockError } = await db
      .from("games")
      .update({ started_at: new Date(Date.now() + 3000).toISOString() })
      .eq("id", game.rematch_game_id)
      .eq("status", "active");
    if (clockError) {
      return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
    }

    // Guard on the exact offer we read so a withdraw/re-offer race can't be
    // accepted by mistake.
    const { data: updated, error } = await db
      .from("games")
      .update({ rematch_status: "accepted" })
      .eq("id", params.id)
      .eq("status", "completed")
      .eq("rematch_status", "pending")
      .eq("rematch_game_id", game.rematch_game_id)
      .eq("rematch_requested_by", game.rematch_requested_by)
      .select()
      .maybeSingle();
    if (error) {
      return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
    }
    if (!updated) {
      return NextResponse.json({ error: "The rematch is no longer available." }, { status: 409 });
    }

    const { data: newGame } = await db
      .from("games")
      .select("room_code")
      .eq("id", game.rematch_game_id)
      .maybeSingle();

    return NextResponse.json({ game: updated, roomCode: newGame?.room_code ?? null });
  }

  // decline — the offerer withdraws, the opponent declines; either clears it.
  if (!game.rematch_status || !game.rematch_game_id) {
    return NextResponse.json({ error: "No rematch to decline" }, { status: 400 });
  }
  const { data: updated, error } = await db
    .from("games")
    .update({
      rematch_status: null,
      rematch_game_id: null,
      rematch_requested_by: null,
    })
    .eq("id", params.id)
    .eq("status", "completed")
    .eq("rematch_status", "pending")
    .eq("rematch_game_id", game.rematch_game_id)
    .select()
    .maybeSingle();
  if (error) {
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
  if (!updated) {
    return NextResponse.json({ error: "The rematch is no longer pending." }, { status: 409 });
  }

  // The follow-up game created at offer time is now dead — remove it so it
  // doesn't sit in "Live now" on /watch as an active game nobody will play.
  await db.from("games").delete().eq("id", game.rematch_game_id).eq("status", "active");

  return NextResponse.json({ game: updated });
}
