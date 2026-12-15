"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { NavBar } from "@/components/nav/NavBar";
import { PillButton } from "@/components/ui/PillButton";
import { useAuth } from "@/hooks/useAuth";
import { createClient } from "@/lib/supabase/client";
import { botDisplayName } from "@/lib/botDifficulty";
import { formatTimeControl } from "@/lib/timeControl";

interface WatchGame {
  id: string;
  room_code: string;
  status: string;
  result: string | null;
  time_control_minutes: number;
  time_control_increment: number;
  started_at: string | null;
  ended_at: string | null;
  bot_difficulty: string | null;
  white: { username: string; display_name: string } | null;
  black: { username: string; display_name: string } | null;
}

const GAME_SELECT_BASE =
  "id, room_code, status, result, time_control_minutes, time_control_increment, started_at, ended_at, " +
  "white:profiles!games_white_player_id_fkey(username, display_name), " +
  "black:profiles!games_black_player_id_fkey(username, display_name)";
const GAME_SELECT = `${GAME_SELECT_BASE}, bot_difficulty`;

function playerName(game: WatchGame, side: "white" | "black"): string {
  const profile = game[side];
  if (profile) return profile.display_name || profile.username;
  // Bot games have a null seat — name it after the difficulty.
  return botDisplayName(game.bot_difficulty) ?? (side === "white" ? "White" : "Black");
}

function formatDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// Browse live and recently finished games, then jump into any of them as a
// spectator. Waiting rooms are deliberately absent — RLS keeps them
// participant-only so the room code stays an invite secret.
export default function WatchPage() {
  const { user } = useAuth();
  const supabase = createClient();
  const router = useRouter();
  const [live, setLive] = useState<WatchGame[]>([]);
  const [recent, setRecent] = useState<WatchGame[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  const load = useCallback(async () => {
    const fetchPair = (cols: string) =>
      Promise.all([
        supabase
          .from("games")
          .select(cols)
          .eq("status", "active")
          .order("started_at", { ascending: false })
          .limit(20),
        supabase
          .from("games")
          .select(cols)
          .eq("status", "completed")
          .order("ended_at", { ascending: false })
          .limit(20),
      ]);

    let [liveRes, recentRes] = await fetchPair(GAME_SELECT);
    if ((liveRes.error ?? recentRes.error)?.code === "42703") {
      [liveRes, recentRes] = await fetchPair(GAME_SELECT_BASE);
    }
    if (!mountedRef.current) return;
    if (liveRes.error || recentRes.error) {
      console.error("watch load failed", liveRes.error ?? recentRes.error);
      setError("Could not load games.");
      setLoading(false);
      return;
    }
    setLive((liveRes.data ?? []) as unknown as WatchGame[]);
    setRecent((recentRes.data ?? []) as unknown as WatchGame[]);
    setError(null);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    mountedRef.current = true;
    if (!user) {
      setLoading(false);
      return;
    }
    void load();

    // Games update on every move, so coalesce bursts into one reload every
    // couple of seconds instead of re-querying per event.
    let timer: ReturnType<typeof setTimeout> | null = null;
    const scheduleReload = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        void load();
      }, 2000);
    };

    const channel = supabase
      .channel("watch:games")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "games" },
        scheduleReload
      )
      .subscribe();

    return () => {
      mountedRef.current = false;
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [user, load, supabase]);

  return (
    <div className="min-h-screen bg-page">
      <NavBar />
      <div className="max-w-3xl mx-auto px-4 py-8">
        <h1 className="text-3xl font-bold lowercase text-[#0a0a0a] dark:text-[#f5f5f5] mb-1">watch</h1>
        <p className="text-gray-600 dark:text-[#a3a3a3] mb-8">Follow live games or catch up on finished ones.</p>

        {!user && (
          <div className="rounded-2xl bg-card p-8 text-center">
            <p className="text-[#a3a3a3] mb-4">Sign in to watch games.</p>
            <PillButton variant="primary" onClick={() => router.push("/sign-in?next=/watch")}>
              Sign in
            </PillButton>
          </div>
        )}

        {user && loading && <p className="text-gray-600 dark:text-[#a3a3a3]">Loading games…</p>}
        {user && error && <p className="text-[#ef4444]">{error}</p>}

        {user && !loading && !error && (
          <>
            <section className="mb-8">
              <h2 className="text-lg font-semibold text-[#0a0a0a] dark:text-white mb-3">Live now</h2>
              {live.length === 0 ? (
                <p className="text-gray-600 dark:text-[#a3a3a3] text-sm">No live games right now.</p>
              ) : (
                <ul className="flex flex-col gap-3">
                  {live.map((g) => (
                    <li key={g.id}>
                      <Link
                        href={`/play/${g.room_code}`}
                        className="flex items-center justify-between gap-4 rounded-2xl bg-card px-4 py-3.5 hover:bg-card-alt transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="text-white text-sm font-medium truncate">
                            {playerName(g, "white")} <span className="text-[#a3a3a3] font-normal">vs</span> {playerName(g, "black")}
                          </p>
                          <p className="text-[#a3a3a3] text-xs mt-0.5">
                            {formatTimeControl(g.time_control_minutes, g.time_control_increment)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                            LIVE
                          </span>
                          <span className="text-[#a3a3a3] text-xs">Watch →</span>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h2 className="text-lg font-semibold text-[#0a0a0a] dark:text-white mb-3">Recent results</h2>
              {recent.length === 0 ? (
                <p className="text-gray-600 dark:text-[#a3a3a3] text-sm">No finished games yet.</p>
              ) : (
                <ul className="flex flex-col gap-3">
                  {recent.map((g) => (
                    <li key={g.id}>
                      <Link
                        href={`/play/${g.room_code}`}
                        className="flex items-center justify-between gap-4 rounded-2xl bg-card px-4 py-3.5 hover:bg-card-alt transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="text-white text-sm font-medium truncate">
                            {playerName(g, "white")} <span className="text-[#a3a3a3] font-normal">vs</span> {playerName(g, "black")}
                          </p>
                          <p className="text-[#a3a3a3] text-xs mt-0.5">
                            {formatTimeControl(g.time_control_minutes, g.time_control_increment)} ·{" "}
                            {formatDate(g.ended_at)}
                          </p>
                        </div>
                        <span className="shrink-0 rounded-lg bg-card-alt px-2.5 py-1 text-sm font-mono text-white">
                          {g.result ?? "—"}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
