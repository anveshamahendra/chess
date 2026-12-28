"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { NavBar } from "@/components/nav/NavBar";
import { PillButton } from "@/components/ui/PillButton";
import { useAuth } from "@/hooks/useAuth";
import { useMyAccount } from "@/hooks/useMyAccount";
import { TIME_CONTROL_PRESETS, TimeControl } from "@/lib/timeControl";
import { cn } from "@/lib/utils";
import { Users } from "lucide-react";

const TIME_CONTROLS: TimeControl[] = TIME_CONTROL_PRESETS;

export default function NewGamePage() {
  const { isAuthed, loading: authLoading } = useAuth();
  const { account, loading: accountLoading } = useMyAccount();
  const [selectedTC, setSelectedTC] = useState(TIME_CONTROLS[2]);
  const [isRated, setIsRated] = useState(true);
  const [creating, setCreating] = useState(false);
  const [roomInput, setRoomInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  // Pre-select a time control when linked with ?m=...&inc=...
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

  function handleJoinCode(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = roomInput.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (cleaned.length < 4) {
      setError("Enter a valid room code.");
      return;
    }
    setError(null);
    router.push(`/play/${cleaned}`);
  }

  return (
    <div className="min-h-screen bg-page">
      <NavBar />
      <div className="flex justify-center px-4 py-10">
        <div className="w-full max-w-md rounded-[26px] bg-card p-8">
          <h1 className="text-3xl font-bold lowercase text-white mb-1">new game</h1>
          <p className="text-[#a3a3a3] text-sm mb-8">
            Pick a time control, then share the link with a friend.
          </p>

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

          {authLoading ? (
            <PillButton variant="primary" className="w-full" disabled>
              Checking sign-in…
            </PillButton>
          ) : !isAuthed ? (
            <div className="flex flex-col gap-3">
              <p className="text-[#a3a3a3] text-sm">
                You need to sign in to play online with a friend.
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
          ) : (
            <PillButton
              variant="primary"
              className="w-full"
              onClick={handleCreate}
              disabled={creating}
            >
              {creating ? "Creating…" : "Create game"}
            </PillButton>
          )}

          {/* Join by room code */}
          <div className="mt-6 pt-6 border-t border-white/10">
            <p className="text-[#a3a3a3] text-xs mb-2.5">Have a friend&apos;s room code?</p>
            <form onSubmit={handleJoinCode} className="flex gap-2">
              <input
                type="text"
                value={roomInput}
                onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
                placeholder="Enter code (e.g. A7K2M9)"
                maxLength={12}
                aria-label="Room code"
                className="min-w-0 flex-1 rounded-full bg-card-alt px-4 py-2.5 text-sm font-mono uppercase tracking-wider text-white placeholder:text-[#a3a3a3]/70 placeholder:normal-case placeholder:tracking-normal placeholder:font-sans outline-none focus:ring-2 focus:ring-[#5b8def]"
              />
              <PillButton
                type="submit"
                variant="secondary"
                className="!px-5 !py-2.5 text-sm shrink-0"
                disabled={!roomInput.trim()}
              >
                Join
              </PillButton>
            </form>
          </div>

          {/* Offline 2-player mode on same device */}
          <Link
            href="/play/local"
            className="mt-4 flex items-center justify-center gap-2 rounded-2xl bg-card-alt hover:bg-[#1f1f1f] py-3 px-4 text-xs font-medium text-[#d4d4d4] transition-colors"
          >
            <Users className="h-4 w-4 text-[#5b8def]" />
            Pass &amp; Play (2 players, same device)
          </Link>
        </div>
      </div>
    </div>
  );
}
