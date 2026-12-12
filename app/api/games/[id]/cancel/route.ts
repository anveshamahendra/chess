import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { userRateLimit } from "@/lib/rateLimit";

// Cancel a game that is still waiting (creator only). Without this the
// `aborted` status in the schema was unreachable and abandoned waiting
// rooms piled up forever.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  if (!(await userRateLimit(user.id, "cancel-game", 20, 60_000))) {
    return NextResponse.json(
      { error: "Too many requests." },
      { status: 429, headers: { "Retry-After": "60" } },
    );
  }

  const db = createAdminClient() || supabase;

  const { data: updated, error } = await db
    .from("games")
    .update({ status: "aborted", ended_at: new Date().toISOString() })
    .eq("id", params.id)
    .eq("white_player_id", user.id)
    .eq("status", "waiting")
    .select()
    .maybeSingle();

  if (error) {
    console.error("cancel game failed", error);
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
  if (!updated) {
    return NextResponse.json({ error: "This game can no longer be cancelled." }, { status: 400 });
  }

  return NextResponse.json({ game: updated });
}
