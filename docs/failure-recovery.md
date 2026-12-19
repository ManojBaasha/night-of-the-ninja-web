# Failure and recovery exercises

Use disposable local rooms. Run short deterministic tests with controlled time for boundaries and real network interruptions in [browser games](browser-playthroughs.md). A missing player pauses a required choice. Connection thresholds never choose a card. For each case compare the committed revision, step, seat order, public view and entitled private result before and after recovery.

| ID | Induce | Require |
|---|---|---|
| F1 | Drop a change notification and disconnect the socket | Heartbeat discovers missed update. Polling stops after resubscribe. No duplicate listeners. |
| F2 | Return an older fetch after a newer view or after switching rooms | Discard stale response. Never restore a previous user's data. |
| F3 | Drop the response after a successful write | Retry identical request ID and body. Same outcome once. Changed payload conflicts. |
| F4 | Host offline for 59 then 60 seconds with another connected phone sending heartbeats | No early transfer. One successor at reconciliation. Returning host retains seat only. |
| F5 | Cross 179 and 180 seconds offline. Race a reconnect against the deciding retirement vote | No early vote. If reconnect commits first, invalidate votes. If retirement commits first, deny live access. |
| F6 | Interrupt each pick, inspection, nested recovery, lethal reaction and recap | Resume exact pending choice or acknowledge already accepted move. Never resample. |
| F7 | Close tab, expire session, sign back in, then open a second tab | Recover same seat. Different simultaneous choices for one step produce at most one commitment. |
| F8 | At 11 seats release confirmations together, targeting a 100 ms submission window | Record actual spread. One transition, no lost picks. Use a synchronized local integration test if browser scheduling misses the window. |
| F9 | Interrupt final scoring before commit, then retry. Separately lose acknowledgement after commit | Roll back incomplete writes. Exactly one complete set of results after retry. |
| F10 | Retire 6→5 mid-round, 5→4 at recap, 4→3 mid-round | Restore only unfinished round, preserve prior awards, rebuild Houses. Last case voids without stats. |
| F11 | Multiple missing seats, one voter disconnects, or all leave and one returns | Invalidate stale votes. Require full eligible set and unanimous decision per product rules. No automatic abandonment. |
| F12 | Two rooms of 11 resolving at once, including one host transfer | No cross-room events, data or commands. Measure latency and message peaks separately. |
| F13 | Background on a call, lock phone, switch Wi-Fi to mobile data, resume | Cover secrets immediately, reconnect without a stale actionable screen. Check on physical Safari and Chrome. |
| F14 | Reopen and submit a previous match command using the same room | Reject old match ID. New game unaffected. Old results unchanged. |

For F1–F5 use the room adapter first, then repeat against real gameplay. Separate deliberate outages from healthy latency samples. Record the last accepted request, expected next actor and sanitized phase for a stall. Fix the underlying cause, add a regression test and repeat affected flows. Never clear a failure by silently skipping a turn, redealing or extending a timeout.
