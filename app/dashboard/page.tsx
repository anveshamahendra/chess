"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { NavBar } from "@/components/nav/NavBar";
import { PillButton } from "@/components/ui/PillButton";
import { StatCard } from "@/components/dashboard/StatCard";
import { RecentGamesList, RecentGame } from "@/components/dashboard/RecentGamesList";
import { useAuth } from "@/hooks/useAuth";
import { useMyAccount } from "@/hooks/useMyAccount";
import { createClient } from "@/lib/supabase/client";
import { botDisplayName } from "@/lib/botDifficulty";
import { formatTimeControl } from "@/lib/timeControl";

// recharts is heavy — keep it out of the initial dashboard chunk.
const RatingChart = dynamic(
  () => import("@/components/dashboard/RatingChart").then((m) => m.RatingChart),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-2xl bg-card p-5 h-64">
        <div className="h-4 w-32 rounded bg-black/5 dark:bg-white/10 animate-pulse mb-4" />
        <div className="h-40 rounded-xl bg-black/5 dark:bg-white/10 animate-pulse" />
      </div>
    ),
  },
);

export default function DashboardPage() {
  const { isAuthed, loading: authLoading } = useAuth();
  const { account, loading: accountLoading } = useMyAccount();
  const router = useRouter();
  const supabase = createClient();

  const [ratingHistory, setRatingHistory] = useState<{ date: string; rating: number }[]>([]);
  const [recentGames, setRecentGames] = useState<RecentGame[]>([]);
  const [statsLoading, setStatsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (!authLoading && !isAuthed) router.push("/sign-in");
  }, [authLoading, isAuthed, router]);

  // Google users who haven't picked a username yet belong in onboarding.
  useEffect(() => {
    if (!accountLoading && account && !account.username_confirmed) {
      router.replace(`/onboarding/username?next=${encodeURIComponent("/dashboard")}`);
    }
  }, [accountLoading, account, router]);

  useEffect(() => {
    if (!account) return;
    let cancelled = false;
    setLoadError(false);
    setStatsLoading(true);

    (async () => {
      try {
        const GAME_COLS_BASE =
          "id, white_player_id, black_player_id, result, ended_at, time_control_minutes, time_control_increment, white:profiles!games_white_player_id_fkey(display_name, username), black:profiles!games_black_player_id_fkey(display_name, username)";
        const fetchGames = (cols: string) =>
          supabase
            .from("games")
            .select(cols)
            .or(`white_player_id.eq.${account.id},black_player_id.eq.${account.id}`)
            .eq("status", "completed")
            .order("ended_at", { ascending: false })
            .limit(10);

        const [historyRes, initialGamesRes, deltaRes] = await Promise.all([
          supabase
            .from("rating_history")
            .select("rating_after, created_at")
            .eq("player_id", account.id)
            .order("created_at", { ascending: true }),
          fetchGames(`${GAME_COLS_BASE}, bot_difficulty`),
          supabase
            .from("rating_history")
            .select("game_id, rating_before, rating_after")
            .eq("player_id", account.id),
        ]);

        const gamesRes =
          initialGamesRes.error?.code === "42703"
            ? await fetchGames(GAME_COLS_BASE)
            : initialGamesRes;

        if (cancelled) return;
        if (historyRes.error || gamesRes.error || deltaRes.error) {
          setLoadError(true);
          return;
        }

        setRatingHistory(
          (historyRes.data ?? []).map((r: any) => ({
            date: new Date(r.created_at).toLocaleDateString(),
            rating: r.rating_after,
          }))
        );

        // Per-game rating movement so recent games don't all show "+0".
        const deltaByGame = new Map<string, number>();
        for (const row of deltaRes.data ?? []) {
          deltaByGame.set(row.game_id, row.rating_after - row.rating_before);
        }

        const games: RecentGame[] = (gamesRes.data ?? []).map((g: any) => {
          const isWhite = g.white_player_id === account.id;
          const opponent = isWhite ? g.black : g.white;
          const opponentName =
            opponent?.display_name ??
            opponent?.username ??
            botDisplayName(g.bot_difficulty) ??
            "opponent";
          let result: RecentGame["result"] = "draw";
          if (g.result === "1-0") result = isWhite ? "win" : "loss";
          if (g.result === "0-1") result = isWhite ? "loss" : "win";
          return {
            id: g.id,
            opponentName,
            result,
            // Bot games are unrated and have no rating_history row.
            ratingDelta: g.bot_difficulty ? null : deltaByGame.get(g.id) ?? 0,
            tcLabel: formatTimeControl(g.time_control_minutes, g.time_control_increment),
            playedAt: g.ended_at ? new Date(g.ended_at).toLocaleDateString() : "",
          };
        });
        setRecentGames(games);
      } catch {
        if (!cancelled) setLoadError(true);
      } finally {
        if (!cancelled) setStatsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [account, supabase]);

  // If the account RPC fails, don't skeleton forever with no way out.
  const failed = !authLoading && !accountLoading && !account;
  const loading = authLoading || accountLoading || (!account && !failed);

  if (failed) {
    return (
      <div className="min-h-screen bg-page">
        <NavBar />
        <div className="px-4 py-10 text-center">
          <p className="text-gray-600 dark:text-gray-400 mb-4">
            Could not load your account. Check your connection and try again.
          </p>
          <PillButton variant="primary" onClick={() => window.location.reload()}>
            Retry
          </PillButton>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-page">
      <NavBar />
      <div className="px-4 md:px-8 py-10">
        <div className="flex items-start justify-between gap-4 mb-1">
          <h1 className="text-3xl font-bold text-[#0a0a0a] dark:text-[#f5f5f5]">
            {loading ? "\u00a0" : account!.display_name ?? account!.username}
          </h1>
          <Link
            href="/settings/profile"
            className="text-sm text-gray-500 dark:text-gray-400 hover:text-violet-600 dark:hover:text-white transition-colors underline mt-2"
          >
            settings
          </Link>
        </div>
        {loading ? (
          <div className="h-6 mb-8" />
        ) : (
          <p className="text-gray-500 dark:text-gray-400 mb-8">
            <Link
              href={`/member/${account!.username}`}
              className="hover:text-violet-600 dark:hover:text-white transition-colors"
            >
              @{account!.username}
            </Link>{" "}
            · your rating, your stats, your games.
          </p>
        )}

        {loading ? (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-24 rounded-2xl bg-black/5 dark:bg-white/10 animate-pulse" />
              ))}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="h-64 rounded-2xl bg-black/5 dark:bg-white/10 animate-pulse" />
              <div className="h-64 rounded-2xl bg-black/5 dark:bg-white/10 animate-pulse" />
            </div>
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
              <StatCard label="Rating" value={account!.rating} />
              <StatCard label="Games played" value={account!.games_played} />
              <StatCard label="Wins" value={account!.wins} />
              <StatCard label="Losses / draws" value={`${account!.losses} / ${account!.draws}`} />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {loadError ? (
                <div className="rounded-2xl bg-card p-5 h-64 flex flex-col items-center justify-center gap-3 text-center">
                  <p className="text-[#a3a3a3] text-sm">
                    Could not load your stats. Check your connection.
                  </p>
                  <PillButton variant="secondary" onClick={() => window.location.reload()}>
                    Retry
                  </PillButton>
                </div>
              ) : (
                <>
                  <RatingChart data={ratingHistory} />
                  <RecentGamesList games={recentGames} loading={statsLoading} />
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
