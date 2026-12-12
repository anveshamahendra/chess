import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { userRateLimit } from "@/lib/rateLimit";

// Send a chat message in a game you're playing. The row comes back so the
// sender can append it immediately; realtime (RLS-scoped to participants)
// delivers it to the opponent and the sender's own echo is deduped by id.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  if (!(await userRateLimit(user.id, "chat", 30, 60_000))) {
    return NextResponse.json(
      { error: "You're sending messages too quickly." },
      { status: 429, headers: { "Retry-After": "60" } },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  const text = String((body as { body?: unknown })?.body ?? "").trim();
  if (text.length < 1 || text.length > 300) {
    return NextResponse.json({ error: "Messages are 1–300 characters." }, { status: 400 });
  }

  const db = createAdminClient() || supabase;
  const { data: game, error: gameError } = await db
    .from("games")
    .select("id, white_player_id, black_player_id")
    .eq("id", params.id)
    .maybeSingle();
  if (gameError) {
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
  if (!game) return NextResponse.json({ error: "Game not found" }, { status: 404 });
  if (game.white_player_id !== user.id && game.black_player_id !== user.id) {
    return NextResponse.json({ error: "Only the players can chat." }, { status: 403 });
  }

  const { data: message, error: insertError } = await db
    .from("game_messages")
    .insert({ game_id: params.id, sender_id: user.id, body: text })
    .select("id, sender_id, body, created_at")
    .single();
  if (insertError || !message) {
    console.error("send message failed", insertError);
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }

  return NextResponse.json({ message });
}
