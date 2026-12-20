# Implementation handoff

Current state is milestone 4 complete. Gates 1–4 pass against local Supabase and the pure engine campaign. The long-idle `signal_room_change` overflow fix from the prior corrective pass remains in place with its regression. Milestone 5 (private game integration and B1 Chrome playthrough) is next. Do not start milestone 6 or deploy.

| Milestone | Deliverable | Entry condition |
|---|---|---|
| [1](prompts/01.md) | Accounts and app shell | Complete |
| [2](prompts/02.md) | Private rooms and test adapter | Complete |
| [3](prompts/03.md) | Realtime and reconnect | Complete |
| [4](prompts/04.md) | Night of the Ninja reducer and projections | Complete |
| [5](prompts/05.md) | Private game integration | Gate 4 passes |
| [6](prompts/06.md) | Results UI and release checks | Gate 5 passes |

Use [engine contract](docs/game.md), [private views](docs/visibility.md) and [scenario suite](docs/scenarios.md) as one specification. Preview can use the documented provisional manifest and V1 decisions. Before release verify Ninja multiplicities and Honor counts or record acceptance of the defaults. Review the permanent exit and ambiguous card rulings.

## Testing obligations

Follow the [review checklist](docs/review-checkpoints.md). The implementing model ran [8,000 engine simulations](docs/simulation-testing.md) at Gate 4. [Six complete browser matches](docs/browser-playthroughs.md) remain for Gate 5–6, including a rematch, reconnects and an 11-player table.

## Initial setup plan

1. Read AGENTS.md, README.md and docs. Check git status and preserve the planning files. Verify node, pnpm and Docker with node --version, pnpm --version and docker info. Docker must be running for local Supabase integration tests.
2. Scaffold without replacing this Git repository. Add the Supabase CLI as a pinned development dependency. After scaffolding use pnpm exec supabase init once, then pnpm exec supabase start. Keep generated secrets local. Apply migrations to the local instance only. Never reset a linked database.
3. If Docker is unavailable, complete independent UI, validation and unit work. Leave database checks marked pending until local integration succeeds. Use local credentials for tests and defer any hosted smoke checks to an authorized environment.
4. Run pnpm lint, pnpm typecheck, pnpm test, pnpm test:e2e and pnpm build. Match the tests to [the current gate](docs/tests.md). Keep the next milestone blocked on failing or unrun automated gates.

## Progress log

Append a dated entry after each session with the milestone, changed paths, commands and actual results, pending device checks, unresolved scope decisions and next prompt. Update the current state above.


### 2026-12-19 · Milestone 1

Implemented against the specifications at `e6da6ce`. Gate 1 passed on the milestone 1 code in this commit. Local setup is in [README.md](README.md). No hosted changes or purchases.

- **App** — `src/app`, `src/components`, `src/lib`, `src/proxy.ts` and `public/art` contain the portrait account shell, landing, login, signup, avatar editing, twelve original mask illustrations and original rooftop art. The app uses the working title Moonlit Table. A strictly validated `/join/CODE` hands off through sign-in or registration and keeps the invite URL after authentication. Room creation, join-by-code entry, membership and the full invite page belong to milestone 2.
- **Identity** — `src/server/auth`, `src/server/db.ts`, `src/app/api` and `supabase` add provider-mediated registration, verified cookie sessions, no-store profile endpoints, strict same-origin JSON writes, private schema grants and persistent rate limits. Profile creation and Auth creation commit together. Avatar writes compare the expected session identity to the authenticated actor before updating. Cookie namespaces keep older refresh responses from replacing newer credentials.
- **Tooling** — `package.json`, `pnpm-lock.yaml`, the root configs, `.env.example`, `.gitignore` and `tests` add pinned dependencies, local setup and the Gate 1 verification suite. Existing product, rules, privacy and implementation specs are preserved.

#### Actual checks

