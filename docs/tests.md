# Release gates

Use a fresh local database, fake clock, fixture entropy and isolated browser contexts. Each numbered gate is cumulative. Retain automated tests with the code. Test accounts and synthetic requests are test infrastructure only.

1. **Identity.** Register Ada, reject ada, bad characters, invalid avatar and oversized password. Wrong password gives generic failure. Verify direct provider signup is disabled. Login from two tabs, refresh credentials, sign out and check cache. Reject cross-origin writes. Scan client bundle for server keys. Verify private tables cannot be selected with anonymous or ordinary signed-in credentials.
2. **Room.** Invite through signup and resume correct code. A link preview never joins. Race two accounts for seat 11, exactly one succeeds. Race one account joining two rooms. Repeat request after response loss. Test 3/4/11 players, non-host start, unready start, offline member, seat shuffle permutation and refresh. Verify outsider denial by guessed room ID. Test self-relative seat order in the adapter. Verify rendered seat position in gate 5.
3. **Delivery.** Two phones see ready updates without refresh. Drop a signal and repair on heartbeat. Kill socket, restore, check one subscription. Reverse two responses, newest wins. Unauthorized channel receive and browser broadcast fail. Removed member cannot fetch with old session. Check 59 s, 60 s and 180 s boundaries. Verify host succession on exit and disconnect. Returning host cannot displace successor. Retirement fails when a voter drops or target reconnects. Verify throttling and topic rotation.
4. **Reducer.** Run every gate 4 fixture in [scenarios](scenarios.md). Generate legal sequences for seat counts 4–11. Assert card conservation, token conservation including reserves, no double deaths, valid recipients, fresh step IDs and no stalled automatic transitions. Cap generated test length only, never real matches. Compare projections against the [visibility contract](visibility.md).
5. **Integrated play.** Check self at bottom on all screens. Race final commitments, duplicate requests, same ID changed body, stale step, forged actor, impossible route, retired viewer and two devices controlling one account. Capture HTTP, HTML, React Server Component payloads and socket frames with unique secret sentinels. Search for forbidden values for every viewer including host. Test reconnect before and after resolution, stay waiting indefinitely, forfeit 5→4, void 4→3, vote cancellation and server-side REOPEN with fresh state. Force a transaction failure before final insert and retry.
6. **Results and release.** Verify rematch UI. Two simultaneous final writes yield one result per seat. Verify win/loss/win/win gives 4 games, 3 wins, 75%, current 2, best 2. Verify void exclusion, joint wins, history limit and leaderboard ordering. Run two simultaneous 11-seat rooms, ensure isolation, measure bytes, message rate and time from commit to other screen. Target p95 under 1.5 s on healthy same-region connections. Record observations separately from targets. Test 320×568, 390×844, 430×932, real iOS Safari and Android Chrome, external call active, background/resume, keyboard, mute and reduced motion. Record any unavailable devices as pending.

## Required test plans

- [Privacy P1–P8](security-and-privacy-tests.md)
- [Engine simulations](simulation-testing.md)
- [Failure recovery F1–F14](failure-recovery.md)
- [Browser playthroughs B1–B6](browser-playthroughs.md)
- [Milestone review and evidence requirements](review-checkpoints.md)

Use fake time and controlled entropy only for isolated tests. Use real time, production game paths and independent player sessions for full browser matches.
