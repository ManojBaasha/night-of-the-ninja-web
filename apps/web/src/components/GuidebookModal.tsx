import { useRef, useState } from 'react';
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
  const rulesScrollRef = useRef<HTMLDivElement | null>(null);

  if (!open) return null;

  const activePage =
    RULES_GUIDEBOOK_PAGES.find((p) => p.id === activePageId) ??
    RULES_GUIDEBOOK_PAGES[0]!;
  const headerBase = getBookletHeaderBase(activePage.id);

  const selectChapter = (id: string) => {
    setActivePageId(id);
    if (rulesScrollRef.current) {
      rulesScrollRef.current.scrollTop = 0;
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Guidebook"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-night-deep/82 p-3 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="paper-surface paper-deckled flex h-[min(90dvh,46rem)] max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border-2 border-night-rim/80 text-sumi-ink shadow-[0_24px_50px_rgba(6,11,20,0.75)]"
      >
        {/* Booklet Cover Hero Banner (indigo cut-paper night header) */}
        <div className="relative flex shrink-0 items-center justify-between gap-3 overflow-hidden bg-night-indigo px-4 py-3 text-moon-cream">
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
              className="hidden h-14 w-11 shrink-0 rounded border border-gold-seal/55 object-cover shadow-md sm:block"
            />
            <div className="min-w-0">
              <h2 className="font-brush text-lg leading-snug text-moon-cream drop-shadow sm:text-xl">
                Night of the Ninja · Rulebook
              </h2>
              <p className="text-[0.7rem] leading-snug text-moon-muted sm:text-xs">
                All 13 Ninja cards, Night phases, scoring, and edge-case FAQ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-tab relative shrink-0 px-3 py-1.5 text-xs"
          >
            Close
          </button>
        </div>

        {/* Torn Washi Paper Strip Tabs */}
        <div className="relative flex shrink-0 flex-wrap items-center gap-2 border-b border-washi-edge/60 bg-night-slate px-4 py-2">
          <img
            src="/art/ui-paper-strip-1280.webp"
            srcSet="/art/ui-paper-strip-640.webp 640w, /art/ui-paper-strip-1280.webp 1280w"
            sizes="100vw"
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 -bottom-2.5 z-10 h-5 w-full object-cover opacity-95"
          />
          <button
            type="button"
            onClick={() => setTab('cards')}
            className={`relative z-20 px-3 py-1.5 text-xs ${
              tab === 'cards' ? 'btn-seal' : 'btn-tab'
            }`}
          >
            Ninja Cards ({CARD_GUIDEBOOK.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('rules')}
            className={`relative z-20 px-3 py-1.5 text-xs ${
              tab === 'rules' ? 'btn-seal' : 'btn-tab'
            }`}
          >
            Rules & FAQ ({RULES_GUIDEBOOK_PAGES.length})
          </button>
        </div>

        {/* Warm Washi Parchment Body */}
        {tab === 'cards' ? (
          <div className="min-h-0 flex-1 overflow-y-auto p-4 pt-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {CARD_GUIDEBOOK.map((entry) => {
                const style = CATEGORY_STYLES[entry.category];
                const artBase = getCardArtBase(entry.kind);
                return (
                  <div
                    key={entry.kind}
                    className="washi-card flex items-start gap-3 rounded-xl p-3"
                  >
                    <div
                      className={`relative aspect-[5/7] w-20 shrink-0 self-start overflow-hidden rounded-lg border-2 bg-night-deep shadow-md ${style.border}`}
                    >
                      <img
                        src={`${artBase}-320.webp`}
                        srcSet={buildResponsiveSrcSet(artBase)}
                        sizes="80px"
                        alt=""
                        className="h-full w-full object-cover"
                      />
                      <div className="absolute inset-x-0 bottom-0 h-[30%] bg-night-indigo/95" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="font-brush text-base leading-tight text-sumi-ink">
                            {entry.name}
                          </h3>
                          <p className="text-[0.68rem] font-medium text-sumi-soft">
                            {entry.whenItActs}
                          </p>
                        </div>
                        <span
                          style={{ borderColor: style.accentHex }}
                          className="inline-flex shrink-0 items-center gap-1 rounded border bg-night-indigo px-1.5 py-0.5 text-[0.6rem] font-bold uppercase text-moon-cream"
                        >
                          <CategoryIcon category={entry.category} className="h-2.5 w-2.5" />
                          {style.shortLabel}
                        </span>
                      </div>

                      <p className="mt-1.5 text-xs font-semibold text-sumi-ink">
                        {entry.summary}
                      </p>
                      <p className="mt-1 rounded border border-washi-edge/70 bg-washi-inset/80 px-2 py-1 text-[0.68rem] italic text-sumi-soft">
                        “{entry.printedText}”
                      </p>

                      <p className="mt-1.5 text-[0.66rem] font-medium text-sumi-soft">
                        <span className="font-bold text-sumi-ink">Target: </span>
                        {entry.targetRule}
                      </p>

                      <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[0.68rem] text-sumi-soft">
                        {entry.clarifications.map((note, idx) => (
                          <li key={idx}>{note}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          /* Fixed/Sticky Chapter Nav (top horizontal tab strip on phones, left sidebar on md+) + independent scrolling right pane */
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden pt-2 md:flex-row">
            <nav
              data-testid="guidebook-chapter-nav"
              aria-label="Rulebook chapters"
              className="no-scrollbar sticky top-0 z-20 flex shrink-0 flex-nowrap gap-1.5 overflow-x-auto border-b border-washi-edge/80 bg-washi-layer/95 px-3 py-2.5 shadow-xs backdrop-blur-xs md:w-52 md:flex-col md:overflow-x-visible md:overflow-y-auto md:border-r md:border-b-0 md:bg-washi-layer/75 md:p-3"
            >
              {RULES_GUIDEBOOK_PAGES.map((page) => {
                const isActive = page.id === activePage.id;
                return (
                  <button
                    key={page.id}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => selectChapter(page.id)}
                    className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-left text-xs font-bold transition md:w-full md:whitespace-normal ${
                      isActive
                        ? 'border border-gold-seal/70 bg-night-indigo text-moon-cream shadow-[0_2px_0_var(--color-night-deep)]'
                        : 'border border-washi-edge bg-washi-base/90 text-sumi-ink hover:border-gold-deep/60 hover:bg-washi-inset/90 active:translate-y-[1px]'
                    }`}
                  >
                    {page.title}
                  </button>
                );
              })}
            </nav>

            <div
              ref={rulesScrollRef}
              data-testid="guidebook-rules-scroll"
              className="min-h-0 flex-1 overflow-y-auto p-4"
            >
              <article className="space-y-3.5">
                {/* Chapter Header Artwork */}
                <div className="relative overflow-hidden rounded-xl border border-washi-edge bg-night-indigo shadow-md">
                  <img
                    src={`${headerBase}-640.webp`}
                    srcSet={`${headerBase}-640.webp 640w, ${headerBase}-1280.webp 1280w`}
                    sizes="(max-width: 768px) 95vw, 600px"
                    alt=""
                    className="h-32 w-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-night-deep/92 via-night-indigo/35 to-transparent" />
                  <div className="absolute bottom-2.5 left-3.5 right-3.5">
                    <h3 className="font-brush text-xl text-moon-cream drop-shadow">
                      {activePage.title}
                    </h3>
                    <p className="text-xs text-moon-muted">
                      {activePage.summary}
                    </p>
                  </div>
                </div>

                {activePage.sections.map((sec, idx) => (
                  <section
                    key={idx}
                    className="washi-card rounded-xl p-3.5"
                  >
                    <h4 className="font-brush text-base text-sumi-ink">
                      {sec.heading}
                    </h4>
                    <p className="mt-1 text-xs leading-relaxed text-sumi-soft">
                      {sec.body}
                    </p>
                    {sec.bullets && (
                      <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-sumi-soft">
                        {sec.bullets.map((b, bi) => (
                          <li key={bi}>{b}</li>
                        ))}
                      </ul>
                    )}
                  </section>
                ))}
              </article>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
