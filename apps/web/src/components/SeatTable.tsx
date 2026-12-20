import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import type { PublicPlayerView } from '@notn/shared';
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
  onSelectSeat?: (playerId: string) => void;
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
    card: 'w-[12rem] lg:w-[15rem] xl:w-[17rem] p-2 lg:p-2.5 gap-2.5',
    standee: 'h-16 w-16 lg:h-20 lg:w-20 xl:h-24 xl:w-24',
    name: 'text-xs lg:text-sm xl:text-base',
    centerBox: 'md:max-h-[65%] md:w-[min(26rem,44%)] lg:w-[min(32rem,48%)]',
  },
  balanced: {
    card: 'w-[10rem] lg:w-[13.25rem] xl:w-[15rem] p-1.5 lg:p-2 gap-2',
    standee: 'h-13 w-13 lg:h-16 lg:w-16 xl:h-20 xl:w-20',
    name: 'text-xs lg:text-sm',
    centerBox: 'md:max-h-[64%] md:w-[min(22rem,41%)] lg:w-[min(32rem,48%)]',
  },
  crowded: {
    card: 'w-[8.75rem] lg:w-[10.5rem] xl:w-[12.75rem] p-1.5 gap-1.5',
    standee: 'h-11 w-11 lg:h-13 lg:w-13 xl:h-16 xl:w-16',
    name: 'text-[0.68rem] lg:text-xs',
    centerBox: 'md:max-h-[61%] md:w-[min(23rem,41%)] lg:w-[min(25rem,38%)] xl:w-[min(31rem,42%)]',
  },
};

function StandeeFigure({
  seat,
  alive,
  sizeClass,
}: {
  seat: number;
  alive: boolean;
  sizeClass: string;
}) {
  const artBase = getStandeeArtBase(seat);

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
  onSelect,
  desktopTier,
}: {
  player: PublicPlayerView;
  isSelf: boolean;
  isHost: boolean;
  isActor: boolean;
  isTargeted: boolean;
  isSelectable: boolean;
  isSelected: boolean;
  onSelect?: () => void;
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

  const Tag = isSelectable ? 'button' : 'div';
  const tierStyles = desktopTier ? DESKTOP_TIER_STYLES[desktopTier] : null;

  return (
    <Tag
      type={isSelectable ? 'button' : undefined}
      onClick={isSelectable ? onSelect : undefined}
      data-testid={desktopTier ? `desktop-seat-${player.seat}` : `mobile-seat-${player.seat}`}
      className={`paper-sheet flex items-center rounded-xl border text-left backdrop-blur-md transition ${
        tierStyles ? tierStyles.card : 'w-full gap-2 p-2'
      } ${borderClass}`}
    >
      <StandeeFigure
        seat={player.seat}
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
          <span className="shrink-0 text-[0.6rem] text-moon-dim">
            #{player.seat + 1}
          </span>
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-1 text-[0.62rem]">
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
                  className={`inline-flex items-center gap-0.5 rounded border px-1 py-0.5 text-[0.58rem] font-semibold ${style.badge}`}
                >
                  <CategoryIcon category={c.category} className="h-2.5 w-2.5" />
                  {formatCardLabel(c)}
                </span>
              );
            })}
          </div>
        )}
      </div>
    </Tag>
  );
}

/**
 * Computes percentage (left%, top%) around an elliptical ring for 4..11 seats,
 * placing the viewer's own seat at the bottom center (90deg) when seated.
 * Radii scale gently with player count so 4–5p seats are generously sized and
 * 9–11p seats still fit cleanly around the centre panel without overlap.
 */
function computeSeatRingPositions(
  players: PublicPlayerView[],
  selfId: string | null,
): { player: PublicPlayerView; leftPct: number; topPct: number }[] {
  const n = players.length;
  if (n === 0) return [];

  const selfIdx = selfId ? players.findIndex((p) => p.id === selfId) : -1;
  const offset = selfIdx >= 0 ? selfIdx : 0;

  const rx = n <= 5 ? 36.5 : n <= 8 ? 39.5 : 40.5;
  const ry = n <= 5 ? 41 : n <= 8 ? 41 : 43;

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
  onSelectSeat,
  centerContent,
}: SeatTableProps) {
  const highlightedSet = new Set(highlightedTargetIds);
  const selectableSet = new Set(selectableTargetIds);
  const selectedSet = new Set(selectedTargetIds);
  const ringSeats = computeSeatRingPositions(players, selfId);
  const desktopTier = getDesktopSeatTier(players.length);

  return (
    <div className="relative z-10 flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-2 md:block md:overflow-hidden md:p-0">
      {/* Phone layout (< md): responsive seat grid (unchanged compact mobile ergonomics) */}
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
            onSelect={() => onSelectSeat?.(p.id)}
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
              onSelect={() => onSelectSeat?.(player.id)}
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
