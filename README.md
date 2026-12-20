# Night of the Ninja Online

Online multiplayer adaptation of **Night of the Ninja** (4–11 players) built for friends on phones and laptops, running on Cloudflare's free plan with a single Worker, SQLite-backed Durable Objects (with WebSocket hibernation), and Cloudflare D1.

**Live site:** https://play.nightoftheninja.workers.dev

## Features

- **Full 4–11 player rules engine:** House Lotus vs. House Crane (plus Ronin on odd player counts), simultaneous 2-pass Ninja drafting, all 5 Night phases in strict initiative order (`1 → 6`), all 13 Ninja cards (including Shapeshifter inspection locks, Grave Digger immediate plays, Spirit Merchant peeks/swaps, Thief steals, Judge unreactable kills, Mirror Monk / Martyr reaction windows, and Mastermind reveal checks), House Reveal tiebreaks, and unlimited `[2, 2, 3, 3, 4]` Honor token reserve batches.
- **Authoritative zero-leak server:** Each player socket receives only `projectStateForPlayer(state, playerId)`. Hidden Houses, hands, discard/set-aside piles, opponent token values, and server-only match stats never cross the wire.
- **No-tell timing:** Every living player sees the same Play/Pass prompt each Night phase, and every attack target sees the same reaction window whether or not they hold a matching card.
- **Lobby room settings:** Relaxed / Normal / Fast presets, custom timers (or timers off), and configurable winning Honor target (`4–30`).
- **Round intel, per-seat notes & recent events:** Private peek log, per-seat notes with post-Shapeshifter staleness tags and client-only private guesses, live events feed, and an in-game Rulebook & card tap-to-explain modal.
- **Optional accounts, profiles & leaderboard:** Guest play by name or sign up with username + password (no email). Passwords are hashed with salted PBKDF2-SHA256 (`100,000` iterations) via Web Crypto, logins are rate-limited, sessions use `HttpOnly` cookies (auto-reclaiming your seat if you switch devices mid-game), and career stats / House records / top cards update after completed matches.
- **Rejoin options:** Session-cookie auto-return for signed-in players, private 6-character seat rejoin codes, and host seat reassignment for disconnected players.

## Architecture

TypeScript npm workspaces monorepo:

- `packages/shared` — Shared types, Zod protocol/action/account schemas, and in-game Rulebook data.
- `packages/engine` — Pure deterministic game state machine, `projectStateForPlayer`, hidden-info leak tests, and a 1,000-game bot simulator.
- `apps/server` — Cloudflare Worker + PartyServer Durable Object (`GameRoom` with `hibernate: true`), D1 accounts/stats/leaderboard API, and static SPA serving.
- `apps/web` — Mobile-first React 19 + Vite + Tailwind v4 web client (`partysocket`, `motion`, `howler`) with cut-paper Japanese night WebP art and CC0 sound effects (see [apps/web/public/audio/CREDITS.md](apps/web/public/audio/CREDITS.md)).

## Running Locally

**Prerequisites:** Node.js 22+ and npm.

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Apply the D1 database migration locally** (needed for accounts, profiles, and leaderboard):
   ```bash
   npm --workspace @notn/server run db:migrate:local
   ```

3. **Start the server and web dev server in two terminals:**
   ```bash
   # Terminal 1 — Cloudflare Worker + Durable Object + local D1 on 127.0.0.1:8787
   npm run dev:server

   # Terminal 2 — Vite dev server on 0.0.0.0:5173 (proxies /api and /parties to :8787)
   npm run dev:web
   ```

4. Open `http://localhost:5173` in your browser (or `http://<your-lan-ip>:5173` from phones on the same Wi-Fi).

## Testing

```bash
# Typecheck all workspaces
npm run typecheck

# Unit tests, D1 account/auth/stats tests (real SQLite),
# 120-game engine zero-leak audit, 24-game 4–11p wire-leak test,
# and 1,000-game deadlock-free simulator
npm test

# Production build
npm run build

# Playwright responsive layout & screenshot suite (375, 768, 1280, 1920 px)
npm run test:e2e
```

## Deploying to Cloudflare (Free Plan)

The Worker in `apps/server/wrangler.jsonc` serves the compiled web app (`apps/web/dist`) via Cloudflare Workers Static Assets alongside `/api/*` and `/parties/*` on a single `workers.dev` URL (`https://play.nightoftheninja.workers.dev`).

1. **Log in to Cloudflare:**
   ```bash
   npx wrangler login
   ```

2. **Create and migrate D1 (first-time setup only):**
   ```bash
   cd apps/server
   npx wrangler d1 create night-of-the-ninja-db
   # Update database_id in apps/server/wrangler.jsonc, then apply migrations:
   npm --workspace @notn/server run db:migrate:remote
   ```

3. **Configure the admin account secret** (enables admin-only password resets in the Profile modal — never store credentials in code or `wrangler.jsonc`):
   ```bash
   cd apps/server
   npx wrangler secret put ADMIN_USERNAME
   ```
   Enter the username you want to grant admin reset access to, then sign up with that username on the live site.

4. **Build and deploy** (from the repo root):
   ```bash
   npm run deploy
   ```
   Whenever you add new migrations under `apps/server/migrations/`, run `npm --workspace @notn/server run db:migrate:remote` before `npm run deploy`.
