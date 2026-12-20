import {
  CARD_KINDS,
  MAX_SEATS,
  MIN_SEATS,
  NIGHT_PHASES,
  type CardId,
  type CardKind,
  type HouseFaction,
  type HouseId,
  type NightPhase,
  type TokenId,
  type TokenValue,
} from "./types";

// Provisional first-printing inventory. Multiplicities and the Honor mix are
// working assumptions documented in docs/game.md and must be shown in the lobby.
export const MANIFEST_VERSION = "core-first-printing-provisional-1" as const;

export type NinjaCardSpec = {
  readonly id: CardId;
  readonly kind: CardKind;
  readonly phase: NightPhase | "special";
  readonly priority: number | null;
};

export type HouseSpec = {
  readonly id: HouseId;
  readonly faction: HouseFaction;
  readonly rank: number | null;
};

export type HonorSpec = { readonly id: TokenId; readonly value: TokenValue };

export type Manifest = {
  readonly version: string;
  readonly ninja: readonly NinjaCardSpec[];
  readonly houses: readonly HouseSpec[];
  readonly honor: readonly HonorSpec[];
  readonly spareHonor: readonly HonorSpec[];
};

export type SeatSetup = {
  readonly seats: number;
  readonly ranksPerHouse: number;
  readonly ronin: boolean;
  readonly dealt: number;
  readonly unused: number;
  readonly draftDiscards: number;
};

export const SEAT_SETUP: Readonly<Record<number, SeatSetup>> = Object.freeze(
  Object.fromEntries(
    [
      [4, 2, false],
      [5, 2, true],
      [6, 3, false],
      [7, 3, true],
      [8, 4, false],
      [9, 4, true],
      [10, 5, false],
      [11, 5, true],
    ].map(([seats, ranksPerHouse, ronin]) => [
      seats,
      {
        seats: seats as number,
        ranksPerHouse: ranksPerHouse as number,
        ronin: ronin as boolean,
        dealt: (seats as number) * 3,
        unused: 33 - (seats as number) * 3,
        draftDiscards: seats as number,
      },
    ]),
  ),
);

export function seatSetup(seats: number): SeatSetup {
  const setup = SEAT_SETUP[seats];
  if (!setup || seats < MIN_SEATS || seats > MAX_SEATS) throw new Error(`Unsupported seat count ${seats}`);
  return setup;
}

export const NINJA_TOTAL = 33;
export const HOUSE_TOTAL = 11;
export const ACTIVE_HONOR_TOTAL = 35;
export const RESERVE_MIX: readonly TokenValue[] = Object.freeze([2, 2, 3, 3, 4]);

const NORMAL_KINDS = ["spy", "mystic", "blindAssassin", "shinobi"] as const;
const TRICKSTERS: readonly [CardKind, number][] = [
  ["shapeshifter", 1],
  ["graveDigger", 2],
  ["troublemaker", 3],
  ["spiritMerchant", 4],
  ["thief", 5],
  ["judge", 6],
];
const SPECIALS = ["mirrorMonk", "martyr", "mastermind"] as const;