The implementing model ran the checks and reviewed the diff, schema grants, auth boundaries, response caching, stale-session races and built client output. This was self-review. Environment was macOS with Node 22.18.0, pnpm 10.22.0, Docker 28.3.3 and local Supabase CLI 2.75.0. Browser checks used headless Google Chrome 158.0.8127.108 via Playwright with 320×568, 390×844 and 430×932 portrait viewports.

| Command or case | Outcome |
|---|---|
| `pnpm exec supabase init` and `pnpm exec supabase start` | Exit 0. Initial migration applied to the local stack. |
| `pnpm exec supabase db reset --local` | Exit 0. Reapplied the corrected profile trigger on the disposable database. Reprovisioned the local app role password. |
| `pnpm exec supabase stop` and `pnpm exec supabase start` | Exit 0. Restarted local Auth with direct signup disabled and password login enabled. |
| `pnpm lint` and `pnpm typecheck` | Exit 0. |
| `pnpm test` | Exit 0. 21 passed, 0 failed. |
| `pnpm build` | Exit 0. Production build succeeded. |
| `pnpm test:e2e` | Exit 0. 7 passed, 0 failed, 0 skipped. Validated case-insensitive signup, invalid inputs, generic login failure, same-origin protection, provider signup denial, ordinary-role database grants, atomic throttling, invite continuity, avatar persistence, session refresh and browser-output credential scan. |
| P5 | Passed within the Chrome suite. Checked separate browser contexts, shared tabs, logout, Back, reload, focus revalidation while a request was paused, client storage and absence of private profile data from HTML and RSC payloads. Also checked a late refresh cookie after switching accounts and after logout. |
| Local visual review | Inspected landing at 390×844 and signup at 320×568 captured from the production app in Chrome. Neither overflowed horizontally or raised unhandled page errors. |

Initial lint rejected the home anchor. Changed it to the framework link and lint passed. The first Playwright run exited 1 with 2/7 passing. Four tests stopped on registration because the insert trigger ran before Auth saved admin metadata, and the invite UI test timed out on an avatar locator that included decorative characters. Deferred the trigger within the same transaction and targeted the visible avatar label. The second run exited 1 with 2/7 passing because the local email provider flag also disabled password login. Enabled the local email/password provider while keeping global signup disabled, restarted the stack and verified direct signup was still blocked. The next run passed 7/7. Self-review then identified a late refresh response race. Isolated each login's cookie namespace, added the stale-cookie regression check and reran lint, typecheck, unit tests, production build and all seven browser checks successfully.

Physical iOS Safari and Android Chrome checks remain pending. Hosted Auth address acceptance, HTTPS cookie behavior and real-phone invite delivery remain pending an authorized environment. Gates 2–6, the 8,000 simulations and the six full browser playthroughs are future milestones. There are no outstanding Gate 1 automated failures or scope decisions.


### 2026-12-19 · Milestone 2

Implemented from `53fed45`. Gates 1–2 passed on the production build in this commit. The implementing model ran the checks and reviewed admission locks, membership and receipt uniqueness, stale revisions, projection fields, session changes, and adapter exclusion. This was self-review.

- **Storage and transactions** — `supabase/migrations/20261219000100_rooms.sql` and `src/server/rooms` add private rooms, members, matches, seats, votes, and request receipts. The service serializes admissions on the actor profile and room, limits live membership to one room per account, and retries code collisions. Successful request replay keeps the applied revision and returns a fresh authorized view. Leaving releases the seat, resets readiness, rotates the topic and transfers hosting to the earliest joined connected member. Closed lobbies reject new joins.
- **Room experience** — `src/app/api/rooms`, `src/app/join`, `src/app/room`, `src/lib/rooms.ts` and the room components add create, join by code or link, resume, share, ready, manual refresh and confirmed leave. The new invite page replaces the account-only redirect proxy. Invite previews require an explicit Join to take a seat. Static page shells contain no roster data, and the client clears private views while rechecking the session.
- **Start boundary** — `tests/integration/rooms.test.ts` supplies the test-only match adapter and explicit offline fixture. It exercises server-side Start validation and self-relative seat rotation without adding an HTTP route for the adapter. The production lobby keeps Start disabled until the game integration supplies a real adapter.
- **Verification** — `tests/unit/rooms.test.ts`, `tests/e2e`, `vitest.integration.config.mts`, `package.json` and [README.md](README.md) add coverage and setup for the room gate. Planning docs and pinned dependencies are preserved.

