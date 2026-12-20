import {
  CARD_GUIDEBOOK,
  type CardGuideEntry,
  type GamePhase,
  type HouseCard,
  type NinjaCard,
  type NinjaCardCategory,
  type NinjaCardKind,
} from '@notn/shared';

export interface CategoryStyle {
  label: string;
  shortLabel: string;
  border: string;
  badge: string;
  ring: string;
  accentHex: string;
}

/**
 * Cut-paper Japanese night palette:
 * Gold for Spy -> Teal for Mystic -> Crimson for Trickster -> Violet for Blind Assassin -> Indigo for Shinobi
 */
export const CATEGORY_STYLES: Record<NinjaCardCategory, CategoryStyle> = {
  SPY: {
    label: 'Spy',
    shortLabel: 'Spy',
    border: 'border-amber-400/70',
    badge: 'bg-amber-500/25 text-amber-100 border-amber-400/50',
    ring: 'ring-amber-400',
    accentHex: '#f59e0b',
  },
  MYSTIC: {
    label: 'Mystic',
    shortLabel: 'Mystic',
    border: 'border-teal-400/70',
    badge: 'bg-teal-500/25 text-teal-100 border-teal-400/50',
    ring: 'ring-teal-400',
    accentHex: '#14b8a6',
  },
  TRICKSTER: {
    label: 'Trickster',
    shortLabel: 'Trick',
    border: 'border-rose-400/70',
    badge: 'bg-rose-500/25 text-rose-100 border-rose-400/50',
    ring: 'ring-rose-400',
    accentHex: '#f43f5e',
  },
  BLIND_ASSASSIN: {
    label: 'Blind Assassin',
    shortLabel: 'B. Assas.',
    border: 'border-purple-400/70',
    badge: 'bg-purple-500/25 text-purple-100 border-purple-400/50',
    ring: 'ring-purple-400',
    accentHex: '#a855f7',
  },
  SHINOBI: {
    label: 'Shinobi',
    shortLabel: 'Shinobi',
    border: 'border-indigo-400/70',
    badge: 'bg-indigo-500/25 text-indigo-100 border-indigo-400/50',
    ring: 'ring-indigo-400',
    accentHex: '#6366f1',
  },
  REACTION: {
    label: 'Reaction',
    shortLabel: 'React',
    border: 'border-emerald-400/70',
    badge: 'bg-emerald-500/25 text-emerald-100 border-emerald-400/50',
    ring: 'ring-emerald-400',
    accentHex: '#10b981',
  },
  REVEAL: {
    label: 'Reveal',
    shortLabel: 'Reveal',
    border: 'border-yellow-400/70',
    badge: 'bg-yellow-500/25 text-yellow-100 border-yellow-400/50',
    ring: 'ring-yellow-400',
    accentHex: '#eab308',
  },
};

export function getCardArtBase(kind: NinjaCardKind): string {
  return `/art/card-${kind.toLowerCase()}`;
}

export function buildResponsiveSrcSet(artBase: string): string {
  return `${artBase}-320.webp 320w, ${artBase}-640.webp 640w, ${artBase}-960.webp 960w`;
}

export function getStandeeArtBase(seatIndex: number): string {
  const num = String((seatIndex % 11) + 1).padStart(2, '0');
  return `/art/standee-${num}`;
}

export function getHouseArtBase(card: HouseCard | null): string {
  if (!card) return '/art/house-back';
  if (card.house === 'LOTUS') return '/art/house-lotus';
  if (card.house === 'CRANE') return '/art/house-crane';
  return '/art/house-ronin';
}

export function getBookletHeaderBase(pageId: string): string {
  switch (pageId) {
    case 'how-to-play':
      return '/art/booklet-header-how-to-play';
    case 'round-flow':
      return '/art/booklet-header-round';
    case 'houses-and-ronin':
    case 'honor-and-scoring':
      return '/art/booklet-header-houses';
    default:
      return '/art/booklet-header-questions';
  }
}

export function formatHouse(card: HouseCard): string {
  if (card.house === 'RONIN') return 'Ronin';
  return `${card.house === 'LOTUS' ? 'Lotus' : 'Crane'} #${card.rank}`;
}

export function houseBadgeClass(card: HouseCard): string {
  if (card.house === 'LOTUS') {
    return 'bg-sky-500/25 text-sky-100 border-sky-400/60';
  }
  if (card.house === 'CRANE') {
    return 'bg-rose-500/25 text-rose-100 border-rose-400/60';
  }
  return 'bg-purple-500/25 text-purple-100 border-purple-400/60';
}

export function phaseToCategory(phase: GamePhase): NinjaCardCategory | null {
  switch (phase) {
    case 'NIGHT_SPY':
      return 'SPY';
    case 'NIGHT_MYSTIC':
      return 'MYSTIC';
    case 'NIGHT_TRICKSTER':
      return 'TRICKSTER';
    case 'NIGHT_BLIND_ASSASSIN':
      return 'BLIND_ASSASSIN';
    case 'NIGHT_SHINOBI':
      return 'SHINOBI';
    case 'HOUSE_REVEAL':
    case 'SCORING':
    case 'GAME_OVER':
      return 'REVEAL';
    default:
      return null;
  }
}

export function isDawnPhase(phase: GamePhase): boolean {
  return phase === 'HOUSE_REVEAL' || phase === 'SCORING' || phase === 'GAME_OVER';
}

export function phaseTitle(phase: GamePhase): string {
  switch (phase) {
    case 'LOBBY':
      return 'Lobby';
    case 'HOUSE_VIEW':
      return 'Secret House';
    case 'DRAFT_PICK_1':
      return 'Ninja Draft (1/2)';
    case 'DRAFT_PICK_2':
      return 'Ninja Draft (2/2)';
    case 'NIGHT_SPY':
      return 'Night 1 · Spy';
    case 'NIGHT_MYSTIC':
      return 'Night 2 · Mystic';
    case 'NIGHT_TRICKSTER':
      return 'Night 3 · Trickster';
    case 'NIGHT_BLIND_ASSASSIN':
      return 'Night 4 · Blind Assassin';
    case 'NIGHT_SHINOBI':
      return 'Night 5 · Shinobi';
    case 'HOUSE_REVEAL':
      return 'Dawn · House Reveal';
    case 'SCORING':
      return 'Dawn · Honor Scoring';
    case 'GAME_OVER':
      return 'Match Complete';
  }
}

export function getCardGuide(kind: NinjaCardKind): CardGuideEntry {
  const found = CARD_GUIDEBOOK.find((g) => g.kind === kind);
  if (!found) {
    throw new Error(`Missing guidebook entry for ${kind}`);
  }
  return found;
}

export function formatCardLabel(card: NinjaCard): string {
  return card.initiative !== null ? `${card.name} #${card.initiative}` : card.name;
}
