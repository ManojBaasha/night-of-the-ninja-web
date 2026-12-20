# night-of-the-ninja-web

Next.js App Router • 4–11 friends • phone portrait • external voice call

This repository contains the project specifications and the local Moonlit Table account and private-lobby app. The rules specification identifies inferred quantities and proposed digital rulings separately from publisher instructions.

**Start here:** [Current handoff and prerequisites](HANDOFF.md) · [Physical game references and inventory](docs/references.md)

## Run locally

Use Node 22.18 or newer, pnpm 10.22, Docker and a PostgreSQL client (`psql`).

1. Run `pnpm install --frozen-lockfile`, then `pnpm exec supabase start` with Docker running. The local stack applies the checked-in migration on first start. For an existing local stack, run `pnpm exec supabase migration up --local`.
2. Run `pnpm exec supabase status` to find the local API URL, publishable key and secret key. Copy `.env.example` to `.env.local` and fill in those three values. Keep the default loopback app origin. Generate a random value of at least 32 characters for `AUTH_RATE_LIMIT_KEY`.
3. Open `psql --host 127.0.0.1 --port 54322 --username postgres --dbname postgres` using the **local** database password printed by the CLI. At the prompt run `\password night_app` to set a unique local app-role password. Use that role and its URL-encoded password in `DATABASE_URL`.
4. Configure [private-only Realtime](#local-private-realtime). Run `pnpm dev --hostname 127.0.0.1` and open [the local app](http://127.0.0.1:3000). Use synthetic accounts. Sign-up uses usernames and passwords only. The profile screen lets you change the avatar you picked during sign-up. Create a room from Home and share its invite link or six-character code. The lobby updates automatically as friends join and get ready.
5. Stop the dev server before running the browser suite. Run the commands below with Google Chrome installed and the local stack still running. The browser runner starts and stops the production Next.js server on port 3000.

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
pnpm test:sim
pnpm build
pnpm test:e2e
pnpm test:play
```

For a clean test database, run `pnpm exec supabase db reset --local` on the disposable local stack and repeat the app-role password setup if needed. The reset deletes local test data. The room integration suite uses synthetic identities, deterministic seat shuffling, a controlled clock and a test-only match adapter. The built app wires the Lanterns & Moths engine, so the host can Start once 4–11 connected players are ready. `tests/integration/game.test.ts` plays a full match through the room service and checks results and rematch. `tests/integration/gate5.test.ts` runs the Gate 5 privacy (P1–P4, P6–P8) and recovery (F3–F11, F14) cases against the real engine; `tests/e2e/gate5.spec.ts` repeats F1, F2 and the HTTP-boundary P6/P8 checks on a live match. `pnpm test:play` runs only the B1 playthrough, which also audits every room payload and realtime frame each phone received: four isolated Chrome phone contexts sign up, join by code, pasted link and an unauthenticated invite round trip, then play to the results screen using visible controls only (`pnpm test:play:headed` shows the windows). If pnpm is reached only through corepack, put a `pnpm` shim on `PATH` first: the browser runner starts the server with `pnpm start`. Keep Supabase keys, database passwords and browser output in ignored local files.

### Local private Realtime

The local CLI image seeds the `realtime-dev` tenant with public access allowed. Enable private-only access through the local container’s management endpoint. Repeat this step after restarting or resetting the local stack. The command passes the local management credential through standard input without printing it or writing it to disk. For a future authorized hosted setup, turn off **Allow public access** in the Supabase Realtime settings.

```sh
pnpm exec supabase status -o json 2>/dev/null |
  node -e 'let s = ""; process.stdin.on("data", (c) => s += c); process.stdin.on("end", () => process.stdout.write("Authorization: Bearer " + JSON.parse(s).SERVICE_ROLE_KEY + "\n"));' |
  docker exec -i supabase_realtime_NightOfTheNinjasWeb curl -fsS -o /dev/null \
    -H @- -H 'Content-Type: application/json' -X PUT \
    --data '{"tenant":{"private_only":true}}' http://127.0.0.1:4000/api/tenants/realtime-dev
```

If a local database reset leaves the API gateway returning WebSocket 502s for the previous Realtime container address, refresh the local gateway with `docker restart supabase_kong_NightOfTheNinjasWeb`. The Realtime private-only setting stays in place.

To verify with two identities, use separate Chrome contexts. Sign in A and create a room. Sign in B and create a different room. A’s private subscription should succeed and B’s private subscription to A’s topic should fail. B’s subscription to B’s own topic is the positive control. Verify an authenticated public subscription is denied and an authorized member’s browser broadcast is denied. Confirm that readiness in A delivers a revision to A alone. The automated check repeats these steps with actual Supabase Auth and private WebSockets, adds a member to A, removes them while their old socket stays connected, and verifies the old topic stops receiving updates and the removed identity cannot join the new topic.

```sh
pnpm exec playwright test delivery.spec.ts --grep "authorize actual members"
```

## Testing obligations

Follow the [review checklist](docs/review-checkpoints.md). The implementing model runs [8,000 engine simulations](docs/simulation-testing.md) and [six complete browser matches](docs/browser-playthroughs.md), including a rematch, reconnects and an 11-player table. The 8,000 simulations pass. The browser matches are still planned: the game is wired into the app, but no match has been completed in a real browser yet.

## Reading order

1. [Product and phone flows](docs/product.md) covers the group experience and room lifecycle.
2. [Hosting and budget](docs/hosting.md) compares delivery methods and gives deployment checks.
3. [Server contract](docs/server.md) defines storage, permissions, commands and synchronization.
4. [Lanterns & Moths engine contract](docs/moonlit-game.md) defines the original game, its private views and acceptance fixtures. [Visibility](docs/visibility.md) still covers departures and phone presentation. The older [tabletop engine notes](docs/game.md) and [scenarios](docs/scenarios.md) are historical and not implemented.
5. [Verification](docs/tests.md) lists concrete release gates.
6. [Sequential prompts](prompts/README.md) gives the implementing model one assignment at a time. Start with [AGENTS.md](AGENTS.md).

## Reference notes

- [Colonist release history](https://colonist.io/patch-notes) documents private rooms, sharing links on mobile and reconnect behavior. Adopt the short invite-to-seat flow and keep the primary action obvious. Omit public matchmaking and the social graph.
- [Netgames](https://netgames.io/games/) and [One Night online](https://lerman01.github.io/OneNightUltimateWerewolf/) show the pattern of a phone as a private player screen during a group conversation. Keep voice outside the app.
- Brotherwise lists [Night of the Ninja](https://www.brotherwisegames.com/night-of-the-ninja), its [core PDF](https://www.brotherwisegames.com/s/NightoftheNinjaCoreRulebook.pdf) and [FAQ](https://www.brotherwisegames.com/s/NightOftheNinjaFAQ.pdf). These are external references only. Use original UI and art. Keep the supplied documents outside Git.

## Assumptions to validate in playtests

A room has one match at a time. Only a player can permanently surrender their own seat. A missing player who cannot return can be retired by unanimous agreement of the other connected active players under the safeguards in the product spec. Completed results include forfeits. Usernames and aggregate stats are visible to signed-in users. No automatic password recovery.