#### Actual checks

Environment was macOS, Node 22.18.0, pnpm 10.22.0, Docker 28.3.3, Supabase CLI 2.75.0 and headless Google Chrome 158.0.8127.108. The Playwright checks used 320×568, 390×844 and 430×932 viewports.

| Command or case | Outcome |
|---|---|
| `pnpm exec supabase migration up --local` | Exit 0. Applied the rooms migration over the milestone 1 database. |
| `pnpm exec supabase db reset --local` | Exit 0. Reapplied both migrations on the disposable local stack before the final verification. Restored the local app role password. |
| `pnpm lint`, `pnpm typecheck` | Both exit 0, with no lint warnings on the final run. |
| `pnpm test` | Exit 0. 34 passed, 0 failed. |
| `pnpm test:integration` | Exit 0. 7 passed, 0 failed. Covered both admission races, full-room resume, request replay, changed request bodies, expired IDs, invite collisions, host succession on leave, closed lobbies, 3/4/11 seats, non-host/unready/offline and unwired production Start, and stable clockwise order across views of the same match. |
| `pnpm build` | Exit 0. |
| `pnpm test:e2e` | Exit 0. 10 passed, 0 failed, 0 skipped. Repeated Gate 1 and verified invite signup, non-joining previews, confirmed admission, response-loss retry in Chrome, clipboard sharing, manual readiness refresh, resume, confirmed leave and fixture exclusion from built output. |
| P5 and P6 | Passed for the shipped surfaces. Verified same-browser logout and identity change clear the lobby. Verified guessed room IDs and former seats return a minimal JSON denial and no roster or topic in the HTML or RSC shell. Authorized lobby and membership are the positive controls. |

First failures and reruns. Initial lint flagged internal client navigations and typecheck rejected the inferred header union in the P6 test. Used the App Router for room navigation and explicit RSC header selection. The first full Playwright run passed 8/10. Two assertions matched Next.js’s route announcer along with the app alert, so their locators now scope to the main content. The next run passed 9/10. Headless Chrome exposed the native share API and left its OS chooser pending. The final test explicitly exercised the unsupported-native-share branch with Chrome’s real clipboard, then passed the complete suite. Review also found that create/join receipt replays needed the room lock when reading a fresh roster. The final run includes that fix.

Physical iOS Safari, Android Chrome, native share-sheet completion and hosted Auth checks remain pending. Heartbeats, automatic disconnect handling, retirement, Realtime subscription isolation and topic delivery checks belong to milestone 3. Rendered seat orientation and full matches remain scheduled for Gate 5 onward. Gameplay, the 8,000 simulations and six full browser playthroughs have yet to begin. No hosted changes or purchases.


### 2026-12-19 · Milestone 3

Implemented from `7803282`. Gates 1–3 passed on the code in this commit. The independently reviewed baseline passed 51 automated tests. Milestone 3 uses the same Next.js, Supabase and PostgreSQL transaction boundaries. No hosted changes or purchases.

