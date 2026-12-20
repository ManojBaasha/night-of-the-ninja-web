import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import type { PublicPlayerView } from '@notn/shared';
import {
  formatGuessLabel,
  guessBadgeClass,
  type SeatNotesSummary,
} from '../lib/seat-notes.js';
import {
  buildResponsiveSrcSet,
  CATEGORY_STYLES,
  formatCardLabel,
  formatHouse,
  getStandeeArtBase,
  houseBadgeClass,
} from '../lib/theme.js';
import { CategoryIcon, HouseIcon, ShurikenTokenIcon } from './PhaseIcon.js';

interface SeatTableProps {
  players: PublicPlayerView[];
  selfId: string | null;
  hostId: string | null;
  activeActorId?: string | null;
  highlightedTargetIds?: readonly string[];
  selectableTargetIds?: readonly string[];
  selectedTargetIds?: readonly string[];
  notesByPlayerId?: Readonly<Record<string, SeatNotesSummary>>;
  onSelectSeat?: (playerId: string) => void;
  onOpenSeatNotes?: (playerId: string) => void;
  centerContent: ReactNode;
}

type DesktopSeatTier = 'spacious' | 'balanced' | 'crowded';

function getDesktopSeatTier(playerCount: number): DesktopSeatTier {
  if (playerCount <= 5) return 'spacious';
  if (playerCount <= 8) return 'balanced';
  return 'crowded';
}

const DESKTOP_TIER_STYLES: Record<
  DesktopSeatTier,
  {
    card: string;
    standee: string;
    name: string;
    centerBox: string;
  }
> = {
  spacious: {
    card: 'w-[9.5rem] lg:w-[13.5rem] 2xl:w-[16.5rem] p-1.5 lg:p-2.5 gap-2',
    standee: 'h-14 w-14 lg:h-18 lg:w-18 2xl:h-24 2xl:w-24',
    name: 'text-xs lg:text-sm 2xl:text-base',
    centerBox: 'md:max-h-[65%] md:w-[min(16.5rem,44%)] lg:w-[min(28rem,44%)] 2xl:w-[min(32rem,45%)]',
  },
  balanced: {
    card: 'w-[8rem] lg:w-[10.75rem] 2xl:w-[14.5rem] p-1.5 lg:p-2 gap-1.5 lg:gap-2',
    standee: 'h-11 w-11 lg:h-14 lg:w-14 2xl:h-20 2xl:w-20',
    name: 'text-[0.68rem] lg:text-xs 2xl:text-sm',
    centerBox: 'md:max-h-[60%] md:w-[min(14.25rem,38%)] lg:w-[min(24.5rem,40%)] 2xl:w-[min(32rem,45%)]',
  },
  crowded: {
    card: 'w-[7.25rem] lg:w-[9.5rem] 2xl:w-[12.25rem] p-1 lg:p-1.5 gap-1.5',
    standee: 'h-9 w-9 lg:h-12 lg:w-12 2xl:h-16 2xl:w-16',
    name: 'text-[0.64rem] lg:text-[0.7rem] 2xl:text-xs',
    centerBox: 'md:max-h-[60%] md:w-[min(16rem,44%)] lg:w-[min(21.5rem,36%)] 2xl:w-[min(29rem,40%)]',
  },
};

function NotesTagIcon({ className = 'h-3 w-3' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M3 2.5h7.5L13 5v8.5H3V2.5Z" />
      <path d="M5.5 7h5M5.5 10h3.5" />
    </svg>
  );
}

