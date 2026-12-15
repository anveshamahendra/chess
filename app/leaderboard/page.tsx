"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { NavBar } from "@/components/nav/NavBar";
import { useAuth } from "@/hooks/useAuth";
import { useMyAccount } from "@/hooks/useMyAccount";
import { createClient } from "@/lib/supabase/client";

interface Row {
  id: string;
  username: string;
  display_name: string | null;
  rating: number;
  games_played: number;
  wins: number;
  losses: number;
  draws: number;
}

const MEDAL: Record<number, string> = { 0: "#F2C94C", 1: "#C0C0C0", 2: "#CD7F32" };

export default function LeaderboardPage() {
  const { isAuthed, loading: authLoading } = useAuth();
  const { account, loading: accountLoading } = useMyAccount();
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const supabase = createClient();

  useEffect(() => {
    if (!authLoading && !isAuthed) router.push("/sign-in");
  }, [authLoading, isAuthed, router]);

  // Google users who haven't picked a username yet belong in onboarding.
  useEffect(() => {
    if (!accountLoading && account && !account.username_confirmed) {
      router.replace(`/onboarding/username?next=${encodeURIComponent("/leaderboard")}`);
    }
  }, [accountLoading, account, router]);

  useEffect(() => {
    // RLS only lets signed-in users read profiles; skip the doomed query.
    if (authLoading || !isAuthed) return;
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await supabase
          .from("profiles")
          .select("id, username, display_name, rating, games_played, wins, losses, draws")
          .order("rating", { ascending: false })
          .limit(50);
        if (cancelled) return;
        // A rejection used to leave `loading` true forever ("Loading…"
        // spinner that never resolves); a handled error showed the wrong
        // empty-state message.
        if (error) {
          setLoadError(true);
        } else {
          setRows((data as Row[]) ?? []);
        }
      } catch {
        if (!cancelled) setLoadError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [supabase, authLoading, isAuthed]);

  return (
    <div className="min-h-screen bg-page">
      <NavBar />
      <div className="px-4 md:px-8 py-10">
        <h1 className="text-3xl font-bold lowercase text-[#0a0a0a] dark:text-[#f5f5f5] mb-1">leaderboard</h1>
        <p className="text-gray-500 dark:text-gray-400 mb-8">See who's on top.</p>

        <div className="rounded-[26px] bg-card overflow-hidden">
          {loading && <p className="text-[#a3a3a3] p-6 text-sm">Loading…</p>}
          {loadError && !loading && (
            <div className="p-6 text-center">
              <p className="text-[#a3a3a3] text-sm mb-3">
                Could not load the leaderboard. Check your connection.
              </p>
              <button
                onClick={() => window.location.reload()}
                className="rounded-full bg-white px-5 py-2 text-sm font-medium text-[#0a0a0a] hover:brightness-95 transition"
              >
                Retry
              </button>
            </div>
          )}
          {!loading && !loadError && rows.length === 0 && (
            <p className="text-[#a3a3a3] p-6 text-sm">No rated players yet.</p>
          )}
          {rows.map((row, i) => (
            <div
              key={row.id}
              className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-white/5 last:border-0"
            >
              <div className="flex items-center gap-3 sm:gap-4 min-w-0">
                <span
                  className="w-6 text-sm font-bold shrink-0"
                  style={{ color: MEDAL[i] ?? "#a3a3a3" }}
                >
                  {i + 1}
                </span>
                <Link href={`/member/${row.username}`} className="min-w-0 hover:opacity-80 transition-opacity">
                  <span className="text-white text-[15px] block truncate">
                    {row.display_name ?? row.username}
                  </span>
                  <span className="text-[#a3a3a3] text-xs block truncate">
                    @{row.username}
                  </span>
                </Link>
              </div>
              <div className="flex items-center gap-3 sm:gap-6 text-xs sm:text-sm shrink-0">
                <span className="text-[#a3a3a3]">
                  {row.wins}W {row.losses}L {row.draws}D
                </span>
                <span className="text-white font-bold w-11 sm:w-12 text-right">{row.rating}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
