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
import { cn } from "@/lib/utils";

type ResultFilter = "all" | "win" | "loss" | "draw";
type TypeFilter = "all" | "rated" | "casual" | "bot";

interface ArchiveGame {
  id: string;
  room_code: string;
  result: string | null;
  ended_at: string | null;
  is_rated: boolean;
  time_control_minutes: number;
  time_control_increment: number;
  bot_difficulty: string | null;
  white_player_id: string | null;
  white: { username: string; display_name: string } | null;
  black: { username: string; display_name: string } | null;
}

const GAME_SELECT_BASE =
  "id, room_code, result, ended_at, is_rated, time_control_minutes, time_control_increment, " +
  "white_player_id, " +
  "white:profiles!games_white_player_id_fkey(username, display_name), " +
  "black:profiles!games_black_player_id_fkey(username, display_name)";
const GAME_SELECT = `${GAME_SELECT_BASE}, bot_difficulty`;

const PAGE_SIZE = 25;

const RESULT_FILTERS: { value: ResultFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "win", label: "Wins" },
  { value: "loss", label: "Losses" },
  { value: "draw", label: "Draws" },
];

const TYPE_FILTERS: { value: TypeFilter; label: string }[] = [
  { value: "all", label: "All games" },
  { value: "rated", label: "Rated" },
  { value: "casual", label: "Casual" },
  { value: "bot", label: "Vs bot" },
];

const RESULT_BADGE: Record<string, { label: string; cls: string }> = {
  win: { label: "W", cls: "bg-[#34c77b]/15 text-[#34c77b]" },
  loss: { label: "L", cls: "bg-[#ef4444]/15 text-[#ef4444]" },
  draw: { label: "D", cls: "bg-white/10 text-[#a3a3a3]" },
};