function StandeeFigure({
  standeeIndex,
  alive,
  sizeClass,
}: {
  standeeIndex: number;
  alive: boolean;
  sizeClass: string;
}) {
  const artBase = getStandeeArtBase(standeeIndex);

  return (
    <div
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-lg border p-0.5 transition-colors ${sizeClass} ${
        alive
          ? 'border-gold-seal/35 bg-gradient-to-b from-moon-cream/35 via-night-mist/35 to-night-deep/60'
          : 'border-seal-crimson/60 bg-gradient-to-b from-seal-crimson/30 via-night-indigo/55 to-night-deep/80'
      }`}
    >
      <motion.img
        src={`${artBase}-320.webp`}
        srcSet={buildResponsiveSrcSet(artBase)}
        sizes="(max-width: 768px) 48px, 96px"
        alt=""
        data-testid={alive ? 'standee-alive' : 'standee-dead'}
        initial={false}
        animate={
          alive
            ? { rotate: 0, x: 0, y: 0, scale: 1, opacity: 1, filter: 'grayscale(0)' }
            : { rotate: -82, x: 0, y: 3, scale: 0.86, opacity: 0.82, filter: 'grayscale(0.65)' }
        }
        transition={{ duration: 0.42, ease: 'easeInOut' }}
        style={{ transformOrigin: '50% 50%' }}
        className="h-full w-full object-contain drop-shadow-[0_2px_4px_rgba(0,0,0,0.85)]"
      />
    </div>
  );
}

function SeatBadge({
  player,
  isSelf,
  isHost,
  isActor,
  isTargeted,
  isSelectable,
  isSelected,
  notes,
  onSelect,
  onOpenNotes,
  desktopTier,
}: {
  player: PublicPlayerView;
  isSelf: boolean;
  isHost: boolean;
  isActor: boolean;
  isTargeted: boolean;
  isSelectable: boolean;
  isSelected: boolean;
  notes?: SeatNotesSummary;
  onSelect?: () => void;
  onOpenNotes?: () => void;
  desktopTier?: DesktopSeatTier;
}) {
  const borderClass = isSelected
    ? 'border-gold-seal ring-2 ring-gold-seal/80 bg-night-mist/95'
    : isSelectable
      ? 'border-gold-seal/70 bg-night-slate/92 hover:bg-night-mist/95 hover:border-gold-bright cursor-pointer'
      : isTargeted
        ? 'border-seal-crimson ring-2 ring-seal-crimson/70 bg-night-indigo/95'
        : isActor
          ? 'border-sky-400/80 ring-2 ring-sky-400/50 bg-night-slate/95'
          : !player.alive
            ? 'border-night-rim/40 bg-night-deep/85 opacity-75'
            : isSelf
              ? 'border-gold-seal/70 bg-night-slate/92'
              : 'border-night-rim/65 bg-night-slate/88';

  const tierStyles = desktopTier ? DESKTOP_TIER_STYLES[desktopTier] : null;
  const showInlineDesktopNotes =
    Boolean(desktopTier) &&
    Boolean(notes && (notes.privateNotes.length > 0 || notes.guess !== null));

  const handleCardClick = () => {
    if (isSelectable) {
      onSelect?.();
    } else if (!desktopTier) {
      // On phones, tapping the seat opens its notes & guess sheet
      onOpenNotes?.();
    }
  };

  return (
    <div
      role={isSelectable || !desktopTier ? 'button' : undefined}
      tabIndex={isSelectable || !desktopTier ? 0 : undefined}
      onClick={handleCardClick}
      onKeyDown={(e) => {
        if ((isSelectable || !desktopTier) && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          handleCardClick();
        }
      }}
      data-testid={desktopTier ? `desktop-seat-${player.seat}` : `mobile-seat-${player.seat}`}
      className={`paper-sheet relative flex items-center rounded-xl border text-left backdrop-blur-md transition ${
        tierStyles ? tierStyles.card : 'w-full gap-2 p-2 cursor-pointer'
      } ${borderClass}`}
    >
      <StandeeFigure
        standeeIndex={
          player.avatarStandee ? player.avatarStandee - 1 : player.seat
        }
        alive={player.alive}
        sizeClass={tierStyles ? tierStyles.standee : 'h-11 w-11'}
      />

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-1">
          <div className="flex min-w-0 items-center gap-1">
            <span
              title={player.connected ? 'Connected' : 'Disconnected'}
              className={`h-2 w-2 shrink-0 rounded-full ${
                player.connected ? 'bg-emerald-400' : 'bg-moon-dim/60'
              }`}
            />
            <span
              className={`truncate font-bold text-moon-cream ${
                tierStyles ? tierStyles.name : 'text-xs'
              }`}
            >
              {player.name}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <span
              className={`text-[0.58rem] text-moon-dim ${
                desktopTier ? 'hidden lg:inline' : ''
              }`}
            >
              #{player.seat + 1}
            </span>
            {onOpenNotes && (
              <button
                type="button"
                aria-label={`Notes and guess for ${player.name}`}
                data-testid={
                  desktopTier
                    ? `desktop-seat-notes-btn-${player.seat}`
                    : `mobile-seat-notes-btn-${player.seat}`
                }
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenNotes();
                }}
                className={`flex h-5 w-5 items-center justify-center rounded border transition ${
                  notes?.hasPrivateIntel
                    ? 'border-gold-seal/70 bg-gold-seal/20 text-gold-bright hover:bg-gold-seal/35'
                    : notes?.hasAnyNote
                      ? 'border-night-rim bg-night-mist/80 text-moon-cream hover:border-gold-seal/60'
                      : 'border-night-rim/50 bg-night-deep/55 text-moon-dim hover:border-gold-seal/60 hover:text-moon-cream'
                }`}
              >
                <NotesTagIcon className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-1 text-[0.6rem]">
          {!player.alive && (
            <span className="rounded bg-seal-crimson/40 px-1.5 py-0.5 font-semibold text-moon-cream ring-1 ring-seal-crimson/70">
              Fallen
            </span>
          )}
          {isSelf && (
            <span className="rounded border border-gold-seal/50 bg-gold-seal/20 px-1 py-0.5 font-semibold text-gold-bright">
              You
            </span>
          )}
          {isHost && (
            <span className="rounded border border-night-rim/70 bg-night-mist/70 px-1 py-0.5 text-moon-cream">
              Host
            </span>
          )}

          {/* Shuriken Honor token count with pop animation on gain */}
          <motion.span
            key={player.tokenCount}
            initial={{ scale: 1.35 }}
            animate={{ scale: 1 }}
            transition={{ duration: 0.25 }}
            title="Honor tokens"
            className="inline-flex items-center gap-0.5 rounded border border-gold-seal/40 bg-night-deep/65 px-1.5 py-0.5 font-bold text-gold-bright"
          >
            <ShurikenTokenIcon className="h-3 w-3" />
            {player.tokenCount}
          </motion.span>

          {player.revealedHouse && (
            <span
              className={`inline-flex items-center gap-0.5 rounded border px-1 py-0.5 font-semibold ${houseBadgeClass(player.revealedHouse)}`}
            >
              <HouseIcon house={player.revealedHouse.house} className="h-2.5 w-2.5" />
              {formatHouse(player.revealedHouse)}
            </span>
          )}

          {notes?.guess && !desktopTier && (
            <span
              className={`rounded border px-1 py-0.5 font-bold ${guessBadgeClass(notes.guess)}`}
            >
              {formatGuessLabel(notes.guess)}
            </span>
          )}

          {player.finalScore !== null && (
            <span className="rounded bg-emerald-500/25 px-1.5 py-0.5 font-bold text-emerald-100">
              {player.finalScore} pts
            </span>
          )}
        </div>

        {player.playedCards.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {player.playedCards.map((c) => {
              const style = CATEGORY_STYLES[c.category];
              return (
                <span
                  key={c.id}
                  className={`inline-flex items-center gap-0.5 rounded border px-1 py-0.5 text-[0.56rem] font-semibold ${style.badge}`}
                >
                  <CategoryIcon category={c.category} className="h-2.5 w-2.5" />
                  {formatCardLabel(c)}
                </span>
              );
            })}
          </div>
        )}

        {/* Inline seat notes on md+ ONLY when there is private intel or a guess tag (zero space otherwise!) */}
        {showInlineDesktopNotes && notes && (
          <div
            data-testid={`desktop-seat-notes-${player.seat}`}
            className="mt-1 space-y-0.5 border-t border-night-rim/45 pt-1 text-[0.58rem] leading-tight"
          >
            {notes.guess && (
              <div className="flex items-center gap-1">
                <span
                  className={`inline-flex items-center gap-0.5 rounded border px-1 py-0.5 font-bold ${guessBadgeClass(notes.guess)}`}
                >
                  <HouseIcon house={notes.guess} className="h-2.5 w-2.5" />
                  {formatGuessLabel(notes.guess)}
                </span>
              </div>
            )}
            {notes.privateNotes.slice(0, 2).map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center gap-1 text-moon-cream"
              >
                <span className="rounded border border-gold-seal/65 bg-gold-seal/20 px-1 py-px text-[0.48rem] font-extrabold uppercase tracking-wider text-gold-bright">
                  Private
                </span>
                <span className="truncate font-semibold">{item.text}</span>
                {item.staleAfterSwap && (
                  <span className="rounded bg-seal-crimson/40 px-1 py-px text-[0.48rem] font-semibold text-moon-cream">
                    before swap
                  </span>
                )}
              </div>
            ))}
            {notes.privateNotes.length > 2 && (
              <div className="text-[0.54rem] text-gold-bright">
                +{notes.privateNotes.length - 2} more…
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Computes percentage (left%, top%) around an elliptical ring for 4..11 seats,
 * placing the viewer's own seat at the bottom center (90deg) when seated.
 */
function computeSeatRingPositions(
  players: PublicPlayerView[],
  selfId: string | null,
): { player: PublicPlayerView; leftPct: number; topPct: number }[] {
  const n = players.length;
  if (n === 0) return [];

  const selfIdx = selfId ? players.findIndex((p) => p.id === selfId) : -1;
  const offset = selfIdx >= 0 ? selfIdx : 0;

  const rx = n <= 5 ? 36.5 : n <= 8 ? 39 : 40.5;
  const ry = n <= 5 ? 41 : n <= 8 ? 42 : 43;

  return players.map((player, i) => {
    const rel = (i - offset + n) % n;
    const angle = Math.PI / 2 + (rel / n) * Math.PI * 2;
    const leftPct = 50 + rx * Math.cos(angle);
    const topPct = 50 + ry * Math.sin(angle);
    return { player, leftPct, topPct };
  });
}

export function SeatTable({
  players,
  selfId,
  hostId,
  activeActorId = null,
  highlightedTargetIds = [],
  selectableTargetIds = [],
  selectedTargetIds = [],
  notesByPlayerId = {},
  onSelectSeat,
  onOpenSeatNotes,
  centerContent,
}: SeatTableProps) {
  const highlightedSet = new Set(highlightedTargetIds);
  const selectableSet = new Set(selectableTargetIds);
  const selectedSet = new Set(selectedTargetIds);
  const ringSeats = computeSeatRingPositions(players, selfId);
  const desktopTier = getDesktopSeatTier(players.length);

  return (
    <div
      data-testid="seat-table-container"
      className="relative z-10 flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-2 md:block md:overflow-hidden md:p-0"
    >
      {/* Phone layout (< md): responsive seat grid */}
      <div
        data-testid="phone-seat-grid"
        className="mb-3 grid shrink-0 grid-cols-2 gap-2 sm:grid-cols-3 md:hidden"
      >
        {players.map((p) => (
          <SeatBadge
            key={p.id}
            player={p}
            isSelf={p.id === selfId}
            isHost={p.id === hostId}
            isActor={p.id === activeActorId}
            isTargeted={highlightedSet.has(p.id)}
            isSelectable={selectableSet.has(p.id)}
            isSelected={selectedSet.has(p.id)}
            notes={notesByPlayerId[p.id]}
            onSelect={() => onSelectSeat?.(p.id)}
            onOpenNotes={() => onOpenSeatNotes?.(p.id)}
          />
        ))}
      </div>

      {/* Tablet / Laptop / Desktop layout (md+): dynamically scaled elliptical seat ring */}
      <div
        data-testid="desktop-seat-ring"
        className="pointer-events-none hidden md:absolute md:inset-0 md:block"
      >
        {/* Subtle decorative cut-paper table ring */}
        <div
          aria-hidden="true"
          className="absolute left-1/2 top-1/2 h-[74%] w-[78%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-gold-seal/25 bg-night-deep/25 shadow-inner"
        />

        {/* Percentage-positioned seats for 4-11 players */}
        {ringSeats.map(({ player, leftPct, topPct }) => (
          <div
            key={player.id}
            style={{
              left: `${leftPct.toFixed(2)}%`,
              top: `${topPct.toFixed(2)}%`,
            }}
            className="pointer-events-auto absolute z-10 -translate-x-1/2 -translate-y-1/2"
          >
            <SeatBadge
              player={player}
              isSelf={player.id === selfId}
              isHost={player.id === hostId}
              isActor={player.id === activeActorId}
              isTargeted={highlightedSet.has(player.id)}
              isSelectable={selectableSet.has(player.id)}
              isSelected={selectedSet.has(player.id)}
              notes={notesByPlayerId[player.id]}
              onSelect={() => onSelectSeat?.(player.id)}
              onOpenNotes={() => onOpenSeatNotes?.(player.id)}
              desktopTier={desktopTier}
            />
          </div>
        ))}
      </div>

      {/* Single mounted Center Action Panel: stacked below grid on phones, centered inside ring on md+ */}
      <div
        data-testid="table-center-panel"
        className={`mx-auto w-full max-w-xl pb-2 md:absolute md:left-1/2 md:top-1/2 md:z-20 md:max-w-none md:-translate-x-1/2 md:-translate-y-1/2 md:overflow-y-auto md:px-1 md:pb-0 ${DESKTOP_TIER_STYLES[desktopTier].centerBox}`}
      >
        {centerContent}
      </div>
    </div>
  );
}
