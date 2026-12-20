import type {
  PlayerKnowledgeEntry,
  PublicLogEntry,
  PublicPlayerView,
} from '@notn/shared';
import { formatCardLabel, formatHouse } from '../lib/theme.js';

interface IntelDrawerProps {
  open: boolean;
  onClose: () => void;
  players: PublicPlayerView[];
  knowledge: PlayerKnowledgeEntry[];
  shapeshifterActed: boolean;
  log: PublicLogEntry[];
}

function playerName(players: PublicPlayerView[], id: string): string {
  return players.find((p) => p.id === id)?.name ?? id;
}

function formatKnowledge(
  entry: PlayerKnowledgeEntry,
  players: PublicPlayerView[],
): string {
  switch (entry.kind) {
    case 'SPY_PEEK':
      return `Spy: ${playerName(players, entry.targetId)} is ${formatHouse(entry.houseCard)}.`;
    case 'MYSTIC_PEEK':
      return `Mystic: ${playerName(players, entry.targetId)} is ${formatHouse(entry.houseCard)} and holds ${
        entry.ninjaCard ? formatCardLabel(entry.ninjaCard) : 'no unplayed cards'
      }.`;
    case 'SHAPESHIFTER_RESULT':
      return `Shapeshifter: Saw ${playerName(players, entry.targetAId)} (${formatHouse(entry.houseA)}) & ${playerName(players, entry.targetBId)} (${formatHouse(entry.houseB)}) — ${
        entry.swapped ? 'SWAPPED them' : 'kept as-is'
      }.`;
    case 'GRAVE_DIGGER_PICK':
      return `Grave Digger: Took ${formatCardLabel(entry.pickedCard)} (${
        entry.playedImmediately ? 'played immediately' : 'kept in hand'
      }).`;
    case 'TROUBLEMAKER_PEEK':
      return `Troublemaker: ${playerName(players, entry.targetId)} is ${formatHouse(entry.houseCard)} (${
        entry.revealed ? 'exposed publicly' : 'kept secret'
      }).`;
    case 'SPIRIT_MERCHANT_HOUSE':
      return `Spirit Merchant: ${playerName(players, entry.targetId)} is ${formatHouse(entry.houseCard)}.`;
    case 'SPIRIT_MERCHANT_TOKEN':
      return `Spirit Merchant: ${playerName(players, entry.targetId)}'s token #${entry.tokenIndex + 1} is worth ${entry.tokenValue} Honor.`;
    case 'SHINOBI_PEEK':
      return `Shinobi: ${playerName(players, entry.targetId)} is ${formatHouse(entry.houseCard)} — ${
        entry.killed ? 'attacked' : 'spared'
      }.`;
  }
}

export function IntelDrawer({
  open,
  onClose,
  players,
  knowledge,
  shapeshifterActed,
  log,
}: IntelDrawerProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Private Intel and Event Log"
      onClick={onClose}
      className="fixed inset-0 z-40 flex justify-end bg-black/65 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-sm flex-col border-l border-stone-800 bg-stone-950 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-stone-800 px-4 py-3">
          <h2 className="text-sm font-bold text-amber-200">
            Private Intel & Event Log
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1 text-xs font-semibold text-stone-200 hover:bg-stone-800"
          >
            Close
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          <section>
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                Your Round Intel
              </h3>
              {shapeshifterActed && (
                <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[0.62rem] font-semibold text-rose-200">
                  Shapeshifter acted!
                </span>
              )}
            </div>

            {knowledge.length === 0 ? (
              <p className="mt-2 text-xs text-stone-400">
                No private peeks this round yet.
              </p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {knowledge.map((k) => (
                  <li
                    key={k.id}
                    className="rounded-lg border border-amber-500/30 bg-amber-950/25 px-2.5 py-2 text-xs text-amber-100"
                  >
                    {formatKnowledge(k, players)}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h3 className="text-xs font-bold uppercase tracking-wider text-stone-400">
              Table Log
            </h3>
            <ul className="mt-2 space-y-1.5">
              {[...log].reverse().map((entry) => (
                <li
                  key={entry.id}
                  className={`rounded-lg px-2.5 py-1.5 text-xs ${
                    entry.isPrivate
                      ? 'border border-amber-500/30 bg-amber-950/20 text-amber-100'
                      : 'bg-stone-900/70 text-stone-300'
                  }`}
                >
                  {entry.isPrivate && (
                    <span className="mr-1.5 rounded bg-amber-500/20 px-1 py-0.5 text-[0.6rem] font-bold uppercase text-amber-300">
                      Private
                    </span>
                  )}
                  {entry.text}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
