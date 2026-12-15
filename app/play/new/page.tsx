"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { NavBar } from "@/components/nav/NavBar";
import { PillButton } from "@/components/ui/PillButton";
import { useAuth } from "@/hooks/useAuth";
import { useMyAccount } from "@/hooks/useMyAccount";
import { TIME_CONTROL_PRESETS, TimeControl } from "@/lib/timeControl";
import { cn } from "@/lib/utils";
import { Radar, Bot } from "lucide-react";

const TIME_CONTROLS: TimeControl[] = TIME_CONTROL_PRESETS;

export default function NewGamePage() {
  const { isAuthed, loading: authLoading } = useAuth();
  const { account, loading: accountLoading } = useMyAccount();
  const [selectedTC, setSelectedTC] = useState(TIME_CONTROLS[2]);
  const [isRated, setIsRated] = useState(true);
  const [creating, setCreating] = useState(false);
  const [queueing, setQueueing] = useState(false);
  const [noOpponentFound, setNoOpponentFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  // Drives the polling loop; flipped off on cancel, on match, and on unmount
  // so a stray in-flight poll can't navigate after the user left the page.
  const queueActiveRef = useRef(false);
  const queueStartedAtRef = useRef(0);
  // The in-flight poll cycle, so cancel/unmount can wait it out before
  // deleting the queue row (a DELETE that lands first would just be
  // re-created by the still-running POST).
  const pollPromiseRef = useRef<Promise<void> | null>(null);
  // Stop searching after 30s — nobody is online for this time control.
  const QUEUE_TIMEOUT_MS = 30_000;

  // Pre-select a time control when linked from home page quick-play buttons.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const m = Number(params.get("m"));
    const inc = Number(params.get("inc") ?? "0");
    if (!Number.isFinite(m)) return;
    const match = TIME_CONTROLS.find((tc) => tc.minutes === m && tc.increment === inc);
    if (match) setSelectedTC(match);
  }, []);

  // Google users who haven't picked a username yet belong in onboarding.
  useEffect(() => {
    if (!accountLoading && account && !account.username_confirmed) {
      router.replace(`/onboarding/username?next=${encodeURIComponent("/play/new")}`);
    }
  }, [accountLoading, account, router]);

  async function handleCreate() {
    setCreating(true);
    setError(null);
    setNoOpponentFound(false);
    try {
      const res = await fetch("/api/games", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          isRated,
          timeControlMinutes: selectedTC.minutes,
          timeControlIncrement: selectedTC.increment,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error ?? "Could not create game");
        setCreating(false);
        return;
      }
      router.push(`/play/${body.game.room_code}`);
    } catch {
      setError("Something went wrong. Try again.");
      setCreating(false);
    }
  }

  // Each poll both heartbeats our queue row and asks for a match; the server
  // answers {roomCode} the instant someone is paired. Backs off to 10s on a
  // rate-limit response instead of hammering the endpoint.
  function pollMatchmaking(): Promise<void> {
    const run = async () => {
      if (!queueActiveRef.current) return;
      let delayMs = 3000;
      try {
        const res = await fetch("/api/matchmaking", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            timeControlMinutes: selectedTC.minutes,
            timeControlIncrement: selectedTC.increment,
            isRated,
          }),
        });
        const body = await res.json().catch(() => null);
        // A match can land in the same instant the user cancels. Honour it
        // anyway: the game exists with both players seated, and walking away
        // would strand the opponent in an active game until their clock flags.
        if (body?.roomCode) {
          queueActiveRef.current = false;
          setQueueing(false);
          router.push(`/play/${body.roomCode}`);
          return;
        }
        if (!queueActiveRef.current) return;
        if (!res.ok && res.status !== 429) {
          queueActiveRef.current = false;
          setQueueing(false);
          setError(body?.error ?? "Could not start matchmaking.");
          return;
        }
        if (res.status === 429) delayMs = 10_000;
      } catch {
        // Transient network problem — keep polling while the user still wants in.
      }
      if (!queueActiveRef.current) return;
      if (Date.now() - queueStartedAtRef.current > QUEUE_TIMEOUT_MS) {
        queueActiveRef.current = false;
        setQueueing(false);
        setNoOpponentFound(true);
        fetch("/api/matchmaking", { method: "DELETE" }).catch(() => {});
        return;
      }
      setTimeout(() => void pollMatchmaking(), delayMs);
    };
    const p = run();
    pollPromiseRef.current = p;
    return p;
  }

  function handleQuickMatch() {
    setError(null);
    setNoOpponentFound(false);
    queueActiveRef.current = true;
    queueStartedAtRef.current = Date.now();
    setQueueing(true);
    void pollMatchmaking();
  }

  async function cancelQueue() {
    queueActiveRef.current = false;
    setQueueing(false);
    try {
      await pollPromiseRef.current; // let the in-flight poll finish first
    } catch {
      // ignore — the DELETE below still runs
    }
    try {
      const res = await fetch("/api/matchmaking", { method: "DELETE" });
      const body = await res.json().catch(() => null);
      // The match landed mid-cancel and moves already exist — play it out
      // rather than ghosting the opponent.
      if (body?.roomCode) router.push(`/play/${body.roomCode}`);
    } catch {
      // ignore
    }
  }

  // Navigating away (including a successful match) must drop the queue row —
  // after the in-flight poll settles, same as cancelQueue.
  useEffect(() => {
    return () => {
      if (queueActiveRef.current) {
        queueActiveRef.current = false;
        const p = pollPromiseRef.current;
        const go = () => fetch("/api/matchmaking", { method: "DELETE" }).catch(() => {});
        if (p) void p.then(go, go);
        else go();
      }
    };
  }, []);

  return (
    <div className="min-h-screen bg-page">
      <NavBar />
      <div className="flex justify-center px-4 py-10">
        <div className="w-full max-w-md rounded-[26px] bg-card p-8">
          <h1 className="text-3xl font-bold lowercase text-white mb-1">new game</h1>
          <p className="text-[#a3a3a3] text-sm mb-8">Pick a time control, then share the link with a friend.</p>

          <p className="text-[#a3a3a3] text-sm mb-3">Time control</p>
          <div className="grid grid-cols-2 gap-2 mb-6">
            {TIME_CONTROLS.map((tc) => (
              <button
                key={tc.label}
                aria-pressed={selectedTC.label === tc.label}
                onClick={() => setSelectedTC(tc)}
                className={cn(
                  "rounded-2xl py-3 text-sm font-medium transition-colors",
                  selectedTC.label === tc.label
                    ? "bg-white text-[#0a0a0a]"
                    : "bg-card-alt text-[#a3a3a3] hover:bg-[#1a1a1a] dark:hover:bg-[#242424]"
                )}
              >
                {tc.label}
              </button>
            ))}
          </div>

          <label className="flex items-center justify-between mb-8 cursor-pointer">
            <span className="text-[#a3a3a3] text-sm">Rated game</span>
            <input
              type="checkbox"
              checked={isRated}
              onChange={(e) => setIsRated(e.target.checked)}
              className="h-5 w-5 accent-[#5b8def]"
            />
          </label>

          {error && <p className="text-[#ef4444] text-sm mb-4">{error}</p>}

          {noOpponentFound && !queueing && (
            <div className="rounded-2xl bg-card-alt border border-white/10 p-4 mb-4">
              <p className="text-white text-sm font-medium mb-1">
                No human opponent online right now
              </p>
              <p className="text-[#a3a3a3] text-xs mb-3">
                Quick match needs another player searching at the same time. You can jump straight into a bot game or create an invite link for a friend.
              </p>
              <PillButton
                variant="primary"
                className="w-full flex items-center justify-center gap-2 !py-2.5 text-sm"
                onClick={() => router.push("/play/bot")}
              >
                <Bot className="h-4 w-4" />
                Play vs Bot instead
              </PillButton>
            </div>
          )}

          {authLoading ? (
            <PillButton variant="primary" className="w-full" disabled>
              Create game
            </PillButton>
          ) : !isAuthed ? (
            <div className="flex flex-col gap-3">
              <p className="text-[#a3a3a3] text-sm">
                You need to sign in before starting a game.
              </p>
              <PillButton
                variant="primary"
                className="w-full"
                onClick={() =>
                  router.push(`/sign-in?next=${encodeURIComponent("/play/new")}`)
                }
              >
                Sign in
              </PillButton>
            </div>
          ) : queueing ? (
            <div className="flex flex-col gap-3">
              <div className="rounded-2xl bg-card-alt px-4 py-5 text-center">
                <div className="flex items-center justify-center gap-2 text-white text-sm font-medium mb-1">
                  <Radar className="h-4 w-4 text-[#34c77b] animate-pulse" />
                  Finding an opponent…
                </div>
                <p className="text-[#a3a3a3] text-xs">
                  {selectedTC.label} · {isRated ? "Rated" : "Casual"}
                </p>
              </div>
              <PillButton variant="secondary" className="w-full" onClick={cancelQueue}>
                Cancel
              </PillButton>
              <button
                type="button"
                onClick={async () => {
                  await cancelQueue();
                  router.push("/play/bot");
                }}
                className="text-xs text-[#a3a3a3] hover:text-white transition-colors py-1"
              >
                Or play vs Bot right now →
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <PillButton variant="primary" className="w-full" onClick={handleQuickMatch}>
                Quick match
              </PillButton>
              <PillButton
                variant="secondary"
                className="w-full"
                onClick={handleCreate}
                disabled={creating}
              >
                {creating ? "Creating…" : "Create game"}
              </PillButton>
              <p className="text-[#a3a3a3] text-xs text-center">
                Create a game to share its link with a friend.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
