import type { ReactNode } from 'react';
import type { PublicPlayerView } from '@notn/shared';
import { formatCardLabel, formatHouse, houseBadgeClass } from '../lib/theme.js';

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
    ? 'border-amber-400 ring-2 ring-amber-400/70 bg-amber-950/50'
    : isSelectable
      ? 'border-amber-400/70 bg-stone-900/90 hover:bg-amber-950/40 cursor-pointer'
      : isTargeted
        ? 'border-rose-400 ring-2 ring-rose-500/50 bg-rose-950/40'
        : isActor
          ? 'border-sky-400 ring-2 ring-sky-400/40 bg-sky-950/40'
          : !player.alive
            ? 'border-stone-700/60 bg-stone-950/75 opacity-65'
            : isSelf
              ? 'border-amber-500/50 bg-stone-900/90'
              : 'border-stone-700/80 bg-stone-900/85';

  const Tag = isSelectable ? 'button' : 'div';

  return (
    <Tag
      type={isSelectable ? 'button' : undefined}
      onClick={isSelectable ? onSelect : undefined}
      className={`flex flex-col rounded-xl border text-left shadow-md backdrop-blur-sm transition ${
        compact ? 'w-[clamp(7.5rem,14vw,10.5rem)] p-2' : 'w-full p-2'
      } ${borderClass}`}
    >
      <div className="flex items-center justify-between gap-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            title={player.connected ? 'Connected' : 'Disconnected'}
            className={`h-2 w-2 shrink-0 rounded-full ${
              player.connected ? 'bg-emerald-400' : 'bg-stone-500'
            }`}
          />
          <span className="truncate text-xs font-bold text-stone-100">
            {player.name}
          </span>
        </div>
        <span className="shrink-0 text-[0.65rem] text-stone-400">
          #{player.seat + 1}
        </span>
      </div>

      <div className="mt-1 flex flex-wrap items-center gap-1 text-[0.65rem]">
        {!player.alive && (
          <span className="rounded bg-stone-800 px-1.5 py-0.5 font-semibold text-rose-300">
            Dead
          </span>
        )}
        {isSelf && (
          <span className="rounded bg-amber-500/20 px-1 py-0.5 font-semibold text-amber-200">
            You
          </span>
        )}
        {isHost && (
          <span className="rounded bg-stone-700/70 px-1 py-0.5 text-stone-200">
            Host
          </span>
        )}
        <span
          title="Honor tokens"
          className="rounded bg-amber-500/15 px-1.5 py-0.5 font-semibold text-amber-300"
        >
          ★ {player.tokenCount}
        </span>
        {player.revealedHouse && (
          <span
            className={`rounded border px-1.5 py-0.5 font-semibold ${houseBadgeClass(player.revealedHouse)}`}
          >
            {formatHouse(player.revealedHouse)}
          </span>
        )}
        {player.finalScore !== null && (
          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-bold text-emerald-200">
            {player.finalScore} pts
          </span>
        )}
      </div>

      {player.playedCards.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1">
          {player.playedCards.map((c) => (
            <span
              key={c.id}
              className="rounded bg-black/55 px-1.5 py-0.5 text-[0.6rem] font-medium text-stone-200 ring-1 ring-white/15"
            >
              {formatCardLabel(c)}
            </span>
          ))}
        </div>
      )}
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
    // Start at bottom (PI/2) and proceed clockwise around the ring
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
    <div className="relative flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-2 md:block md:overflow-hidden md:p-0">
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
        {/* Subtle decorative table ring */}
        <div
          aria-hidden="true"
          className="absolute left-1/2 top-1/2 h-[74%] w-[78%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-amber-500/15 bg-stone-950/35 shadow-inner"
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
      <div className="mx-auto w-full max-w-xl pb-2 md:absolute md:left-1/2 md:top-1/2 md:z-20 md:max-h-[62%] md:w-[min(34rem,56%)] md:max-w-none md:-translate-x-1/2 md:-translate-y-1/2 md:overflow-y-auto md:px-1 md:pb-0">
        {centerContent}
      </div>
    </div>
  );
}
