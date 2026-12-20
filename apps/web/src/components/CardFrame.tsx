import type { HouseCard, NinjaCard } from '@notn/shared';
import {
  buildCardSrcSet,
  CATEGORY_STYLES,
  formatHouse,
  getHouseArtBase,
  houseBadgeClass,
} from '../lib/theme.js';

export type CardSize = 'sm' | 'md' | 'lg';

const SIZE_CLASSES: Record<CardSize, string> = {
  sm: 'w-[clamp(4.75rem,18vw,6.25rem)]',
  md: 'w-[clamp(5.75rem,24vw,8.5rem)]',
  lg: 'w-[clamp(7.25rem,30vw,10.5rem)]',
};

const SIZE_ATTRS: Record<CardSize, string> = {
  sm: '(max-width: 768px) 22vw, 100px',
  md: '(max-width: 768px) 28vw, 140px',
  lg: '(max-width: 768px) 36vw, 180px',
};

interface NinjaCardFrameProps {
  card: NinjaCard;
  size?: CardSize;
  selected?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  onExplain?: (card: NinjaCard) => void;
}

export function NinjaCardFrame({
  card,
  size = 'md',
  selected = false,
  disabled = false,
  onClick,
  onExplain,
}: NinjaCardFrameProps) {
  const style = CATEGORY_STYLES[card.category];

  return (
    <div
      className={`relative aspect-[5/7] shrink-0 select-none overflow-hidden rounded-xl border-2 bg-stone-950 shadow-lg transition-transform ${
        SIZE_CLASSES[size]
      } ${style.border} ${
        selected ? `ring-2 ${style.ring} -translate-y-1.5 scale-[1.03]` : ''
      } ${disabled ? 'opacity-50' : 'hover:-translate-y-0.5'}`}
    >
      {/* Responsive WebP placeholder art (never contains baked text) */}
      <img
        src={`${style.artBase}-640.webp`}
        srcSet={buildCardSrcSet(style.artBase)}
        sizes={SIZE_ATTRS[size]}
        alt=""
        loading="lazy"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
      />

      {/* Clickable card surface */}
      <button
        type="button"
        disabled={disabled && !onClick}
        onClick={onClick}
        className="relative flex h-full w-full flex-col justify-between p-1.5 text-left"
      >
        <div className="flex w-full items-start justify-between gap-1">
          <span
            className={`inline-block min-w-0 truncate rounded border px-1 py-0.5 text-[0.54rem] font-semibold uppercase tracking-wide ${style.badge}`}
          >
            {style.label}
          </span>
          {card.initiative !== null && (
            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-black/75 text-[0.62rem] font-bold text-stone-100 ring-1 ring-white/25">
              {card.initiative}
            </span>
          )}
        </div>

        <div className="mt-auto space-y-0.5 rounded-lg bg-black/70 p-1.5 pb-2 pr-5 backdrop-blur-[2px]">
          <div className="truncate text-[0.7rem] font-bold leading-tight text-stone-50">
            {card.name}
          </div>
          {size !== 'sm' && (
            <p className="line-clamp-3 text-[0.58rem] leading-snug text-stone-300">
              {card.description}
            </p>
          )}
        </div>
      </button>

      {/* Tap-to-explain badge */}
      {onExplain && (
        <button
          type="button"
          aria-label={`Explain ${card.name}`}
          onClick={(e) => {
            e.stopPropagation();
            onExplain(card);
          }}
          className="absolute right-1 bottom-1 z-10 flex h-4.5 w-4.5 items-center justify-center rounded-full bg-stone-900/95 text-[0.6rem] font-bold text-amber-300 ring-1 ring-amber-400/50 hover:bg-amber-500 hover:text-stone-950"
        >
          ?
        </button>
      )}
    </div>
  );
}

interface HouseCardFrameProps {
  card: HouseCard | null;
  covered?: boolean;
  coveredLabel?: string;
  size?: CardSize;
  onClick?: () => void;
}

export function HouseCardFrame({
  card,
  covered = false,
  coveredLabel = 'Covered',
  size = 'md',
  onClick,
}: HouseCardFrameProps) {
  const showBack = covered || card === null;
  const artBase = showBack ? '/art/card-back' : getHouseArtBase(card);

  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative aspect-[5/7] shrink-0 overflow-hidden rounded-xl border-2 border-stone-500/50 bg-stone-950 shadow-lg transition-transform hover:scale-[1.02] ${SIZE_CLASSES[size]}`}
    >
      <img
        src={`${artBase}-640.webp`}
        srcSet={buildCardSrcSet(artBase)}
        sizes={SIZE_ATTRS[size]}
        alt=""
        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
      />
      <div className="relative flex h-full w-full flex-col items-center justify-between p-2.5 text-center">
        {showBack ? (
          <>
            <span className="rounded border border-stone-500/40 bg-black/50 px-1.5 py-0.5 text-[0.6rem] uppercase tracking-wider text-stone-300">
              House
            </span>
            <div className="rounded-lg bg-black/65 px-2 py-1.5 text-xs font-bold text-stone-200">
              {coveredLabel}
            </div>
            <span className="text-[0.6rem] text-stone-400">
              {onClick ? 'Tap to toggle' : 'Hidden'}
            </span>
          </>
        ) : (
          <>
            <span
              className={`rounded border px-1.5 py-0.5 text-[0.6rem] font-semibold uppercase tracking-wide ${houseBadgeClass(card)}`}
            >
              {card.house === 'RONIN' ? 'Neutral' : `House ${card.house}`}
            </span>
            <div className="rounded-lg bg-black/65 px-2.5 py-1.5">
              <div className="text-lg font-black leading-none text-white">
                {card.rank !== null ? `#${card.rank}` : 'X'}
              </div>
              <div className="mt-0.5 text-xs font-semibold text-stone-200">
                {formatHouse(card)}
              </div>
            </div>
            <span className="text-[0.6rem] text-stone-300">
              {card.house === 'RONIN'
                ? 'Survive to score'
                : card.rank === 1
                  ? 'House Leader'
                  : `Rank ${card.rank}`}
            </span>
          </>
        )}
      </div>
    </button>
  );
}
