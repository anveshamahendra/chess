"use client";

import { motion } from "framer-motion";
import { NavBar } from "@/components/nav/NavBar";
import { FeatureCard } from "@/components/cards/FeatureCard";
import { Swords, Puzzle, Bot, LineChart, Trophy } from "lucide-react";

const features = [
  {
    title: "play",
    description: "Start a game, share the code, play live.",
    icon: Swords,
    accentColor: "var(--accent-play)",
    ctaLabel: "play chess",
    href: "/play/new",
    span: "md:col-span-3",
  },
  {
    title: "vs bot",
    description: "Practice against the computer, any difficulty.",
    icon: Bot,
    accentColor: "var(--accent-bot)",
    ctaLabel: "play a bot",
    href: "/play/bot",
    span: "md:col-span-3",
  },
  {
    title: "dashboard",
    description: "Your rating, your stats, your games.",
    icon: LineChart,
    accentColor: "var(--accent-dashboard)",
    ctaLabel: "view dashboard",
    href: "/dashboard",
    span: "md:col-span-2",
  },
  {
    title: "puzzles",
    description: "Sharpen your tactics, one puzzle at a time.",
    icon: Puzzle,
    accentColor: "var(--accent-puzzles)",
    ctaLabel: "play puzzles",
    href: "/puzzles",
    span: "md:col-span-2",
  },
  {
    title: "leaderboard",
    description: "See who's on top.",
    icon: Trophy,
    accentColor: "var(--accent-leaderboard)",
    ctaLabel: "view leaderboard",
    href: "/leaderboard",
    span: "md:col-span-2",
  },
];

export default function HomePage() {
  return (
    <div className="relative min-h-screen bg-page overflow-x-hidden">
      {/* Subtle ambient glow at the top for dialed.gg depth */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-28 left-1/2 -translate-x-1/2 h-72 w-[680px] max-w-full rounded-full bg-gradient-to-r from-[#5b8def]/15 via-[#34c77b]/12 to-[#8b5cf6]/15 blur-3xl"
      />

      <NavBar />

      <main className="relative px-4 md:px-8 pt-4 pb-12">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: "easeOut" }}
          className="mb-8"
        >
          <div className="inline-flex items-center gap-2 rounded-full bg-black/[0.05] dark:bg-white/[0.08] px-3 py-1 text-xs font-medium text-gray-600 dark:text-[#b8b8b8] mb-3.5">
            <span className="h-1.5 w-1.5 rounded-full bg-[#34c77b]" />
            Online · Bot · Pass &amp; Play · Puzzles
          </div>
          <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-[#0a0a0a] dark:text-[#f5f5f5] mb-2">
            Simple, clean chess.
          </h1>
          <p className="text-gray-600 dark:text-[#a3a3a3] text-sm sm:text-base max-w-xl">
            Play with a friend in seconds, challenge the AI, or sharpen your tactics.
          </p>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-6 gap-4">
          {features.map((f, i) => (
            <FeatureCard key={f.title} {...f} index={i} className={f.span} />
          ))}
        </div>
      </main>
    </div>
  );
}
