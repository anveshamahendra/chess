import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { ipRateLimit, userRateLimit } from "@/lib/rateLimit";

// Same alphabet as generateRoomCode() in lib/roomCode.ts.
const ROOM_CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;

// Invite links die: a waiting room nobody joined within a day is abandoned,
// and leaving it `waiting` forever means stale links can still be joined.
const WAITING_TTL_MS = 24 * 60 * 60 * 1000;

export async function GET(req: NextRequest, { params }: { params: { code: string } }) {
  const code = params.code.trim().toUpperCase();
  if (!ROOM_CODE_RE.test(code)) {
    return NextResponse.json({ error: "Game not found" }, { status: 404 });
  }

  // Room codes are a 32^6 space, so this endpoint is an existence oracle.
  // Without a cap it is trivially enumerable. Signed-in callers get a
  // per-user bucket — a shared carrier-NAT / venue-wifi IP shouldn't throttle
  // every player behind it.
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();

  const allowed = user
    ? await userRateLimit(user.id, "room-lookup", 30, 60_000)
    : await ipRateLimit(req, "room-lookup", 10, 60_000);
  if (!allowed) {
    return NextResponse.json(
      { error: "Too many attempts, try again shortly." },
      { status: 429, headers: { "Retry-After": "60" } },
    );
  }

  const admin = createAdminClient();
  const db = admin || supabase;

  const { data: game, error } = await db
    .from("games")
    .select("id, status, white_player_id, black_player_id, created_at")
    .eq("room_code", code)
    .maybeSingle();

  if (error || !game) {
    return NextResponse.json({ error: "Game not found" }, { status: 404 });
  }

  // Lazy sweep: abort expired waiting rooms on first touch. Only the
  // service-role client may write games (client DML is revoked), so without
  // the key the stale game simply stays visible as waiting.
  let status = game.status;
  if (
    admin &&
    status === "waiting" &&
    Date.now() - new Date(game.created_at).getTime() > WAITING_TTL_MS
  ) {
    const { data: aborted } = await admin
      .from("games")
      .update({ status: "aborted", ended_at: new Date().toISOString() })
      .eq("id", game.id)
      .eq("status", "waiting")
      .select("status")
      .maybeSingle();
    if (aborted) status = aborted.status;
  }

  const isParticipant =
    !!user && (game.white_player_id === user.id || game.black_player_id === user.id);

  // Only expose what the pre-join waiting room needs. The game id is a
  // capability for POST /api/games/:id/join, so signed-out visitors get the
  // status (to render the invite screen) but never the id.
  return NextResponse.json({
    ...(user ? { id: game.id } : {}),
    status,
    isParticipant,
  });
}
