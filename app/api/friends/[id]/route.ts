import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { userRateLimit } from "@/lib/rateLimit";

const ACTIONS = ["accept", "decline", "cancel", "remove"] as const;
type Action = (typeof ACTIONS)[number];

interface RequestRow {
  id: string;
  user_a: string;
  user_b: string;
  requested_by: string;
  status: string;
}

// accept/decline: the receiver answers a pending request (decline deletes it
// so they can simply be asked again later). cancel: the sender withdraws.
// remove: either side ends an accepted friendship.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  if (!(await userRateLimit(user.id, "friend-respond", 30, 60_000))) {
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
  const action = (body as { action?: unknown })?.action;
  if (typeof action !== "string" || !ACTIONS.includes(action as Action)) {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }
  const typedAction = action as Action;

  const db = createAdminClient() || supabase;
  const { data: row, error } = await db
    .from("friend_requests")
    .select("id, user_a, user_b, requested_by, status")
    .eq("id", params.id)
    .maybeSingle();
  if (error) {
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
  if (!row) return NextResponse.json({ error: "Request not found" }, { status: 404 });
  const request = row as RequestRow;

  const iAmSender = request.requested_by === user.id;
  const iAmReceiver = !iAmSender;
  const iAmInPair = request.user_a === user.id || request.user_b === user.id;

  const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

  // Every action (including accept/decline/cancel) requires being one of the
  // two people on the request — otherwise any user with the row's UUID could
  // force a friendship between two other accounts.
  if (!iAmInPair) return fail("Not your request.", 403);

  if (typedAction === "accept") {
    if (!iAmReceiver) return fail("Only the recipient can accept.", 403);
    if (request.status !== "pending") return fail("This request is no longer pending.", 400);
    const { error: updateError } = await db
      .from("friend_requests")
      .update({ status: "accepted" })
      .eq("id", request.id)
      .eq("status", "pending");
    if (updateError) return fail("Something went wrong. Try again.", 500);
    return NextResponse.json({ status: "friends" });
  }

  if (typedAction === "decline") {
    if (!iAmReceiver) return fail("Only the recipient can decline.", 403);
    if (request.status !== "pending") return fail("This request is no longer pending.", 400);
    const { error: deleteError } = await db.from("friend_requests").delete().eq("id", request.id);
    if (deleteError) return fail("Something went wrong. Try again.", 500);
    return NextResponse.json({ ok: true });
  }

  if (typedAction === "cancel") {
    if (!iAmSender) return fail("Only the sender can cancel.", 403);
    if (request.status !== "pending") return fail("This request is no longer pending.", 400);
    const { error: deleteError } = await db.from("friend_requests").delete().eq("id", request.id);
    if (deleteError) return fail("Something went wrong. Try again.", 500);
    return NextResponse.json({ ok: true });
  }

  // remove
  if (!iAmInPair) return fail("Not your request.", 403);
  if (request.status !== "accepted") return fail("You're not friends.", 400);
  const { error: deleteError } = await db.from("friend_requests").delete().eq("id", request.id);
  if (deleteError) return fail("Something went wrong. Try again.", 500);
  return NextResponse.json({ ok: true });
}
