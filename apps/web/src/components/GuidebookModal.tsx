import { useState } from 'react';
import { CARD_GUIDEBOOK, RULES_GUIDEBOOK_PAGES } from '@notn/shared';
import {
  buildResponsiveSrcSet,
  CATEGORY_STYLES,
  getBookletHeaderBase,
  getCardArtBase,
} from '../lib/theme.js';
import { CategoryIcon } from './PhaseIcon.js';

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
  const headerBase = getBookletHeaderBase(activePage.id);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Guidebook"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="paper-surface flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border-2 border-stone-700/80 text-stone-900 shadow-2xl"
      >
        {/* Booklet Cover Hero Banner */}
        <div className="relative flex shrink-0 items-center justify-between gap-3 overflow-hidden bg-stone-950 px-4 py-3 text-stone-100">
          <img
            src="/art/booklet-cover-640.webp"
            srcSet="/art/booklet-cover-640.webp 640w, /art/booklet-cover-960.webp 960w"
            sizes="100vw"
            alt=""
            className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-40"
          />
          <div className="relative flex min-w-0 items-center gap-3">
            <img
              src="/art/booklet-cover-640.webp"
              alt="Rulebook cover"
              className="hidden h-14 w-11 shrink-0 rounded border border-amber-300/40 object-cover shadow-md sm:block"
            />
            <div className="min-w-0">
              <h2 className="font-brush text-lg leading-snug text-amber-100 drop-shadow sm:text-xl">
                Night of the Ninja · Rulebook
              </h2>
              <p className="text-[0.7rem] leading-snug text-stone-300 sm:text-xs">
                All 13 Ninja cards, Night phases, scoring, and edge-case FAQ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="relative shrink-0 rounded-lg border border-stone-600 bg-stone-950/85 px-3 py-1.5 text-xs font-bold text-stone-100 hover:bg-stone-800"
          >
            Close
          </button>
        </div>

        {/* Torn Washi Paper Strip Tabs */}
        <div className="relative flex shrink-0 flex-wrap items-center gap-2 border-b border-stone-400/50 bg-stone-900/95 px-4 py-2">
          <img
            src="/art/ui-paper-strip-1280.webp"
            srcSet="/art/ui-paper-strip-640.webp 640w, /art/ui-paper-strip-1280.webp 1280w"
            sizes="100vw"
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 -bottom-2.5 h-5 w-full object-cover opacity-90"
          />
          <button
            type="button"
            onClick={() => setTab('cards')}
            className={`relative z-10 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              tab === 'cards'
                ? 'bg-amber-500 text-stone-950 shadow'
                : 'bg-stone-800 text-stone-200 hover:bg-stone-700'
            }`}
          >
            Ninja Cards ({CARD_GUIDEBOOK.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('rules')}
            className={`relative z-10 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              tab === 'rules'
                ? 'bg-amber-500 text-stone-950 shadow'
                : 'bg-stone-800 text-stone-200 hover:bg-stone-700'
            }`}
          >
            Rules & FAQ ({RULES_GUIDEBOOK_PAGES.length})
          </button>
        </div>

        {/* Parchment Body */}
        <div className="min-h-0 flex-1 overflow-y-auto bg-[#f5efe2]/88 p-4 pt-5">
          {tab === 'cards' ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {CARD_GUIDEBOOK.map((entry) => {
                const style = CATEGORY_STYLES[entry.category];
                const artBase = getCardArtBase(entry.kind);
                return (
                  <div
                    key={entry.kind}
                    className="flex items-start gap-3 rounded-xl border border-stone-400/60 bg-white/80 p-3 shadow-sm"
                  >
                    <div
                      className={`relative aspect-[5/7] w-20 shrink-0 self-start overflow-hidden rounded-lg border-2 bg-stone-950 ${style.border}`}
                    >
                      <img
                        src={`${artBase}-320.webp`}
                        srcSet={buildResponsiveSrcSet(artBase)}
                        sizes="80px"
                        alt=""
                        className="h-full w-full object-cover"
                      />
                      <div className="absolute inset-x-0 bottom-0 h-[30%] bg-stone-950/90" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="font-brush text-base leading-tight text-stone-950">
                            {entry.name}
                          </h3>
                          <p className="text-[0.68rem] font-medium text-stone-600">
                            {entry.whenItActs}
                          </p>
                        </div>
                        <span
                          style={{ borderColor: style.accentHex }}
                          className="inline-flex shrink-0 items-center gap-1 rounded border bg-stone-900 px-1.5 py-0.5 text-[0.6rem] font-bold uppercase text-stone-100"
                        >
                          <CategoryIcon category={entry.category} className="h-2.5 w-2.5" />
                          {style.shortLabel}
                        </span>
                      </div>

                      <p className="mt-1.5 text-xs font-semibold text-stone-900">
                        {entry.summary}
                      </p>
                      <p className="mt-1 rounded bg-stone-200/80 px-2 py-1 text-[0.68rem] italic text-stone-700">
                        “{entry.printedText}”
                      </p>

                      <p className="mt-1.5 text-[0.66rem] font-medium text-stone-700">
                        <span className="font-bold text-stone-950">Target: </span>
                        {entry.targetRule}
                      </p>

                      <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[0.68rem] text-stone-700">
                        {entry.clarifications.map((note, idx) => (
                          <li key={idx}>{note}</li>
                        ))}
                      </ul>
                    </div>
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
                    className={`rounded-lg px-2.5 py-1.5 text-left text-xs font-bold transition ${
                      page.id === activePage.id
                        ? 'bg-stone-900 text-amber-200 shadow'
                        : 'border border-stone-400/60 bg-white/75 text-stone-800 hover:bg-white'
                    }`}
                  >
                    {page.title}
                  </button>
                ))}
              </nav>

              <article className="min-w-0 flex-1 space-y-4">
                {/* Chapter Header Artwork */}
                <div className="relative overflow-hidden rounded-xl border border-stone-500/40 bg-stone-950 shadow-md">
                  <img
                    src={`${headerBase}-640.webp`}
                    srcSet={`${headerBase}-640.webp 640w, ${headerBase}-1280.webp 1280w`}
                    sizes="(max-width: 768px) 95vw, 600px"
                    alt=""
                    className="h-32 w-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-stone-950/90 via-stone-950/35 to-transparent" />
                  <div className="absolute bottom-2.5 left-3.5 right-3.5">
                    <h3 className="font-brush text-xl text-amber-100 drop-shadow">
                      {activePage.title}
                    </h3>
                    <p className="text-xs text-stone-200">
                      {activePage.summary}
                    </p>
                  </div>
                </div>

                {activePage.sections.map((sec, idx) => (
                  <section
                    key={idx}
                    className="rounded-xl border border-stone-400/50 bg-white/85 p-3.5 shadow-xs"
                  >
                    <h4 className="font-brush text-base text-stone-950">
                      {sec.heading}
                    </h4>
                    <p className="mt-1 text-xs leading-relaxed text-stone-800">
                      {sec.body}
                    </p>
                    {sec.bullets && (
                      <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-stone-800">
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
