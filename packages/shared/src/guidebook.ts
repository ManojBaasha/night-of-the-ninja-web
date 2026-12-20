import type { GamePhase, NinjaCardCategory, NinjaCardKind } from './types.js';

/**
 * Exhaustive catalog of every rule enforced by `@notn/engine`.
 * Automated tests verify that every single rule ID here is documented on
 * at least one page in `RULES_GUIDEBOOK_PAGES`.
 */
export const ENGINE_RULE_IDS = [
  'PLAYER_COUNT_4_TO_11',
  'SEAT_SHUFFLE_AT_START',
  'HOUSE_DECK_SCALING_AND_RONIN',
  'NINJA_DRAFT_PASS_LEFT_AND_DISCARD',
  'NIGHT_PHASE_ORDER_AND_NUMBERS',
  'MULTI_CARD_PLAY_AND_EXPIRY',
  'DEAD_PLAYERS_TALK_AND_FIZZLE',
  'LITERAL_SELF_VS_ANOTHER_TARGETING',
  'DEAD_TARGETS_INFO_EXCHANGE_ONLY',
  'SHAPESHIFTER_LOCK_AND_RECOVER',
  'GRAVE_DIGGER_IMMEDIATE_AND_DELAYED',
  'SPIRIT_MERCHANT_PEEK_AND_CROSS_SWAP',
  'THIEF_COUNT_ONLY_AND_DEAD_TARGETS',
  'JUDGE_IGNORES_REACTIONS',
  'SINGLE_REACTION_NO_REFLECTION_CHAIN',
  'MARTYR_DIES_AND_DRAWS_TOKEN',
  'SELF_STRIKE_MARTYR_AND_MONK',
  'MASTERMIND_HOUSE_AND_RONIN_OVERRIDE',
  'SURVIVING_ONLY_HOUSE_REVEAL',
  'RANK_TIEBREAK_AND_TOTAL_TIE',
  'WINNING_HOUSE_AWARDS_DEAD_AND_ALIVE',
  'RONIN_SURVIVAL_AWARD',
  'HONOR_TOKEN_BAG_AND_SPARES',
  'END_OF_ROUND_10_POINT_WIN_CHECK',
  'SHARED_COMPETITION_STANDINGS_AND_SCRUB',
  'NO_TELL_DECLARE_AND_REACTION_TIMING',
  'AGGREGATE_LOCK_COUNT_ONLY',
  'RANDOM_TIMEOUT_MANDATORY_TARGET',
  'PER_ROUND_KNOWLEDGE_RESET',
  'ELIMINATION_ATTRIBUTION_EXCLUDES_SELF',
] as const;

export type EngineRuleId = (typeof ENGINE_RULE_IDS)[number];

export interface CardGuideEntry {
  kind: NinjaCardKind;
  name: string;
  category: NinjaCardCategory;
  /** Exact printed rules text from the Core Rulebook PDF */
  printedText: string;
  /** One-line plain-English summary */
  summary: string;
  /** Human-readable timing: phase and card number(s) */
  whenItActs: string;
  /** Structured phase tag for filtering/badges */
  phase: GamePhase | 'REACTION';
  /** Printed priority numbers in the deck; null for out-of-sequence cards */
  numbers: readonly number[] | null;
  /** Who or what this card can target */
  targetRule: string;
  canTargetSelf: boolean;
  canTargetDead: boolean;
  /** Specific clarifications from the Core Rulebook, FAQ, friend's spec, and online rulings */
  clarifications: readonly string[];
}

