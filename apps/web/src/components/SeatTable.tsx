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

function StandeeFigure({
  seat,
  alive,
  compact = false,
}: {
  seat: number;
  alive: boolean;
  compact?: boolean;
}) {
  const artBase = getStandeeArtBase(seat);

  return (
    <div
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-lg border p-0.5 transition-colors ${
        compact ? 'h-11 w-11' : 'h-11 w-11'
      } ${
        alive
          ? 'border-gold-seal/35 bg-gradient-to-b from-moon-cream/35 via-night-mist/35 to-night-deep/60'
          : 'border-seal-crimson/60 bg-gradient-to-b from-seal-crimson/30 via-night-indigo/55 to-night-deep/80'
      }`}
    >
      <motion.img
        src={`${artBase}-320.webp`}
        srcSet={buildResponsiveSrcSet(artBase)}
        sizes="64px"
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
  compact = false,
}: {
  player: PublicPlayerView;
  isSelf: boolean;
  isHost: boolean;
  isActor: boolean;
  isTargeted: boolean;
  isSelectable: boolean;
  isSelected: boolean;
  onSelect?: () => void;
  compact?: boolean;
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

  return (
    <Tag
      type={isSelectable ? 'button' : undefined}
      onClick={isSelectable ? onSelect : undefined}
      className={`paper-sheet flex items-center gap-2 rounded-xl border text-left backdrop-blur-md transition ${
        compact ? 'w-[clamp(9rem,15vw,12rem)] p-1.5' : 'w-full p-2'
      } ${borderClass}`}
    >
      <StandeeFigure seat={player.seat} alive={player.alive} compact={compact} />

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-1">
          <div className="flex min-w-0 items-center gap-1">
            <span
              title={player.connected ? 'Connected' : 'Disconnected'}
              className={`h-2 w-2 shrink-0 rounded-full ${
                player.connected ? 'bg-emerald-400' : 'bg-moon-dim/60'
              }`}
            />
            <span className="truncate text-xs font-bold text-moon-cream">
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
 */
function computeSeatRingPositions(
  players: PublicPlayerView[],
  selfId: string | null,
): { player: PublicPlayerView; leftPct: number; topPct: number }[] {
  const n = players.length;
  if (n === 0) return [];

  const selfIdx = selfId ? players.findIndex((p) => p.id === selfId) : -1;
  const offset = selfIdx >= 0 ? selfIdx : 0;

  return players.map((player, i) => {
    const rel = (i - offset + n) % n;
    const angle = Math.PI / 2 + (rel / n) * Math.PI * 2;
    const rx = n >= 9 ? 43 : 41;
    const ry = n >= 9 ? 42 : 40;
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

  return (
    <div className="relative z-10 flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-2 md:block md:overflow-hidden md:p-0">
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
            onSelect={() => onSelectSeat?.(p.id)}
          />
        ))}
      </div>

      {/* Tablet / Laptop / Desktop layout (md+): percentage-positioned elliptical seat ring */}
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
              compact
            />
          </div>
        ))}
      </div>

      {/* Single mounted Center Action Panel: stacked below grid on phones, centered inside ring on md+ */}
      <div className="mx-auto w-full max-w-xl pb-2 md:absolute md:left-1/2 md:top-1/2 md:z-20 md:max-h-[70%] md:w-[min(32rem,51%)] md:max-w-none md:-translate-x-1/2 md:-translate-y-1/2 md:overflow-y-auto md:px-1 md:pb-0">
        {centerContent}
      </div>
    </div>
  );
}
