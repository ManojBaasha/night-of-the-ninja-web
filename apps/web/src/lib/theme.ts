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
  artBase: string;
  border: string;
  badge: string;
  ring: string;
}

export const CATEGORY_STYLES: Record<NinjaCardCategory, CategoryStyle> = {
  SPY: {
    label: 'Spy',
    artBase: '/art/card-spy',
    border: 'border-amber-500/60',
    badge: 'bg-amber-500/20 text-amber-200 border-amber-400/40',
    ring: 'ring-amber-400',
  },
  MYSTIC: {
    label: 'Mystic',
    artBase: '/art/card-mystic',
    border: 'border-cyan-500/60',
    badge: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40',
    ring: 'ring-cyan-400',
  },
  TRICKSTER: {
    label: 'Trickster',
    artBase: '/art/card-trickster',
    border: 'border-rose-500/60',
    badge: 'bg-rose-500/20 text-rose-200 border-rose-400/40',
    ring: 'ring-rose-400',
  },
  BLIND_ASSASSIN: {
    label: 'Blind Assassin',
    artBase: '/art/card-blind_assassin',
    border: 'border-purple-500/60',
    badge: 'bg-purple-500/20 text-purple-200 border-purple-400/40',
    ring: 'ring-purple-400',
  },
  SHINOBI: {
    label: 'Shinobi',
    artBase: '/art/card-shinobi',
    border: 'border-indigo-500/60',
    badge: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/40',
    ring: 'ring-indigo-400',
  },
  REACTION: {
    label: 'React',
    artBase: '/art/card-reaction',
    border: 'border-emerald-500/60',
    badge: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40',
    ring: 'ring-emerald-400',
  },
  REVEAL: {
    label: 'Reveal',
    artBase: '/art/card-reveal',
    border: 'border-yellow-500/60',
    badge: 'bg-yellow-500/20 text-yellow-200 border-yellow-400/40',
    ring: 'ring-yellow-400',
  },
};

export function buildCardSrcSet(artBase: string): string {
  return `${artBase}-320.webp 320w, ${artBase}-640.webp 640w, ${artBase}-960.webp 960w`;
}

export function getHouseArtBase(card: HouseCard | null): string {
  if (!card) return '/art/card-back';
  if (card.house === 'LOTUS') return '/art/card-house-lotus';
  if (card.house === 'CRANE') return '/art/card-house-crane';
  return '/art/card-house-ronin';
}

export function formatHouse(card: HouseCard): string {
  if (card.house === 'RONIN') return 'Ronin';
  return `${card.house === 'LOTUS' ? 'Lotus' : 'Crane'} #${card.rank}`;
}

export function houseBadgeClass(card: HouseCard): string {
  if (card.house === 'LOTUS') {
    return 'bg-sky-500/20 text-sky-200 border-sky-400/50';
  }
  if (card.house === 'CRANE') {
    return 'bg-rose-500/20 text-rose-200 border-rose-400/50';
  }
  return 'bg-purple-500/20 text-purple-200 border-purple-400/50';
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
      return 'House Reveal';
    case 'SCORING':
      return 'Honor Scoring';
    case 'GAME_OVER':
      return 'Game Over';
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
