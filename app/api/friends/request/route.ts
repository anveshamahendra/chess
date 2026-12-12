import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { userRateLimit } from "@/lib/rateLimit";

// Matches profiles_username_format in schema.sql.
const USERNAME_RE = /^[a-z0-9_]{3,20}$/;

interface PairRow {
  id: string;
  user_a: string;
  user_b: string;
  requested_by: string;
  status: string;
}

function pairOf(me: string, them: string): [string, string] {
  return me < them ? [me, them] : [them, me];
}

// Send a friend request by username. A request back at someone who already
// asked you becomes a friendship immediately (mutual request), and a
// declined pair can simply be asked again.
export async function POST(req: NextRequest) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  if (!(await userRateLimit(user.id, "friend-request", 10, 60_000))) {
    return NextResponse.json(
      { error: "Too many requests. Try again shortly." },
      { status: 429, headers: { "Retry-After": "60" } },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  const username = String((body as { username?: unknown })?.username ?? "")
    .trim()
    .toLowerCase();
  if (!USERNAME_RE.test(username)) {
    return NextResponse.json({ error: "Enter a valid username (3–20 letters, numbers, _)." }, { status: 400 });
  }

  const db = createAdminClient() || supabase;

  const { data: target, error: targetError } = await db
    .from("profiles")
    .select("id")
    .eq("username", username)
    .maybeSingle();
  if (targetError) {
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
  if (!target) {
    return NextResponse.json({ error: "No player with that username." }, { status: 404 });
  }
  if (target.id === user.id) {
    return NextResponse.json({ error: "You can't friend yourself." }, { status: 400 });
  }

  const [userA, userB] = pairOf(user.id, target.id);
  const { data: existing, error: pairError } = await db
    .from("friend_requests")
    .select("id, user_a, user_b, requested_by, status")
    .eq("user_a", userA)
    .eq("user_b", userB)
    .maybeSingle();
  if (pairError) {
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }

  if (existing) {
    const row = existing as PairRow;
    if (row.status === "accepted") {
      return NextResponse.json({ error: "You're already friends." }, { status: 400 });
    }
    if (row.requested_by === user.id) {
      return NextResponse.json({ error: "Request already sent." }, { status: 400 });
    }
    // They asked first and you're asking back — that's a match.
    const { error: acceptError } = await db
      .from("friend_requests")
      .update({ status: "accepted" })
      .eq("id", row.id)
      .eq("status", "pending");
    if (acceptError) {
      return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
    }
    return NextResponse.json({ status: "friends" });
  }

  const { error: insertError } = await db.from("friend_requests").insert({
    user_a: userA,
    user_b: userB,
    requested_by: user.id,
    status: "pending",
  });
  if (insertError) {
    console.error("friend request failed", insertError);
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
  return NextResponse.json({ status: "pending" });
}
