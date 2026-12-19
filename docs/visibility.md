# Information policy and phone interactions

Server projections are the security boundary. Downstream UI must use only viewFor(actor). Apply this to hydration, every fetch, acknowledgement, error, accessibility label, sound, animation and reconnect. Never send a concealed value alongside a hidden flag. Host gets lobby controls only. No spectator access.

| Data | Authorized audience | Lifetime |
|---|---|---|
| Names, fixed seats, life, phase, public queue, exposed Houses, token counts | Seated players including dead | Current room or round |
| Original House | Owner until inspection lock | Round |
| Draft packets and selections | Receiving seat only | While choosing, then retained hand only |
| Hidden hand and expired cards | Owner, plus a private Mystic observation of one card | Round |
| Discard faces | Grave Digger actor only for sampled pair | Decision, then chosen card only |
| Declaration IDs and individual lock state | Submitter only | Until simultaneous publication |
| Unplayed role availability and reaction choices | Eligible actor only | Current input |
| Inspection result, swap choice, token values seen | Acting seat only | Private timestamped observation, cleared next round |
| Own token values and sum | Owner | Current holdings |
| Final standings | Participants via history, including forfeits | Completed match |
| Deck order, randomness, undealt cards, canonical state | Server only | Never expose |

## Digital decisions where tabletop presentation is ambiguous

- Show which card is resolving and who played it. Show named targets of inspection, pair selection, exchanges, attempts, public reveals and deaths. Never publish the content of a peek, the swap bit, discarded faces, unrevealed reactions or who had an option to play. Publish a token movement between seats without values. Allow inference from public events and conversation.
- Use stable opaque token slots for the round, with renewed handles after movement. A slot must not encode value. An observation is an immutable snapshot with source, subject and sequence, never a live pointer. Replace current House with Covered after either Shapeshifter choice. Render previous observations as historical. A public flip overrides a lock. V1 if an early recovered Shapeshifter targets an exposed House, cover both current cards and keep the earlier public fact as history.
- Never send eligibility counts. Show only total locked out of all living seats for declarations. Everyone sees the same Confirm or Pass step, including seats holding no matching cards. During a reaction the public prompt always names the target and waits for their explicit response. A passive player sees Waiting for [name], never that person's options. No action timers or automatic strategic decisions.
- Buttons use the current legal actions. Place phase and queue at top, seats and public tokens in the middle and covered House, hand and private Honor tray below. Draft shows three then two incoming choices with first keep pinned separately. Allow multi-select with a clear lock summary. Confirm empty selections as Pass. Show private inspection before follow-up controls. Provide tap-to-cover, mandatory cover on background and fresh hidden presentation on reconnect. Do not render face values in covered accessibility labels.
- Recap shows revealed Houses, winners, token counts and personal reward. Do not invent a full House reveal for dead players. Public token movements may allow deductions. No dead-only access to private data. Round change clears private UI state, old responses and animation queues.

## Permanent departure policy (V1 extension)

Normal disconnection only waits. Preserve all choices, including resolved random samples. Keep host succession separate from seat order. The same authenticated account can resume. Use the product's vote criteria for unreachable players.

On a confirmed permanent exit before awards, void only the in-progress round. Restore the pre-deal checkpoint for all balances, token stack and counters, removing kills and exchanges from that round. Keep forfeit records and set the departing seat inactive. Freeze their previous points for history and keep those tokens out of circulation. Never reuse the aborted deal or randomness. Rotate topic, match step and private handles. Keep remaining seats in relative order. Rebuild the House pool from the new count and redeal with fresh entropy. Never substitute a bot. During recap preserve committed awards and reset confirmations for remaining players. After terminal scoring an exit only leaves results.

Continue with 4–11 active players. With fewer than four, void the match and return to lobby without stats. The published multiplayer setup starts at four. This replaces the earlier three-person fallback. A forfeit cannot win and has null place. Completed matches count forfeits as losses. Only completed rounds contribute counters. A forfeited user may join another room but cannot re-enter the same live match.
