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
pnpm build
pnpm test:e2e
pnpm test:play
```

For a clean test database, run `pnpm exec supabase db reset --local` on the disposable local stack and repeat the app-role password setup if needed. The reset deletes local test data. The room integration suite uses synthetic identities, deterministic seat shuffling, a controlled clock and a test-only match adapter. The game integration suite plays the real engine through the same room service. Keep Supabase keys, database passwords and browser output in ignored local files.

The host starts a match from the lobby once at least four seated players are ready. Every phone then moves to `/play/ROOM-ID`, a portrait table with the player's own seat at the bottom. Private cards stay covered until tapped and cover again when the tab is backgrounded. Sound is off until enabled on the table. When the match completes every phone shows the final standings, and the host returns the room to the lobby for another match.

`pnpm test:play` runs the full browser playthroughs against the production build. It needs `pnpm build` first, the local stack, private Realtime and the local `postgres` superuser on the `DATABASE_URL` host and port (set `LOCAL_DB_ADMIN_PASSWORD` if it is not the CLI default), which a read-only observer uses to check per-seat payloads against the stored deal. At milestone 6 it covers B1–B6. B1 plays four isolated Chrome phones from sign-up to visible results and writes a sanitized summary to the ignored `tmp/play-evidence/` folder. B2 reuses that room, accounts and phones: the host opens the rematch lobby, everyone readies again and a second match plays from fresh hands, then history and the leaderboard must show both matches. Both cases live in `tests/e2e/play/four-phone-room.spec.ts` and share helpers from `tests/e2e/play/helpers.ts`. Select B2 with `--grep "B1|B2"`; `--grep B2` alone runs B1 as setup inside the B2 test. B3–B6 each have their own file and fresh accounts: B3 (`b3-five-seat-succession.spec.ts`) plays five seats with the Ronin, reloads one phone after a confirmed pick and keeps the host offline until hosting passes to the next seat; B4 (`b4-seven-seat-offline-input.spec.ts`) takes an acting seat offline before it confirms; B5 (`b5-eight-seat-duplicate-tab.spec.ts`) races one account's identical decision from two tabs; B6 (`b6-eleven-seat-table.spec.ts`) fills all 11 seats, turns away a twelfth, checks the dense table and synchronizes round-1 draft confirmations. B3's planned host outage lasts at least 60 seconds by design. The Gate 5 browser cases cover signal loss, late snapshots, covering, reload, session expiry and two tabs on a live match. Run one case with `--grep`, watch it with a display, or print full errors:

```sh
pnpm test:play --grep B1
pnpm test:play --grep "B1|B2"
pnpm test:play --grep B6
DISPLAY=:1 pnpm test:play:headed --grep B1
PLAY_DEBUG=1 pnpm test:play --grep B1
```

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

Follow the [review checklist](docs/review-checkpoints.md). The implementing model runs [8,000 engine simulations](docs/simulation-testing.md) and [six complete browser matches](docs/browser-playthroughs.md), including a rematch, reconnects and an 11-player table. The engine campaign and the first four-phone match (B1) run today. The remaining five matches are planned for milestone 6.

The pure engine campaign needs no database. `pnpm test:sim` plays 1,000 seeds at each seat count from 4 to 11 and writes any failing match to the ignored `tmp/sim-failures/` folder. Replay one match with its seat count and seed:

```sh
SIM_SEATS=7 SIM_SEED=123 pnpm test:sim
```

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
