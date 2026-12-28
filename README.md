# Chess

A full-stack chess web app built for fast casual and rated play: create a room link or 6-character code to play a friend live, play locally on one device (Pass & Play), practice against an AI bot, solve tactics puzzles, track your Elo rating, and analyze finished games with Stockfish in the browser.

**Live demo:** https://chess-a-3779.vercel.app

## Features

- **Live multiplayer by room code or link** (`/play/new`, `/play/[roomCode]`) — create a timed or casual/rated room, copy the 6-character room code or invite link (with mobile native Share), join by code or URL, 3-2-1 countdown, real-time sync via Supabase Realtime Broadcast + Postgres Changes, and collapsible in-game chat.
- **Server-validated chess rules & clocks** — every move is validated server-side with `chess.js` (checkmate, stalemate, threefold repetition, fifty-move rule, insufficient material), base time + increment clocks freeze on game end, and a client watchdog flags expired clocks when they hit zero.
- **Resign, draw offers & rematch** — confirmable resignation, draw offer / withdraw / accept / decline, post-game rematch with swapped colors, and PGN export.
- **Elo ratings** — rated human games update player ratings atomically inside Postgres (`apply_elo_update`, idempotent per game).
- **Pass & Play** (`/play/local`) — offline 2-player mode on a single device with optional auto-flip after each move and undo.
- **Play vs bot** (`/play/bot`) — custom minimax + alpha-beta Web Worker engine with 4 strength levels (Novice to Master), optional clocks, and undo. *(Saving finished bot games to the database requires applying `supabase/migrations/20261212_bot_games.sql`.)*
- **Tactics puzzles** (`/puzzles`) — 15 built-in tactical puzzles plus Lichess Daily Puzzle fetch, difficulty/theme filters, progressive hints, and streak/rating tracking in `localStorage` *(and cloud sync when `supabase/migrations/20261212_puzzle_stats.sql` is applied)*.
- **Post-game Stockfish analysis** (`/analysis/[gameId]`) — client-side Stockfish WASM evaluates positions with an eval bar, eval graph, selectable depth (12–18), and move labels (best / good / inaccuracy / mistake / blunder).
- **Board UX** — Staunton SVG chess pieces, drag-and-drop + click-to-move + keyboard arrow controls, 4 board color themes, Flip Board, right-click square highlights, sound toggle, and material advantage counter (`+N`).
- **Accounts, dashboard & leaderboard** — email/password + Google OAuth, one-time username onboarding, `/dashboard` (rating chart, W/L/D stats, recent games), `/games` (archive with filters), `/leaderboard` (top 50), `/member/[username]`, `/settings/profile`, and Light/Dark mode.
- **PWA / Android TWA ready** — `public/manifest.json`, `public/sw.js` service worker, and `public/.well-known/assetlinks.json`.

## Tech stack

| Layer | Choice |
|---|---|
| Framework | Next.js 14 (App Router), React 18, TypeScript |
| Database / Auth / Realtime | Supabase (Postgres with RLS, Auth, Realtime Broadcast & Postgres Changes) |
| Chess rules | `chess.js` (client and server) |
| Analysis engine | Stockfish WASM (`public/stockfish/stockfish.js`, `stockfish.wasm`) |
| Styling & UI | Tailwind CSS, `framer-motion`, `lucide-react`, `recharts`, `Inter` font |
| Rate limiting | Upstash Redis (optional; in-memory fallback) |

## Getting started

### 1. Prerequisites

- Node.js 18+
- A Supabase project

### 2. Environment variables

Copy `.env.local.example` to `.env.local` and fill in your values (never commit `.env.local`):

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL (public) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public anon key (safe in browser, protected by RLS) |
| `SUPABASE_SERVICE_ROLE_KEY` | Secret server-only admin key (required for game/move/Elo API routes) |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Optional shared rate limiting |

### 3. Database setup

- **Fresh Supabase project:** run `supabase/schema.sql` in the Supabase SQL editor, then apply any newer files in `supabase/migrations/` in filename order.
- **Existing project:** apply all files in `supabase/migrations/` in filename order (`20261212_bot_games.sql` and `20261212_puzzle_stats.sql` enable saving bot games and cloud puzzle stats; without them, the app falls back cleanly on dashboard/games/puzzles).

### 4. Install & run locally

```bash
npm install
npm run dev          # http://localhost:3000
```

Production build & server:

```bash
npm run lint
npx tsc --noEmit
npm run build
npm start            # custom hardened server.js on PORT (default 3000)
```

## Deployment notes

- **Vercel:** Connect the repository and set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` in Vercel Project Settings.
- **Supabase Auth URLs:** Set Site URL to `https://chess-a-3779.vercel.app` and add `https://chess-a-3779.vercel.app/auth/callback` (plus `http://localhost:3000/**` for local Google OAuth testing) under **Authentication → URL Configuration → Redirect URLs**.
- **Supabase Realtime:** Ensure `games`, `moves`, and `game_messages` are enabled in the `supabase_realtime` publication.

## Project layout

```text
app/            # App Router pages and API routes
components/     # Board, game controls, nav, dashboard, UI primitives
hooks/          # useAuth, useGameRealtime, useClock, useBoardTheme, …
lib/chess/      # chess.js wrapper, bot minimax worker, Stockfish worker, puzzles
lib/supabase/   # Browser, server, and service-role admin clients + Elo helper
supabase/       # schema.sql and SQL migrations
public/         # stockfish WASM, PWA manifest, service worker, icons, assetlinks
server.js       # Hardened Node production server
```
