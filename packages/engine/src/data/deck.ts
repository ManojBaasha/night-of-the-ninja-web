import type { HouseCard, NinjaCard, NinjaCardCategory, NinjaCardKind } from '@notn/shared';

export interface NinjaCardSpec {
  kind: NinjaCardKind;
  category: NinjaCardCategory;
  name: string;
  /** Numbers printed on copies of this card. One card is generated per entry; null = unnumbered special card. */
  initiatives: readonly (number | null)[];
  description: string;
}

/**
 * Configurable 33-card Ninja deck manifest.
 * Default split (from Core Rulebook PDF):
 * - 6 Spies (1-6)
 * - 6 Mystics (1-6)
 * - 6 Unique Tricksters (1-6)
 * - 6 Blind Assassins (1-6)
 * - 6 Shinobis (1-6)
 * - 3 Out-of-sequence cards (Mirror Monk, Martyr, Mastermind)
 * Total: 33 cards.
 *
 * Edit this single array if the physical box card list differs.
 */
export const NINJA_DECK_CONFIG: readonly NinjaCardSpec[] = [
  {
    kind: 'SPY',
    category: 'SPY',
    name: 'Spy',
    initiatives: [1, 2, 3, 4, 5, 6],
    description: "Look at another player's HOUSE card.",
  },
  {
    kind: 'MYSTIC',
    category: 'MYSTIC',
    name: 'Mystic',
    initiatives: [1, 2, 3, 4, 5, 6],
    description: "Look at the HOUSE card and one NINJA card of another player.",
  },
  {
    kind: 'SHAPESHIFTER',
    category: 'TRICKSTER',
    name: 'Shapeshifter',
    initiatives: [1],
    description:
      'Look at the HOUSE cards of two players. You may secretly swap them around. They may not look at their new HOUSES.',
  },
  {
    kind: 'GRAVE_DIGGER',
    category: 'TRICKSTER',
    name: 'Grave Digger',
    initiatives: [2],
    description:
      'Look at two discarded NINJA cards and pick one. You may play it immediately or keep it in front of you for use later.',
  },
  {
    kind: 'TROUBLEMAKER',
    category: 'TRICKSTER',
    name: 'Troublemaker',
    initiatives: [3],
    description: "Look at another player's HOUSE card. You may reveal it.",
  },
  {
    kind: 'SPIRIT_MERCHANT',
    category: 'TRICKSTER',
    name: 'Spirit Merchant',
    initiatives: [4],
    description:
      "Look at another player's HONOR token or HOUSE card. You may swap one HONOR token with them.",
  },
  {
    kind: 'THIEF',
    category: 'TRICKSTER',
    name: 'Thief',
    initiatives: [5],
    description:
      'Reveal your HOUSE card. You may take one HONOR token from a player who has more than you.',
  },
  {
    kind: 'JUDGE',
    category: 'TRICKSTER',
    name: 'Judge',
    initiatives: [6],
    description:
      'Reveal your HOUSE card. Choose a player and KILL them. Mirror Monks and Martyrs do not work on the Judge.',
  },
  {
    kind: 'BLIND_ASSASSIN',
    category: 'BLIND_ASSASSIN',
    name: 'Blind Assassin',
    initiatives: [1, 2, 3, 4, 5, 6],
    description: 'Choose a player and KILL them.',
  },
  {
    kind: 'SHINOBI',
    category: 'SHINOBI',
    name: 'Shinobi',
    initiatives: [1, 2, 3, 4, 5, 6],
    description:
      "Choose a player. Look at their HOUSE card. You may choose to KILL them.",
  },
  {
    kind: 'MIRROR_MONK',
    category: 'REACTION',
    name: 'Mirror Monk',
    initiatives: [null],
    description:
      'Reveal this if a Shinobi or Blind Assassin chooses to KILL you. KILL them instead.',
  },
  {
    kind: 'MARTYR',
    category: 'REACTION',
    name: 'Martyr',
    initiatives: [null],
    description:
      'Reveal this if a Shinobi or Blind Assassin chooses to KILL you. Gain an HONOR token.',
  },
  {
    kind: 'MASTERMIND',
    category: 'REVEAL',
    name: 'Mastermind',
    initiatives: [null],
    description:
      'If you are still alive during the Reveal Phase, your HOUSE wins the round. (If you are the Ronin, no HOUSES win this round.)',
  },
];

export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 11;

export function createNinjaDeck(
  config: readonly NinjaCardSpec[] = NINJA_DECK_CONFIG,
): NinjaCard[] {
  const cards: NinjaCard[] = [];
  for (const spec of config) {
    spec.initiatives.forEach((initiative, idx) => {
      const suffix = initiative !== null ? String(initiative) : `c${idx + 1}`;
      cards.push({
        id: `${spec.kind.toLowerCase()}-${suffix}`,
        kind: spec.kind,
        category: spec.category,
        name: spec.name,
        initiative,
        description: spec.description,
      });
    });
  }
  return cards;
}

export function createHouseDeck(playerCount: number): HouseCard[] {
  if (playerCount < MIN_PLAYERS || playerCount > MAX_PLAYERS) {
    throw new Error(
      `Player count must be between ${MIN_PLAYERS} and ${MAX_PLAYERS}, got ${playerCount}`,
    );
  }
  const ranksPerHouse = Math.floor(playerCount / 2);
  const cards: HouseCard[] = [];
  for (let rank = 1; rank <= ranksPerHouse; rank++) {
    cards.push({ id: `lotus-${rank}`, house: 'LOTUS', rank });
    cards.push({ id: `crane-${rank}`, house: 'CRANE', rank });
  }
  if (playerCount % 2 === 1) {
    cards.push({ id: 'ronin', house: 'RONIN', rank: null });
  }
  return cards;
}
