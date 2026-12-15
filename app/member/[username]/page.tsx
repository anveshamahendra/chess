"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { NavBar } from "@/components/nav/NavBar";
import { PillButton, PillLink } from "@/components/ui/PillButton";
import { useAuth } from "@/hooks/useAuth";
import { createClient } from "@/lib/supabase/client";
import { botDisplayName } from "@/lib/botDifficulty";
import { useNotifications } from "@/components/notifications/NotificationsProvider";

interface MemberProfile {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  avatar_color: string | null;
  rating: number;
  games_played: number;
  wins: number;
  losses: number;
  draws: number;
}

interface ProfileGame {
  id: string;
  result: string | null;
  ended_at: string | null;
  bot_difficulty: string | null;
  white_player_id: string | null;
  white: { username: string; display_name: string } | null;
  black: { username: string; display_name: string } | null;
}

type Status = "loading" | "found" | "missing" | "signin" | "error";

export default function MemberPage() {
  const { username } = useParams<{ username: string }>();
  const { isAuthed, loading: authLoading } = useAuth();
  const { onlineUserIds } = useNotifications();
  const supabase = createClient();

  const [status, setStatus] = useState<Status>("loading");
  const [profile, setProfile] = useState<MemberProfile | null>(null);
  const [recent, setRecent] = useState<ProfileGame[]>([]);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (authLoading) return;
    // RLS only lets signed-in users read profiles — same as the leaderboard.
    if (!isAuthed) {
      setStatus("signin");
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await supabase
          .from("profiles")
          .select(
            "id, username, display_name, avatar_url, avatar_color, rating, games_played, wins, losses, draws"
          )
          // eq, not ilike: usernames are stored lowercase by the format
          // constraint, and ilike would treat "_" as a wildcard.
          .eq("username", username.toLowerCase())
          .maybeSingle();
        if (cancelled) return;
        // A network rejection (unlike a handled query error) used to leave
        // the skeleton up forever.
        if (error) throw error;
        if (data) {
          setProfile(data as MemberProfile);
          setStatus("found");
          // Their last few finished games: spectator RLS lets any signed-in
          // user read games that have left the waiting room.
          const colsWithBot =
            "id, result, ended_at, bot_difficulty, white_player_id, " +
            "white:profiles!games_white_player_id_fkey(username, display_name), " +
            "black:profiles!games_black_player_id_fkey(username, display_name)";
          const colsBase =
            "id, result, ended_at, white_player_id, " +
            "white:profiles!games_white_player_id_fkey(username, display_name), " +
            "black:profiles!games_black_player_id_fkey(username, display_name)";
          let { data: recentGames, error: recentErr } = await supabase
            .from("games")
            .select(colsWithBot)
            .or(`white_player_id.eq.${data.id},black_player_id.eq.${data.id}`)
            .eq("status", "completed")
            .order("ended_at", { ascending: false, nullsFirst: false })
            .limit(5);
          if (recentErr?.code === "42703") {
            ({ data: recentGames } = await supabase
              .from("games")
              .select(colsBase)
              .or(`white_player_id.eq.${data.id},black_player_id.eq.${data.id}`)
              .eq("status", "completed")
              .order("ended_at", { ascending: false, nullsFirst: false })
              .limit(5));
          }
          if (!cancelled) setRecent((recentGames ?? []) as unknown as ProfileGame[]);
        } else {
          setStatus("missing");
        }
      } catch {
        if (!cancelled) setStatus("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [username, isAuthed, authLoading, supabase, reloadKey]);

  return (
    <div className="min-h-screen bg-page">
      <NavBar />
      <div className="flex justify-center px-4 py-10">
        <div className="w-full max-w-md rounded-[26px] bg-card p-8">
          {status === "loading" && (
            <div className="flex flex-col items-center gap-4">
              <div className="h-20 w-20 rounded-full bg-white/10 animate-pulse" />
              <div className="h-4 w-32 rounded bg-white/10 animate-pulse" />
            </div>
          )}

          {status === "signin" && (
            <div className="text-center">
              <p className="text-[#a3a3a3] text-sm mb-4">
                Sign in to view player profiles.
              </p>
              <PillLink href="/sign-in" variant="primary">
                Sign in
              </PillLink>
            </div>
          )}

          {status === "error" && (
            <div className="text-center">
              <p className="text-[#a3a3a3] text-sm mb-4">
                Couldn't load this profile. Check your connection and try again.
              </p>
              <PillButton variant="secondary" onClick={() => setReloadKey((k) => k + 1)}>
                Retry
              </PillButton>
            </div>
          )}

          {status === "missing" && (
            <div className="text-center">
              <h1 className="text-2xl font-bold lowercase text-white mb-2">
                player not found
              </h1>
              <p className="text-[#a3a3a3] text-sm mb-6">
                No player is registered as @{username.toLowerCase()}.
              </p>
              <PillLink href="/leaderboard" variant="secondary">
                Back to leaderboard
              </PillLink>
            </div>
          )}

          {status === "found" && profile && (
            <div className="flex flex-col items-center text-center">
              {profile.avatar_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={profile.avatar_url}
                  alt=""
                  className="h-20 w-20 rounded-full object-cover bg-white/10 mb-4"
                />
              ) : (
                <div
                  className="h-20 w-20 rounded-full flex items-center justify-center text-3xl font-bold text-white mb-4"
                  style={{ backgroundColor: profile.avatar_color || "#5B8DEF" }}
                >
                  {(profile.display_name ?? profile.username)[0]?.toUpperCase()}
                </div>
              )}
              <h1 className="text-2xl font-bold text-white flex items-center justify-center gap-2">
                {profile.display_name ?? profile.username}
                {onlineUserIds.has(profile.id) && (
                  <span className="h-2.5 w-2.5 rounded-full bg-[#34c77b]" title="Online" />
                )}
              </h1>
              <p className="text-[#a3a3a3] text-sm mb-6">@{profile.username}</p>

              <div className="w-full grid grid-cols-2 gap-3 mb-3">
                <div className="rounded-2xl bg-card-alt p-4">
                  <p className="text-white text-2xl font-bold">{profile.rating}</p>
                  <p className="text-[#a3a3a3] text-xs">rating</p>
                </div>
                <div className="rounded-2xl bg-card-alt p-4">
                  <p className="text-white text-2xl font-bold">{profile.games_played}</p>
                  <p className="text-[#a3a3a3] text-xs">games played</p>
                </div>
              </div>
              <div className="w-full grid grid-cols-3 gap-3">
                <div className="rounded-2xl bg-card-alt p-4">
                  <p className="text-white text-lg font-bold">{profile.wins}</p>
                  <p className="text-[#a3a3a3] text-xs">wins</p>
                </div>
                <div className="rounded-2xl bg-card-alt p-4">
                  <p className="text-white text-lg font-bold">{profile.losses}</p>
                  <p className="text-[#a3a3a3] text-xs">losses</p>
                </div>
                <div className="rounded-2xl bg-card-alt p-4">
                  <p className="text-white text-lg font-bold">{profile.draws}</p>
                  <p className="text-[#a3a3a3] text-xs">draws</p>
                </div>
              </div>

              {recent.length > 0 && (
                <div className="w-full mt-6 text-left">
                  <p className="text-[#a3a3a3] text-xs mb-2">Recent games</p>
                  <div className="divide-y divide-white/5 rounded-2xl bg-card-alt overflow-hidden">
                    {recent.map((g) => {
                      const iAmWhite = g.white_player_id === profile.id;
                      const opponent = iAmWhite ? g.black : g.white;
                      const opponentName =
                        opponent?.display_name ??
                        opponent?.username ??
                        botDisplayName(g.bot_difficulty) ??
                        "Opponent";
                      const outcome =
                        g.result === "1/2-1/2"
                          ? "draw"
                          : (g.result === "1-0") === iAmWhite
                            ? "win"
                            : "loss";
                      const label = outcome === "win" ? "W" : outcome === "loss" ? "L" : "D";
                      const color =
                        outcome === "win"
                          ? "text-[#34c77b]"
                          : outcome === "loss"
                            ? "text-[#ef4444]"
                            : "text-[#a3a3a3]";
                      return (
                        <Link
                          key={g.id}
                          href={`/analysis/${g.id}`}
                          className="flex items-center justify-between px-4 py-3 hover:bg-white/[0.03] transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="text-white text-sm truncate">vs {opponentName}</p>
                            <p className="text-[#a3a3a3] text-xs">
                              {g.ended_at ? new Date(g.ended_at).toLocaleDateString() : ""}
                            </p>
                          </div>
                          <span className={`text-sm font-bold ${color}`}>{label}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