- **Connectivity and votes** — `src/server/rooms` reconciles connectivity under the room lock. The caller’s heartbeat renews contact before scanning other seats. A 60-second absence clears readiness and can transfer hosting to the earliest connected member. A 180-second lobby absence releases the seat on cleanup. Live rooms retain missing seats until an explicit, unanimous vote or confirmed forfeit. All missing targets must be eligible before voting opens. With fewer than four connected, abandonment is the available vote. Membership or connectivity changes invalidate prior votes. Abandonment voids the match and releases the already-expired seats as the room returns to the lobby.
- **Request receipts** — `service.ts` accepts timestamps up to five minutes ahead and rejects requests aged 24 hours or more. Receipts remain through the extra five-minute skew window, so an accepted request cannot outlive duplicate-request protection. The same request and payload replay an acknowledgement, with a fresh view only while authorized. Stale actions roll back in a savepoint while valid presence reconciliation can commit.
- **Delivery and authorization** — The additive `20261219000200_delivery.sql` migration gives the app role only the vote and departure writes and a narrow signal function. A fixed-search-path RLS helper checks the authenticated seat and the current topic. The server claims at most one signal slot per room per 500 ms after the mutation commits. The application signal is a revision number. Supabase adds its opaque message ID as transport metadata. Quiet heartbeats change contact time without sending broadcasts. Topic rotation on removal makes previously authorized sockets obsolete. [README.md](README.md) documents enabling private-only Realtime locally and verifying grants with real accounts.
- **HttpOnly sessions and UI** — `src/app/api/rooms/[id]`, `src/client` and `src/components/room-lobby.tsx` bind reads and writes to the verified actor and session. A same-origin, no-store endpoint passes the ordinary player’s access JWT to Realtime in tab memory and renews it from the existing HttpOnly session. Cookie refresh tokens and server credentials stay server-side. The access JWT has the provider’s configured lifetime. Ordinary updates preserve the mounted lobby and coalesce reads. Background, focus, session changes and authentication denials clear the view and old socket. After socket loss, jittered revision polling checks for updates without renewing last_seen, backs off to 15 seconds on failures and stops after resubscription. Heartbeat repairs missed signals without requesting a full snapshot when the revision is unchanged.
- **Reducer handoff** — `MatchAdapter.retire` is invoked once under the room and match locks for the entire departing set. It takes opaque state plus the departing IDs and remaining IDs in fixed seat order, then returns updated state and a new step ID. Milestone 4 owns checkpoint restoration, freeze accounting, recap handling and entropy. The test adapter stays in `tests/integration/rooms.test.ts`. Production Start remains disabled until the real adapter is wired.

#### Milestone 3 verification

The implementing model ran the checks on macOS with Node 22.18.0, pnpm 10.22.0, Docker 28.3.3, Supabase CLI 2.75.0 and Realtime 2.73.2. Playwright used headless Google Chrome 158.0.8127.108 with independent portrait contexts at 320, 390 and 430 CSS px.

| Command or case | Actual outcome |
|---|---|
| `pnpm exec supabase migration up --local` | Exit 0. Applied the delivery migration over milestone 2. |
| `pnpm exec supabase db reset --local` | Exit 0. Verified all identities were synthetic, reapplied the three migrations, restored the local app role password and configured private-only Realtime through the container management endpoint. |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Exit 0. |
| `pnpm test` | Exit 0. 34 passed. |
| `pnpm test:integration` | Exit 0. 17 passed. Real PostgreSQL with deterministic time and an adapter. Covered request skew and expiry, replay, throttling and obsolete revisions, the 59/60/179/180-second boundaries, succession, both orders of the F5 transaction race, single and simultaneous absences, vote invalidation and withdrawal, forfeit and explicit abandonment. |
| `pnpm test:e2e` | Exit 0. 19 passed, 0 failed, 0 skipped in 3.7 minutes. Repeated Gate 1–2 and covered real 4-, 7- and 11-context lobbies, concurrent readiness, live Auth token rotation, two-room isolation, browser send denial and old-topic silence after removal. |
| F1–F5, F7, F11 and P5–P6 | Passed at Gate 3. F1 recovered a dropped signal by heartbeat and kept one subscription through three socket interruptions. F2 held a real older fetch until after a newer acknowledgement. F3 replayed a lost response and rejected a changed payload. F4 used a real Chrome offline interval plus exact database boundaries. F5 and F11 covered vote races and multiple absences with the test adapter. F7 forced an unrefreshable session, signed back in and checked a second tab and account change. Realtime P6 used actual Auth identities and an intentionally retained old connection. |