function kebab(kind: string) {
  return kind.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

export function phaseOfKind(kind: CardKind): NightPhase | "special" {
  switch (kind) {
    case "spy":
    case "mystic":
    case "blindAssassin":
    case "shinobi":
      return kind;
    case "shapeshifter":
    case "graveDigger":
    case "troublemaker":
    case "spiritMerchant":
    case "thief":
    case "judge":
      return "trickster";
    case "mirrorMonk":
    case "martyr":
    case "mastermind":
      return "special";
    default: {
      const unreachable: never = kind;
      throw new Error(`Unknown kind ${String(unreachable)}`);
    }
  }
}

function buildCoreManifest(): Manifest {
  const ninja: NinjaCardSpec[] = [];
  for (const kind of NORMAL_KINDS) {
    for (let priority = 1; priority <= 6; priority++) {
      ninja.push({ id: `ninja-${kebab(kind)}-${priority}`, kind, phase: kind, priority });
    }
  }
  for (const [kind, priority] of TRICKSTERS) {
    ninja.push({ id: `ninja-${kebab(kind)}-${priority}`, kind, phase: "trickster", priority });
  }
  for (const kind of SPECIALS) ninja.push({ id: `ninja-${kebab(kind)}`, kind, phase: "special", priority: null });

  const houses: HouseSpec[] = [];
  for (const faction of ["crane", "lotus"] as const) {
    for (let rank = 1; rank <= 5; rank++) houses.push({ id: `house-${faction}-${rank}`, faction, rank });
  }
  houses.push({ id: "house-ronin", faction: "ronin", rank: null });

  const honor: HonorSpec[] = [];
  const counts: [TokenValue, number][] = [[2, 14], [3, 14], [4, 7]];
  for (const [value, count] of counts) {
    for (let i = 0; i < count; i++) honor.push({ id: `honor-${String(honor.length + 1).padStart(2, "0")}`, value });
  }
  const spareHonor = RESERVE_MIX.map((value, i) => ({ id: `honor-spare-${i + 1}`, value }));
  return { version: MANIFEST_VERSION, ninja, houses, honor, spareHonor };
}

export type ManifestIssue =
  | { code: "DUPLICATE_ID"; id: string }
  | { code: "UNSUPPORTED_EFFECT"; id: string; kind: string }
  | { code: "PHASE_MISMATCH"; id: string }
  | { code: "DUPLICATE_PRIORITY"; phase: string; priority: number }
  | { code: "INVALID_PRIORITY"; id: string }
  | { code: "NINJA_TOTAL"; actual: number }
  | { code: "HOUSE_TOTAL"; actual: number }
  | { code: "HOUSE_RANKS"; faction: string }
  | { code: "HONOR_TOTAL"; actual: number }
  | { code: "SPARE_MIX"; actual: number[] };

export function validateManifest(manifest: Manifest, supportedKinds: readonly string[]): ManifestIssue[] {
  const issues: ManifestIssue[] = [];
  const seen = new Set<string>();
  const all = [
    ...manifest.ninja.map((c) => c.id),
    ...manifest.houses.map((h) => h.id),
    ...manifest.honor.map((t) => t.id),
    ...manifest.spareHonor.map((t) => t.id),
  ];
  for (const id of all) {
    if (seen.has(id)) issues.push({ code: "DUPLICATE_ID", id });
    seen.add(id);
  }
  const priorities = new Set<string>();
  for (const card of manifest.ninja) {
    if (!(CARD_KINDS as readonly string[]).includes(card.kind) || !supportedKinds.includes(card.kind)) {
      issues.push({ code: "UNSUPPORTED_EFFECT", id: card.id, kind: card.kind });
      continue;
    }
    if (phaseOfKind(card.kind) !== card.phase) issues.push({ code: "PHASE_MISMATCH", id: card.id });
    if (card.phase === "special") {
      if (card.priority !== null) issues.push({ code: "INVALID_PRIORITY", id: card.id });
      continue;
    }
    if (card.priority === null || !Number.isInteger(card.priority) || card.priority < 1 || card.priority > 6) {
      issues.push({ code: "INVALID_PRIORITY", id: card.id });
      continue;
    }
    const key = `${card.phase}:${card.priority}`;
    if (priorities.has(key)) issues.push({ code: "DUPLICATE_PRIORITY", phase: card.phase, priority: card.priority });
    priorities.add(key);
  }
  if (manifest.ninja.length !== NINJA_TOTAL) issues.push({ code: "NINJA_TOTAL", actual: manifest.ninja.length });
  if (manifest.houses.length !== HOUSE_TOTAL) issues.push({ code: "HOUSE_TOTAL", actual: manifest.houses.length });
  for (const faction of ["crane", "lotus"] as const) {
    const ranks = manifest.houses.filter((h) => h.faction === faction).map((h) => h.rank).sort();
    if (ranks.join() !== "1,2,3,4,5") issues.push({ code: "HOUSE_RANKS", faction });
  }
  const ronin = manifest.houses.filter((h) => h.faction === "ronin");
  if (ronin.length !== 1 || ronin[0].rank !== null) issues.push({ code: "HOUSE_RANKS", faction: "ronin" });
  if (manifest.honor.length !== ACTIVE_HONOR_TOTAL) issues.push({ code: "HONOR_TOTAL", actual: manifest.honor.length });
  const spare = manifest.spareHonor.map((t) => t.value).sort();
  if (spare.join() !== [...RESERVE_MIX].sort().join()) issues.push({ code: "SPARE_MIX", actual: spare });
  return issues;
}

export function assertValidManifest(manifest: Manifest, supportedKinds: readonly string[]): Manifest {
  const issues = validateManifest(manifest, supportedKinds);
  if (issues.length) throw new Error(`Invalid manifest: ${JSON.stringify(issues)}`);
  return manifest;
}

export const CORE_MANIFEST: Manifest = buildCoreManifest();

const cardIndex = new Map(CORE_MANIFEST.ninja.map((card) => [card.id, card]));
const houseIndex = new Map(CORE_MANIFEST.houses.map((house) => [house.id, house]));

export const ALL_NINJA_IDS: readonly CardId[] = CORE_MANIFEST.ninja.map((card) => card.id);
export const ALL_HOUSE_IDS: readonly HouseId[] = CORE_MANIFEST.houses.map((house) => house.id);

export function cardSpec(id: CardId): NinjaCardSpec {
  const card = cardIndex.get(id);
  if (!card) throw new Error(`Unknown card ${id}`);
  return card;
}

export function houseSpec(id: HouseId): HouseSpec {
  const house = houseIndex.get(id);
  if (!house) throw new Error(`Unknown house ${id}`);
  return house;
}

export function isNightPhase(value: string): value is NightPhase {
  return (NIGHT_PHASES as readonly string[]).includes(value);
}

export function preparedHouses(seats: number): HouseId[] {
  const { ranksPerHouse, ronin } = seatSetup(seats);
  const ids: HouseId[] = [];
  for (const faction of ["crane", "lotus"] as const) {
    for (let rank = 1; rank <= ranksPerHouse; rank++) ids.push(`house-${faction}-${rank}`);
  }
  if (ronin) ids.push("house-ronin");
  return ids;
}