export const CARD_GUIDEBOOK: readonly CardGuideEntry[] = [
  {
    kind: 'SPY',
    name: 'Spy',
    category: 'SPY',
    printedText: "Look at another player's HOUSE card.",
    summary: "Secretly check one other player's current House card.",
    whenItActs: 'Phase 1 — Spy (numbers 1–6, resolved lowest first)',
    phase: 'NIGHT_SPY',
    numbers: [1, 2, 3, 4, 5, 6],
    targetRule: 'Another player (alive or dead; cannot target yourself).',
    canTargetSelf: false,
    canTargetDead: true,
    clarifications: [
      'Only you see the House card you inspected; everyone else sees who you targeted.',
      'You may inspect a dead player because dead players keep their House card face down.',
      'If Shapeshifter acts later in the round, the House you saw may no longer be current.',
    ],
  },
  {
    kind: 'MYSTIC',
    name: 'Mystic',
    category: 'MYSTIC',
    printedText: "Look at the HOUSE card and one NINJA card of another player.",
    summary: "Secretly check one other player's House card and one random unplayed Ninja card.",
    whenItActs: 'Phase 2 — Mystic (numbers 1–6, resolved lowest first)',
    phase: 'NIGHT_MYSTIC',
    numbers: [1, 2, 3, 4, 5, 6],
    targetRule: 'Another player (alive or dead; cannot target yourself).',
    canTargetSelf: false,
    canTargetDead: true,
    clarifications: [
      'The server picks one of their unplayed Ninja cards at random (including skipped cards still in hand, never cards already played face up).',
      'If the target has no unplayed Ninja cards left in hand, you still see their House card.',
      'You may target a dead player.',
    ],
  },
  {
    kind: 'SHAPESHIFTER',
    name: 'Shapeshifter',
    category: 'TRICKSTER',
    printedText:
      'Look at the HOUSE cards of two players. You may secretly swap them around. They may not look at their new HOUSES.',
    summary: "Peek at two players' Houses and secretly swap them (or pretend to), locking both Houses.",
    whenItActs: 'Phase 3 — Trickster (#1)',
    phase: 'NIGHT_TRICKSTER',
    numbers: [1],
    targetRule: 'Any two distinct players (alive or dead; you may include yourself).',
    canTargetSelf: true,
    canTargetDead: true,
    clarifications: [
      'Because the card says "two players" (not "other players"), you may pick yourself as one of the two.',
      'Both chosen players have their House display locked to Covered whether you swapped or not, so nobody can tell if a swap happened.',
      'If Shapeshifter is recovered by Grave Digger and targets a publicly revealed House, both chosen Houses are turned back to Covered (earlier public logs remain as history).',
      'A later explicit card (such as Spy, Mystic, Troublemaker, Thief, Judge, or Shinobi) can still inspect or publicly reveal a locked House.',
      'Never moves Honor tokens or Ninja hands.',
    ],
  },
  {
    kind: 'GRAVE_DIGGER',
    name: 'Grave Digger',
    category: 'TRICKSTER',
    printedText:
      'Look at two discarded NINJA cards and pick one. You may play it immediately or keep it in front of you for use later.',
    summary: 'Inspect two random face-down discards, take one, and either play it right now or keep it for later.',
    whenItActs: 'Phase 3 — Trickster (#2)',
    phase: 'NIGHT_TRICKSTER',
    numbers: [2],
    targetRule: 'Two random cards sampled privately from the center draft discard pile.',
    canTargetSelf: false,
    canTargetDead: false,
    clarifications: [
      'Only you see the two discarded cards; the unchosen card returns face down to the discard pile.',
      'Playing a Night card immediately resolves it right now before Trickster #3 (even out of normal phase order, including opening a reaction window if it is a Blind Assassin or Shinobi kill).',
      'Mirror Monk, Martyr, and Mastermind cannot be played immediately — you must keep them in hand for their normal trigger.',
      'Keeping a card for later only lets you use it in a future phase (Blind Assassin or Shinobi) or on its special trigger. Past or current normal phases (Spy, Mystic, Trickster) must be played immediately or they expire unused.',
    ],
  },
  {
    kind: 'TROUBLEMAKER',
    name: 'Troublemaker',
    category: 'TRICKSTER',
    printedText: "Look at another player's HOUSE card. You may reveal it.",
    summary: "Peek at one other player's House card, then choose whether to expose it to everyone.",
    whenItActs: 'Phase 3 — Trickster (#3)',
    phase: 'NIGHT_TRICKSTER',
    numbers: [3],
    targetRule: 'Another player (alive or dead; cannot target yourself).',
    canTargetSelf: false,
    canTargetDead: true,
    clarifications: [
      'Everyone sees who you chose while you decide whether to expose them, but only you see their House unless you choose to reveal it.',
      'Choosing to reveal flips their current House publicly face up for the rest of the round (overriding a Shapeshifter lock).',
      'You may target a dead player.',
    ],
  },
  {
    kind: 'SPIRIT_MERCHANT',
    name: 'Spirit Merchant',
    category: 'TRICKSTER',
    printedText:
      "Look at another player's HONOR token or HOUSE card. You may swap one HONOR token with them.",
    summary: "Peek at another player's House or one Honor token, then optionally trade any token with them.",
    whenItActs: 'Phase 3 — Trickster (#4)',
    phase: 'NIGHT_TRICKSTER',
    numbers: [4],
    targetRule: 'Another player (alive or dead; cannot target yourself).',
    canTargetSelf: false,
    canTargetDead: true,
    clarifications: [
      'If you choose to swap Honor tokens, you may take any of that same player’s tokens — it does not have to be the one you peeked at.',
      'Both you and the target must hold at least 1 Honor token to make a swap. If either has 0 tokens (such as Round 1), you can still inspect their House.',
      'Everyone sees that a token was swapped, but the point values remain secret to the two players involved.',
    ],
  },
  {
    kind: 'THIEF',
    name: 'Thief',
    category: 'TRICKSTER',
    printedText:
      'Reveal your HOUSE card. You may take one HONOR token from a player who has more than you.',
    summary: 'Publicly reveal your own House, then optionally steal 1 Honor token from someone with more tokens.',
    whenItActs: 'Phase 3 — Trickster (#5)',
    phase: 'NIGHT_TRICKSTER',
    numbers: [5],
    targetRule: 'Another player (alive or dead) who holds strictly more Honor tokens than you by count.',
    canTargetSelf: false,
    canTargetDead: true,
    clarifications: [
      'Your own House card is revealed publicly as soon as Thief resolves (even if it was locked by Shapeshifter or no valid target exists).',
      'Eligibility compares token count only, never hidden point totals.',
      'You may steal from a dead player who has more Honor tokens than you.',
      'Reaching 10+ Honor from a stolen token does not end the game mid-round; victory is checked only after House Reveal.',
    ],
  },
  {
    kind: 'JUDGE',
    name: 'Judge',
    category: 'TRICKSTER',
    printedText:
      'Reveal your HOUSE card. Choose a player and KILL them. Mirror Monks and Martyrs do not work on the Judge.',
    summary: 'Publicly reveal your own House and kill any living player immediately with no reaction allowed.',
    whenItActs: 'Phase 3 — Trickster (#6)',
    phase: 'NIGHT_TRICKSTER',
    numbers: [6],
    targetRule: 'Any living player (including yourself; cannot target a dead player).',
    canTargetSelf: true,
    canTargetDead: false,
    clarifications: [
      'Your own House card flips publicly face up before you pick your target (even if already revealed or locked by Shapeshifter).',
      'Mirror Monk and Martyr do not trigger against the Judge — even if you target yourself while holding them.',
      'If the Judge timer runs out before you pick a target, a random living player is chosen.',
      'Self-kills are excluded from elimination stats.',
    ],
  },
  {
    kind: 'BLIND_ASSASSIN',
    name: 'Blind Assassin',
    category: 'BLIND_ASSASSIN',
    printedText: 'Choose a player and KILL them.',
    summary: 'Attack and kill any living player without checking their House first.',
    whenItActs: 'Phase 4 — Blind Assassin (numbers 1–6, resolved lowest first)',
    phase: 'NIGHT_BLIND_ASSASSIN',
    numbers: [1, 2, 3, 4, 5, 6],
    targetRule: 'Any living player (including yourself; cannot target a dead player).',
    canTargetSelf: true,
    canTargetDead: false,
    clarifications: [
      'Always opens a reaction window for the target, even if they hold no reaction card (no-tell timing).',
      'You may target yourself — for example, to trigger your own Martyr for an Honor token. Self-kills do not count in elimination stats.',
      'If you are killed earlier in the Night (or by a lower-numbered Blind Assassin), your queued Blind Assassin fizzles.',
      'If your target timer runs out, a random living player is targeted.',
    ],
  },
  {
    kind: 'SHINOBI',
    name: 'Shinobi',
    category: 'SHINOBI',
    printedText:
      "Choose a player. Look at their HOUSE card. You may choose to KILL them.",
    summary: "Secretly inspect any living player's House card, then decide whether to kill or spare them.",
    whenItActs: 'Phase 5 — Shinobi (numbers 1–6, resolved lowest first)',
    phase: 'NIGHT_SHINOBI',
    numbers: [1, 2, 3, 4, 5, 6],
    targetRule: 'Any living player (including yourself; cannot target a dead player).',
    canTargetSelf: true,
    canTargetDead: false,
    clarifications: [
      'Everyone sees who you are inspecting while you decide whether to strike or spare.',
      'You may target yourself (for instance, to check your own Shapeshifter-locked House and spare yourself, or to self-strike with Martyr).',
      'If you choose to kill, a no-tell reaction window always opens for the target.',
      'If you choose to spare, no reaction window opens and the target survives.',
    ],
  },
  {
    kind: 'MIRROR_MONK',
    name: 'Mirror Monk',
    category: 'REACTION',
    printedText:
      'Reveal this if a Shinobi or Blind Assassin chooses to KILL you. KILL them instead.',
    summary: 'React when a Blind Assassin or Shinobi tries to kill you to survive and kill the attacker instead.',
    whenItActs: 'Out of sequence — Reaction window when targeted to die by Blind Assassin or Shinobi',
    phase: 'REACTION',
    numbers: null,
    targetRule: 'Triggered only when you are chosen to be killed by a Blind Assassin or Shinobi.',
    canTargetSelf: false,
    canTargetDead: false,
    clarifications: [
      'Does not work against the Judge.',
      'You may play only one reaction per attack (Mirror Monk OR Martyr, never both).',
      'A Mirror Monk reflection cannot be reacted to again — even if the attacker holds Mirror Monk or Martyr.',
      'If you reflect your own self-attack, you die once with no loop and no elimination credit.',
      'Non-self reflections credit the elimination to you (the reflector) and cancel any remaining queued cards of the dead attacker.',
    ],
  },
  {
    kind: 'MARTYR',
    name: 'Martyr',
    category: 'REACTION',
    printedText:
      'Reveal this if a Shinobi or Blind Assassin chooses to KILL you. Gain an HONOR token.',
    summary: 'React when a Blind Assassin or Shinobi tries to kill you: you still die, but draw 1 Honor token.',
    whenItActs: 'Out of sequence — Reaction window when targeted to die by Blind Assassin or Shinobi',
    phase: 'REACTION',
    numbers: null,
    targetRule: 'Triggered only when you are chosen to be killed by a Blind Assassin or Shinobi.',
    canTargetSelf: false,
    canTargetDead: false,
    clarifications: [
      'You still die when you play Martyr, and you remain eligible for a winning-House Honor token at the end of the round.',
      'Does not work against the Judge.',
      'You may play only one reaction per attack (Martyr OR Mirror Monk, never both).',
      'You can trigger Martyr by attacking yourself with Blind Assassin or Shinobi.',
      'Gaining a token mid-round never triggers an immediate win; 10+ Honor is checked only after House Reveal.',
    ],
  },
  {
    kind: 'MASTERMIND',
    name: 'Mastermind',
    category: 'REVEAL',
    printedText:
      'If you are still alive during the Reveal Phase, your HOUSE wins the round. (If you are the Ronin, no HOUSES win this round.)',
    summary: 'If you survive until House Reveal, your House automatically wins (or as Ronin, no House wins).',
    whenItActs: 'End of Round — House Reveal (triggers automatically if you are alive)',
    phase: 'HOUSE_REVEAL',
    numbers: null,
    targetRule: 'No target — overrides normal House rank comparison at Reveal if you survived.',
    canTargetSelf: false,
    canTargetDead: false,
    clarifications: [
      'Triggers automatically during House Reveal only if you are still alive.',
      'If you are in House Lotus or House Crane, your entire House (dead and alive) draws an Honor token regardless of surviving ranks.',
      'If you are the Ronin and survive with Mastermind, neither House wins (and no tie tokens are awarded to Houses), while you still draw 1 Honor token for surviving.',
      'If you are killed before House Reveal, Mastermind has no effect.',
    ],
  },
];

