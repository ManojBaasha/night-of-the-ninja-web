# Release report — Milestone 6

**Date:** 2026-12-19 (America/Los_Angeles)  
**Revision under test:** `89bda28` (merge of [#4](https://github.com/ManojBaasha/night-of-the-ninja-web/pull/4)) plus local closeout commits on `cursor/milestone-6-gate-closeout-5b44` as recorded below.  
**App title:** Moonlit Table  
**Production (already live, earlier authorization):** https://moonlit.jonam.dev  

This report is sanitized. No invite codes, credentials, private hands, entropy keys or access tokens.

## Environment

| Item | Value |
|---|---|
| OS | Ubuntu 24.04 cloud VM |
| Node | 22.x |
| pnpm | 10.22.0 |
| Docker | required for local Supabase |
| Supabase CLI | 2.75.0 (local) |
| Browser | Google Chrome via Playwright `chrome` channel |
| Targets | Local only for Gate 6 automation (`http://127.0.0.1:3000` + local Supabase). Hosted hardening separately. |

Playthroughs load `.env.play.local` after `.env.local` so a hosted deploy env does not redirect Auth away from the disposable local stack.

## Commands and outcomes

Fill exit codes and counts as the closeout run finishes. Do not mark unrun cases as passed.

| Command | Outcome |
|---|---|
| `pnpm exec supabase migration up --local` | Applied through `20261220000100_final_recap.sql` |
| `pnpm lint` | Exit 0 |
| `pnpm typecheck` | Exit 0 |
| `pnpm test` | Exit 0. 176 passed |
| `pnpm test:integration` | Includes F12 dual 11-seat isolation (closeout re-run pending) |
| `pnpm build` | Exit 0 (local `NEXT_PUBLIC_*` for play) |
| `pnpm test:sim` | Exit 0. 17 passed in 370 s (8×1,000 seeds = 8,000 matches; Gate 6 re-run 2026-12-19 PT) |
| `pnpm test:e2e` | Failed once: port 3000 held by play webServer. Re-run pending with free port / `reuseExistingServer` |
| `pnpm test:play --grep "B1\|B2"` | Exit 0. 2 passed in 5.8 m |
| `pnpm test:play --grep B3` | Exit 0. 1 passed in 4.4 m (2026-12-19 9:07 PM PT) |
| `pnpm test:play --grep B4` | Exit 0. 1 passed in 4.0 m (2026-12-19 9:11 PM PT) |
| `pnpm test:play --grep B5` | Exit 0. 1 passed in 4.7 m (2026-12-26 ~9:02 PM PT) |
| `pnpm test:play --grep B6` | Fail 1: Shinobi tray `innerText` timeout (fixed). Fail 2: reached results in 7.6 m then username `_1` matched `_10` in standings assert (fixed). Re-run pending |
| `DISPLAY=:1 pnpm test:play:headed --grep B1` | pending if display available |

## Browser matrix

| Case | Browser/version | Seats | Rounds | Duration | End screen reached by | Winners agree | Result rows | Recovery | Outcome |
|---|---|---:|---:|---|---|---|---:|---|---|
| B1 | chrome 157.0.8103.50 channel | 4 | 4 | 157 s | 4/4 phones | Yes, 1 winner | 4 | mixed invites | **pass** (`89bda28` / evidence `b1-c4a6b07b`) |
| B2 | chrome 157.0.8103.50 channel | 4 | 5 | 168 s | 4/4 phones | Yes, 1 winner | 4 | rematch, stale 409×16, history+leaderboard | **pass** (evidence `b2-c4a6b07b`) |
| B3 | chrome 157.0.8103.50 channel | 5 | 5 | 240 s | 5/5 phones | Yes, 1 winner | 5 | Ronin + reload + host succession (~60s) → seat-2 | **pass** (evidence `b3-bfac2e59`) |
| B4 | chrome 157.0.8103.50 channel | 7 | 4 | 207 s | 7/7 phones | Yes, 2 winners | 7 | mid-resolve offline 20s, 1 accepted cmd after reconnect | **pass** (evidence `b4-45862c18`) |
| B5 | chrome 157.0.8103.50 channel | 8 | 5 | 225 s | 8/8 phones | Yes, 1 winner | 8 | dual-tab race → 409 `CHOICE_LOCKED` | **pass** (evidence `b5-07c482e8`) |
| B6 | chrome 157.0.8103.50 channel | 11 | 5 (results reached on 2nd try) | 7.6 m | results UI | — | — | fail1 tray timeout; fail2 `_1`/`_10` standing match | **fail** then fix; re-run pending (`b6-b24f3e8d`, `b6-a422808c`) |

Sanitized evidence JSON lives under ignored `tmp/play-evidence/`.

## Simulations

| Seat counts | Completed matches | Outcome |
|---|---:|---|
| 4–11 (full campaign) | 8,000 | **pass** Gate 6 re-run exit 0 (17 suites / 370 s on closeout VM, 2026-12-19 ~9:03–9:10 PM PT) |

## F12 isolation

Integration test `tests/integration/f12.test.ts` drives two concurrent 11-seat rooms with one mid-match host transfer and asserts cross-room denial plus commit p95 under 1.5 s on the room service path. Browser-level dual-room load measurement remains optional if the integration case passes.

## F13 physical devices

| Device | Outcome |
|---|---|
| iOS Safari | pending — no physical device in this environment |
| Android Chrome | pending |

## Hosted Auth / Realtime hardening

| Check | Outcome |
|---|---|
| Disable public Auth signup on hosted project | **Blocked** — Supabase CLI login needs a valid verification code; Management API personal access token not available in this environment |
| Private-only Realtime on hosted | **Blocked** — same as above; local Realtime private-only is enabled for tests |
| Production register still open | Observed earlier: hosted Auth `disable_signup` was still false when probed |

## Provisional / V1 acceptance

Recorded for release readers (not silently resolved as new rules):

- First-printing Ninja multiplicities and Honor mix remain **provisional** per `docs/game.md` / manifest comments until independently verified against physical inventory.
- V1 rankings: points descending with shared places; no survival tiebreak.
- Permanent exit / redeal behavior follows `docs/visibility.md` V1 extension.
- Working title **Moonlit Table**; rules version `notn-core-v1-provisional`.

## Fixes and regressions this closeout

| Issue | Fix |
|---|---|
| Results lacked final-round Honor after state clear | Persist `final_recap` on completed matches; show awards + stats delta |
| B2 rematch command timeout (first attempt) | Shared helpers, longer command ack timeout, wait for `.play-round` after Start |

## Release recommendation

**No unconditional release.** Automated Gate 6 is incomplete until B1–B6, sims re-run, and this report’s command table is fully filled. Physical F13 and hosted Auth hardening remain pending. Production deploy already occurred under earlier explicit authorization; further production changes still need an explicit request.
