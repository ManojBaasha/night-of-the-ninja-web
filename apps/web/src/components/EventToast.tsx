import { AnimatePresence, motion } from 'motion/react';
import type { ToastNotice } from '../lib/log-format.js';

interface EventToastProps {
  toast: ToastNotice | null;
}

export function EventToast({ toast }: EventToastProps) {
  const accent =
    toast?.kind === 'KILL'
      ? 'border-seal-crimson bg-night-indigo/95'
      : toast?.kind === 'HONOR'
        ? 'border-gold-seal bg-night-indigo/95'
        : 'border-sky-400/75 bg-night-indigo/95';

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-14 z-40 flex justify-center px-3"
    >
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            data-testid="event-toast"
            initial={{ opacity: 0, y: -12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            transition={{ duration: 0.22 }}
            className={`paper-panel flex max-w-md items-center gap-2 rounded-xl border-2 px-3.5 py-2 text-xs shadow-2xl backdrop-blur-md ${accent}`}
          >
            {toast.isPrivate && (
              <span className="rounded border border-gold-seal/65 bg-gold-seal/20 px-1.5 py-0.5 text-[0.56rem] font-extrabold uppercase tracking-wider text-gold-bright">
                Private
              </span>
            )}
            <span className="font-bold uppercase tracking-wider text-gold-bright">
              {toast.label}:
            </span>
            <span className="font-semibold text-moon-cream">{toast.text}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