The first live four-phone run was denied by Realtime’s RLS read probe, whose synthetic row leaves the private flag unset. Updated the policy to check the provider’s current topic, Broadcast extension and active membership. Private-only mode is enforced at the tenant, and every app Broadcast is private. The first expanded browser run passed 16 of 18. Eleven simultaneous registrations hit the existing IP rate limiter, so the test now provisions accounts sequentially and still submits readiness concurrently. The local Realtime restart also reseeded the tenant’s public-access flag. Switched the documented setup to the management endpoint, verified it with a public-join denial, and reran the 11-phone, authorization and live-token-refresh cases successfully. The first browser run after the fresh database reset passed 11 of 19. Kong had retained the old Realtime upstream address and returned 502 for WebSockets. Restarted the local gateway, verified the Realtime gateway returned 200 and private-only mode was still enabled, and reran the browser suite.

#### Separate self-review

The implementing model made a separate concurrency, authorization and recovery pass. Reviewed actor → room → match lock order, savepoint boundaries, the single atomic retirement transition and receipt replay after removal. Verified the signal function’s grant is limited to the app role, topics are resolved under the same row lock as rotation, and Auth and RLS agree on entitlement. Checked late acknowledgements against monotonic snapshots, abort handling across session changes, and polling/socket teardown. The review tightened receipt replay revalidation, uses elapsed time for access-token renewal, and suppresses revision updates when only one of several missing seats crosses the vote grace period.

Physical iOS Safari, Android Chrome, backgrounding during an external call, native share-sheet completion and hosted Auth/HTTPS remain pending. Engine-specific choice interruption, checkpoint/redeal behavior, the simulations and completed browser matches remain scheduled for their specified gates. There are no outstanding Gate 3 automated failures. No game-engine implementation started here.

### 2026-12-19 · Milestone 3.1

Corrective pass on the independently reviewed `ac9b2d3` baseline. Added two production-build Chrome regressions in `tests/e2e/delivery.spec.ts`. Both failed against the baseline. The first readiness toggle reached the peer UI in 187 ms and was acknowledged in 92 ms. The second exceeded the test’s 1.5 s deadline. A first snapshot GET returning HTTP 503 left the lobby unavailable beyond 3.5 s with the private socket joined.

- `src/server/signals/publish.ts` and `supabase/migrations/20261219000300_signal_retry.sql` keep the atomic 500 ms room limit. An active request whose current revision is throttled waits outside the transaction and retries once, adding up to about 505 ms of planned wait before its acknowledgement. The new claim checks for a current, open room and resolves the topic under the room lock. Superseded revisions stop there. Normal writes use one claim, throttled writes use at most two, and heartbeat still repairs missed messages. The transport contract is updated in `docs/server.md`.
- `src/client/room-connection.ts` retries the first snapshot failure after 500 ms on a live connection. A successful heartbeat also requests a missing snapshot when its socket is healthy. The retry shares the existing in-flight GET and session binding, and teardown cancels it. Healthy rooms continue using their existing heartbeat interval.
- `tests/integration/rooms.test.ts` verifies the atomic claim directly, including its retry hint and rejection of obsolete revisions. The rapid Chrome test checks that both real sockets receive the successive revisions and records elapsed time from initiating each click to peer badge visibility and HTTP acknowledgement.

#### Verification

Used local Supabase with the migration applied in place and fresh synthetic rooms. Chrome 158.0.8127.108 ran through Playwright with independent portrait contexts.

