"use client";

import { useState, useCallback } from "react";
import Link from "next/link";
import { Chess, Square } from "chess.js";
import { NavBar } from "@/components/nav/NavBar";
import { FeatureCard } from "@/components/cards/FeatureCard";
import { ChessBoard } from "@/components/board/ChessBoard";
import { BoardToolbar } from "@/components/board/BoardToolbar";
import { PillLink } from "@/components/ui/PillButton";
import { TIME_CONTROL_PRESETS } from "@/lib/timeControl";
import { playSound } from "@/lib/sounds";
import {
  Swords,
  Puzzle,
  Bot,
  LineChart,
  Trophy,
  Eye,
  Users,
  Zap,
  Clock,
  RotateCcw,
} from "lucide-react";

const TIME_CATEGORY_LABEL: Record<number, string> = {
  3: "Blitz",
  5: "Blitz",
  10: "Rapid",
  15: "Rapid",
};

const features = [
  {
    title: "play online",
    description: "Create a private room link or jump into Quick Match with live chess clocks.",
    icon: Swords,
    accentColor: "var(--accent-play)",
    ctaLabel: "play chess",
    href: "/play/new",
  },
  {
    title: "vs bot",
    description: "Practice anytime against 4 AI strength levels from 800 to 2200 Elo.",
    icon: Bot,
    accentColor: "var(--accent-bot)",
    ctaLabel: "play a bot",
    href: "/play/bot",
  },
  {
    title: "puzzles",
    description: "Sharpen your tactics with curated puzzles and the daily Lichess challenge.",
    icon: Puzzle,
    accentColor: "var(--accent-puzzles)",
    ctaLabel: "play puzzles",
    href: "/puzzles",
    tag: "new" as const,
  },
  {
    title: "watch live",
    description: "Spectate ongoing matches in real time or replay recently finished games.",
    icon: Eye,
    accentColor: "var(--accent-go)",
    ctaLabel: "watch games",
    href: "/watch",
  },
  {
    title: "friends",
    description: "See who's online, send friend requests, and challenge friends in one click.",
    icon: Users,
    accentColor: "var(--accent-analysis)",
    ctaLabel: "open friends",
    href: "/friends",
  },
  {
    title: "dashboard",
    description: "Track your Elo graph, W/L/D stats, and launch Stockfish game analysis.",
    icon: LineChart,
    accentColor: "var(--accent-dashboard)",
    ctaLabel: "view dashboard",
    href: "/dashboard",
  },
];

