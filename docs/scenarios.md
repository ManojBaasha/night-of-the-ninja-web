# Acceptance fixtures

Use fixture entropy and explicit zoned state builders. Each case must assert resulting state, next input, actor list and each viewer's payload. Keep fixture state out of app bundles. These are required tests for the implementer, not test results.

## Gate 4 • pure engine

| ID | Given and action | Expected |
|---|---|---|
| D1 | Every seat count 4–11, seeded deal, both picks | Match setup table. Three cards per packet, first keep never passed, last passes to first, two held per seat, one discard each. All 33 physical IDs accounted for. |
| D2 | A declares Spy 5 and 2, B declares 4, C withholds 1 | No early reveal. Resolve A2, B4, A5. C1 remains hidden and expired. Empty next phase still needs every living pass. |
| D3 | Mystic targets B with two, one or zero unplayed cards | Sample exactly one eligible card when possible, same House target, never from played queue. Both branches reachable under controlled entropy. |
| T1 | A sees B's Crane 1, then B and C selected by Shapeshifter | Old observation stays Crane 1. Both swap and no-swap lock both. Test self selection and later permitted Shinobi self-inspection. |
| T2 | Grave Digger takes Spy after Spy phase, or Shinobi early | Immediate Spy resolves then returns to queue. Saved Spy expires. Saved Shinobi waits. Immediate lethal attempt resolves reaction before queue resumes. No unused card sampled. |
| T3 | Recover Mastermind, Mirror Monk or Martyr | Wait for appropriate trigger without public identification. Unchosen sample stays in discard. |
| T4 | Troublemaker declines then separate fixture accepts | Only accepted result becomes public. Revealed House remains public through death. |
| T5 | Spirit Merchant sees a 2, swaps owned 3 for a different 4 | Net +1, token count unchanged. No values published. Reject swap if either pile empty. |
| T6 | Thief has two 2s, B one 4, C two 4s, D three 2s | Only D eligible. Reveal even when declining. Token transfer updates both private totals. |
| K1 | Judge attacks target with both reactions | Target dies immediately. No prompt, no Martyr award. |
| K2 | Shinobi inspects and declines | Nobody dies. No reaction. Inspector alone receives House. |
| K3 | Blind Assassin hits Mirror Monk holder with later attack queued for attacker | On reflection only attacker dies, cancel later attack, credit reflector once. On pass only target dies. |
| K4 | Martyr dies, House later wins | One immediate and one end award. Mirror and Martyr cannot both trigger. Self-kill has no elimination credit. |
| K5 | Earlier death before a declared turn, then no survivors | Skip dead actors, no stuck input. No survivor awards. Reach recap unless someone already qualifies. |
| S1 | Crane survivors [1,4], Lotus [1,3] | Lotus wins, dead Lotus member draws too. [1] loses to [1,5]. |
| S2 | Equal [2] and [2], Ronin alive | Each survivor exactly one, no dead awards. Both arrays empty with Ronin alive gives only Ronin one. |
| S3 | Living Mastermind with losing House and surviving Ronin | Override House wins plus Ronin. If Ronin holds Mastermind only Ronin draws. Dead Mastermind has no effect. Repeat with swapped Houses. |
| S4 | Thief reaches 10 before reveal, another reaches 11 afterward | No early finish. 11 wins alone. Two at 11 share. Maximum 9 continues. |
| S5 | Last active token needed before multiple awards | Complete batch using documented reserve policy. No duplicate IDs or double draws. |
| S6 | Next round | All 33 Ninja available, nobody remains dead or locked, no stale observations, previous balances preserved. |

## Gate 5 • integrated adversarial cases

- For two worlds differing only in a concealed fact, compare sanitized HTTP, hydration and broadcast payloads for every unauthorized viewer. Include swap/no-swap, unplayed hand, token value, reaction availability and sampled discard pairs. Hold public actions and opaque IDs constant. Verify owner and authorized inspector positive controls too.
- Reconnect at each draft, declaration, sample, strike, reaction, nested recovery and recap. Verify same pending actor and sample. Replaying prior step or submitting from a second tab must never award, resolve or transfer twice.
- Permanent exit 6→5 before awards restores tokens stolen that round, adds Ronin and preserves previous rounds. Exit 5→4 at recap keeps awards and removes Ronin next deal. Exit 4→3 voids with no results. Temporary disconnect changes none of these. No old handles survive redeal.
- Concurrent last confirmations and final attack retries leave exactly one transition and one result row per participant. Exercise failed commit, retry, host disconnect, reconnect and stale topic.
