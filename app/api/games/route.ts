import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { userRateLimit } from "@/lib/rateLimit";
import { generateRoomCode } from "@/lib/roomCode";

export async function POST(req: NextRequest) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  if (!(await userRateLimit(user.id, "create-game", 5, 60_000))) {
    return NextResponse.json(
      { error: "You're creating games too quickly." },
      { status: 429, headers: { "Retry-After": "60" } },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  const b = (body ?? {}) as {
    timeControlMinutes?: unknown;
    timeControlIncrement?: unknown;
    isRated?: unknown;
    inviteeId?: unknown;
  };

  // Clamp the time control: 0/negative minutes would instantly time out the
  // first mover, and huge values overflow Postgres integer columns.
  const minutes = Math.round(Number(b.timeControlMinutes ?? 10));
  const increment = Math.round(Number(b.timeControlIncrement ?? 0));
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 180) {
    return NextResponse.json({ error: "Time control must be 1–180 minutes." }, { status: 400 });
  }
  if (!Number.isFinite(increment) || increment < 0 || increment > 60) {
    return NextResponse.json({ error: "Increment must be 0–60 seconds." }, { status: 400 });
  }
  const isRated = typeof b.isRated === "boolean" ? b.isRated : true;

  // Friend challenge: restrict the waiting room to one specific player.
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  let inviteeId: string | null = null;
  if (b.inviteeId !== undefined && b.inviteeId !== null) {
    if (typeof b.inviteeId !== "string" || !UUID_RE.test(b.inviteeId) || b.inviteeId === user.id) {
      return NextResponse.json({ error: "Invalid invitee." }, { status: 400 });
    }
    inviteeId = b.inviteeId;
  }

  const db = createAdminClient() || supabase;

  // Room codes are random; retry a couple of times on the (rare) unique clash.
  let lastError: { message?: string; code?: string } | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, error } = await db
      .from("games")
      .insert({
        room_code: generateRoomCode(),
        white_player_id: user.id,
        invitee_id: inviteeId,
        status: "waiting",
        is_rated: isRated,
        time_control_minutes: minutes,
        time_control_increment: increment,
        white_time_remaining_ms: minutes * 60000,
        black_time_remaining_ms: minutes * 60000,
      })
      .select()
      .maybeSingle();

    if (!error) return NextResponse.json({ game: data });
    lastError = error;
    if (error.code !== "23505") break; // not a unique violation — retrying won't help
  }

  console.error("create game failed", lastError);
  return NextResponse.json(
    { error: "Could not create the game. Try again." },
    { status: 500 },
  );
}
