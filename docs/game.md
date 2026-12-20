# Night of the Ninja • engine contract

> **Historical, not implemented.** This contract recreates a published tabletop game and is not the build target. The app implements the original design in [moonlit-game.md](moonlit-game.md).

Target the supplied first-printing [core rules](https://www.brotherwisegames.com/s/NightoftheNinjaCoreRulebook.pdf) pages 1–4, including the pictured card faces on pages 2–3, and [publisher FAQ](https://www.brotherwisegames.com/s/NightOftheNinjaFAQ.pdf) pages 1–2. Use the FAQ for clarifications. No two-player variant. See [information policy](visibility.md) and [acceptance fixtures](scenarios.md). Freeze all choices under one rules_version per match.

**Evidence boundary.** The PDFs establish the totals, order, effects and scoring. The Ninja multiplicities and Honor mix below are working assumptions. Choices marked V1 are proposed digital rulings for gaps. Implement them consistently in preview, expose the assumptions in the lobby and get the owner's acceptance or better evidence before claiming tabletop fidelity. No fallback to invented card effects.

## Inventory

| Object | Manifest | Evidence |
|---|---|---|
| Houses | Crane 1–5, Lotus 1–5, one Ronin without rank | Core p1 setup scaled to 11 |
| Normal Ninja | Spy, Mystic, Blind Assassin, Shinobi, each with priorities 1–6 once | Inferred 24, verify against a complete deck |
| Tricksters | 1 Shapeshifter, 2 Grave Digger, 3 Troublemaker, 4 Spirit Merchant, 5 Thief, 6 Judge | Pictured order p3, one each assumed |
| Specials | Mirror Monk, Martyr, Mastermind, one each | Three specials p3 |
| Honor | 14 twos, 14 threes, 7 fours. Exclude spare 2 twos, 2 threes, 1 four | 35 plus five confirmed. Value counts from [secondary FAQ](https://www.rulespal.com/night-of-the-ninja/faq/extra-honor-tokens-which), provisional |
| Standees | 11 selectable seat indicators, upright or down | Core p1, p3 |

Keep manifest data separate from effects. Fail validation on duplicate physical IDs, unsupported effects, nonunique priority within phase, totals other than 33 Ninja, 11 Houses or 35 active tokens. Use uniform server shuffles without replacement. Preserve draws through retries. Never include spare tokens in normal setup.

| Seats | Ranks per House | Ronin | Ninja dealt / unused | Draft discards |
|---:|---|---|---|---:|
|4|1–2|No|12 / 21|4|
|5|1–2|Yes|15 / 18|5|
|6|1–3|No|18 / 15|6|
|7|1–3|Yes|21 / 12|7|
|8|1–4|No|24 / 9|8|
|9|1–4|Yes|27 / 6|9|
|10|1–5|No|30 / 3|10|
|11|1–5|Yes|33 / 0|11|

## Server reducer

Use src/game/{manifest,state,reduce,actions,effects,score,project}.ts. Pure init, legalActions, apply, advanceUntilInput and viewFor. Inject a private reproducible entropy stream seeded from server cryptographic randomness. Commit cursor with state. Persist current round, opening checkpoint, seat ring, House per seat, public flips, inspection locks, hands, packets, unused cards, discard, spent cards, token piles, stack, life, private observations, commitments, ordered queue, pending effect with substep, public events and stat counters. One authoritative location per physical item. Queue entries reference played cards. No client RNG. Use fresh opaque stepId for each distinct input barrier including consecutive actions by the same seat. Persist any sampled result before returning a view.

1. **Start.** Shuffle seats once. Create the token stack once. At each round checkpoint balances, stack and stats. Reset all life, locks, observations and cards. Reshuffle prepared Houses and all 33 Ninja. Each person privately inspects their House and receives a packet of three Ninja.
2. **Draft one.** Each seat submits PICK(cardId). Lock first keep. After all respond, pass the two remaining cards together to the left, defined as next seat modulo N. Never rotate according to a phone's local ordering.
3. **Draft two.** PICK from the incoming two only. Keep it and place the leftover face down in the center. Do not combine discards with unused cards. Each seat now has two.
4. **Night.** Run Spy → Mystic → Trickster → Blind Assassin → Shinobi. In each phase every living seat privately submits DECLARE(ids), including empty passes. Allow any subset of matching unexpired cards, including both. Hide choices until all lock. Expire unplayed cards of this phase in hand. Reveal played cards together and sort globally by ascending priority. No declarations means advance immediately after the barrier. Never skip a phase based on hidden hands.
5. **Queue.** Take the next card. V1 cancels unresolved cards of dead actors, leaving revealed cards public. Select legal targets at resolution. Resolve nested actions before resuming. With no legal target finish without effect, preserving mandatory flips. End night early if nobody lives. Death is public, keeps a concealed House concealed and leaves prior public flips visible. Dead players may talk on the call. No more card plays this round.
6. **Reveal.** Flip surviving Houses and any surviving Mastermind automatically. Resolve awards and victory atomically. If unfinished show one recap with CONTINUE from every current participant including the dead. Begin next round only when all confirm. No fixed round count. Never require a response from a retired seat.

## Effect dispatch

Use CHOOSE with a discriminated payload for each action below. Validate actor, current effect, stage, candidate IDs and count server-side. Reject out-of-order submissions before broadcasting. V1 uses the literal distinction between another player (exclude self) and a player (self permitted). Inspection and exchanges may target the dead. Kills require living targets. Keep all intermediate substeps resumable.

| Card | Ordered decisions and mutations |
|---|---|
| Spy | TARGET another seat. Privately observe their current House. |
| Mystic | TARGET another seat. Privately observe that House and one uniformly sampled still-held Ninja from the same seat. Include expired hidden cards, exclude played ones. If none remain, return House only. |
| Shapeshifter | PAIR two distinct seats, possibly including self. Privately show both Houses to actor. SWAP yes/no in secret. V1 lock free inspection for both selected seats even on no swap to conceal the decision. A later explicit effect may inspect or expose a card. Never move Honor or hands. |
| Grave Digger | Privately sample two distinct center discards, then RECOVER(id, mode). Return the unchosen card to discard. Play immediately even outside normal order, or keep face down. V1 permits delayed use only at a still-future normal phase or applicable special trigger. Past/current ordinary phases require immediate play or expiry. Specials wait for their trigger. Immediate play publishes that card and pushes a child effect above the remaining queue. |
| Troublemaker | TARGET another seat, privately inspect House, then EXPOSE yes/no. Yes makes the current card public. |
| Spirit Merchant | INSPECT another seat's House or one of their face-down tokens. Then TRADE none or exchange any one owned token for any one of that same seat's tokens, inspected or otherwise. Need one token each to exchange. Zero tokens still permits House inspection. |
| Thief | Reveal own House even if previously locked. STEAL none or take one face-down token from a seat with strictly more tokens by count. Never compare point totals. |
| Judge | Reveal own House. TARGET a living seat and kill directly. No reaction window. Already exposed House does not prevent use. |
| Blind Assassin | TARGET a living seat. Open a lethal attempt immediately. |
| Shinobi | TARGET a living seat, inspect their House privately, then STRIKE yes/no. No ends the effect. Yes opens a lethal attempt. |
| Mirror Monk | During a lethal attempt, redirect death to the attacker instead. No second reaction chain. Consume once. |
| Martyr | During a lethal attempt, gain a token and die. Remain eligible for a winning House award. Consume once. |
| Mastermind | At reveal, only if alive, override rank comparison using the holder's final House. Ronin override gives only the surviving Ronin a token. |

V1 always prompts the target of a lethal attempt to REACT with pass or one held eligible reaction, even with no reaction in hand. Pass kills the target. A self-strike can trigger Martyr. A self-reflection still kills that seat once. Attribute elimination to the final killer (reflector for Monk), exclude self-kills from elimination stats. Close the pending effect once. If the attacker died, discard their remaining queued actions. Never auto-pass based on eligibility. Human response speed can still convey information.

## Awards and terminal state

- Use current Houses after all exchanges. Without override compare each House's living ranks sorted ascending, lower wins at first difference. Missing rank loses to any rank. Equal arrays including empty arrays mean total tie.
- Ordinary House win or non-Ronin override gives one token to every member of that House, including dead members. Add surviving Ronin independently. Total tie awards each survivor once. Use a set of recipients. Martyr's earlier draw is separate.
- Draw in fixed seat order. V1 if the stack is exhausted, shuffle the five spares once, then generate a new uniquely identified reserve batch with the same five-value mix as necessary. Mark reserve use in server diagnostics. Never fail midway through scoring.
- Only after all awards, sum private points. If maximum ≥10, every seat at that maximum wins. V1 rank by points descending with shared places (1,1,3). No survival tiebreak. Otherwise continue. No one reaching 10 mid-round wins early. Count one round per participant and survival only if alive at reveal.
- V1 final standings expose all totals only at match end for the requested history. Discard hidden cards, observations and entropy from completed state. Never publish a full replay.
