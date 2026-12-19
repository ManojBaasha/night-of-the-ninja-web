# Implementation handoff

Current state is milestone 2 complete. Accounts and private rooms pass Gates 1–2 against local Supabase. The next assignment is [milestone 3](prompts/03.md), when authorized. Run one prompt at a time.

| Milestone | Deliverable | Entry condition |
|---|---|---|
| [1](prompts/01.md) | Accounts and app shell | Complete |
| [2](prompts/02.md) | Private rooms and test adapter | Complete |
| [3](prompts/03.md) | Realtime and reconnect | Gates 1–2 passed |
| [4](prompts/04.md) | Night of the Ninja reducer and projections | Gates 1–3 pass |
| [5](prompts/05.md) | Private game integration | Gate 4 passes |
| [6](prompts/06.md) | Results UI and release checks | Gate 5 passes |

Use [engine contract](docs/game.md), [private views](docs/visibility.md) and [scenario suite](docs/scenarios.md) as one specification. Preview can use the documented provisional manifest and V1 decisions. Before release verify Ninja multiplicities and Honor counts or record acceptance of the defaults. Review the permanent exit and ambiguous card rulings. Realtime, engine and full multiplayer tests remain scheduled for later milestones.

## Testing obligations

Follow the [review checklist](docs/review-checkpoints.md). The implementing model runs [8,000 engine simulations](docs/simulation-testing.md) and [six complete browser matches](docs/browser-playthroughs.md), including a rematch, reconnects and an 11-player table. These are planned checks. No game has been built or played yet.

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