export interface RulesSection {
  heading: string;
  body: string;
  bullets?: readonly string[];
}

export interface RulesPage {
  id: string;
  title: string;
  summary: string;
  /** Engine rules documented on this page (verified by automated guidebook coverage tests) */
  ruleIds: readonly EngineRuleId[];
  sections: readonly RulesSection[];
}

export const RULES_GUIDEBOOK_PAGES: readonly RulesPage[] = [
  {
    id: 'how-to-play',
    title: 'How to Play',
    summary: 'Overview, player counts, table talk, seating, and how online no-tell timing works.',
    ruleIds: [
      'PLAYER_COUNT_4_TO_11',
      'SEAT_SHUFFLE_AT_START',
      'DEAD_PLAYERS_TALK_AND_FIZZLE',
      'NO_TELL_DECLARE_AND_REACTION_TIMING',
      'RANDOM_TIMEOUT_MANDATORY_TARGET',
    ],
    sections: [
      {
        heading: 'The Goal',
        body: 'Night of the Ninja is a fast hidden-team card game for 4 to 11 players. Each round, you are secretly dealt into House Lotus, House Crane, or (with an odd number of players) the lone Ronin. Use drafted Ninja cards to gather intel, disrupt plans, and eliminate rival leaders. First player to reach 10 Honor points at the end of a round wins.',
      },
      {
        heading: 'Seating & Table Talk',
        body: 'When the host starts the match, seats are shuffled once into a fixed ring for the game (the host keeps lobby controls regardless of seat number).',
        bullets: [
          'Open table talk is encouraged during every phase — bluff, share real or fake info, and coordinate with suspected allies.',
          'Dead players knock down their standee and cannot play any remaining cards this round, but they may keep talking and advising their House.',
          'Any queued card belonging to a player who died before it resolves fizzles while remaining face up on the table.',
        ],
      },
      {
        heading: 'Online Timers & No-Tell Pacing',
        body: 'To keep online play fair without leaking who holds which card, every phase follows consistent pacing:',
        bullets: [
          'Every Night phase opens with a short announce beat and closes with a short end beat — phases never skip instantly.',
          'Every living player gets the exact same "Play or Pass?" prompt in every phase, even if they hold no matching card.',
          'Every Blind Assassin or Shinobi kill opens the exact same reaction window for the target, whether or not they hold Mirror Monk or Martyr.',
          'If a timer runs out on a mandatory target choice (such as Judge, Blind Assassin, Shinobi, Spy, Mystic, Troublemaker, Shapeshifter, or Spirit Merchant), the server chooses a random legal target so no seat is always the victim. Optional decisions (swap, reveal, steal, kill, react) default to No / Pass.',
        ],
      },
    ],
  },
  {
    id: 'round-flow',
    title: 'Round Flow & Night Phases',
    summary: 'From dealing Houses and drafting Ninja cards through all five Night phases.',
    ruleIds: [
      'NINJA_DRAFT_PASS_LEFT_AND_DISCARD',
      'NIGHT_PHASE_ORDER_AND_NUMBERS',
      'MULTI_CARD_PLAY_AND_EXPIRY',
      'AGGREGATE_LOCK_COUNT_ONLY',
      'PER_ROUND_KNOWLEDGE_RESET',
    ],
    sections: [
      {
        heading: '1. Start of Round & Ninja Draft',
        body: 'Each round deals fresh shuffled House cards and resets every player’s private round observations so old intel does not clutter the new round.',
        bullets: [
          'Every player receives 3 Ninja cards from the 33-card deck; any undealt cards are set aside out of play.',
          'Pick 1 card to keep and pass the other 2 to the player on your left (next seat in the ring).',
          'From the 2 cards passed to you, pick 1 more to keep (giving you 2 Ninja cards in hand) and discard the last card face down to the center.',
        ],
      },
      {
        heading: '2. The Five Night Phases',
        body: 'The Night always runs in strict order: 1. Spy → 2. Mystic → 3. Trickster → 4. Blind Assassin → 5. Shinobi.',
        bullets: [
          'In each phase, all living players simultaneously choose whether to play any matching cards they hold (0, 1, or both) or pass.',
          'During declarations, everyone sees only how many living players have locked in (e.g., 3/6) — never who is still deciding.',
          'All declared cards reveal together and resolve in strict ascending number order (1 through 6).',
          'You may bluff by passing on a card you hold, but any card skipped during its phase expires and cannot be played later in the round.',
        ],
      },
    ],
  },
  {
    id: 'houses-and-ronin',
    title: 'Houses & the Ronin',
    summary: 'Team balance by player count, rank hierarchy, Shapeshifter locks, and what flips at Reveal.',
    ruleIds: [
      'HOUSE_DECK_SCALING_AND_RONIN',
      'SHAPESHIFTER_LOCK_AND_RECOVER',
      'SURVIVING_ONLY_HOUSE_REVEAL',
    ],
    sections: [
      {
        heading: 'House Lotus, House Crane & the Ronin',
        body: 'The House deck scales automatically with the number of seated players:',
        bullets: [
          'Each House gets ranks 1 through floor(players / 2) — e.g., ranks 1–2 at 4–5 players, 1–3 at 6–7, 1–4 at 8–9, and 1–5 at 10–11.',
          'Rank 1 is the highest-ranking leader (protect them!); higher numbers like 4 and 5 are more expendable.',
          'With an odd player count (5, 7, 9, or 11), the neutral Ronin (no rank) is added. The Ronin plays for survival alone.',
        ],
      },
      {
        heading: 'Hidden Houses, Shapeshifter Locks & House Reveal',
        body: 'Your House starts secret to you until an effect exposes or locks it:',
        bullets: [
          'When Shapeshifter picks two players, both players’ House displays become Covered (locked from free inspection) whether or not a swap actually happened.',
          'If a Grave-Digger-recovered Shapeshifter targets an already-exposed House, both selected Houses return to Covered while earlier public logs stay as history.',
          'A later public reveal (Troublemaker, Thief, Judge, or surviving Reveal) overrides a lock.',
          'At House Reveal, only surviving players’ Houses (and any surviving Mastermind) flip face up. Dead players whose Houses were never revealed stay hidden — players may still deduce winning-House dead members from who receives Honor tokens.',
        ],
      },
    ],
  },
  {
    id: 'honor-and-scoring',
    title: 'Honor Tokens & Scoring',
    summary: 'How rounds are won, tiebreaks, Mastermind overrides, Ronin bonuses, and Honor token values.',
    ruleIds: [
      'MASTERMIND_HOUSE_AND_RONIN_OVERRIDE',
      'RANK_TIEBREAK_AND_TOTAL_TIE',
      'WINNING_HOUSE_AWARDS_DEAD_AND_ALIVE',
      'RONIN_SURVIVAL_AWARD',
      'HONOR_TOKEN_BAG_AND_SPARES',
    ],
    sections: [
      {
        heading: 'Determining the Round Winner',
        body: 'After the Shinobi phase ends, surviving players reveal their Houses (and any surviving Mastermind triggers automatically):',
        bullets: [
          'Mastermind override: If a living Lotus or Crane player holds Mastermind, their House automatically wins regardless of ranks. If the surviving Ronin holds Mastermind, no House wins the round (and only the Ronin scores).',
          'Normal comparison: Without Mastermind, the House with the lowest-numbered (highest-ranked) survivor wins. Rank 1 beats any number of lower-ranked survivors.',
          'Tiebreaks: If top surviving ranks tie, compare the next-highest survivor of each House. Having an extra survivor beats having none (e.g., Lotus [2, 4] beats Crane [2]).',
          'Total tie: If both Houses have identical surviving ranks (including 0 survivors), no House wins and every surviving player draws 1 Honor token.',
        ],
      },
      {
        heading: 'Honor Token Awards & Token Pool',
        body: 'Honor tokens are drawn face down so everyone sees your token count, while only you know your point values:',
        bullets: [
          'When a House wins, every member of that House draws 1 Honor token — dead or alive.',
          'A surviving Ronin always draws 1 Honor token (1 total even on a full tie, never double-counted).',
          'The active bag holds 35 tokens worth 2, 3, or 4 points (provisional default: 14×2, 14×3, 7×4). If all 35 are ever drawn, the 5 spare tokens (2×2, 2×3, 1×4) serve as a reserve bag.',
        ],
      },
    ],
  },
  {
    id: 'winning',
    title: 'Winning the Game',
    summary: 'The 10-point end-of-round win check, tie victory sharing, final standings, and elimination credit.',
    ruleIds: [
      'END_OF_ROUND_10_POINT_WIN_CHECK',
      'SHARED_COMPETITION_STANDINGS_AND_SCRUB',
      'ELIMINATION_ATTRIBUTION_EXCLUDES_SELF',
    ],
    sections: [
      {
        heading: 'Reaching 10 Honor Points',
        body: 'You play each round as a House, but only players who reach 10+ Honor win the match:',
        bullets: [
          'Victory is checked ONLY at the end of a round after all scoring tokens are drawn — never mid-round (for example, hitting 10 from Martyr or Thief does not end the Night early).',
          'If one or more players have 10+ Honor at round end, the player(s) with the highest total win. Exact ties for first share the victory.',
          'Final standings rank everyone by Honor descending using shared competition places (1, 1, 3) with no survival tiebreak.',
        ],
      },
      {
        heading: 'Match Completion & Eliminations',
        body: 'At Game Over, final scores and token values are revealed while hidden round cards, private observations, private logs, and RNG entropy are scrubbed from completed state. Eliminations credit the final killer (the reflector for Mirror Monk), and self-kills are excluded from elimination stats.',
      },
    ],
  },
  {
    id: 'faq',
    title: 'FAQ & Tricky Cases',
    summary: 'Quick answers to edge cases: self-targeting, dead targets, reactions, Grave Digger, Spirit Merchant, and Thief.',
    ruleIds: [
      'LITERAL_SELF_VS_ANOTHER_TARGETING',
      'DEAD_TARGETS_INFO_EXCHANGE_ONLY',
      'GRAVE_DIGGER_IMMEDIATE_AND_DELAYED',
      'SPIRIT_MERCHANT_PEEK_AND_CROSS_SWAP',
      'THIEF_COUNT_ONLY_AND_DEAD_TARGETS',
      'JUDGE_IGNORES_REACTIONS',
      'SINGLE_REACTION_NO_REFLECTION_CHAIN',
      'MARTYR_DIES_AND_DRAWS_TOKEN',
      'SELF_STRIKE_MARTYR_AND_MONK',
    ],
    sections: [
      {
        heading: 'Can I target myself?',
        body: 'Follow the exact wording on the card:',
        bullets: [
          'Cards that say "a player" or "two players" ALLOW targeting yourself: Judge, Blind Assassin, Shinobi, and Shapeshifter.',
          'Cards that say "another player" EXCLUDE yourself: Spy, Mystic, Troublemaker, Spirit Merchant, and Thief.',
          'Attacking yourself with Blind Assassin or Shinobi while holding Martyr kills you and awards 1 Honor token.',
          'Attacking yourself while holding Mirror Monk reflects once and kills you once (no loop).',
          'Using Judge on yourself kills you immediately and ignores Mirror Monk and Martyr.',
        ],
      },
      {
        heading: 'Can I target a dead player?',
        body: 'Yes for information and token-exchange cards; no for kills.',
        bullets: [
          'Spy, Mystic, Shapeshifter, Troublemaker, Spirit Merchant, and Thief can all target dead players.',
          'Judge, Blind Assassin, and Shinobi require a living target.',
        ],
      },
      {
        heading: 'How do Mirror Monk & Martyr reactions work?',
        body: 'Reactions trigger only when a Blind Assassin or Shinobi chooses to kill you (never against the Judge):',
        bullets: [
          'You can use at most ONE reaction per attack — if you hold both Mirror Monk and Martyr, you must pick one (not both).',
          'A Mirror Monk reflection kills the attacker immediately with no second reaction window, even if the attacker also holds Mirror Monk or Martyr.',
          'Martyr still dies from the attack, draws 1 Honor token immediately, and can still draw another token if their House wins the round.',
        ],
      },
      {
        heading: 'Grave Digger, Spirit Merchant & Thief edge cases',
        body: 'Three Tricksters have notable rulings:',
        bullets: [
          'Grave Digger: Any Night card can be played immediately (resolving right before Trickster #3). Special cards (Mirror Monk, Martyr, Mastermind) must be kept in hand. Keeping a past/current phase card (Spy, Mystic, Trickster) leaves it unused.',
          'Spirit Merchant: You may swap any one of your tokens for any one of your target’s tokens — it does not have to be the token you inspected. If either player has 0 tokens, you can still inspect their House.',
          'Thief: You can steal only from a player with strictly more Honor tokens by count (never point total), including dead players. Your own House reveals even if no one has more tokens than you.',
        ],
      },
    ],
  },
];
