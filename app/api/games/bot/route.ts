import { NextRequest, NextResponse } from "next/server";
import { Chess } from "chess.js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { userRateLimit } from "@/lib/rateLimit";
import { BOT_DIFFICULTY_IDS } from "@/lib/botDifficulty";

const RESULTS = new Set(["1-0", "0-1", "1/2-1/2"]);
const SQUARE = /^[a-h][1-8]$/;
const MAX_MOVES = 500;

interface BotMove {
  moveNumber: number;
  playerColor: string;
  san: string;
  from: string;
  to: string;
  fenAfter: string;
  timeTakenMs: number | null;
}

function isInt(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

// Save a finished vs-bot game in one shot: the game row plus every move.
// Bot play is fully client-side, so this is the only write path for it and
// the replay below is what keeps fabricated games out of the database.
export async function POST(req: NextRequest) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  if (!(await userRateLimit(user.id, "save-bot-game", 30, 60_000))) {
    return NextResponse.json(
      { error: "Too many requests." },
      { status: 429, headers: { "Retry-After": "60" } },
    );
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const difficulty = body?.difficulty;
  const playerColor = body?.playerColor;
  const minutes = body?.timeControlMinutes;
  const increment = body?.timeControlIncrement ?? 0;
  const playerTimeMs = body?.playerTimeMs;
  const botTimeMs = body?.botTimeMs;
  const result = body?.result;
  const resultReason = body?.resultReason;
  const startedAtRaw = body?.startedAt;
  const moves: BotMove[] = Array.isArray(body?.moves) ? body.moves : [];

  if (!BOT_DIFFICULTY_IDS.includes(difficulty)) {
    return NextResponse.json({ error: "Invalid difficulty" }, { status: 400 });
  }
  if (playerColor !== "white" && playerColor !== "black") {
    return NextResponse.json({ error: "Invalid color" }, { status: 400 });
  }
  if (!isInt(minutes, 0, 180)) {
    return NextResponse.json({ error: "Invalid time control" }, { status: 400 });
  }
  if (!isInt(increment, 0, 60)) {
    return NextResponse.json({ error: "Invalid increment" }, { status: 400 });
  }
  // Final clock times are optional (older clients don't send them) but must
  // be sane integers when present.
  if (playerTimeMs !== undefined && !isInt(playerTimeMs, 0, 86_400_000)) {
    return NextResponse.json({ error: "Invalid clock" }, { status: 400 });
  }
  if (botTimeMs !== undefined && !isInt(botTimeMs, 0, 86_400_000)) {
    return NextResponse.json({ error: "Invalid clock" }, { status: 400 });
  }
  if (!RESULTS.has(result)) {
    return NextResponse.json({ error: "Invalid result" }, { status: 400 });
  }
  if (typeof resultReason !== "string" || resultReason.length > 64) {
    return NextResponse.json({ error: "Invalid result reason" }, { status: 400 });
  }
  // A game finished before any move (resign/flag on move one) is legitimate,
  // but with no moves to verify, the only provable outcome is the player's
  // own loss by resignation or time out — never a win or a draw.
  if (moves.length === 0) {
    const playerLost = playerColor === "white" ? result === "0-1" : result === "1-0";
    const allowedReason = /^(resignation|time out)$/i.test(resultReason);
    if (!playerLost || !allowedReason) {
      return NextResponse.json({ error: "Invalid result" }, { status: 400 });
    }
  }
  if (moves.length > MAX_MOVES) {
    return NextResponse.json({ error: "Invalid moves" }, { status: 400 });
  }

  let startedAt: Date | null = null;
  if (startedAtRaw !== undefined && startedAtRaw !== null) {
    startedAt = new Date(String(startedAtRaw));
    const age = Date.now() - startedAt.getTime();
    if (Number.isNaN(startedAt.getTime()) || age > 24 * 3600_000 || age < -5 * 60_000) {
      return NextResponse.json({ error: "Invalid start time" }, { status: 400 });
    }
  }

  // Replay the game with chess.js: every move must be legal in sequence and
  // land exactly on the FEN the client claims. If the replayed position is
  // actually over, its result must match the claimed one — games that end by
  // resignation or flag are accepted as-is because the position stays open.
  const chess = new Chess();
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    if (
      !m ||
      m.moveNumber !== i + 1 ||
      (m.playerColor !== "white" && m.playerColor !== "black") ||
      (m.moveNumber % 2 === 1) !== (m.playerColor === "white") ||
      typeof m.san !== "string" ||
      m.san.length < 1 ||
      m.san.length > 10 ||
      typeof m.from !== "string" ||
      !SQUARE.test(m.from) ||
      typeof m.to !== "string" ||
      !SQUARE.test(m.to) ||
      typeof m.fenAfter !== "string" ||
      m.fenAfter.length > 100 ||
      (m.timeTakenMs !== null && !isInt(m.timeTakenMs, 0, 3_600_000))
    ) {
      return NextResponse.json({ error: "Invalid moves" }, { status: 400 });
    }
    try {
      const played = chess.move(m.san);
      if (!played) {
        return NextResponse.json({ error: "Illegal move in game" }, { status: 400 });
      }
    } catch {
      return NextResponse.json({ error: "Illegal move in game" }, { status: 400 });
    }
    if (chess.fen() !== m.fenAfter) {
      return NextResponse.json({ error: "Move FEN mismatch" }, { status: 400 });
    }
  }

  if (chess.isCheckmate()) {
    const derived = chess.turn() === "w" ? "0-1" : "1-0";
    if (derived !== result) {
      return NextResponse.json({ error: "Result does not match final position" }, { status: 400 });
    }
  } else if (chess.isDraw() && result !== "1/2-1/2") {
    return NextResponse.json({ error: "Result does not match final position" }, { status: 400 });
  }

  const db = createAdminClient() || supabase;
  const now = new Date().toISOString();
  const { data: game, error: gameError } = await db
    .from("games")
    .insert({
      // BOT prefix can never collide with a typed six-letter human room code.
      room_code: `BOT${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
      white_player_id: playerColor === "white" ? user.id : null,
      black_player_id: playerColor === "black" ? user.id : null,
      status: "completed",
      result,
      result_reason: resultReason,
      is_rated: false,
      time_control_minutes: minutes,
      time_control_increment: increment,
      // Timed games keep their final clock so a replay in the play page shows
      // the real finish; casual games leave the clocks null.
      ...(minutes > 0 &&
      isInt(playerTimeMs, 0, 86_400_000) &&
      isInt(botTimeMs, 0, 86_400_000)
        ? playerColor === "white"
          ? { white_time_remaining_ms: playerTimeMs, black_time_remaining_ms: botTimeMs }
          : { white_time_remaining_ms: botTimeMs, black_time_remaining_ms: playerTimeMs }
        : {}),
      fen_current: chess.fen(),
      pgn: chess.pgn(),
      bot_difficulty: difficulty,
      started_at: startedAt?.toISOString() ?? now,
      ended_at: now,
    })
    .select("id")
    .single();
  if (gameError || !game) {
    console.error("save bot game failed", gameError);
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }

  const { error: movesError } = await db
    .from("moves")
    .insert(
    moves.map((m) => ({
      game_id: game.id,
      move_number: m.moveNumber,
      player_color: m.playerColor,
      san: m.san,
      from_square: m.from,
      to_square: m.to,
      fen_after: m.fenAfter,
      time_taken_ms: m.timeTakenMs,
    })),
  );
  if (movesError) {
    console.error("save bot moves failed", movesError);
    // The game row without moves would show up as an empty finished game —
    // roll it back so the user can just retry.
    await db.from("games").delete().eq("id", game.id);
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }

  return NextResponse.json({ gameId: game.id });
}
