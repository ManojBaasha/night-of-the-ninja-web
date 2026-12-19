# Lantern Run • optional original design

This module needs owner approval before implementation. The platform can be tested without it. Each courier has a private destination. Players negotiate over voice, scout a rival, then secretly choose whether to deliver, guard or ambush. Successful deliveries leave a public trail. There are no teams. Aim for the highest total after five rounds.

## State and timing

Use a pure reducer in src/game with init, legalActions, apply, advance and viewFor. Inject server-generated randomness as explicit input for deterministic tests. Persist phase, round 1–5, beat 1–2, unique step ID, seat IDs, points, counters, secret destinations, private sightings, remaining tactics, locked choices, eliminated and retired sets, plus the current public recap. New steps always receive new IDs. No client clocks.

1. **Dispatch.** For each non-retired seat independently draw one equally likely destination from Harbor, Garden and Tower, with replacement. Give each courier three single-use tactics Deliver, Guard and Ambush. Clear eliminations and sightings. Count a round played immediately. Start Scout.
2. **Scout.** Everyone secretly chooses one other active seat or Pass. When all lock, each scout privately learns that target's destination for this round. Targets receive no notification. A retired target returns unavailable. No one sees who passed. Begin beat one.
3. **Commit.** All surviving couriers simultaneously lock one unused tactic and one route. No pass. Riders can bluff by choosing any route. A player sees their own locked move until resolution. Resolve atomically after the last required commitment.
4. **Resolve each route independently.** If there is any Guard, every Deliver there succeeds. Each Guard earns one point if at least one delivery was protected from an Ambush. Otherwise Guards earn zero. With no Guard and at least one Ambush, all delivering couriers there are eliminated for the rest of this round and score zero for this move. Each ambusher there earns one point per victim. Credit each victim's elimination stat to exactly one ambusher, the first clockwise after that victim, wrapping at the end. With neither protection nor attack, deliveries succeed. Each successful Deliver earns three points at the courier's destination or one elsewhere. Guards and ambushers cannot be eliminated. Spend played tactics. Publish all played tactics, routes, point deltas, eliminations and running scores together. Never reveal destinations explicitly. A three-point delivery intentionally permits inference.
5. **Next beat.** If beat one just ended and at least two survive, start beat two with unused cards. Otherwise end the round. Preserve recap while players choose. No acknowledgements from eliminated players. They can watch public events and talk. They rejoin at the next Dispatch.
6. **Round end.** Award one point and one survival to each non-retired survivor. Show a public recap with a Continue action for every non-retired player. At rounds 1–4, advance on all confirmations. After round five finalize immediately without Continue. Rank eligible players by total descending, then survivals descending, then shared place (1,1,3). All first-place players win. Tie display order by seat. Forfeits keep earned points and counters but have no place and cannot win.

On retirement clear the actor's unresolved input, remove them from required seats and keep resolved points. Never rerun a completed beat. If fewer than two survivors remain during a commitment discard unprocessed moves and go to round end. Check the three-participant minimum first, counting eliminated seats until they retire. A retirement during recap cannot undo a survival. The engine must settle automatic transitions until it needs input or reaches a terminal state.

## Visibility contract

| Field | Owner | Other seated players including eliminated | Outsider or retired seat |
|---|---|---|---|
| Seat, name, avatar, host, connection, readiness | Public | Public | None |
| Round, beat, score, elimination, retirement | Public | Public | None |
| Destination | Tap to inspect this round | Only via own resolved Scout | None |
| Scout target and result | Private this round | Never, including target | None |
| Unused tactics | Private | No direct list, prior plays inferable | None |
| Pending move and route | Own only | Aggregate lock count only | None |
| Resolved moves | Public recap | Public recap | None |
| Entropy, unseen draws, internal identifiers for secrets | Never | Never | Never |

Public profile aggregates are separate. Completed participants, including forfeits, can see their final summary through history. No previous round secrets in the next view, no private history, local storage, analytics or push previews. Concealing a card protects against someone looking over a shoulder. Only server projection protects against another player inspecting traffic. A player can always remember or share what they learned.

## Worked fixture

A delivers to their own Harbor, B ambushes Harbor, C guards Harbor, D delivers to Garden with Tower as destination. Beat totals are A 3, B 0, C 1, D 1. Next A guards Garden, B delivers to their own Tower, C ambushes Tower, D guards Harbor. B is eliminated. After survival awards totals are A 4, B 0, C 3, D 2. Only C records an elimination. All four return next round.