| Command or case | Actual outcome |
|---|---|
| `pnpm exec supabase migration up --local` | Exit 0. Applied the corrective migration. The database confirmed app-role execute access, denial for `authenticated` and `anon`, and private-only Realtime. |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Exit 0. |
| `pnpm test` | Exit 0. 34 passed. |
| `pnpm test:integration` | Exit 0. 17 passed. |
| `pnpm test:e2e` | Exit 0. 21 passed, 0 failed, 0 skipped in 3.1 minutes, including the two new regressions. Gate 3 replayed the 4-, 7- and 11-context lobbies, F1, F2, F4, F7 and P5–P6. F7 deliberately invalidated the refresh token and logged the expected `refresh_token_not_found` error. |
| Rapid readiness | First reached the peer UI in 85 ms with acknowledgement in 71 ms. The throttled second reached the peer UI in 596 ms with acknowledgement in 500 ms. |
| Initial snapshot 503 | Chrome observed one 503 then one successful snapshot response. The lobby became usable without input, room broadcasts, or a second subscription. |

In a separate self-review, the implementing model checked that the mutation commits before the signal wait, the retry holds no row lock while waiting, and a concurrent topic rotation or newer revision prevents an obsolete send. The browser retry uses the same authenticated request path and monotonic snapshot adoption as other reads. Teardown aborts in-flight work and cancels the timer on session changes, denial and backgrounding.

Physical-device and hosted checks listed above remain pending. No deployment or gameplay work in this pass.

### 2026-12-19 · Long-idle Realtime signal correction

The regression in `tests/integration/rooms.test.ts` first failed against `0a2c717` with PostgreSQL `integer out of range`. It seeds a synthetic room whose last signal was 26 days ago, claims its current revision as the app role and checks that the claim advances the signal timestamp without changing the revision.

The additive `20261219000400_signal_retry_bounds.sql` migration checks whether the room is still inside the 500 ms cooldown before calculating integer milliseconds. It also caps the retry interval at 500 ms if the stored timestamp is ahead of the server clock. PostgreSQL keeps the existing execute privileges on replacement. A separate self-review checked the cooldown boundary, current-revision and open-room filters, row locking and topic lookup, and the unchanged private revision-only broadcast.

| Command or case | Actual outcome |
|---|---|
| `pnpm test:integration -t 'last signal was 26 days ago'` before applying the fix | Exit 1. Reproduced the integer overflow. |
| `pnpm exec supabase migration up --local` | Exit 0. Applied the migration to local Supabase. A PostgreSQL privilege check confirmed execute access for `night_app` and denial for `authenticated` and `anon`. |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Exit 0. |
| `pnpm test` | Exit 0. 34 passed. |
| `pnpm test:integration` | Exit 0. 18 passed, including the 26-day regression and the existing atomic throttle check. |
| `pnpm test:e2e` | Exit 0. 21 passed, 0 failed, 0 skipped in 3.2 minutes against the production build and local Supabase. Used headless Chrome 158.0.8127.108. Repeated the 4-, 7- and 11-context lobbies, initial snapshot recovery, and authenticated and rotated-topic isolation. F7 deliberately invalidated the refresh token and logged the expected `refresh_token_not_found` error. |
| Rapid readiness | First update reached the peer UI in 188 ms with acknowledgement in 79 ms. The second reached the peer UI in 518 ms with acknowledgement in 411 ms. |

### 2026-12-19 · Milestone 4

Implemented the pure Night of the Ninja reducer and projections under `src/game` on branch `cursor/milestone-4-game-engine-5b44`. No React, database or transport imports. Rules version `notn-core-v1-provisional`. Provisional inventory and V1 digital rulings from docs/game.md and docs/visibility.md are preserved as labeled. No hosted changes or purchases. No Milestone 5 UI or server wiring in this commit.

