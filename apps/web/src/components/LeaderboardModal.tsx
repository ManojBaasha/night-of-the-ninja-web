import { useEffect, useState } from 'react';
import {
  LEADERBOARD_WIN_RATE_MIN_GAMES,
  type AuthUser,
  type LeaderboardResponse,
  type LeaderboardSort,
} from '@notn/shared';
import { ApiError, fetchLeaderboard } from '../lib/api.js';
import { buildResponsiveSrcSet, getStandeeArtBase } from '../lib/theme.js';

interface LeaderboardModalProps {
  open: boolean;
  currentUser: AuthUser | null;
  demoLeaderboard?: LeaderboardResponse | null;
  onClose: () => void;
  onSelectProfile: (profileId: string) => void;
  onRequireSignIn: () => void;
}

export function LeaderboardModal({
  open,
  currentUser,
  demoLeaderboard = null,
  onClose,
  onSelectProfile,
  onRequireSignIn,
}: LeaderboardModalProps) {
  const [sort, setSort] = useState<LeaderboardSort>('wins');
  const [data, setData] = useState<LeaderboardResponse | null>(demoLeaderboard);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (demoLeaderboard) {
      setData(demoLeaderboard);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchLeaderboard(sort)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError ? err.message : 'Could not load leaderboard.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, sort, demoLeaderboard]);

  if (!open) return null;

  const entries = data?.entries ?? [];
  const minGames = data?.minGamesForWinRate ?? LEADERBOARD_WIN_RATE_MIN_GAMES;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-night-deep/80 p-3 backdrop-blur-sm sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Clan Leaderboard"
      data-testid="leaderboard-modal"
    >
      <div className="paper-panel paper-deckled relative flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border">
        {/* Header */}
        <div className="relative flex items-center justify-between gap-3 border-b border-night-rim/55 px-5 py-4">
          <div>
            <p className="text-[0.65rem] font-semibold uppercase tracking-[0.2em] text-gold-bright">
              Hall of Honor
            </p>
            <h2 className="font-brush text-2xl text-moon-cream">Leaderboard</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-tab px-3 py-1.5 text-xs"
          >
            Close
          </button>
        </div>

        {/* Sort tabs */}
        <div className="relative flex gap-2 border-b border-night-rim/40 px-5 py-3">
          <button
            type="button"
            onClick={() => setSort('wins')}
            className={`flex-1 rounded-lg px-3 py-2 text-xs font-bold transition ${
              sort === 'wins'
                ? 'bg-gold-seal text-night-deep shadow-sm'
                : 'border border-night-rim/50 bg-night-deep/60 text-moon-muted hover:text-moon-cream'
            }`}
          >
            Most Wins
          </button>
          <button
            type="button"
            onClick={() => setSort('winRate')}
            className={`flex-1 rounded-lg px-3 py-2 text-xs font-bold transition ${
              sort === 'winRate'
                ? 'bg-gold-seal text-night-deep shadow-sm'
                : 'border border-night-rim/50 bg-night-deep/60 text-moon-muted hover:text-moon-cream'
            }`}
          >
            Win Rate ({minGames}+ Games)
          </button>
        </div>

        {/* Table body */}
        <div className="relative flex-1 overflow-y-auto px-5 py-4">
          {loading && (
            <p className="py-8 text-center text-sm text-moon-muted">
              Loading leaderboard…
            </p>
          )}

          {error && (
            <div className="rounded-xl border border-seal-crimson/70 bg-seal-crimson/25 px-3.5 py-2.5 text-xs text-moon-cream">
              {error}
            </div>
          )}

          {!loading && !error && entries.length === 0 && (
            <div className="paper-panel-subtle rounded-xl border border-night-rim/45 px-4 py-6 text-center">
              <p className="text-sm font-semibold text-moon-cream">
                No ranked shinobi yet
              </p>
              <p className="mt-1 text-xs text-moon-dim">
                {sort === 'winRate'
                  ? `Complete at least ${minGames} matches while signed in to appear on the Win Rate board.`
                  : 'Complete a match while signed in to claim the top of the Hall of Honor.'}
              </p>
            </div>
          )}

          {!loading && entries.length > 0 && (
            <ol className="space-y-2">
              {entries.map((entry, idx) => {
                const rank = idx + 1;
                const isSelf = currentUser?.id === entry.profileId;
                return (
                  <li key={entry.profileId}>
                    <button
                      type="button"
                      onClick={() => {
                        if (currentUser || demoLeaderboard) {
                          onSelectProfile(entry.profileId);
                        } else {
                          onRequireSignIn();
                        }
                      }}
                      className={`paper-panel-subtle flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition hover:border-gold-seal/80 hover:bg-night-slate/65 ${
                        isSelf
                          ? 'border-gold-bright/75 ring-1 ring-gold-bright/30'
                          : 'border-night-rim/45'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-mono text-xs font-bold ${
                            rank === 1
                              ? 'bg-gold-seal text-night-deep'
                              : rank === 2
                                ? 'bg-moon-muted/30 text-moon-cream'
                                : rank === 3
                                  ? 'bg-amber-800/60 text-gold-bright'
                                  : 'bg-night-deep/80 text-moon-dim'
                          }`}
                        >
                          {rank}
                        </span>
                        <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-gold-seal/40 bg-gradient-to-b from-moon-cream/35 via-night-mist/35 to-night-deep/60 p-0.5">
                          <img
                            src={`${getStandeeArtBase(entry.avatarStandee - 1)}-320.webp`}
                            srcSet={buildResponsiveSrcSet(
                              getStandeeArtBase(entry.avatarStandee - 1),
                            )}
                            sizes="36px"
                            alt=""
                            className="h-full w-full rounded object-contain"
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-moon-cream">
                            {entry.displayName}
                            {isSelf && (
                              <span className="ml-1.5 text-[0.65rem] font-normal text-gold-bright">
                                (you)
                              </span>
                            )}
                          </p>
                          <p className="text-[0.68rem] text-moon-dim">
                            {entry.gamesPlayed}{' '}
                            {entry.gamesPlayed === 1 ? 'game' : 'games'} · View profile
                          </p>
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <p className="font-mono text-sm font-bold text-gold-bright">
                          {sort === 'winRate'
                            ? `${entry.winRate}%`
                            : `${entry.wins}W`}
                        </p>
                        <p className="text-[0.68rem] text-moon-dim">
                          {sort === 'winRate'
                            ? `${entry.wins}W`
                            : `${entry.winRate}%`}
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        {!currentUser && !demoLeaderboard && entries.length > 0 && (
          <div className="relative border-t border-night-rim/40 bg-night-deep/65 px-5 py-2.5 text-center text-[0.72rem] text-moon-dim">
            Sign in to inspect full player profiles.
          </div>
        )}
      </div>
    </div>
  );
}
