import type {
  House,
  PlayerGameView,
  PlayerKnowledgeEntry,
  PublicPlayerView,
} from '@notn/shared';
import { formatCardLabel, formatHouse } from './theme.js';

export type SeatGuess = House;

export interface PrivateSeatNote {
  id: string;
  text: string;
  staleAfterSwap?: boolean;
}

export interface SeatNotesSummary {
  privateNotes: PrivateSeatNote[];
  publicNotes: string[];
  guess: SeatGuess | null;
  hasPrivateIntel: boolean;
  hasAnyNote: boolean;
}

export function formatGuessLabel(guess: SeatGuess): string {
  if (guess === 'LOTUS') return 'Lotus?';
  if (guess === 'CRANE') return 'Crane?';
  return 'Ronin?';
}

export function guessBadgeClass(guess: SeatGuess): string {
  if (guess === 'LOTUS') {
    return 'border-dashed border-sky-400/75 bg-sky-500/15 text-sky-100';
  }
  if (guess === 'CRANE') {
    return 'border-dashed border-rose-400/75 bg-rose-500/15 text-rose-100';
  }
  return 'border-dashed border-purple-400/75 bg-purple-500/15 text-purple-100';
}

function extractPrivateNotesForTarget(
  targetId: string,
  knowledge: readonly PlayerKnowledgeEntry[],
): PrivateSeatNote[] {
  const notes: PrivateSeatNote[] = [];

  for (const k of knowledge) {
    switch (k.kind) {
      case 'SPY_PEEK':
        if (k.targetId === targetId) {
          notes.push({
            id: k.id,
            text: formatHouse(k.houseCard),
            staleAfterSwap: k.seenBeforeSwap,
          });
        }
        break;

      case 'MYSTIC_PEEK':
        if (k.targetId === targetId) {
          notes.push({
            id: `${k.id}-h`,
            text: formatHouse(k.houseCard),
            staleAfterSwap: k.seenBeforeSwap,
          });
          notes.push({
            id: `${k.id}-c`,
            text: k.ninjaCard
              ? `holds ${formatCardLabel(k.ninjaCard)}`
              : 'no unplayed cards',
          });
        }
        break;

      case 'TROUBLEMAKER_PEEK':
        if (k.targetId === targetId) {
          notes.push({
            id: k.id,
            text: formatHouse(k.houseCard),
            staleAfterSwap: k.seenBeforeSwap,
          });
        }
        break;

      case 'SHAPESHIFTER_RESULT':
        if (k.targetAId === targetId) {
          const current = k.swapped === true ? k.houseB : k.houseA;
          notes.push({
            id: `${k.id}-a`,
            text:
              k.swapped === true
                ? `now ${formatHouse(current)}`
                : formatHouse(current),
            staleAfterSwap: k.seenBeforeSwapA,
          });
        } else if (k.targetBId === targetId) {
          const current = k.swapped === true ? k.houseA : k.houseB;
          notes.push({
            id: `${k.id}-b`,
            text:
              k.swapped === true
                ? `now ${formatHouse(current)}`
                : formatHouse(current),
            staleAfterSwap: k.seenBeforeSwapB,
          });
        }
        break;

      case 'SPIRIT_MERCHANT_HOUSE':
        if (k.targetId === targetId) {
          notes.push({
            id: k.id,
            text: formatHouse(k.houseCard),
            staleAfterSwap: k.seenBeforeSwap,
          });
        }
        break;

      case 'SPIRIT_MERCHANT_TOKEN':
        if (k.targetId === targetId) {
          notes.push({
            id: k.id,
            text: `token #${k.tokenIndex + 1}: ${k.tokenValue} pts`,
          });
        }
        break;

      case 'SHINOBI_PEEK':
        if (k.targetId === targetId) {
          notes.push({
            id: k.id,
            text: formatHouse(k.houseCard),
            staleAfterSwap: k.seenBeforeSwap,
          });
        }
        break;

      case 'GRAVE_DIGGER_PICK':
        // Self-only discard pickup, not tied to another seat
        break;
    }
  }

  return notes;
}

export function buildSeatNotes(
  player: PublicPlayerView,
  view: PlayerGameView,
  guess: SeatGuess | null,
): SeatNotesSummary {
  const privateNotes = extractPrivateNotesForTarget(
    player.id,
    view.self?.knowledge ?? [],
  );

  const publicNotes: string[] = [];
  if (!player.alive) {
    publicNotes.push('Fallen this round');
  }
  if (player.revealedHouse) {
    publicNotes.push(`Public House: ${formatHouse(player.revealedHouse)}`);
  }
  for (const c of player.playedCards) {
    publicNotes.push(`Played ${formatCardLabel(c)}`);
  }

  return {
    privateNotes,
    publicNotes,
    guess,
    hasPrivateIntel: privateNotes.length > 0,
    hasAnyNote:
      privateNotes.length > 0 || publicNotes.length > 0 || guess !== null,
  };
}
