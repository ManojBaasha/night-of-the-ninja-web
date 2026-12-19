# night-of-the-ninja-web

Next.js App Router • 4–11 friends • phone portrait • external voice call

This repository contains the project specifications and the local Moonlit Table account and private-lobby app. The rules specification identifies inferred quantities and proposed digital rulings separately from publisher instructions.

**Start here:** [Current handoff and prerequisites](HANDOFF.md) · [Physical game references and inventory](docs/references.md)

## Run locally

Use Node 22.18 or newer, pnpm 10.22, Docker and a PostgreSQL client (`psql`).

1. Run `pnpm install --frozen-lockfile`, then `pnpm exec supabase start` with Docker running. The local stack applies the checked-in migration on first start. For an existing local stack, run `pnpm exec supabase migration up --local`.
2. Run `pnpm exec supabase status` to find the local API URL, publishable key and secret key. Copy `.env.example` to `.env.local` and fill in those three values. Keep the default loopback app origin. Generate a random value of at least 32 characters for `AUTH_RATE_LIMIT_KEY`.
3. Open `psql --host 127.0.0.1 --port 54322 --username postgres --dbname postgres` using the **local** database password printed by the CLI. At the prompt run `\password night_app` to set a unique local app-role password. Use that role and its URL-encoded password in `DATABASE_URL`.
4. Run `pnpm dev --hostname 127.0.0.1` and open [the local app](http://127.0.0.1:3000). Use synthetic accounts. Sign-up uses usernames and passwords only. The profile screen lets you change the avatar you picked during sign-up. Create a room from Home and share its invite link or six-character code. Use Refresh lobby after someone joins or changes readiness.
5. Stop the dev server before running the browser suite. Run the commands below with Google Chrome installed and the local stack still running. The browser runner starts and stops the production Next.js server on port 3000.

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
pnpm build
pnpm test:e2e
```

For a clean test database, run `pnpm exec supabase db reset --local` on the disposable local stack and repeat the app-role password setup if needed. The reset deletes local test data. The room integration suite uses synthetic identities, deterministic seat shuffling and an explicit offline fixture. Match Start in the built app stays disabled pending the game integration. Keep Supabase keys, database passwords and browser output in ignored local files.

## Testing obligations

Follow the [review checklist](docs/review-checkpoints.md). The implementing model runs [8,000 engine simulations](docs/simulation-testing.md) and [six complete browser matches](docs/browser-playthroughs.md), including a rematch, reconnects and an 11-player table. These are planned checks. No game has been built or played yet.

## Reading order

1. [Product and phone flows](docs/product.md) covers the group experience and room lifecycle.
2. [Hosting and budget](docs/hosting.md) compares delivery methods and gives deployment checks.
3. [Server contract](docs/server.md) defines storage, permissions, commands and synchronization.
4. [Engine](docs/game.md), [visibility](docs/visibility.md) and [worked test cases](docs/scenarios.md) define the game-specific implementation.
5. [Verification](docs/tests.md) lists concrete release gates.
6. [Sequential prompts](prompts/README.md) gives the implementing model one assignment at a time. Start with [AGENTS.md](AGENTS.md).

## Reference notes

- [Colonist release history](https://colonist.io/patch-notes) documents private rooms, sharing links on mobile and reconnect behavior. Adopt the short invite-to-seat flow and keep the primary action obvious. Omit public matchmaking and the social graph.
- [Netgames](https://netgames.io/games/) and [One Night online](https://lerman01.github.io/OneNightUltimateWerewolf/) show the pattern of a phone as a private player screen during a group conversation. Keep voice outside the app.
- Brotherwise lists [Night of the Ninja](https://www.brotherwisegames.com/night-of-the-ninja), its [core PDF](https://www.brotherwisegames.com/s/NightoftheNinjaCoreRulebook.pdf) and [FAQ](https://www.brotherwisegames.com/s/NightOftheNinjaFAQ.pdf). These are external references only. Use original UI and art. Keep the supplied documents outside Git.

## Assumptions to validate in playtests

A room has one match at a time. Only a player can permanently surrender their own seat. A missing player who cannot return can be retired by unanimous agreement of the other connected active players under the safeguards in the product spec. Completed results include forfeits. Usernames and aggregate stats are visible to signed-in users. No automatic password recovery.
