import { motion } from 'motion/react';
import type { PublicPlayerView } from '@notn/shared';
import {
  formatGuessLabel,
  guessBadgeClass,
  type SeatGuess,
  type SeatNotesSummary,
} from '../lib/seat-notes.js';
import { buildResponsiveSrcSet, getStandeeArtBase } from '../lib/theme.js';
import { HouseIcon } from './PhaseIcon.js';

interface SeatNotesModalProps {
  player: PublicPlayerView | null;
  notes: SeatNotesSummary | null;
  onSetGuess: (playerId: string, guess: SeatGuess | null) => void;
  onClose: () => void;
}

const GUESS_OPTIONS: SeatGuess[] = ['LOTUS', 'CRANE', 'RONIN'];

export function SeatNotesModal({
  player,
  notes,
  onSetGuess,
  onClose,
}: SeatNotesModalProps) {
  if (!player || !notes) return null;
  const standeeBase = getStandeeArtBase(player.seat);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Notes for ${player.name}`}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-night-deep/80 p-3 backdrop-blur-sm sm:items-center"
    >
      <motion.div
        data-testid="seat-notes-modal"
        initial={{ opacity: 0, y: 14, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.2 }}
        onClick={(e) => e.stopPropagation()}
        className="paper-panel paper-deckled w-full max-w-sm space-y-4 overflow-hidden rounded-2xl border p-4"
      >
        {/* Header with standee */}
        <div className="relative flex items-center justify-between gap-2 border-b border-night-rim/50 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-gold-seal/40 bg-gradient-to-b from-moon-cream/30 via-night-mist/35 to-night-deep/65 p-0.5">
              <img
                src={`${standeeBase}-320.webp`}
                srcSet={buildResponsiveSrcSet(standeeBase)}
                sizes="48px"
                alt=""
                className="h-full w-full object-contain"
              />
            </div>
            <div>
              <h3 className="font-brush text-lg leading-tight text-moon-cream">
                {player.name}
              </h3>
              <p className="text-[0.7rem] text-moon-dim">
                Seat #{player.seat + 1} · {player.alive ? 'Alive' : 'Fallen'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-tab px-2.5 py-1 text-xs"
          >
            Close
          </button>
        </div>

        {/* Private Intel for this player */}
        <section className="relative space-y-1.5">
          <div className="flex items-center justify-between">
            <h4 className="text-[0.68rem] font-bold uppercase tracking-wider text-gold-bright">
              Private Intel This Round
            </h4>
            <span className="rounded border border-gold-seal/60 bg-gold-seal/20 px-1.5 py-0.5 text-[0.58rem] font-extrabold uppercase tracking-wider text-gold-bright">
              Private
            </span>
          </div>

          {notes.privateNotes.length === 0 ? (
            <p className="text-xs text-moon-dim">
              No private peeks on {player.name} this round.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {notes.privateNotes.map((item) => (
                <li
                  key={item.id}
                  className="paper-sheet flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-gold-seal/45 px-2.5 py-1.5 text-xs text-moon-cream"
                >
                  <span className="font-semibold">{item.text}</span>
                  {item.staleAfterSwap && (
                    <span className="rounded border border-seal-crimson/70 bg-seal-crimson/30 px-1.5 py-0.5 text-[0.6rem] font-semibold text-moon-cream">
                      seen before a swap
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Public Facts */}
        {notes.publicNotes.length > 0 && (
          <section className="relative space-y-1.5">
            <h4 className="text-[0.68rem] font-bold uppercase tracking-wider text-moon-dim">
              Public Table Facts
            </h4>
            <ul className="space-y-1">
              {notes.publicNotes.map((fact, idx) => (
                <li
                  key={idx}
                  className="rounded-lg border border-night-rim/45 bg-night-deep/60 px-2.5 py-1.5 text-xs text-moon-muted"
                >
                  {fact}
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Private Guess Tag (client-only, cleared each round) */}
        <section className="relative space-y-2 border-t border-night-rim/45 pt-3">
          <div className="flex items-center justify-between">
            <h4 className="text-[0.68rem] font-bold uppercase tracking-wider text-moon-cream">
              Your Private Guess
            </h4>
            <span className="text-[0.62rem] text-moon-dim">
              Only you see this · clears next round
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {GUESS_OPTIONS.map((opt) => {
              const active = notes.guess === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => onSetGuess(player.id, active ? null : opt)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                    active
                      ? `${guessBadgeClass(opt)} ring-1 ring-gold-seal`
                      : 'btn-tab'
                  }`}
                >
                  <HouseIcon house={opt} className="h-3 w-3" />
                  {formatGuessLabel(opt)}
                </button>
              );
            })}
            {notes.guess !== null && (
              <button
                type="button"
                onClick={() => onSetGuess(player.id, null)}
                className="btn-tab px-2.5 py-1.5 text-xs text-moon-muted"
              >
                Clear
              </button>
            )}
          </div>
        </section>
      </motion.div>
    </div>
  );
}
