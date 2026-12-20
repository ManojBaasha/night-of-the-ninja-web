import type { PublicLogEntry } from '@notn/shared';
import { formatCompactLog } from '../lib/log-format.js';

interface RecentEventsProps {
  log: PublicLogEntry[];
  onOpenFullLog: () => void;
}

/**
 * Slim always-visible recent events column on tablet, laptop, and desktop (md+).
 * Displays the latest 6 events, newest first, with compact wording and gold PRIVATE tags.
 */
export function DesktopRecentEventsColumn({
  log,
  onOpenFullLog,
}: RecentEventsProps) {
  const recent = [...log].reverse().slice(0, 6);

  return (
    <aside
      data-testid="desktop-recent-events"
      aria-label="Recent Events"
      className="relative z-20 hidden shrink-0 flex-col border-l border-night-rim/55 bg-night-indigo/86 backdrop-blur-md md:flex md:w-40 lg:w-52 xl:w-56 2xl:w-64"
    >
      <div className="flex items-center justify-between gap-1.5 border-b border-night-rim/45 px-2.5 py-2">
        <span className="text-[0.65rem] font-bold uppercase tracking-wider text-gold-bright">
          Recent Events
        </span>
        <button
          type="button"
          onClick={onOpenFullLog}
          className="btn-tab px-2 py-0.5 text-[0.62rem]"
        >
          Full Log
        </button>
      </div>

      <ul className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2">
        {recent.length === 0 ? (
          <li className="text-[0.68rem] text-moon-dim">No events yet.</li>
        ) : (
          recent.map((entry) => (
            <li
              key={entry.id}
              className={`rounded-lg border px-2 py-1.5 text-[0.68rem] leading-snug ${
                entry.isPrivate
                  ? 'border-gold-seal/55 bg-night-slate/92 text-moon-cream'
                  : 'border-night-rim/40 bg-night-deep/60 text-moon-muted'
              }`}
            >
              {entry.isPrivate && (
                <span className="mr-1 inline-block rounded border border-gold-seal/65 bg-gold-seal/20 px-1 py-0.5 align-middle text-[0.54rem] font-extrabold uppercase tracking-wider text-gold-bright">
                  Private
                </span>
              )}
              <span>{formatCompactLog(entry)}</span>
            </li>
          ))
        )}
      </ul>
    </aside>
  );
}

/**
 * One-line latest-event strip above the phone hand tray (< md).
 * Tapping anywhere opens the full Intel & Event Log drawer.
 */
export function MobileLatestEventStrip({
  log,
  onOpenFullLog,
}: RecentEventsProps) {
  const latest = log[log.length - 1] ?? null;

  return (
    <button
      type="button"
      data-testid="mobile-latest-event"
      onClick={onOpenFullLog}
      className="relative z-20 flex w-full shrink-0 items-center justify-between gap-2 border-t border-night-rim/45 bg-night-slate/90 px-3 py-1.5 text-left backdrop-blur-md transition hover:bg-night-mist/90 md:hidden"
    >
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        {latest?.isPrivate && (
          <span className="shrink-0 rounded border border-gold-seal/65 bg-gold-seal/20 px-1 py-0.5 text-[0.54rem] font-extrabold uppercase tracking-wider text-gold-bright">
            Private
          </span>
        )}
        <span className="truncate text-[0.7rem] font-medium text-moon-cream">
          {latest ? formatCompactLog(latest) : 'Tap to view event log'}
        </span>
      </div>
      <span className="shrink-0 text-[0.64rem] font-bold uppercase tracking-wider text-gold-bright">
        Log ▸
      </span>
    </button>
  );
}
