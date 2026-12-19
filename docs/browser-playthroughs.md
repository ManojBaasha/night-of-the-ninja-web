# Browser acceptance • play to the end

The implementing model owns these runs. After building, launch the app and actually play through it using Playwright. Keep the runner in tests/e2e, outside the shipped app. No product bots. A passing build, screenshots of a lobby or a single completed round cannot establish that a match finishes.

## Environment and commands to implement

- Use local Supabase with real Auth, migrations, database transactions and Realtime. Refuse nonlocal targets. Run a fresh production build with a local Next.js server. Use real time for full games. No mocked endpoints, direct database moves, preset winners, privileged state injection or forced phase changes.
- Provide pnpm test:play at milestone 5 for the integration smoke run. At milestone 6 make it run the entire matrix below. Provide pnpm test:play:headed for the same suite with a visible browser. Prefer Google Chrome via the Playwright chrome channel. If unavailable install Playwright Chromium with pnpm exec playwright install chromium. Record the actual channel and version. Never label Chromium as a physical Chrome device.
- Run pnpm build, pnpm test:play and at least one headed four-player match where a display is available. Provide a documented filter for a single case. Selecting B2 must run B1 as setup. A missing display leaves the headed check pending. Automated full games remain required. Run cases sequentially except the separate two-room load test.
- Use a separate browser context, cookie jar and synthetic username per player. Keep sessions open concurrently. Separate tabs in one context share identity. Use those only for the duplicate-tab test. Rotate 320×568, 390×844 and 430×932 portrait touch viewports among seats. Verify controls remain reachable without forced clicks.

## How to play

1. Register through the UI. Create a room on the host phone. Join by code on one phone and by copied link on another, including an unauthenticated round trip. Check every roster and Ready badge. Confirm only the host can start, and only after all are ready.
2. Run an independent asynchronous decision loop per seat. Read visible headings, accessible labels and enabled controls. Use each player's own Inspect and Hide controls. Pick from three, then two. Check first keep and correct neighbor transfer. Never choose using another player's screen, network payloads or server state. A separate observer may compare outcomes after commitments.
3. In each phase select available matching cards, otherwise explicitly pass. Resolve targets and nested choices through visible buttons. Rotate among legal targets, commit attacks, exercise both reaction use and pass when available, and confirm exchanges. Record which branches actually occurred. Dead seats wait during actions but still acknowledge recap. A wait on one phone must never block the others.
4. Track the latest prompt for each seat, including consecutive choices for the same card. Submit once per prompt, wait for acknowledgement or prompt change, then read again. After reconnect rediscover the current screen. Do not replay the last tap blindly. Use event-driven waits. If nothing progresses for 45 seconds outside planned outages, or a run exceeds 20 minutes, fail with diagnostics. These are test limits only.
5. Continue through every round until the app displays match results. At milestone 5 require a visible terminal state on every phone and finalized result rows. At milestone 6 require full standings. Never count an abandoned, voided, timed-out or manually advanced game as a finish.

## Required run matrix

| ID | Seats | Exercise | Required endpoint |
|---|---:|---|---|
| B1 | 4 | Clean game, mixed invite methods, small screen | First match results |
| B2 | 4 | Same room and accounts as B1. Reopen, ready again and play from fresh hands | Second distinct match results |
| B3 | 5 | Ronin included. Reload one phone after a confirmed draft pick. Disconnect host until succession, then reconnect | Results with original seats restored and successor still host |
| B4 | 7 | Take one acting seat offline before confirming a required input. Verify waiting, then reconnect and finish | No duplicate action or skipped seat |
| B5 | 8 | Open second tab on one account. Race an identical decision, close extra tab and continue | One accepted decision, consistent results |
| B6 | 11 | Fill all seats, reject twelfth, synchronize draft confirmations, check dense table layout | All 11 reach matching results |

Milestone 5 runs B1 through terminal state. Milestone 6 reruns B1–B6 from scratch, **six completed matches**. Run the separate 22-player isolation exercise in [release gates](tests.md) in addition. Exercise rare deals with deterministic [fixtures](scenarios.md) outside the full-game suite. Random games alone cannot prove a rare interaction.

## What counts as a pass

- Compare every participant's final standings, match ID and winner set. Maximum score must be at least 10 and all tied leaders must win. Compare the ending private totals with the displayed final totals. Check one persisted result per participant using a read-only local observer after the game.
- At milestone 6 reload results and log back in. Verify history, leaderboard and per-player statistical deltas exactly once. B2 must preserve room membership, reset readiness, points, observations and life, and retain B1 history. Reject stale B1 actions. A valid random reshuffle may repeat an earlier seat order.
- Fail on unhandled page errors, unexpected failed writes, hidden or obstructed required controls, leaked private data or disagreement after resync. Record deliberately induced errors separately. Fix, reproduce the failed case, then rerun the complete matrix on the fixed build.
- Report case ID, commit, browser, viewport, player count, rounds, duration, terminal status, winner agreement, result row count and recovery outcome. Keep a sanitized step timeline for failures. Ignore local browser artifacts in Git. Never publish raw traces, credentials, invite codes, private hands or access tokens. Follow [privacy checks](security-and-privacy-tests.md).
