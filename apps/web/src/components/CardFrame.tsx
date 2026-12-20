import { motion } from 'motion/react';
import type { HouseCard, NinjaCard } from '@notn/shared';
import {
  buildResponsiveSrcSet,
  CATEGORY_STYLES,
  formatHouse,
  getCardArtBase,
  getHouseArtBase,
  houseBadgeClass,
} from '../lib/theme.js';
import { CategoryIcon, HouseIcon } from './PhaseIcon.js';

export type CardSize = 'sm' | 'md' | 'lg';

const SIZE_CLASSES: Record<CardSize, string> = {
  sm: 'w-[clamp(4.75rem,18vw,6.25rem)]',
  md: 'w-[clamp(5.5rem,22vw,7.75rem)]',
  lg: 'w-[clamp(7.5rem,30vw,10.5rem)]',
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
  const artBase = getCardArtBase(card.kind);

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 12, scale: 0.96 }}
      animate={{ opacity: 1, y: selected ? -6 : 0, scale: selected ? 1.03 : 1 }}
      exit={{ opacity: 0, y: -12, scale: 0.94 }}
      transition={{ duration: 0.26, ease: 'easeOut' }}
      className={`relative aspect-[5/7] shrink-0 select-none overflow-hidden rounded-xl border-2 bg-night-deep shadow-[0_10px_22px_-4px_rgba(6,11,20,0.7)] ${
        SIZE_CLASSES[size]
      } ${style.border} ${
        selected ? `ring-2 ${style.ring}` : ''
      } ${disabled ? 'opacity-50' : ''}`}
    >
      {/* Responsive cut-paper WebP art (never contains baked text) */}
      <img
        src={`${artBase}-640.webp`}
        srcSet={buildResponsiveSrcSet(artBase)}
        sizes={SIZE_ATTRS[size]}
        alt=""
        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
      />

      {/* Clickable HTML overlay; bottom opaque strip covers the full bottom 32% (and corner mark) */}
      <button
        type="button"
        disabled={disabled && !onClick}
        onClick={onClick}
        className="relative flex h-full w-full flex-col justify-between text-left"
      >
        {/* Top phase icon + label + initiative number */}
        <div className="flex w-full items-start justify-between gap-1 bg-gradient-to-b from-night-deep/80 via-night-deep/35 to-transparent p-1.5 pb-3">
          <span
            className={`inline-flex min-w-0 items-center gap-0.5 truncate rounded border px-1 py-0.5 text-[0.54rem] font-semibold uppercase tracking-wide backdrop-blur-[2px] ${style.badge}`}
          >
            <CategoryIcon category={card.category} className="h-2.5 w-2.5 shrink-0" />
            <span className="truncate">{size === 'sm' ? style.shortLabel : style.label}</span>
          </span>
          {card.initiative !== null && (
            <span className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full bg-night-deep/90 text-[0.62rem] font-extrabold text-moon-cream ring-1 ring-gold-seal/65">
              {card.initiative}
            </span>
          )}
        </div>

        {/* Bottom opaque cut-paper indigo ink strip covering bottom ~32% (fully covers corner sparkle) */}
        <div className="mt-auto min-h-[32%] w-full border-t border-moon-cream/15 bg-night-indigo/95 px-1.5 pb-1.5 pt-1 pr-5">
          <div className="font-brush truncate text-[0.76rem] leading-tight text-moon-cream">
            {card.name}
          </div>
          {size !== 'sm' && (
            <p className="mt-0.5 line-clamp-2 text-[0.56rem] leading-snug text-moon-muted">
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
          className="absolute right-1 bottom-1 z-10 flex h-4.5 w-4.5 items-center justify-center rounded-full bg-night-slate text-[0.6rem] font-bold text-gold-bright ring-1 ring-gold-seal/70 transition hover:bg-gold-seal hover:text-night-deep"
        >
          ?
        </button>
      )}
    </motion.div>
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
  const artBase = showBack ? '/art/house-back' : getHouseArtBase(card);

  return (
    <motion.button
      key={showBack ? 'back' : card.id}
      type="button"
      onClick={onClick}
      initial={{ rotateY: 90, opacity: 0.7 }}
      animate={{ rotateY: 0, opacity: 1 }}
      transition={{ duration: 0.34, ease: 'easeOut' }}
      className={`relative aspect-[5/7] shrink-0 overflow-hidden rounded-xl border-2 border-gold-seal/60 bg-night-deep shadow-[0_14px_26px_-6px_rgba(6,11,20,0.75)] ${SIZE_CLASSES[size]}`}
    >
      <img
        src={`${artBase}-640.webp`}
        srcSet={buildResponsiveSrcSet(artBase)}
        sizes={SIZE_ATTRS[size]}
        alt=""
        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
      />
      <div className="relative flex h-full w-full flex-col justify-between text-center">
        {showBack ? (
          <>
            <div className="flex justify-center p-1.5">
              <span className="rounded border border-night-rim bg-night-indigo/88 px-2 py-0.5 text-[0.58rem] font-bold uppercase tracking-widest text-moon-cream">
                Secret House
              </span>
            </div>
            <div className="mt-auto min-h-[28%] w-full border-t border-moon-cream/15 bg-night-indigo/95 px-2 py-2">
              <div className="font-brush text-sm text-moon-cream">
                {coveredLabel}
              </div>
              <span className="text-[0.58rem] text-moon-dim">
                {onClick ? 'Tap to reveal' : 'Hidden'}
              </span>
            </div>
          </>
        ) : (
          <>
            <div className="flex justify-center p-1.5">
              <span
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[0.58rem] font-bold uppercase tracking-wide backdrop-blur-xs ${houseBadgeClass(card)}`}
              >
                <HouseIcon house={card.house} className="h-3 w-3" />
                {card.house === 'RONIN' ? 'Neutral' : `House ${card.house}`}
              </span>
            </div>
            {/* Opaque bottom strip covers bottom ~30% (and corner sparkle) */}
            <div className="mt-auto min-h-[30%] w-full border-t border-moon-cream/15 bg-night-indigo/95 px-2 py-1.5">
              <div className="font-brush text-base leading-tight text-moon-cream">
                {formatHouse(card)}
              </div>
              <span className="text-[0.58rem] text-moon-muted">
                {card.house === 'RONIN'
                  ? 'Survive to score'
                  : card.rank === 1
                    ? 'House Leader'
                    : `Rank ${card.rank}`}
              </span>
            </div>
          </>
        )}
      </div>
    </motion.button>
  );
}
