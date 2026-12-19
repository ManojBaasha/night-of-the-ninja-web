# Automated gameplay simulations

At milestone 4 add pnpm test:sim and a documented single-seed replay command. Run the full campaign after engine changes and again at release. Keep test drivers outside production. These runs exercise the pure reducer. Browser games are a separate requirement.

## Campaign

For each count 4 through 11 run 1,000 deterministic seeds (0–999), for **8,000 matches**. Derive independent deal and decision streams from the count, seed and rules version. Mix uniformly selected legal choices with policies favoring attacks, reactions, passes and nested effects. Avoid a policy that refuses progress forever. Include empty declarations when legal. Cover disconnects and forfeits separately so they cannot inflate completion totals.

For every input independently compute the required actor set from the phase. Assert that each required actor has at least one permitted response. Randomize submission order at barriers. Advance automatic effects to the next prompt or terminal state. Retain the last safe state and action index for debugging. A repeated identical automatic state, 1,000 automatic transitions without input, 200 rounds or 50,000 commands per match flags a test failure for investigation. Never impose these limits on players.

## Invariants after each step

- Exactly 33 physical Ninja IDs across exclusive zones. Queue references do not count twice. Each active seat has one House, prepared ranks match seat count and Ronin parity is correct.
- Count and value of owned, frozen and undrawn Honor equal initialized supply plus logged reserve batches. Transfers conserve value. A player's score can decrease. Draws and deaths occur once per applicable event.
- No dead actor plays a card. No resolved card returns to hand. No later priority runs before an earlier one except a documented interrupt. Every pending child returns to its parent or finishes it.
- Invalid, duplicate and stale submissions cannot change committed game state or randomness. Replay the same accepted inputs with the same seeds and compare final state and each viewer's projection.
- Independently compute House winners from survivor ranks and override rules. Compare recipients and totals against that independent calculation. Check victory only after all awards. Include every tied leader. Do not use production scoring helpers as the expected answer.

Target at least 100 focused assertions covering meaningful rule branches in addition to the 20 [named scenarios](scenarios.md). Count distinct cases, never pad totals with seeds. Replay rare unvisited interactions with explicit fixtures. Report attempted, completed, stalled and failed matches per count, longest run and coverage by effect. Preserve failing seed, count, version and minimized action sequence locally. Add a regression fixture before fixing. Require 8,000 completions and zero unresolved failures.
