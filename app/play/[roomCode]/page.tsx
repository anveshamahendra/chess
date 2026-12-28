"use client";

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import { Square } from "chess.js";
import { motion } from "framer-motion";
import { NavBar } from "@/components/nav/NavBar";
import { PillButton } from "@/components/ui/PillButton";
import { ChessBoard } from "@/components/board/ChessBoard";
import { BoardToolbar } from "@/components/board/BoardToolbar";
import { ClockDisplay } from "@/components/game/ClockDisplay";
import { MoveList } from "@/components/game/MoveList";
import { MoveHistoryNav } from "@/components/game/MoveHistoryNav";
import { GameControls } from "@/components/game/GameControls";
import { GameEndModal } from "@/components/game/GameEndModal";
import { GameChat } from "@/components/game/GameChat";
import { DrawOfferBanner } from "@/components/game/DrawOfferBanner";
import { RematchBanner } from "@/components/game/RematchBanner";
import { useGameRealtime } from "@/hooks/useGameRealtime";
import { usePlyCursor } from "@/hooks/usePlyCursor";
import { useCapturedPieces } from "@/hooks/useCapturedPieces";
import { materialAdvantageFromFen } from "@/lib/chess/captured";
import { useAuth } from "@/hooks/useAuth";
import { playSound } from "@/lib/sounds";
import { createGame } from "@/lib/chess/engine";
import { formatTimeControl } from "@/lib/timeControl";
import { createClient } from "@/lib/supabase/client";
import { Eye, Share2, Copy } from "lucide-react";

interface RoomLookup {
  // Absent for signed-out visitors: the API withholds the game id until the
  // caller is authenticated, so it can't be used as a pre-auth join token.
  id?: string;
  status: string;
  isParticipant: boolean;
}