- **Engine** — `src/game/{types,manifest,entropy,state,actions,context,effects,score,reduce,project,retire,invariants,index}.ts` provide `init`, `legalActions`, `apply`, `advanceUntilInput`, `viewFor` and checkpoint `retire`. Injected HMAC entropy persists its cursor with state. Discriminated choices cover PICK through CONTINUE. Automatic transitions reach the next input barrier or a terminal state without a fixed round count.
- **Verification** — `tests/unit/game` covers Gate 4 scenarios D1–D3, T1–T6, K1–K5, S1–S6, projection cases P1–P4 and P7, independent scoring (no production `score.ts` oracle), retire paths and submission validation. `tests/sim` plus `pnpm test:sim` run 1,000 seeds × seats 4–11. Single-seed replay: `SIM_SEATS=7 SIM_SEED=123 pnpm test:sim`. Failing runs write under ignored `tmp/sim-failures/`.

#### Actual checks

Environment was Ubuntu 24.04 cloud VM, Node 22.24.0, pnpm 10.22.0, Docker 29.1.3 (fuse-overlayfs + iptables-legacy for nested networking), Supabase CLI 2.75.0 and headless Google Chrome 157.0.8103.50 via Playwright. Local stack had all five migrations applied, including `20261219000400_signal_retry_bounds.sql`. Private-only Realtime was enabled for the e2e suite.

| Command or case | Actual outcome |
|---|---|
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Exit 0. |
| `pnpm test` | Exit 0. 172 passed across 8 files (Gate 4 unit + prior unit suites). |
| `pnpm test:sim` | Exit 0. 17 passed. **8,000 / 8,000** campaign completions, 0 stalled, 0 failed. Forfeit campaign voids every 4-seat departure and completes higher counts. |
| First forfeit campaign (pre-fix) | Exit 1. One 4-seat seed completed because `forfeitAt` fell after the match ended. Tightened forfeit indexes to early draft/night and reran successfully. |
| Simulation totals (seeds 0–999) | 4: 1000 ok, longest 9 rounds / 368 cmds, 5045 probes. 5: 1000, 8/397, 5811. 6: 1000, 7/426, 6971. 7: 1000, 7/503, 7868. 8: 1000, 7/540, 8725. 9: 1000, 7/556, 9755. 10: 1000, 6/604, 10568. 11: 1000, 7/762, 11854. |
| Effect coverage (campaign) | Every required branch hit, including all ten playable effects, Mirror Monk and Martyr reactions, immediate/keep recovery, house/override/tie awards, shared and single victories, early night end and self-kills. |
| `pnpm test:integration` | Exit 0. 18 passed, including the 26-day `signal_room_change` overflow regression. |
| `pnpm test:e2e` | Exit 0. 21 passed, 0 failed, 0 skipped in 3.1 minutes. Replayed Gates 1–3 including 4/7/11-phone lobbies, F1, F2, F4, F7, P5–P6 and Gate 3.1 delivery regressions. F7 logged the expected `refresh_token_not_found`. Rapid readiness: 81 ms then 583 ms to peer UI. |

#### Separate self-review

Reviewed card and Honor conservation, exclusive zone placement, interruptible nested frames returning to parents, reaction prompts even with empty hands, Shapeshifter cover-on-either-choice, Grave Digger sample exclusivity, independent award recipients versus survivor ranks and Mastermind override, victory only after awards with shared places, projection allowlists (no entropy, discard faces, swap bits or foreign hands), and retire checkpoint restore versus recap preservation. Confirmed `src/game` has no React/DB/transport imports and fixtures stay under `tests/`. No new rule ambiguities were silently resolved; provisional Ninja multiplicities and Honor mix remain labeled for owner acceptance before claiming tabletop fidelity.

Physical iOS Safari, Android Chrome and hosted Auth/HTTPS remain pending. Milestone 5 owns server REOPEN, results migration, `/play/[id]`, real Start, Gate 5 privacy/recovery matrix and B1 Chrome playthrough to a visible terminal state. No deployment.