// Full history of my finished games with result/type filters — the dashboard
// only ever shows the last ten.
export default function GamesPage() {
  const { user, isAuthed, loading: authLoading } = useAuth();
  const router = useRouter();
  const supabase = createClient();

  const [games, setGames] = useState<ArchiveGame[]>([]);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [deltas, setDeltas] = useState<Map<string, number>>(new Map());
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultFilter, setResultFilter] = useState<ResultFilter>("all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  // Discards responses from a load that a filter change (or newer load)
  // superseded — otherwise a slow old query landing last overwrites the list
  // with rows that don't match the active filters.
  const loadSeq = useRef(0);

  const load = useCallback(
    async (offset: number) => {
      if (!user) return;
      const seq = ++loadSeq.current;
      const uid = user.id;
      const runQuery = (includeBotCol: boolean) => {
        let query = supabase
          .from("games")
          .select(includeBotCol ? GAME_SELECT : GAME_SELECT_BASE, { count: "exact" })
          .eq("status", "completed")
          // Always restrict to my games; the result filter below ANDs on top.
          .or(`white_player_id.eq.${uid},black_player_id.eq.${uid}`);

        if (resultFilter === "win") {
          query = query.or(
            `and(white_player_id.eq.${uid},result.eq."1-0"),and(black_player_id.eq.${uid},result.eq."0-1")`
          );
        } else if (resultFilter === "loss") {
          query = query.or(
            `and(white_player_id.eq.${uid},result.eq."0-1"),and(black_player_id.eq.${uid},result.eq."1-0")`
          );
        } else if (resultFilter === "draw") {
          query = query.or(`result.eq."1/2-1/2"`);
        }

        if (typeFilter === "rated") {
          query = includeBotCol
            ? query.eq("is_rated", true).is("bot_difficulty", null)
            : query.eq("is_rated", true);
        } else if (typeFilter === "casual") {
          query = includeBotCol
            ? query.eq("is_rated", false).is("bot_difficulty", null)
            : query.eq("is_rated", false);
        } else if (typeFilter === "bot") {
          query = includeBotCol
            ? query.not("bot_difficulty", "is", null)
            : query.is("white_player_id", null).is("black_player_id", null);
        }

        return query
          .order("ended_at", { ascending: false, nullsFirst: false })
          .range(offset, offset + PAGE_SIZE - 1);
      };

      let { data, error: qError, count } = await runQuery(true);
      if (qError?.code === "42703") {
        ({ data, error: qError, count } = await runQuery(false));
      }
      if (seq !== loadSeq.current) return; // superseded by a newer load

      if (qError) {
        console.error("games archive failed", qError);
        setError("Could not load your games.");
        setLoading(false);
        setLoadingMore(false);
        return;
      }

      const rows = (data ?? []) as unknown as ArchiveGame[];
      setGames((prev) => (offset === 0 ? rows : [...prev, ...rows]));
      if (offset === 0) setTotalCount(count);
      setError(null);

      // Rating movement per game, scoped to just this batch.
      if (rows.length > 0) {
        const { data: history } = await supabase
          .from("rating_history")
          .select("game_id, rating_before, rating_after")
          .eq("player_id", uid)
          .in(
            "game_id",
            rows.map((g) => g.id)
          );
        if (history) {
          if (seq !== loadSeq.current) return; // superseded mid-flight
          setDeltas((prev) => {
            const next = new Map(prev);
            for (const row of history) {
              next.set(row.game_id, row.rating_after - row.rating_before);
            }
            return next;
          });
        }
      }

      setLoading(false);
      setLoadingMore(false);
    },
    [user, supabase, resultFilter, typeFilter]
  );

  // (Re)load from the top whenever a filter changes.
  useEffect(() => {
    if (authLoading) return;
    if (!isAuthed || !user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setGames([]);
    setTotalCount(null);
    void load(0);
  }, [authLoading, isAuthed, user, load]);

  const hasMore = totalCount !== null && games.length < totalCount;

  function opponentOf(g: ArchiveGame): string {
    const opponent = g.white_player_id === user?.id ? g.black : g.white;
    return (
      opponent?.display_name ??
      opponent?.username ??
      botDisplayName(g.bot_difficulty) ??
      "Opponent"
    );
  }

  function outcomeOf(g: ArchiveGame): "win" | "loss" | "draw" {
    if (g.result === "1/2-1/2") return "draw";
    const iAmWhite = g.white_player_id === user?.id;
    const whiteWon = g.result === "1-0";
    return whiteWon === iAmWhite ? "win" : "loss";
  }

  return (
    <div className="min-h-screen bg-page">
      <NavBar />
      <div className="max-w-3xl mx-auto px-4 py-8">
        <div className="flex items-baseline justify-between mb-1">
          <h1 className="text-3xl font-bold lowercase text-[#0a0a0a] dark:text-[#f5f5f5]">my games</h1>
          {totalCount !== null && (
            <span className="text-gray-600 dark:text-[#a3a3a3] text-sm">{totalCount} total</span>
          )}
        </div>
        <p className="text-gray-600 dark:text-[#a3a3a3] text-sm mb-6">Your finished games, newest first.</p>

        {!user && !authLoading && (
          <div className="rounded-2xl bg-card p-8 text-center">
            <p className="text-[#a3a3a3] mb-4">Sign in to see your game history.</p>
            <PillButton variant="primary" onClick={() => router.push("/sign-in?next=/games")}>
              Sign in
            </PillButton>
          </div>
        )}

        {user && (
          <>
            <div className="flex flex-col gap-2 mb-6">
              <div className="flex flex-wrap gap-2">
                {RESULT_FILTERS.map((f) => (
                  <button
                    key={f.value}
                    onClick={() => setResultFilter(f.value)}
                    className={cn(
                      "rounded-full px-4 py-1.5 text-xs font-medium transition-colors",
                      resultFilter === f.value
                        ? "bg-white text-[#0a0a0a] shadow-sm ring-1 ring-black/10 dark:ring-0"
                        : "bg-card-alt text-[#a3a3a3] hover:text-white"
                    )}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                {TYPE_FILTERS.map((f) => (
                  <button
                    key={f.value}
                    onClick={() => setTypeFilter(f.value)}
                    className={cn(
                      "rounded-full px-4 py-1.5 text-xs font-medium transition-colors",
                      typeFilter === f.value
                        ? "bg-white text-[#0a0a0a] shadow-sm ring-1 ring-black/10 dark:ring-0"
                        : "bg-card-alt text-[#a3a3a3] hover:text-white"
                    )}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {loading && <p className="text-gray-600 dark:text-[#a3a3a3]">Loading games…</p>}
            {error && <p className="text-[#ef4444]">{error}</p>}

            {!loading && !error && games.length === 0 && (
              <p className="text-gray-600 dark:text-[#a3a3a3] text-sm">No games match these filters.</p>
            )}

            {games.length > 0 && (
              <ul className="flex flex-col gap-3">
                {games.map((g) => {
                  const outcome = outcomeOf(g);
                  const badge = RESULT_BADGE[outcome];
                  const delta = deltas.get(g.id);
                  return (
                    <li key={g.id}>
                      <Link
                        href={`/analysis/${g.id}`}
                        className="flex items-center justify-between gap-4 rounded-2xl bg-card px-4 py-3.5 hover:bg-card-alt transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="text-white text-sm font-medium truncate">
                            vs {opponentOf(g)}
                          </p>
                          <p className="text-[#a3a3a3] text-xs mt-0.5 truncate">
                            {formatTimeControl(g.time_control_minutes, g.time_control_increment)} ·{" "}
                            {g.bot_difficulty
                              ? "Vs bot"
                              : g.is_rated
                                ? "Rated"
                                : "Casual"}
                            {g.ended_at ? ` · ${new Date(g.ended_at).toLocaleDateString()}` : ""}
                          </p>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          {delta !== undefined && !g.bot_difficulty && (
                            <span
                              className={cn(
                                "text-xs font-mono",
                                delta > 0 ? "text-[#34c77b]" : delta < 0 ? "text-[#ef4444]" : "text-[#a3a3a3]"
                              )}
                            >
                              {delta > 0 ? "+" : ""}
                              {delta}
                            </span>
                          )}
                          <span
                            className={cn(
                              "h-7 w-7 flex items-center justify-center rounded-lg text-xs font-bold",
                              badge.cls
                            )}
                          >
                            {badge.label}
                          </span>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}

            {hasMore && !loading && (
              <div className="mt-5 flex justify-center">
                <PillButton
                  variant="secondary"
                  onClick={() => {
                    setLoadingMore(true);
                    void load(games.length);
                  }}
                  disabled={loadingMore}
                >
                  {loadingMore ? "Loading…" : "Load more"}
                </PillButton>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
