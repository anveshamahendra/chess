import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { userRateLimit } from "@/lib/rateLimit";
import { generateRoomCode } from "@/lib/roomCode";

// A queued row older than this without a heartbeat means the tab is gone.
const FRESH_MS = 60_000;
// Rows nobody has touched for this long are swept before popping.
const STALE_MS = 120_000;

function isInt(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

async function createMatchedGame(
  db: NonNullable<ReturnType<typeof createAdminClient>>,
  whiteId: string,
  blackId: string,
  minutes: number,
  increment: number,
  isRated: boolean
) {
  const startedAt = new Date(Date.now() + 3000).toISOString();
  let lastError: { message?: string; code?: string } | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, error } = await db
      .from("games")
      .insert({
        room_code: generateRoomCode(),
        white_player_id: whiteId,
        black_player_id: blackId,
        status: "active",
        is_rated: isRated,
        time_control_minutes: minutes,
        time_control_increment: increment,
        white_time_remaining_ms: minutes * 60000,
        black_time_remaining_ms: minutes * 60000,
        started_at: startedAt,
      })
      .select("id, room_code")
      .maybeSingle();
    if (!error && data) return { data, error: null };
    lastError = error;
    if (error?.code !== "23505") break; // not a unique clash — retrying won't help
  }
  return { data: null, error: lastError };
}

// One queue row per player. Each poll heartbeats the caller's row, then tries
// to pop the oldest fresh opponent on the same time control: claim their row
// first (so a concurrent poll can't pair them twice), create the game, hand
// both players their room code. The caller deletes their own row before
// popping — that's what stops A popping B while B is popping A into two
// separate games.
export async function POST(req: NextRequest) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  if (!(await userRateLimit(user.id, "matchmaking", 60, 60_000))) {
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
  const b = (body ?? {}) as { timeControlMinutes?: unknown; timeControlIncrement?: unknown; isRated?: unknown };
  const minutes = Math.round(Number(b.timeControlMinutes));
  const increment = Math.round(Number(b.timeControlIncrement));
  if (!isInt(minutes, 1, 180) || !isInt(increment, 0, 60)) {
    return NextResponse.json({ error: "Invalid time control." }, { status: 400 });
  }
  const isRated = typeof b.isRated === "boolean" ? b.isRated : true;

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "Matchmaking unavailable." }, { status: 500 });
  }
  const db = admin;
  const now = Date.now();

  const fail = (message: string, status = 500) => NextResponse.json({ error: message }, { status });

  // Hold on to my original join time so a requeue keeps my place in line.
  let preservedCreatedAt: string | null = null;

  // Consume an existing row first: if a poll already claimed it we're
  // matched and just need the room code; otherwise delete it before popping
  // (see the header comment). Two passes cover a claim landing between our
  // read and our delete — the second pass then consumes it instead.
  for (let pass = 0; pass < 2; pass++) {
    const { data: myRow, error: myError } = await db
      .from("matchmaking_queue")
      .select("*")
      .eq("player_id", user.id)
      .maybeSingle();
    if (myError) return fail("Something went wrong. Try again.");
    if (!myRow) break; // no row (yet) — queue fresh below

    if (myRow.claimed_game_id) {
      const { data: claimedGame } = await db
        .from("games")
        .select("room_code, status")
        .eq("id", myRow.claimed_game_id)
        .maybeSingle();
      await db.from("matchmaking_queue").delete().eq("player_id", user.id);
      if (claimedGame && claimedGame.status !== "aborted") {
        return NextResponse.json({ roomCode: claimedGame.room_code });
      }
      break; // the matched game is gone — queue fresh
    }

    preservedCreatedAt = myRow.created_at;
    const { data: deleted, error: deleteError } = await db
      .from("matchmaking_queue")
      .delete()
      .eq("player_id", user.id)
      .is("claimed_game_id", null)
      .select("player_id");
    if (deleteError) return fail("Something went wrong. Try again.");
    if (deleted?.length) break; // our row is gone — safe to pop
    // 0 rows: claimed (or re-inserted by a concurrent poll) — re-read.
  }

  // Try up to three candidates: each attempt can lose a claim race, which is
  // resolved by deleting the game we just made and moving to the next one.
  for (let attempt = 0; attempt < 3; attempt++) {
    // Sweep rows whose owner stopped polling (claimed or not — a matched
    // player who never came back would otherwise leak their row forever).
    await db
      .from("matchmaking_queue")
      .delete()
      .lt("updated_at", new Date(now - STALE_MS).toISOString());

    const { data: candidates, error: candidateError } = await db
      .from("matchmaking_queue")
      .select("player_id")
      .neq("player_id", user.id)
      .is("claimed_game_id", null)
      .gt("updated_at", new Date(now - FRESH_MS).toISOString())
      .eq("time_control_minutes", minutes)
      .eq("time_control_increment", increment)
      .eq("is_rated", isRated)
      .order("created_at", { ascending: true })
      .limit(1);
    if (candidateError) return fail("Something went wrong. Try again.");
    const candidate = candidates?.[0];
    if (!candidate) break;

    const iAmWhite = Math.random() < 0.5;
    const { data: game, error: gameError } = await createMatchedGame(
      db,
      iAmWhite ? user.id : candidate.player_id,
      iAmWhite ? candidate.player_id : user.id,
      minutes,
      increment,
      isRated
    );
    if (!game) {
      console.error("matchmaking game create failed", gameError);
      return fail("Could not start the game. Try again.");
    }

    const { data: claimed } = await db
      .from("matchmaking_queue")
      .update({ claimed_game_id: game.id })
      .eq("player_id", candidate.player_id)
      .is("claimed_game_id", null)
      .select("player_id");
    if (claimed?.length) {
      return NextResponse.json({ roomCode: game.room_code });
    }

    // They were claimed by another poll between select and update — undo and
    // look at the next candidate.
    await db.from("games").delete().eq("id", game.id).eq("status", "active");
  }

  // Nobody available (or every race was lost): queue up and let the client
  // keep polling.
  const { error: insertError } = await db.from("matchmaking_queue").insert({
    player_id: user.id,
    time_control_minutes: minutes,
    time_control_increment: increment,
    is_rated: isRated,
    created_at: preservedCreatedAt ?? new Date(now).toISOString(),
    updated_at: new Date(now).toISOString(),
  });
  if (insertError) {
    if (insertError.code === "23505") {
      // A concurrent poll of mine re-inserted the row first — treat it as a
      // heartbeat and report queued.
      await db
        .from("matchmaking_queue")
        .update({ updated_at: new Date(now).toISOString() })
        .eq("player_id", user.id)
        .is("claimed_game_id", null);
      return NextResponse.json({ queued: true });
    }
    console.error("matchmaking queue failed", insertError);
    return fail("Something went wrong. Try again.");
  }
  return NextResponse.json({ queued: true });
}