export default function HomePage() {
  const [sandboxChess] = useState(() => new Chess());
  const [sandboxFen, setSandboxFen] = useState("start");
  const [lastMove, setLastMove] = useState<{ from: Square; to: Square } | null>(null);
  const [flipped, setFlipped] = useState(false);

  const handleSandboxMove = useCallback(
    (from: Square, to: Square, promotion?: string) => {
      try {
        const move = sandboxChess.move({ from, to, promotion: promotion ?? "q" });
        if (!move) return;
        setSandboxFen(sandboxChess.fen());
        setLastMove({ from, to });
        if (sandboxChess.isGameOver()) playSound("gameEnd");
        else if (sandboxChess.inCheck()) playSound("check");
        else if (move.captured) playSound("capture");
        else playSound("move");
      } catch {
        // Ignore illegal move attempts
      }
    },
    [sandboxChess]
  );

  const handleResetSandbox = useCallback(() => {
    sandboxChess.reset();
    setSandboxFen("start");
    setLastMove(null);
  }, [sandboxChess]);

  return (
    <div className="min-h-screen bg-page">
      <NavBar />
      <main className="max-w-7xl mx-auto px-4 md:px-8 pt-4 pb-14">
        {/* Hero Quick-Play Hub */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center mb-12">
          <div className="lg:col-span-6 flex flex-col gap-6">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full bg-black/5 dark:bg-white/10 px-3 py-1 text-xs font-medium text-gray-700 dark:text-gray-300 mb-4">
                <Zap className="h-3.5 w-3.5 text-[#f5a524]" />
                Free · Real-time multiplayer · Stockfish analysis
              </div>
              <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-[#0a0a0a] dark:text-[#f5f5f5] leading-[1.08] mb-3">
                Play chess online,
                <br />
                clean and fast.
              </h1>
              <p className="text-gray-600 dark:text-[#a3a3a3] text-base max-w-lg">
                Challenge a friend with an instant link, queue a rated match, battle the AI bot, or review every move with Stockfish.
              </p>
            </div>

            {/* Quick Pairing Card */}
            <div className="rounded-[26px] bg-card p-6 shadow-xl">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-[#5b8def]" />
                  <span className="text-sm font-semibold text-white">Quick Play</span>
                </div>
                <span className="text-xs text-[#a3a3a3]">Pick a clock</span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-4">
                {TIME_CONTROL_PRESETS.map((tc) => (
                  <Link
                    key={tc.label}
                    href={`/play/new?m=${tc.minutes}&inc=${tc.increment}`}
                    className="group rounded-2xl bg-card-alt hover:bg-[#222] border border-white/5 hover:border-white/20 p-3 text-center transition-all"
                  >
                    <div className="text-base font-bold text-white group-hover:text-[#5b8def] transition-colors">
                      {tc.label}
                    </div>
                    <div className="text-[11px] text-[#a3a3a3]">
                      {TIME_CATEGORY_LABEL[tc.minutes] ?? "Live"}
                    </div>
                  </Link>
                ))}
              </div>

              <div className="flex flex-wrap gap-2.5">
                <PillLink href="/play/new" variant="primary" className="flex-1 text-center">
                  Play a friend
                </PillLink>
                <PillLink href="/play/bot" variant="secondary" className="flex-1 text-center">
                  Play vs bot
                </PillLink>
              </div>
            </div>

            {/* Quick Links Strip */}
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <Link
                href="/leaderboard"
                className="inline-flex items-center gap-1.5 font-medium text-gray-700 hover:text-black dark:text-gray-300 dark:hover:text-white transition-colors"
              >
                <Trophy className="h-4 w-4 text-[#f2c94c]" />
                Leaderboard
              </Link>
              <span className="text-gray-300 dark:text-white/20">·</span>
              <Link
                href="/games"
                className="font-medium text-gray-700 hover:text-black dark:text-gray-300 dark:hover:text-white transition-colors"
              >
                Game archive
              </Link>
              <span className="text-gray-300 dark:text-white/20">·</span>
              <Link
                href="/puzzles"
                className="font-medium text-gray-700 hover:text-black dark:text-gray-300 dark:hover:text-white transition-colors"
              >
                Daily puzzle
              </Link>
            </div>
          </div>

          {/* Interactive Preview Board */}
          <div className="lg:col-span-6 flex flex-col items-center">
            <div className="w-full max-w-[460px] flex flex-col items-center">
              <div className="w-full flex items-center justify-between px-1 mb-2">
                <span className="text-xs font-medium text-gray-500 dark:text-[#a3a3a3]">
                  Interactive board — drag or click pieces to try
                </span>
                {lastMove && (
                  <button
                    type="button"
                    onClick={handleResetSandbox}
                    className="inline-flex items-center gap-1 text-xs font-medium text-gray-600 hover:text-black dark:text-[#a3a3a3] dark:hover:text-white transition-colors"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset
                  </button>
                )}
              </div>
              <ChessBoard
                fen={sandboxFen}
                onMove={handleSandboxMove}
                orientation={flipped ? "black" : "white"}
                lastMove={lastMove}
                interactive={true}
              />
              <BoardToolbar
                flipped={flipped}
                onFlip={() => setFlipped((f) => !f)}
                className="mt-2"
              />
            </div>
          </div>
        </section>

        {/* Feature Cards */}
        <section>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {features.map((f) => (
              <FeatureCard key={f.title} {...f} />
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
