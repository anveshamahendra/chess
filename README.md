# Chess

A full-stack chess website: play a live game with a friend via an invite link, practice against a bot, solve puzzles, track your Elo rating, and analyze finished games with Stockfish — all in the browser.

Built with Next.js 14 (App Router) + Supabase (Postgres, Auth, Realtime).

## Features

- **Live multiplayer by invite link** — create a game, share the 6-char room URL, friend joins, 3-2-1 countdown, play. Every move is validated server-side with chess.js and synced in real time.
- **Chess clocks** — base time + increment, server-charged, timeout loses.
- **Resign / draw offers / rematch / draw rules** — checkmate, stalemate, threefold repetition, fifty-move, insufficient material; finished games can be replayed with colors swapped.
- **Elo ratings** — applied inside Postgres (`apply_elo_update`), service-role only, idempotent per game.
- **Dashboard & leaderboard** — rating chart, W/L/D stats, recent games, top 50.
- **Play vs bot** — custom minimax engine (alpha-beta, piece-square tables) in a Web Worker, 4 difficulties.
- **Puzzles** — built-in tactics plus an optional daily puzzle from the Lichess API.
- **Post-game analysis** — Stockfish (WASM) evaluates every position and labels best/good/inaccuracy/mistake/blunder with an eval bar.
- **Auth** — email/password + Google OAuth, one-time username onboarding for Google users.
- **PWA** — installable, offline shell via service worker.
- **Hardened server** — custom Node server (Slowloris timeouts, per-IP connection caps) + nginx config.

## Tech stack

| Layer | Choice |
|---|---|
| Framework | Next.js 14 App Router, React 18, TypeScript |
| Database / Auth / Realtime | Supabase (RLS on every table) |
| Chess rules | chess.js (client **and** server) |
| Analysis engine | Stockfish WASM (`public/stockfish/`) |
| Styling | Tailwind CSS, framer-motion, lucide-react |
| Rate limiting | Upstash Redis (optional; in-memory fallback) |

## Getting started

### 1. Prerequisites

- Node.js 18+
- A Supabase project

### 2. Environment

```bash
cp .env.local.example .env.local
```

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL (public) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public anon key — safe in the browser, gated by RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | **Secret** admin key. Server-only. **Required** — game writes go through it and fail closed if missing |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Optional: shared rate limiting across instances |

### 3. Database

- **Fresh project:** run `supabase/schema.sql` in the Supabase SQL editor (full schema, policies, functions).
- **Existing project:** apply the files in `supabase/migrations/` in filename order (they are idempotent). Latest: `20261206_race_guards.sql` (unique move/rating-history keys, idempotent Elo).

### 4. Install & run

```bash
npm install
npm run dev          # http://localhost:3000
```

Production:

```bash
npm run build
npm start            # hardened server.js on PORT (default 3000)
# or: npm run start:vanilla   # plain next start
```

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server on 0.0.0.0 |
| `npm run build` | Production build (includes type checking) |
| `npm start` | Run `server.js` (timeouts, connection limits, proxy header trust) |
| `npm run lint` | ESLint |

## Security model

- **RLS is the enforcement layer.** Profiles are readable by signed-in users; games/moves/analysis only by participants; rating history only by its owner. Clients can never write ratings, wins, or game rows.
- **API routes** (`app/api/*`) authenticate via session cookie, rate-limit per user/IP, re-validate moves with chess.js, and use the service-role client for writes.
- **Never expose** `SUPABASE_SERVICE_ROLE_KEY` or paste keys into client code.

## Deployment

- **Vercel:** connect the repo; set the three Supabase env vars. (Configured via `.vercel/` / project settings.)
- **VPS:** `npm run build && npm start` behind nginx — use `nginx/chess-app.conf` as the reverse-proxy config (rate limits, static caching) and point it at `PORT`.

## Project layout

```
app/            # pages (App Router) + API routes
components/     # board, game, nav, dashboard, ui
hooks/          # useAuth, useGameRealtime, useClock, …
lib/chess/      # chess.js wrapper, bot engine, Stockfish, puzzles
lib/supabase/   # browser / server / admin clients
supabase/       # schema.sql (source of truth) + migrations
public/stockfish/  # WASM engine
server.js       # hardened production server
nginx/          # reverse-proxy config
```

See `PROJECT_HANDOVER.md` for the full codebase map and viva preparation notes.