export default function PlayRoomPage() {
  const { roomCode } = useParams<{ roomCode: string }>();
  const { user, isAuthed, loading: authLoading } = useAuth();
  const router = useRouter();

  const [lookup, setLookup] = useState<RoomLookup | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [showEndModal, setShowEndModal] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [countdownSecs, setCountdownSecs] = useState(0);
  const [copiedKind, setCopiedKind] = useState<"code" | "link" | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [rematchBusy, setRematchBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [boardFlipped, setBoardFlipped] = useState(false);
  const lastFlagAtRef = useRef(0);
  const flagInFlightRef = useRef(false);
  // Board position applied locally the instant a move is clicked; kept until
  // the server/realtime update confirms it, so the piece never waits on the
  // network. Cleared on rejection (rollback) or when fen_current catches up.
  const [optimistic, setOptimistic] = useState<{
    fen: string;
    lastMove: { from: Square; to: Square };
    baseFen: string;
    san: string;
  } | null>(null);

  // Transient notice for rejected actions (rate limits, illegal moves, …).
  useEffect(() => {
    if (!actionError) return;
    const timer = setTimeout(() => setActionError(null), 4000);
    return () => clearTimeout(timer);
  }, [actionError]);

  const reportActionError = useCallback(async (res: Response) => {
    if (res.status === 429) {
      setActionError("Slow down — try again in a moment.");
      return;
    }
    try {
      const body = await res.json();
      setActionError(body.error ?? "Something went wrong.");
    } catch {
      setActionError("Something went wrong.");
    }
  }, []);

  // Resolve room code -> game id. RLS only lets participants read games, so
  // invitees (who aren't participants yet) resolve the code server-side.
  // Signed-out visitors get the status but no id, so wait for auth to settle
  // and re-run once we know who is asking.
  useEffect(() => {
    if (!roomCode || authLoading) return;
    let cancelled = false;
    const cleanCode = roomCode.trim().toUpperCase();
    fetch(`/api/games/lookup/${encodeURIComponent(cleanCode)}`)
      .then(async (res) => {
        if (cancelled) return;
        if (res.status === 404) {
          setLookupError("Game not found. Double check the link.");
          return;
        }
        if (!res.ok) {
          setLookupError("Could not load this game. Try again.");
          return;
        }
        setLookup((await res.json()) as RoomLookup);
      })
      .catch(() => {
        if (!cancelled) setLookupError("Could not load this game. Try again.");
      });
    return () => {
      cancelled = true;
    };
  }, [roomCode, authLoading, user?.id]);

  const gameId = lookup?.id ?? "";
  const {
    game,
    moves,
    loading: gameLoading,
    error: gameError,
    refetch,
    applyRemoteMove,
    broadcastMove,
    broadcastSync,
  } = useGameRealtime(gameId);
  const history = usePlyCursor(moves.length);

  // Player display names for the clock labels (display_name is primary,
  // falls back to the username, then to You/Opponent while loading).
  const supabase = createClient();
  const [playerNames, setPlayerNames] = useState<{ white: string; black: string } | null>(null);

  useEffect(() => {
    if (!game?.white_player_id && !game?.black_player_id) return;
    let cancelled = false;
    (async () => {
      const [white, black] = await Promise.all(
        [game?.white_player_id, game?.black_player_id].map((id) =>
          id
            ? supabase.from("profiles").select("username, display_name").eq("id", id).maybeSingle()
            : Promise.resolve({ data: null as any })
        )
      );
      if (cancelled) return;
      setPlayerNames({
        white: white.data ? white.data.display_name ?? white.data.username : "White",
        black: black.data ? black.data.display_name ?? black.data.username : "Black",
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [game?.white_player_id, game?.black_player_id, supabase]);

  useEffect(() => {
    if (game?.status === "completed") setShowEndModal(true);
  }, [game?.status]);

  // Only beep for a move that actually arrived while the page was open —
  // keying off `moves.length` alone also fired on the initial fetch, so
  // simply reloading a game played the last move's sound again.
  useEffect(() => {
    if (moves.length === 0) return;
    const last = moves[moves.length - 1];
    const ageMs = Date.now() - new Date(last.created_at).getTime();
    if (ageMs < 2000) {
      playSound(last.san.includes("x") ? "capture" : last.san.includes("+") ? "check" : "move");
    }
  }, [moves]);

  // Pre-game countdown: started_at is written by the join route as
  // "now + 3s", so every client derives the same deadline and ticks down to
  // it. Reloading mid-game finds started_at in the past -> no countdown.
  const countdownEndMs =
    game?.status === "active" && game.started_at
      ? new Date(game.started_at).getTime()
      : null;

  useEffect(() => {
    if (countdownEndMs === null) {
      setCountdownSecs(0);
      return;
    }
    const tick = () => {
      const remaining = countdownEndMs - Date.now();
      setCountdownSecs(remaining > 0 ? Math.ceil(remaining / 1000) : 0);
      return remaining;
    };
    if (tick() <= 0) return;
    const id = setInterval(tick, 100);
    return () => clearInterval(id);
  }, [countdownEndMs]);

  useEffect(() => {
    if (countdownSecs > 0) playSound("notify");
  }, [countdownSecs]);

  const isWhite = game?.white_player_id === user?.id;
  const isBlack = game?.black_player_id === user?.id;
  const isParticipant = isWhite || isBlack;
  const gameStatus = game?.status;

  // Clock watchdog: only hits the server when the active clock reaches <= 0ms
  // (with a 15s safety fallback for minor client/server drift) so it flags
  // within ~1s of timeout without wasting rate-limit calls mid-game.
  const flagFen = game?.fen_current;
  const flagWhiteMs = game?.white_time_remaining_ms;
  const flagBlackMs = game?.black_time_remaining_ms;
  const flagLastMoveAt = game?.last_move_at;
  const flagStartedAt = game?.started_at;
  useEffect(() => {
    if (!gameId || gameStatus !== "active" || !isParticipant || countdownSecs > 0) return;

    const estimateRemainingMs = () => {
      if (flagWhiteMs == null || flagBlackMs == null) return Infinity;
      let turnIsWhite = true;
      try {
        turnIsWhite = createGame(flagFen === "start" ? undefined : flagFen).turn() === "w";
      } catch {
        return Infinity;
      }
      const turnStart = flagLastMoveAt
        ? new Date(flagLastMoveAt).getTime()
        : flagStartedAt
          ? new Date(flagStartedAt).getTime()
          : Date.now();
      const elapsed = Math.max(0, Date.now() - turnStart);
      return (turnIsWhite ? flagWhiteMs : flagBlackMs) - elapsed;
    };

    const check = async () => {
      const now = Date.now();
      const remaining = estimateRemainingMs();
      const minGap = remaining <= 250 ? 2000 : 15000;
      if (flagInFlightRef.current || now - lastFlagAtRef.current < minGap) return;
      flagInFlightRef.current = true;
      lastFlagAtRef.current = now;
      try {
        const res = await fetch(`/api/games/${gameId}/flag`, { method: "POST" });
        if (res.ok) {
          const body = await res.json().catch(() => null);
          if (body?.timedOut) refetch();
        }
      } catch {
        // Offline — realtime (or the reconnect refetch) catches up later.
      } finally {
        flagInFlightRef.current = false;
      }
    };
    if (estimateRemainingMs() <= 250) void check();
    const id = setInterval(() => void check(), 1000);
    return () => clearInterval(id);
  }, [
    gameId,
    gameStatus,
    isParticipant,
    countdownSecs,
    refetch,
    flagFen,
    flagWhiteMs,
    flagBlackMs,
    flagLastMoveAt,
    flagStartedAt,
  ]);

  async function handleJoin() {
    if (!gameId) return;
    setJoining(true);
    try {
      const res = await fetch(`/api/games/${gameId}/join`, { method: "POST" });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setLookupError(body?.error ?? "Could not join game");
        return;
      }
      // We're a participant now — refetch (RLS blocked the read until this
      // point). Keep joining=true so the invite UI can't flash again.
      broadcastSync();
      await refetch();
    } catch {
      setLookupError("Network problem — check your connection and try again.");
    } finally {
      setJoining(false);
    }
  }

  // Clipboard is unavailable on non-HTTPS origins and in many mobile
  // WebViews; fall back to a hidden textarea + execCommand, and always tell
  // the user whether the copy worked.
  async function copyText(value: string, kind: "code" | "link") {
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const ta = document.createElement("textarea");
        ta.value = value;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }
    setCopiedKind(ok ? kind : null);
    if (!ok) setActionError("Could not copy — copy it manually from above.");
    else setTimeout(() => setCopiedKind(null), 2000);
  }

  async function handleCopyCode() {
    const code = game?.room_code ?? roomCode?.toUpperCase() ?? "";
    await copyText(code, "code");
  }

  async function handleCopyLink() {
    await copyText(window.location.href, "link");
  }

  async function handleNativeShare() {
    const shareUrl = window.location.href;
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: "Play Chess with me",
          text: `Join my chess game (room ${roomCode?.toUpperCase()})`,
          url: shareUrl,
        });
        return;
      } catch {
        // User cancelled or share failed — fall back to copy if not cancelled
      }
    }
    await handleCopyLink();
  }

  async function handleCancelGame() {
    if (!gameId || cancelling) return;
    setCancelling(true);
    try {
      const res = await fetch(`/api/games/${gameId}/cancel`, { method: "POST" });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setActionError(body?.error ?? "Could not cancel the game.");
      } else {
        router.push("/play/new");
      }
    } catch {
      setActionError("Connection problem — try again.");
    } finally {
      setCancelling(false);
    }
  }

  const handleMove = useCallback(
    async (from: Square, to: Square, promotion?: string) => {
      if (!gameId || !game || optimistic) return;

      // Optimistic update: apply the move locally right now so the piece moves
      // on this frame, then confirm against the server.
      const baseFen = game.fen_current === "start" ? undefined : game.fen_current;
      let optimisticFen: string;
      let optimisticSan: string;
      try {
        const preview = createGame(baseFen);
        const applied = preview.move({ from, to, promotion });
        if (!applied) return;
        optimisticFen = preview.fen();
        optimisticSan = applied.san;
      } catch {
        return;
      }
      setOptimistic({
        fen: optimisticFen,
        lastMove: { from, to },
        baseFen: game.fen_current,
        san: optimisticSan,
      });

      try {
        const res = await fetch(`/api/games/${gameId}/move`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ from, to, promotion }),
        });
        if (!res.ok) {
          setOptimistic(null); // rollback — server rejected the move
          await reportActionError(res);
          return;
        }
        const body = await res.json().catch(() => null);
        if (body?.game) {
          applyRemoteMove(body.game, body.move);
          broadcastMove(body.game, body.move);
        }
      } catch {
        setOptimistic(null);
        setActionError("Connection problem — move not saved.");
      }
    },
    [gameId, game, optimistic, reportActionError, applyRemoteMove, broadcastMove],
  );

  // Drop the optimistic position once the server's fen_current reflects any
  // change from the pre-move position (our move confirmed, or an opponent
  // move landed). Same-fen updates (clocks, draw offers) keep it.
  const serverFen = game?.fen_current;
  useEffect(() => {
    if (!optimistic || !serverFen) return;
    if (serverFen !== optimistic.baseFen) setOptimistic(null);
  }, [serverFen, optimistic]);

  async function handleResign() {
    if (!gameId || actionBusy) return;
    setActionBusy(true);
    try {
      const res = await fetch(`/api/games/${gameId}/resign`, { method: "POST" });
      if (!res.ok) await reportActionError(res);
      else {
        broadcastSync();
        void refetch();
      }
    } catch {
      setActionError("Connection problem — could not resign. Try again.");
    } finally {
      setActionBusy(false);
    }
  }

  async function handleDrawOffer(action: "offer" | "accept" | "decline" | "withdraw") {
    if (!gameId || actionBusy) return;
    setActionBusy(true);
    try {
      const res = await fetch(`/api/games/${gameId}/draw-offer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) await reportActionError(res);
      else {
        broadcastSync();
        void refetch();
      }
    } catch {
      setActionError("Connection problem — try again.");
    } finally {
      setActionBusy(false);
    }
  }

  async function handleRematch(action: "offer" | "accept" | "decline") {
    if (!gameId || rematchBusy) return;
    setRematchBusy(true);
    try {
      const res = await fetch(`/api/games/${gameId}/rematch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) {
        await reportActionError(res);
        return;
      }
      const body = await res.json().catch(() => null);
      broadcastSync();
      void refetch();
      // The acceptor gets the new room code straight from the response; the
      // offerer follows the realtime update on the old game (effect below).
      if (action === "accept" && body?.roomCode) {
        router.push(`/play/${body.roomCode}`);
      }
    } catch {
      setActionError("Connection problem — try again.");
    } finally {
      setRematchBusy(false);
    }
  }

  // Both players land in the rematch once the deal is accepted: the acceptor
  // navigates from the API response, the offerer from this realtime update.
  const rematchStatus = game?.rematch_status;
  const rematchGameId = game?.rematch_game_id;
  useEffect(() => {
    if (gameStatus !== "completed" || rematchStatus !== "accepted" || !rematchGameId) return;
    let cancelled = false;
    supabase
      .from("games")
      .select("room_code")
      .eq("id", rematchGameId)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled && data?.room_code) router.push(`/play/${data.room_code}`);
      });
    return () => {
      cancelled = true;
    };
  }, [gameStatus, rematchStatus, rematchGameId, supabase, router]);

  // Position being displayed while browsing history (hooks must run before
  // any early return, so this lives up here).
  const viewedMove = history.cursor > 0 ? (moves[history.cursor - 1] ?? null) : null;
  const lastMove = useMemo(() => {
    if (history.atLatest && optimistic) return optimistic.lastMove;
    if (viewedMove) {
      return {
        from: viewedMove.from_square as Square,
        to: viewedMove.to_square as Square,
      };
    }
    return null;
  }, [history.atLatest, optimistic, viewedMove]);

  // Pieces each side has lost, for the position on display — including a move
  // applied locally but not yet confirmed by the server, so a capture shows
  // the instant it is played.
  const captured = useCapturedPieces(
    moves,
    history.cursor,
    history.atLatest ? optimistic?.san : undefined
  );
  const liveFen = optimistic ? optimistic.fen : (game?.fen_current ?? "start");
  const viewFen = history.atLatest
    ? liveFen === "start"
      ? "start"
      : liveFen
    : viewedMove?.fen_after ?? "start";
  const material = useMemo(() => materialAdvantageFromFen(viewFen), [viewFen]);
  // Board orientation starts with your color at the bottom (White for spectators),
  // and flipping swaps top/bottom clocks & player bars in lockstep.
  const baseOrientation = isBlack ? "black" : "white";
  const boardOrientation = boardFlipped
    ? baseOrientation === "white"
      ? "black"
      : "white"
    : baseOrientation;
  const topIsWhite = boardOrientation === "black";
  const topSide = topIsWhite ? "w" : "b";
  const bottomSide = topIsWhite ? "b" : "w";

  if (lookupError) {
    return (
      <div className="min-h-screen bg-page">
        <NavBar />
        <div className="px-4 py-10 text-center">
          <p className="text-gray-600 dark:text-gray-400 mb-4">{lookupError}</p>
          <div className="flex flex-wrap justify-center gap-3">
            <PillButton variant="secondary" onClick={() => router.push("/play/new")}>
              Start a new game
            </PillButton>
            {!isAuthed && (
              <PillButton variant="primary" onClick={() => router.push("/sign-in")}>
                Sign in
              </PillButton>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!lookup || gameLoading || authLoading) {
    return (
      <div className="min-h-screen bg-page">
        <NavBar />
        <div className="px-4 py-10 text-center text-gray-500 dark:text-gray-400">Loading game…</div>
      </div>
    );
  }

  // A failed read is retryable (network blip, realtime gap) — unlike an RLS
  // denial, which means this game genuinely isn't ours.
  if (gameError) {
    return (
      <div className="min-h-screen bg-page">
        <NavBar />
        <div className="px-4 py-10 text-center">
          <p className="text-gray-600 dark:text-gray-400 mb-4">
            Could not load this game. Check your connection and try again.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <PillButton variant="primary" onClick={() => refetch()}>
              Retry
            </PillButton>
            <PillButton variant="secondary" onClick={() => router.push("/play/new")}>
              Start a new game
            </PillButton>
          </div>
        </div>
      </div>
    );
  }

  // RLS blocks the read: we're not a participant (or the game is gone).
  if (!game) {
    if (lookup.status === "waiting" && !lookup.isParticipant) {
      return (
        <div className="min-h-screen bg-page">
          <NavBar />
          <div className="flex justify-center px-4 py-10">
            <div className="w-full max-w-md rounded-[26px] bg-card p-8 text-center">
              <h1 className="text-3xl font-bold lowercase text-white mb-2">waiting room</h1>
              {isAuthed ? (
                <>
                  <p className="text-[#a3a3a3] text-sm mb-6">You've been invited to a game.</p>
                  <PillButton variant="primary" className="w-full" onClick={handleJoin} disabled={joining}>
                    {joining ? "Joining…" : "Join game"}
                  </PillButton>
                </>
              ) : (
                <>
                  <p className="text-[#a3a3a3] text-sm mb-6">Sign in to join this game.</p>
                  <PillButton
                    variant="primary"
                    className="w-full"
                    onClick={() =>
                      router.push(`/sign-in?next=${encodeURIComponent(`/play/${roomCode}`)}`)
                    }
                  >
                    Sign in to join
                  </PillButton>
                </>
              )}
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-page">
        <NavBar />
        <div className="px-4 py-10 text-center">
          <p className="text-gray-600 dark:text-gray-400 mb-4">
            {!isAuthed && lookup.status === "active"
              ? "Sign in to watch this game."
              : lookup.status === "active"
                ? "This game already started."
                : "This game isn't available to you."}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <PillButton variant="secondary" onClick={() => router.push("/play/new")}>
              Start a new game
            </PillButton>
            {!isAuthed && (
              <PillButton
                variant="primary"
                onClick={() =>
                  router.push(`/sign-in?next=${encodeURIComponent(`/play/${roomCode}`)}`)
                }
              >
                Sign in
              </PillButton>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Cancelled by the creator, or a waiting room that expired untouched.
  if (game.status === "aborted") {
    return (
      <div className="min-h-screen bg-page">
        <NavBar />
        <div className="px-4 py-10 text-center">
          <p className="text-gray-600 dark:text-gray-400 mb-4">This game was cancelled.</p>
          <PillButton variant="primary" onClick={() => router.push("/play/new")}>
            Start a new game
          </PillButton>
        </div>
      </div>
    );
  }

  // Waiting room
  if (game.status === "waiting") {
    const shareUrl = typeof window !== "undefined" ? window.location.href : "";
    return (
      <div className="min-h-screen bg-page">
        <NavBar />
        <div className="flex justify-center px-4 py-10">
          <div className="w-full max-w-md rounded-[26px] bg-card p-8 text-center">
            <h1 className="text-3xl font-bold lowercase text-white mb-1">waiting room</h1>
            <p className="text-[#a3a3a3] text-xs mb-4">
              {formatTimeControl(game.time_control_minutes, game.time_control_increment)} ·{" "}
              {game.is_rated ? "Rated" : "Casual"}
            </p>
            {actionError && (
              <p className="mb-4 rounded-xl bg-card-alt px-3 py-2 text-sm text-[#ef4444]">
                {actionError}
              </p>
            )}
            {isWhite ? (
              <>
                <p className="text-[#a3a3a3] text-sm mb-4">
                  Share this room code or link with a friend. The game starts as soon as they join.
                </p>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  title="Tap to copy room code"
                  className="w-full rounded-2xl bg-card-alt hover:bg-[#1f1f1f] px-4 py-3 mb-3 transition-colors group"
                >
                  <span className="block text-[11px] uppercase tracking-widest text-[#a3a3a3] mb-1">
                    {copiedKind === "code" ? "Code copied!" : "Room code (tap to copy)"}
                  </span>
                  <span className="inline-flex items-center gap-2 text-2xl font-bold font-mono tracking-[0.2em] text-white">
                    {game.room_code}
                    <Copy className="h-4 w-4 text-[#a3a3a3] group-hover:text-white transition-colors" />
                  </span>
                </button>
                <div className="rounded-2xl bg-card-alt px-4 py-2.5 mb-6 break-all text-[#a3a3a3] text-xs">
                  {shareUrl}
                </div>
                <div className="flex flex-col gap-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <PillButton variant="primary" className="w-full" onClick={handleCopyCode}>
                      {copiedKind === "code" ? "Code copied!" : "Copy code"}
                    </PillButton>
                    <PillButton
                      variant="secondary"
                      className="w-full flex items-center justify-center gap-2"
                      onClick={handleNativeShare}
                    >
                      <Share2 className="h-4 w-4" />
                      Share link
                    </PillButton>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="text-xs text-[#a3a3a3] hover:text-white underline underline-offset-2 py-1 transition-colors"
                  >
                    {copiedKind === "link" ? "Full link copied!" : "Copy full invite link"}
                  </button>
                  <PillButton variant="danger" className="w-full" onClick={handleCancelGame}>
                    Cancel game
                  </PillButton>
                </div>
              </>
            ) : (
              // The named invitee can read the lobby before joining (RLS
              // includes invitee_id), so the join button lives here too —
              // not only on the pre-RLS "no game row" screen.
              <>
                <p className="text-[#a3a3a3] text-sm mb-6">You've been invited to a game.</p>
                <PillButton variant="primary" className="w-full" onClick={handleJoin} disabled={joining}>
                  {joining ? "Joining…" : "Join game"}
                </PillButton>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  // fen_current is "start" until the first move, so substring matching on the
  // FEN (" w " / " b ") would report nobody's turn. Derive it with chess.js.
  // While an optimistic move is pending, derive from that position so the UI
  // (turn indicator, interactivity) flips immediately.
  const liveChess = createGame(liveFen);
  const whiteToMove = liveChess.turn() === "w";
  const sideInCheck = game.status === "active" && liveChess.inCheck() ? (whiteToMove ? "w" : "b") : null;
  const isMyTurn =
    (whiteToMove && isWhite) || (!whiteToMove && isBlack);
  const inCountdown = countdownSecs > 0;
  // Clocks tick for spectators too: the stored remaining times plus the
  // side-to-move's turn gives the same running view the players have.
  const clockActive = game.status === "active" && !inCountdown && !liveChess.isGameOver();
  const topRunning = clockActive && topIsWhite === whiteToMove;
  const bottomRunning = clockActive && !topRunning;
  // When the current turn began: stored remaining times are as of each
  // side's own last move, so a running clock must subtract everything that
  // elapsed since the turn started (crucial after a mid-turn reload).
  const turnStartedAtMs = game.last_move_at
    ? new Date(game.last_move_at).getTime()
    : game.started_at
      ? new Date(game.started_at).getTime()
      : null;

  const topLabel = playerNames
    ? topIsWhite
      ? playerNames.white
      : playerNames.black
    : isParticipant
      ? topIsWhite === isWhite
        ? "You"
        : "Opponent"
      : topIsWhite
        ? "White"
        : "Black";
  const bottomLabel = playerNames
    ? topIsWhite
      ? playerNames.black
      : playerNames.white
    : isParticipant
      ? topIsWhite === isWhite
        ? "Opponent"
        : "You"
      : topIsWhite
        ? "Black"
        : "White";

  return (
    <div className="min-h-screen bg-page">
      <NavBar />
      {/* Errors belong above the board on phones — the sidebar sits below
          the fold there, so a rolled-back move had no visible explanation. */}
      {actionError && (
        <div className="px-4 pb-1 lg:hidden">
          <div className="mx-auto max-w-xl rounded-2xl bg-card-alt px-4 py-3 text-center text-sm text-[#a3a3a3]">
            {actionError}
          </div>
        </div>
      )}
      <div className="flex flex-col lg:flex-row items-start justify-center gap-6 px-4 py-5 md:py-8">
        <div className="flex flex-col items-center w-full lg:w-auto">
          <div className="w-full max-w-[560px] mb-3">
            <ClockDisplay
              label={topLabel}
              remainingMs={topIsWhite ? game.white_time_remaining_ms : game.black_time_remaining_ms}
              isRunning={topRunning}
              active={topRunning}
              turnStartedAtMs={turnStartedAtMs}
              captured={captured[topSide]}
              advantage={material[topSide]}
              inCheck={sideInCheck === (topIsWhite ? "w" : "b")}
            />
          </div>
          <div className="relative flex justify-center w-full lg:w-auto">
            <ChessBoard
              fen={viewFen}
              onMove={handleMove}
              orientation={boardOrientation}
              interactive={
                history.atLatest &&
                isParticipant &&
                isMyTurn &&
                game.status === "active" &&
                !inCountdown &&
                !optimistic
              }
              lastMove={lastMove}
            />
            {inCountdown && (
              <div className="absolute inset-0 z-30 flex flex-col items-center justify-center rounded-2xl bg-black/60 backdrop-blur-[2px]">
                <motion.span
                  key={countdownSecs}
                  initial={{ scale: 0.5, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: "spring", stiffness: 300, damping: 18 }}
                  className="text-7xl font-bold text-white"
                >
                  {countdownSecs}
                </motion.span>
                <span className="mt-2 text-xs uppercase tracking-[0.3em] text-[#a3a3a3]">
                  get ready
                </span>
              </div>
            )}
          </div>
          <div className="w-full max-w-[560px] mt-3">
            <ClockDisplay
              label={bottomLabel}
              remainingMs={topIsWhite ? game.black_time_remaining_ms : game.white_time_remaining_ms}
              isRunning={bottomRunning}
              active={bottomRunning}
              turnStartedAtMs={turnStartedAtMs}
              captured={captured[bottomSide]}
              advantage={material[bottomSide]}
              inCheck={sideInCheck === (topIsWhite ? "b" : "w")}
            />
          </div>
          <BoardToolbar
            flipped={boardFlipped}
            onFlip={() => setBoardFlipped((f) => !f)}
            className="mt-2"
          />
        </div>

        <div className="w-full max-w-sm flex flex-col gap-3">
          {actionError && (
            <div className="hidden lg:block rounded-2xl bg-card-alt px-4 py-3 text-center text-sm text-[#a3a3a3]">
              {actionError}
            </div>
          )}
          {!isParticipant && (
            <div className="flex items-center justify-center gap-2 rounded-2xl bg-card-alt px-4 py-2.5 text-xs text-[#a3a3a3]">
              <Eye className="h-3.5 w-3.5" />
              Spectating
            </div>
          )}
          <div className="flex items-center justify-center gap-1.5 text-[#a3a3a3] text-xs">
            {formatTimeControl(game.time_control_minutes, game.time_control_increment)}
            <span className="text-white/20">·</span>
            {game.is_rated ? "Rated" : "Casual"}
          </div>
          <MoveList moves={moves} cursor={history.cursor} onSelect={history.goTo} />
          {moves.length > 0 && (
            <MoveHistoryNav
              cursor={history.cursor}
              count={moves.length}
              onGoTo={history.goTo}
              onStep={history.step}
            />
          )}

          {isParticipant && game.draw_offered_by && game.status === "active" && (
            <DrawOfferBanner
              offeredByMe={game.draw_offered_by === user?.id}
              onAccept={() => handleDrawOffer("accept")}
              onDecline={() => handleDrawOffer("decline")}
              onWithdraw={() => handleDrawOffer("withdraw")}
              busy={actionBusy}
            />
          )}

          {isParticipant && game.status === "active" && (
            <GameControls
              onResign={handleResign}
              onOfferDraw={() => handleDrawOffer("offer")}
              disabled={inCountdown || !!optimistic || actionBusy}
            />
          )}

          {isParticipant && game.status === "completed" && game.rematch_status === "pending" && (
            <RematchBanner
              requestedByMe={game.rematch_requested_by === user?.id}
              onAccept={() => handleRematch("accept")}
              onDecline={() => handleRematch("decline")}
              busy={rematchBusy}
            />
          )}

          {game.status === "completed" && !showEndModal && (
            <div className="flex gap-2">
              <PillButton
                variant="primary"
                className="flex-1 !py-2.5 text-sm"
                onClick={() => router.push(`/analysis/${game.id}`)}
              >
                View analysis
              </PillButton>
              <PillButton
                variant="secondary"
                className="flex-1 !py-2.5 text-sm"
                onClick={() => setShowEndModal(true)}
              >
                Result
              </PillButton>
            </div>
          )}

          {isParticipant && (
            <GameChat
              gameId={gameId}
              opponentName={
                playerNames ? (isWhite ? playerNames.black : playerNames.white) : "Opponent"
              }
            />
          )}
        </div>
      </div>

      <GameEndModal
        open={showEndModal}
        result={game.result}
        reason={game.result_reason}
        isWhite={isWhite}
        spectator={!isParticipant}
        gameId={game.id}
        pgn={game.pgn}
        whiteName={playerNames?.white ?? "White"}
        blackName={playerNames?.black ?? "Black"}
        timeControlMinutes={game.time_control_minutes ?? null}
        timeControlIncrement={game.time_control_increment ?? null}
        rematchStatus={isParticipant ? game.rematch_status : null}
        rematchRequestedByMe={game.rematch_requested_by === user?.id}
        rematchBusy={rematchBusy}
        onRematch={() => handleRematch("offer")}
        onRematchAccept={() => handleRematch("accept")}
        onRematchDecline={() => handleRematch("decline")}
        onClose={() => setShowEndModal(false)}
      />
    </div>
  );
}
