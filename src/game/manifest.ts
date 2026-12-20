// Versioned manifest for Lanterns & Moths (docs/moonlit-game.md). Data only:
// effects live in effects.ts.

export const RULES_VERSION = "moonlit-lanterns-1";

export const CHARM_KINDS = ["veil", "mask", "ink", "lantern", "bell", "mirror", "ember"] as const;
export type CharmKind = (typeof CHARM_KINDS)[number];

export type CharmRule = { speed: number; copies: number; targeted: boolean };

export const CHARM_RULES: Readonly<Record<CharmKind, CharmRule>> = {
  veil: { speed: 1, copies: 5, targeted: false },
  mask: { speed: 1, copies: 5, targeted: false },
  ink: { speed: 2, copies: 5, targeted: true },
  lantern: { speed: 3, copies: 8, targeted: true },
  bell: { speed: 4, copies: 6, targeted: true },
  mirror: { speed: 5, copies: 5, targeted: true },
  ember: { speed: 6, copies: 6, targeted: false },
};

export const MIN_SEATS = 4;
export const MAX_SEATS = 11;
export const HAND_SIZE = 3;
export const WATCHES = 2;
export const WIN_EMBERS = 10;
export const TOTAL_CHARMS = 40;

export const MOTHS_BY_SEATS: Readonly<Record<number, number>> = {
  4: 1, 5: 2, 6: 2, 7: 2, 8: 3, 9: 3, 10: 3, 11: 4,
};

export const AWARDS = {
  lanternsOnMothExile: 2,
  accurateVoter: 1,
  mothsOnLanternExile: 3,
  mothsOnNoExile: 2,
  emberCharm: 1,
} as const;

export type CharmCard = { id: string; kind: CharmKind };

export class ManifestError extends Error {}

export function buildCharms(rules: Readonly<Record<CharmKind, CharmRule>> = CHARM_RULES): CharmCard[] {
  const cards: CharmCard[] = [];
  for (const kind of CHARM_KINDS) {
    for (let copy = 0; copy < rules[kind].copies; copy++) {
      cards.push({ id: `c${String(cards.length + 1).padStart(2, "0")}`, kind });
    }
  }
  return cards;
}

export function validateManifest(
  cards: readonly CharmCard[],
  rules: Readonly<Record<string, CharmRule | undefined>> = CHARM_RULES,
  moths: Readonly<Record<number, number | undefined>> = MOTHS_BY_SEATS,
): void {
  const ids = new Set<string>();
  for (const card of cards) {
    if (ids.has(card.id)) throw new ManifestError(`Duplicate charm ID ${card.id}`);
    ids.add(card.id);
    const rule = rules[card.kind];
    if (!rule) throw new ManifestError(`Unsupported charm kind ${card.kind}`);
    if (!Number.isInteger(rule.speed) || rule.speed < 1) throw new ManifestError(`Missing speed for ${card.kind}`);
  }
  if (cards.length !== TOTAL_CHARMS) throw new ManifestError(`Expected ${TOTAL_CHARMS} charms, found ${cards.length}`);
  for (let seats = MIN_SEATS; seats <= MAX_SEATS; seats++) {
    const count = moths[seats];
    if (count === undefined || count < 1 || count * 2 >= seats) {
      throw new ManifestError(`Invalid Moth count for ${seats} seats`);
    }
    if (seats * HAND_SIZE > cards.length) throw new ManifestError(`Too few charms for ${seats} seats`);
  }
}

export const CHARMS: readonly CharmCard[] = Object.freeze(buildCharms());
validateManifest(CHARMS);

const kindById = new Map(CHARMS.map((card) => [card.id, card.kind]));

export function kindOf(id: string): CharmKind {
  const kind = kindById.get(id);
  if (!kind) throw new ManifestError(`Unknown charm ID ${id}`);
  return kind;
}

export function isCharmId(id: string): boolean {
  return kindById.has(id);
}

export function mothCount(seats: number): number {
  const count = MOTHS_BY_SEATS[seats];
  if (count === undefined) throw new ManifestError(`Unsupported seat count ${seats}`);
  return count;
}