// Cancel matchmaking (and the tab-cleanup path when the player navigates
// away). Deleting a row that was already claimed is harmless: the game
// itself exists regardless.
export async function DELETE() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  if (!(await userRateLimit(user.id, "matchmaking-leave", 30, 60_000))) {
    return NextResponse.json(
      { error: "Too many requests." },
      { status: 429, headers: { "Retry-After": "60" } },
    );
  }

  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ error: "Matchmaking unavailable." }, { status: 500 });

  // If a match already claimed this player, a game exists with them seated —
  // a plain delete would strand the opponent in an active game until their
  // clock flags. Handle it: nobody has moved yet → abort the game cleanly;
  // moves already exist → hand the caller the room code so they play it out.
  const { data: myRow, error: rowError } = await admin
    .from("matchmaking_queue")
    .select("claimed_game_id")
    .eq("player_id", user.id)
    .maybeSingle();
  if (rowError) {
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
  if (myRow?.claimed_game_id) {
    const gameId = myRow.claimed_game_id;
    await admin.from("matchmaking_queue").delete().eq("player_id", user.id);

    const { count } = await admin
      .from("moves")
      .select("id", { count: "exact", head: true })
      .eq("game_id", gameId);
    if ((count ?? 0) === 0) {
      await admin.from("games").delete().eq("id", gameId).eq("status", "active");
      return NextResponse.json({ ok: true });
    }
    const { data: claimedGame } = await admin
      .from("games")
      .select("room_code, status")
      .eq("id", gameId)
      .maybeSingle();
    if (claimedGame && claimedGame.status === "active") {
      return NextResponse.json({ roomCode: claimedGame.room_code });
    }
    return NextResponse.json({ ok: true });
  }

  const { error } = await admin.from("matchmaking_queue").delete().eq("player_id", user.id);
  if (error) {
    console.error("matchmaking leave failed", error);
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
