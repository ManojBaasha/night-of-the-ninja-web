import type {
  PlayerKnowledgeEntry,
  PublicLogEntry,
  PublicPlayerView,
} from '@notn/shared';
import { formatCardLabel, formatHouse } from '../lib/theme.js';

interface IntelDrawerProps {
  open: boolean;
  onClose: () => void;
  roundNumber: number;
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
): { text: string; staleAfterSwap: boolean } {
  switch (entry.kind) {
    case 'SPY_PEEK':
      return {
        text: `Spy: ${playerName(players, entry.targetId)} is ${formatHouse(entry.houseCard)}.`,
        staleAfterSwap: Boolean(entry.seenBeforeSwap),
      };
    case 'MYSTIC_PEEK':
      return {
        text: `Mystic: ${playerName(players, entry.targetId)} is ${formatHouse(entry.houseCard)} and holds ${
          entry.ninjaCard ? formatCardLabel(entry.ninjaCard) : 'no unplayed cards'
        }.`,
        staleAfterSwap: Boolean(entry.seenBeforeSwap),
      };
    case 'SHAPESHIFTER_RESULT':
      return {
        text: `Shapeshifter: Saw ${playerName(players, entry.targetAId)} (${formatHouse(entry.houseA)}) & ${playerName(players, entry.targetBId)} (${formatHouse(entry.houseB)}) — ${
          entry.swapped === null
            ? 'deciding…'
            : entry.swapped
              ? 'SWAPPED them'
              : 'kept as-is'
        }.`,
        staleAfterSwap: Boolean(entry.seenBeforeSwapA || entry.seenBeforeSwapB),
      };
    case 'GRAVE_DIGGER_PICK':
      return {
        text: `Grave Digger: Took ${formatCardLabel(entry.pickedCard)} (${
          entry.playedImmediately ? 'played immediately' : 'kept in hand'
        }).`,
        staleAfterSwap: false,
      };
    case 'TROUBLEMAKER_PEEK':
      return {
        text: `Troublemaker: ${playerName(players, entry.targetId)} is ${formatHouse(entry.houseCard)} (${
          entry.revealed === null
            ? 'deciding…'
            : entry.revealed
              ? 'exposed publicly'
              : 'kept secret'
        }).`,
        staleAfterSwap: Boolean(entry.seenBeforeSwap),
      };
    case 'SPIRIT_MERCHANT_HOUSE':
      return {
        text: `Spirit Merchant: ${playerName(players, entry.targetId)} is ${formatHouse(entry.houseCard)}.`,
        staleAfterSwap: Boolean(entry.seenBeforeSwap),
      };
    case 'SPIRIT_MERCHANT_TOKEN':
      return {
        text: `Spirit Merchant: ${playerName(players, entry.targetId)}'s token #${entry.tokenIndex + 1} is worth ${entry.tokenValue} Honor.`,
        staleAfterSwap: false,
      };
    case 'SHINOBI_PEEK':
      return {
        text: `Shinobi: ${playerName(players, entry.targetId)} is ${formatHouse(entry.houseCard)} — ${
          entry.killed === null
            ? 'deciding…'
            : entry.killed
              ? 'attacked'
              : 'spared'
        }.`,
        staleAfterSwap: Boolean(entry.seenBeforeSwap),
      };
  }
}

export function IntelDrawer({
  open,
  onClose,
  roundNumber,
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
      className="fixed inset-0 z-50 flex justify-end bg-night-deep/75 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="paper-panel flex h-full w-full max-w-sm flex-col border-l border-night-rim/65"
      >
        <div className="relative flex items-center justify-between border-b border-night-rim/50 px-4 py-3">
          <h2 className="font-brush text-base text-gold-bright">
            Private Intel & Event Log
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="btn-tab px-2.5 py-1 text-xs"
          >
            Close
          </button>
        </div>

        <div className="relative min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          <section>
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-gold-bright">
                Your Round Intel {roundNumber > 0 ? `(R${roundNumber})` : ''}
              </h3>
              {shapeshifterActed && (
                <span className="rounded bg-seal-crimson/40 px-1.5 py-0.5 text-[0.62rem] font-semibold text-moon-cream ring-1 ring-seal-crimson/70">
                  Shapeshifter acted!
                </span>
              )}
            </div>

            {knowledge.length === 0 ? (
              <p className="mt-2 text-xs text-moon-dim">
                No private peeks this round yet.
              </p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {knowledge.map((k) => {
                  const formatted = formatKnowledge(k, players);
                  return (
                    <li
                      key={k.id}
                      className="paper-sheet rounded-lg border border-gold-seal/45 px-2.5 py-2 text-xs text-moon-cream"
                    >
                      <span className="mr-1.5 rounded border border-gold-seal/65 bg-gold-seal/20 px-1 py-0.5 text-[0.58rem] font-extrabold uppercase tracking-wider text-gold-bright">
                        Private
                      </span>
                      <span>{formatted.text}</span>
                      {formatted.staleAfterSwap && (
                        <span className="ml-1.5 inline-block rounded bg-seal-crimson/40 px-1.5 py-0.5 text-[0.58rem] font-semibold text-moon-cream">
                          seen before a swap
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section>
            <h3 className="text-xs font-bold uppercase tracking-wider text-moon-dim">
              Table Log
            </h3>
            <ul className="mt-2 space-y-1.5">
              {[...log].reverse().map((entry) => (
                <li
                  key={entry.id}
                  className={`rounded-lg px-2.5 py-1.5 text-xs ${
                    entry.isPrivate
                      ? 'border border-gold-seal/45 bg-night-slate/90 text-moon-cream'
                      : 'border border-night-rim/35 bg-night-deep/55 text-moon-muted'
                  }`}
                >
                  {entry.round > 0 && (
                    <span className="mr-1.5 rounded bg-night-indigo/90 px-1 py-0.5 font-mono text-[0.58rem] font-bold text-moon-dim">
                      R{entry.round}
                    </span>
                  )}
                  {entry.isPrivate && (
                    <span className="mr-1.5 rounded border border-gold-seal/65 bg-gold-seal/20 px-1 py-0.5 text-[0.58rem] font-extrabold uppercase text-gold-bright">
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
