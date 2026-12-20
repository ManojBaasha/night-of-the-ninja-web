import { useState } from 'react';
import { CARD_GUIDEBOOK, RULES_GUIDEBOOK_PAGES } from '@notn/shared';
import { CATEGORY_STYLES } from '../lib/theme.js';

interface GuidebookModalProps {
  open: boolean;
  onClose: () => void;
  initialTab?: 'cards' | 'rules';
}

export function GuidebookModal({
  open,
  onClose,
  initialTab = 'cards',
}: GuidebookModalProps) {
  const [tab, setTab] = useState<'cards' | 'rules'>(initialTab);
  const [activePageId, setActivePageId] = useState(RULES_GUIDEBOOK_PAGES[0]!.id);

  if (!open) return null;

  const activePage =
    RULES_GUIDEBOOK_PAGES.find((p) => p.id === activePageId) ??
    RULES_GUIDEBOOK_PAGES[0]!;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Guidebook"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm"
    >
      <div className="flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-stone-700 bg-stone-950 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-800 px-4 py-3">
          <div>
            <h2 className="text-base font-bold text-amber-200">
              Night of the Ninja · Guidebook
            </h2>
            <p className="text-xs text-stone-400">
              All 13 Ninja cards, rules, scoring, and edge-case FAQ
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-stone-700 bg-stone-900 px-3 py-1.5 text-xs font-semibold text-stone-200 hover:bg-stone-800"
          >
            Close
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-2 border-b border-stone-800 px-4 py-2">
          <button
            type="button"
            onClick={() => setTab('cards')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              tab === 'cards'
                ? 'bg-amber-500 text-stone-950'
                : 'bg-stone-900 text-stone-300 hover:bg-stone-800'
            }`}
          >
            Ninja Cards ({CARD_GUIDEBOOK.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('rules')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              tab === 'rules'
                ? 'bg-amber-500 text-stone-950'
                : 'bg-stone-900 text-stone-300 hover:bg-stone-800'
            }`}
          >
            Rules & FAQ ({RULES_GUIDEBOOK_PAGES.length})
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {tab === 'cards' ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {CARD_GUIDEBOOK.map((entry) => {
                const style = CATEGORY_STYLES[entry.category];
                return (
                  <div
                    key={entry.kind}
                    className={`rounded-xl border bg-stone-900/80 p-3 ${style.border}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-stone-100">
                          {entry.name}
                        </h3>
                        <p className="text-[0.7rem] text-stone-400">
                          {entry.whenItActs}
                        </p>
                      </div>
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[0.62rem] font-semibold uppercase ${style.badge}`}
                      >
                        {style.label}
                      </span>
                    </div>

                    <p className="mt-2 text-xs font-medium text-amber-100">
                      {entry.summary}
                    </p>
                    <p className="mt-1.5 rounded bg-black/40 px-2 py-1 text-[0.7rem] italic text-stone-300">
                      “{entry.printedText}”
                    </p>

                    <div className="mt-2 flex flex-wrap gap-1.5 text-[0.65rem]">
                      <span className="rounded bg-stone-800 px-1.5 py-0.5 text-stone-200">
                        Target: {entry.targetRule}
                      </span>
                    </div>

                    <ul className="mt-2 list-disc space-y-1 pl-4 text-[0.7rem] text-stone-300">
                      {entry.clarifications.map((note, idx) => (
                        <li key={idx}>{note}</li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-col gap-4 md:flex-row">
              <nav className="flex shrink-0 flex-wrap gap-1.5 md:w-44 md:flex-col">
                {RULES_GUIDEBOOK_PAGES.map((page) => (
                  <button
                    key={page.id}
                    type="button"
                    onClick={() => setActivePageId(page.id)}
                    className={`rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold transition ${
                      page.id === activePage.id
                        ? 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/50'
                        : 'bg-stone-900 text-stone-300 hover:bg-stone-800'
                    }`}
                  >
                    {page.title}
                  </button>
                ))}
              </nav>

              <article className="min-w-0 flex-1 space-y-4">
                <div>
                  <h3 className="text-base font-bold text-stone-100">
                    {activePage.title}
                  </h3>
                  <p className="mt-0.5 text-xs text-stone-400">
                    {activePage.summary}
                  </p>
                </div>

                {activePage.sections.map((sec, idx) => (
                  <section
                    key={idx}
                    className="rounded-xl border border-stone-800 bg-stone-900/70 p-3"
                  >
                    <h4 className="text-xs font-bold uppercase tracking-wide text-amber-300">
                      {sec.heading}
                    </h4>
                    <p className="mt-1 text-xs leading-relaxed text-stone-200">
                      {sec.body}
                    </p>
                    {sec.bullets && (
                      <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-stone-300">
                        {sec.bullets.map((b, bi) => (
                          <li key={bi}>{b}</li>
                        ))}
                      </ul>
                    )}
                  </section>
                ))}
              </article>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
