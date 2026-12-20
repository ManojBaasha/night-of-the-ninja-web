import { motion } from 'motion/react';
import type { NinjaCard } from '@notn/shared';
import {
  buildResponsiveSrcSet,
  CATEGORY_STYLES,
  getCardArtBase,
  getCardGuide,
} from '../lib/theme.js';
import { CategoryIcon } from './PhaseIcon.js';

interface CardExplainModalProps {
  card: NinjaCard | null;
  onClose: () => void;
}

export function CardExplainModal({ card, onClose }: CardExplainModalProps) {
  if (!card) return null;
  const entry = getCardGuide(card.kind);
  const style = CATEGORY_STYLES[card.category];
  const artBase = getCardArtBase(card.kind);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Card guide: ${entry.name}`}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-night-deep/80 p-3 backdrop-blur-sm sm:items-center"
    >
      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.22 }}
        onClick={(e) => e.stopPropagation()}
        className={`paper-panel paper-deckled w-full max-w-md overflow-hidden rounded-2xl border-2 p-4 ${style.border}`}
      >
        <div className="relative flex items-start gap-3">
          <div
            className={`relative aspect-[5/7] w-20 shrink-0 overflow-hidden rounded-lg border-2 bg-night-deep ${style.border}`}
          >
            <img
              src={`${artBase}-320.webp`}
              srcSet={buildResponsiveSrcSet(artBase)}
              sizes="96px"
              alt=""
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-x-0 bottom-0 h-[30%] bg-night-indigo/95" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[0.65rem] font-semibold uppercase ${style.badge}`}
              >
                <CategoryIcon category={card.category} className="h-3 w-3" />
                {style.label}
                {card.initiative !== null ? ` #${card.initiative}` : ''}
              </span>
              <button
                type="button"
                onClick={onClose}
                className="btn-tab px-2.5 py-1 text-xs"
              >
                Close
              </button>
            </div>
            <h3 className="font-brush mt-1 text-xl text-moon-cream">
              {entry.name}
            </h3>
            <p className="text-xs text-moon-muted">{entry.whenItActs}</p>
          </div>
        </div>

        <p className="relative mt-3 text-sm font-medium text-moon-cream">
          {entry.summary}
        </p>

        <div className="relative mt-2 rounded-lg border border-night-rim/45 bg-night-deep/65 p-2.5 text-xs italic text-moon-muted">
          “{entry.printedText}”
        </div>

        <div className="paper-sheet relative mt-3 rounded-lg border border-night-rim/55 p-2.5 text-xs text-moon-cream">
          <span className="font-semibold text-gold-bright">Target: </span>
          {entry.targetRule}
        </div>

        <div className="relative mt-3">
          <h4 className="text-[0.7rem] font-bold uppercase tracking-wider text-moon-dim">
            Rulings & Tips
          </h4>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-moon-muted">
            {entry.clarifications.map((c, idx) => (
              <li key={idx}>{c}</li>
            ))}
          </ul>
        </div>
      </motion.div>
    </div>
  );
}
