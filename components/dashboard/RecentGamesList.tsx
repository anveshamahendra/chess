import Link from "next/link";

export interface RecentGame {
  id: string;
  opponentName: string;
  result: "win" | "loss" | "draw";
  ratingDelta: number | null;
  tcLabel: string;
  playedAt: string;
}

const RESULT_STYLES: Record<RecentGame["result"], string> = {
  win: "text-[#34c77b]",
  loss: "text-[#ef4444]",
  draw: "text-[#a3a3a3]",
};

export function RecentGamesList({
  games,
  loading = false,
}: {
  games: RecentGame[];
  loading?: boolean;
}) {
  return (
    <div className="rounded-2xl bg-card p-5">
      <div className="flex items-center justify-between mb-4">
        <p className="text-[#a3a3a3] text-sm">Recent games</p>
        <Link href="/games" className="text-xs text-[#5b8def] hover:underline">
          View all
        </Link>
      </div>
      {games.length === 0 && (
        <p className="text-[#a3a3a3]/60 text-sm">
          {loading ? "Loading recent games…" : "No games played yet."}
        </p>
      )}
      <div className="divide-y divide-white/5">
        {games.map((g) => (
          <Link
            key={g.id}
            href={`/analysis/${g.id}`}
            className="flex items-center justify-between py-3 hover:bg-white/[0.03] -mx-2 px-2 rounded-lg transition-colors"
          >
            <div>
              <p className="text-white text-[15px]">vs {g.opponentName}</p>
              <p className="text-[#a3a3a3] text-xs">
                {g.tcLabel} · {g.playedAt}
              </p>
            </div>
            <div className="text-right">
              <p className={`text-sm font-bold capitalize ${RESULT_STYLES[g.result]}`}>{g.result}</p>
              <p className="text-[#a3a3a3] text-xs">
                {g.ratingDelta === null
                  ? "unrated"
                  : `${g.ratingDelta >= 0 ? "+" : ""}${g.ratingDelta}`}
              </p>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
