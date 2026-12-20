import { useState } from 'react';
import { motion } from 'motion/react';
import { CategoryIcon, HouseIcon, ShurikenTokenIcon } from './PhaseIcon.js';

const TUTORIAL_KEY = 'notn_tutorial_seen';

export function hasSeenTutorial(): boolean {
  try {
    return window.localStorage.getItem(TUTORIAL_KEY) === '1';
  } catch {
    return true;
  }
}

export function markTutorialSeen(): void {
  try {
    window.localStorage.setItem(TUTORIAL_KEY, '1');
  } catch {
    // ignore
  }
}

interface TutorialOverlayProps {
  open: boolean;
  onClose: () => void;
}

const STEPS = [
  {
    title: '1. Your Secret House',
    body: 'Each round you are secretly dealt into House Lotus, House Crane, or (with an odd group) the lone Ronin. Rank #1 is your House leader — protect them, and hunt the rival leader.',
    badges: (
      <div className="flex flex-wrap justify-center gap-2 pt-1">
        <span className="inline-flex items-center gap-1 rounded-lg border border-sky-400/50 bg-sky-500/20 px-2.5 py-1 text-xs font-bold text-sky-100">
          <HouseIcon house="LOTUS" /> House Lotus
        </span>
        <span className="inline-flex items-center gap-1 rounded-lg border border-rose-400/50 bg-rose-500/20 px-2.5 py-1 text-xs font-bold text-rose-100">
          <HouseIcon house="CRANE" /> House Crane
        </span>
        <span className="inline-flex items-center gap-1 rounded-lg border border-purple-400/50 bg-purple-500/20 px-2.5 py-1 text-xs font-bold text-purple-100">
          <HouseIcon house="RONIN" /> Ronin
        </span>
      </div>
    ),
  },
  {
    title: '2. Draft 2, Act Through the Night',
    body: 'Draft 2 Ninja cards, then play them in strict Night order (1 through 6 within each phase). Tap the ? badge on any card at any time to see its full rules.',
    badges: (
      <div className="flex flex-wrap justify-center gap-1.5 pt-1 text-[0.7rem]">
        {(
          [
            ['SPY', '1. Spy', 'border-amber-400/50 bg-amber-500/20 text-amber-100'],
            ['MYSTIC', '2. Mystic', 'border-teal-400/50 bg-teal-500/20 text-teal-100'],
            ['TRICKSTER', '3. Trickster', 'border-rose-400/50 bg-rose-500/20 text-rose-100'],
            ['BLIND_ASSASSIN', '4. Blind Assassin', 'border-purple-400/50 bg-purple-500/20 text-purple-100'],
            ['SHINOBI', '5. Shinobi', 'border-indigo-400/50 bg-indigo-500/20 text-indigo-100'],
          ] as const
        ).map(([cat, label, cls]) => (
          <span
            key={cat}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-semibold ${cls}`}
          >
            <CategoryIcon category={cat} className="h-3 w-3" /> {label}
          </span>
        ))}
      </div>
    ),
  },
  {
    title: '3. No-Tell Pacing & First to 10 Honor',
    body: 'Every living player answers Play or Pass in every phase so timing never gives you away. When the Dawn Reveal ends, members of the winning House draw Honor shurikens. First to 10+ Honor at round end wins!',
    badges: (
      <div className="flex items-center justify-center gap-2 pt-1 text-xs font-bold text-amber-200">
        <ShurikenTokenIcon className="h-5 w-5" />
        <span>2, 3, or 4 Honor each · Win at 10+</span>
      </div>
    ),
  },
];

export function TutorialOverlay({ open, onClose }: TutorialOverlayProps) {
  const [stepIdx, setStepIdx] = useState(0);

  if (!open) return null;

  const step = STEPS[stepIdx]!;
  const isLast = stepIdx === STEPS.length - 1;

  const finish = () => {
    markTutorialSeen();
    setStepIdx(0);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quick Tutorial"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="w-full max-w-md overflow-hidden rounded-2xl border border-amber-400/40 bg-stone-950 shadow-2xl"
      >
        <div className="relative h-24 overflow-hidden">
          <img
            src="/art/booklet-header-how-to-play-640.webp"
            alt=""
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-stone-950 via-stone-950/40 to-transparent" />
          <div className="absolute bottom-2 left-4 right-4 flex items-center justify-between">
            <span className="font-brush text-lg text-amber-200 drop-shadow">
              Quick Guide ({stepIdx + 1}/{STEPS.length})
            </span>
            <button
              type="button"
              onClick={finish}
              className="rounded-lg border border-stone-600/80 bg-stone-950/80 px-2.5 py-1 text-xs font-semibold text-stone-200 hover:bg-stone-800"
            >
              Skip
            </button>
          </div>
        </div>

        <div className="space-y-3 p-5 text-center">
          <h2 className="font-brush text-xl text-stone-50">{step.title}</h2>
          <p className="text-xs leading-relaxed text-stone-300">{step.body}</p>
          {step.badges}

          <div className="flex items-center justify-between pt-3">
            <button
              type="button"
              disabled={stepIdx === 0}
              onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
              className="rounded-lg border border-stone-700 bg-stone-900 px-3 py-1.5 text-xs font-semibold text-stone-300 disabled:opacity-30"
            >
              Back
            </button>

            <div className="flex gap-1.5">
              {STEPS.map((_, idx) => (
                <span
                  key={idx}
                  className={`h-1.5 w-4 rounded-full ${
                    idx === stepIdx ? 'bg-amber-400' : 'bg-stone-700'
                  }`}
                />
              ))}
            </div>

            {isLast ? (
              <button
                type="button"
                onClick={finish}
                className="rounded-xl bg-amber-500 px-4 py-1.5 text-xs font-bold text-stone-950 hover:bg-amber-400"
              >
                Start Playing
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStepIdx((i) => i + 1)}
                className="rounded-xl bg-amber-500 px-4 py-1.5 text-xs font-bold text-stone-950 hover:bg-amber-400"
              >
                Next
              </button>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
}
