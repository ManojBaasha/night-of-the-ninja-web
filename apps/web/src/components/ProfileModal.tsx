import { useEffect, useState } from 'react';
import {
  CARD_GUIDEBOOK,
  type AuthUser,
  type NinjaCardKind,
  type PublicProfile,
} from '@notn/shared';
import {
  adminResetPassword,
  ApiError,
  fetchPublicProfile,
  logoutAccount,
  updateMyProfile,
} from '../lib/api.js';
import { buildResponsiveSrcSet, getStandeeArtBase } from '../lib/theme.js';
import { HouseIcon } from './PhaseIcon.js';

interface ProfileModalProps {
  open: boolean;
  profileId: string | null;
  currentUser: AuthUser | null;
  /** Optional static profile for demo/screenshot mode */
  demoProfile?: PublicProfile | null;
  onClose: () => void;
  onUserUpdated: (user: AuthUser) => void;
  onSignedOut: () => void;
}

const STANDEE_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;

function cardKindLabel(kind: NinjaCardKind): string {
  const found = CARD_GUIDEBOOK.find((c) => c.kind === kind);
  return found ? found.name : kind.replace(/_/g, ' ');
}

export function ProfileModal({
  open,
  profileId,
  currentUser,
  demoProfile = null,
  onClose,
  onUserUpdated,
  onSignedOut,
}: ProfileModalProps) {
  const [profile, setProfile] = useState<PublicProfile | null>(demoProfile);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Own profile edit state
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editAvatar, setEditAvatar] = useState(1);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  // Admin password reset state
  const [resetTarget, setResetTarget] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetting, setResetting] = useState(false);
  const [resetFeedback, setResetFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const effectiveId = profileId ?? currentUser?.id ?? null;
  const isOwnProfile = Boolean(
    currentUser && effectiveId && currentUser.id === effectiveId,
  );

  useEffect(() => {
    if (!open) return;
    if (demoProfile) {
      setProfile(demoProfile);
      setEditDisplayName(demoProfile.displayName);
      setEditAvatar(demoProfile.avatarStandee);
      setError(null);
      return;
    }
    if (!effectiveId) return;

    let cancelled = false;
    setLoading(true);
    setError(null);
    setSaveMessage(null);
    fetchPublicProfile(effectiveId)
      .then((loaded) => {
        if (cancelled) return;
        setProfile(loaded);
        setEditDisplayName(loaded.displayName);
        setEditAvatar(loaded.avatarStandee);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof ApiError
            ? err.message
            : 'Could not load player profile.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, effectiveId, demoProfile]);

  if (!open) return null;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwnProfile || demoProfile) return;
    setSaving(true);
    setSaveMessage(null);
    setError(null);
    try {
      const updated = await updateMyProfile({
        displayName: editDisplayName.trim(),
        avatarStandee: editAvatar,
      });
      onUserUpdated(updated);
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              displayName: updated.displayName,
              avatarStandee: updated.avatarStandee,
            }
          : prev,
      );
      setSaveMessage('Profile updated.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleSignOut = async () => {
    if (demoProfile) {
      onClose();
      return;
    }
    try {
      await logoutAccount();
    } finally {
      onSignedOut();
      onClose();
    }
  };

  const handleAdminReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.isAdmin || demoProfile) return;
    setResetting(true);
    setResetFeedback(null);
    try {
      await adminResetPassword(resetTarget.trim(), resetPassword);
      setResetTarget('');
      setResetPassword('');
      setResetFeedback({
        ok: true,
        text: 'Password reset and active sessions revoked.',
      });
    } catch (err) {
      setResetFeedback({
        ok: false,
        text: err instanceof ApiError ? err.message : 'Password reset failed.',
      });
    } finally {
      setResetting(false);
    }
  };

  const stats = profile?.stats;
  const survivalRate =
    stats && stats.roundsPlayed > 0
      ? Math.round((stats.roundsSurvived / stats.roundsPlayed) * 100)
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-night-deep/80 p-3 backdrop-blur-sm sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Player Profile"
      data-testid="profile-modal"
    >
      <div className="paper-panel paper-deckled relative flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border">
        {/* Header */}
        <div className="relative flex items-center justify-between gap-3 border-b border-night-rim/55 px-5 py-4">
          <div className="flex items-center gap-3">
            {profile && (
              <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-gold-seal/65 bg-gradient-to-b from-moon-cream/35 via-night-mist/35 to-night-deep/60 p-0.5">
                <img
                  src={`${getStandeeArtBase(profile.avatarStandee - 1)}-320.webp`}
                  srcSet={buildResponsiveSrcSet(
                    getStandeeArtBase(profile.avatarStandee - 1),
                  )}
                  sizes="56px"
                  alt=""
                  className="h-full w-full rounded-lg object-contain"
                />
              </div>
            )}
            <div>
              <p className="text-[0.65rem] font-semibold uppercase tracking-[0.2em] text-gold-bright">
                {isOwnProfile ? 'Your Shinobi Profile' : 'Shinobi Profile'}
              </p>
              <h2 className="font-brush text-2xl text-moon-cream">
                {profile?.displayName ?? (loading ? 'Loading…' : 'Profile')}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isOwnProfile && (
              <button
                type="button"
                onClick={handleSignOut}
                className="btn-tab px-2.5 py-1.5 text-xs text-rose-200"
              >
                Sign Out
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="btn-tab px-3 py-1.5 text-xs"
            >
              Close
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="relative flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {loading && (
            <p className="py-8 text-center text-sm text-moon-muted">
              Loading profile and match statistics…
            </p>
          )}

          {error && (
            <div className="rounded-xl border border-seal-crimson/70 bg-seal-crimson/25 px-3.5 py-2.5 text-xs text-moon-cream">
              {error}
            </div>
          )}

          {profile && stats && (
            <>
              {/* Overview stats */}
              <section className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-widest text-gold-bright">
                  Career Record
                </h3>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                  <div className="paper-panel-subtle rounded-xl border border-night-rim/45 p-3 text-center">
                    <p className="text-[0.65rem] uppercase tracking-wider text-moon-dim">
                      Games
                    </p>
                    <p className="mt-0.5 font-mono text-2xl font-bold text-moon-cream">
                      {stats.gamesPlayed}
                    </p>
                  </div>
                  <div className="paper-panel-subtle rounded-xl border border-night-rim/45 p-3 text-center">
                    <p className="text-[0.65rem] uppercase tracking-wider text-moon-dim">
                      Wins
                    </p>
                    <p className="mt-0.5 font-mono text-2xl font-bold text-gold-bright">
                      {stats.wins}
                    </p>
                  </div>
                  <div className="paper-panel-subtle rounded-xl border border-night-rim/45 p-3 text-center">
                    <p className="text-[0.65rem] uppercase tracking-wider text-moon-dim">
                      Win Rate
                    </p>
                    <p className="mt-0.5 font-mono text-2xl font-bold text-moon-cream">
                      {stats.winRate}%
                    </p>
                  </div>
                  <div className="paper-panel-subtle rounded-xl border border-night-rim/45 p-3 text-center">
                    <p className="text-[0.65rem] uppercase tracking-wider text-moon-dim">
                      Survived
                    </p>
                    <p className="mt-0.5 font-mono text-2xl font-bold text-moon-cream">
                      {stats.roundsSurvived}
                    </p>
                    <p className="text-[0.62rem] text-moon-dim">
                      {survivalRate}% of {stats.roundsPlayed} rds
                    </p>
                  </div>
                  <div className="paper-panel-subtle col-span-2 rounded-xl border border-night-rim/45 p-3 text-center sm:col-span-1">
                    <p className="text-[0.65rem] uppercase tracking-wider text-moon-dim">
                      Kills
                    </p>
                    <p className="mt-0.5 font-mono text-2xl font-bold text-rose-200">
                      {stats.kills}
                    </p>
                  </div>
                </div>
              </section>

              {/* House stats */}
              <section className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-widest text-gold-bright">
                  House Allegiance (Rounds & Round Wins)
                </h3>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <div className="paper-panel-subtle flex items-center justify-between rounded-xl border border-house-lotus/55 px-3.5 py-2.5">
                    <div className="flex items-center gap-2">
                      <HouseIcon house="LOTUS" className="h-5 w-5 text-rose-200" />
                      <div>
                        <p className="text-xs font-bold text-moon-cream">House Lotus</p>
                        <p className="text-[0.68rem] text-moon-dim">
                          {stats.lotusRounds} rounds
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-sm font-bold text-gold-bright">
                      {stats.lotusWins}W
                    </span>
                  </div>

                  <div className="paper-panel-subtle flex items-center justify-between rounded-xl border border-house-crane/55 px-3.5 py-2.5">
                    <div className="flex items-center gap-2">
                      <HouseIcon house="CRANE" className="h-5 w-5 text-sky-200" />
                      <div>
                        <p className="text-xs font-bold text-moon-cream">House Crane</p>
                        <p className="text-[0.68rem] text-moon-dim">
                          {stats.craneRounds} rounds
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-sm font-bold text-gold-bright">
                      {stats.craneWins}W
                    </span>
                  </div>

                  <div className="paper-panel-subtle flex items-center justify-between rounded-xl border border-house-ronin/55 px-3.5 py-2.5">
                    <div className="flex items-center gap-2">
                      <HouseIcon house="RONIN" className="h-5 w-5 text-gold-bright" />
                      <div>
                        <p className="text-xs font-bold text-moon-cream">Ronin</p>
                        <p className="text-[0.68rem] text-moon-dim">
                          {stats.roninRounds} rounds
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-sm font-bold text-gold-bright">
                      {stats.roninWins}W
                    </span>
                  </div>
                </div>
              </section>

              {/* Most-played cards */}
              <section className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-widest text-gold-bright">
                  Most-Played Ninja Cards
                </h3>
                {stats.mostPlayedCards.length === 0 ? (
                  <p className="paper-panel-subtle rounded-xl border border-night-rim/40 px-3.5 py-3 text-xs text-moon-dim">
                    Finish a match while signed in to record your signature cards.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {stats.mostPlayedCards.map((card) => (
                      <div
                        key={card.kind}
                        className="paper-panel-subtle flex items-center gap-2 rounded-lg border border-night-rim/55 px-3 py-1.5 text-xs"
                      >
                        <span className="font-semibold text-moon-cream">
                          {cardKindLabel(card.kind)}
                        </span>
                        <span className="rounded bg-gold-seal/20 px-1.5 py-0.5 font-mono text-[0.68rem] font-bold text-gold-bright">
                          ×{card.count}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Edit own profile */}
              {isOwnProfile && (
                <section className="space-y-3 border-t border-night-rim/45 pt-4">
                  <h3 className="text-xs font-bold uppercase tracking-widest text-gold-bright">
                    Customize Profile
                  </h3>
                  <form onSubmit={handleSaveProfile} className="space-y-3">
                    <label className="block">
                      <span className="text-xs font-semibold text-moon-muted">
                        Public Display Name
                      </span>
                      <input
                        type="text"
                        value={editDisplayName}
                        onChange={(e) => setEditDisplayName(e.target.value)}
                        maxLength={32}
                        required
                        className="paper-input mt-1 w-full px-3 py-2 text-sm"
                      />
                    </label>

                    <div>
                      <span className="text-xs font-semibold text-moon-muted">
                        Choose Your Standee Avatar
                      </span>
                      <div className="mt-2 grid grid-cols-6 gap-2 sm:grid-cols-11">
                        {STANDEE_OPTIONS.map((standeeNum) => {
                          const selected = editAvatar === standeeNum;
                          return (
                            <button
                              key={standeeNum}
                              type="button"
                              onClick={() => setEditAvatar(standeeNum)}
                              aria-label={`Select standee ${standeeNum}`}
                              aria-pressed={selected}
                              className={`relative aspect-[3/4] overflow-hidden rounded-lg border-2 bg-gradient-to-b from-moon-cream/30 via-night-mist/35 to-night-deep/65 p-0.5 transition ${
                                selected
                                  ? 'border-gold-bright ring-2 ring-gold-bright/45'
                                  : 'border-night-rim/50 opacity-85 hover:opacity-100'
                              }`}
                            >
                              <img
                                src={`${getStandeeArtBase(standeeNum - 1)}-320.webp`}
                                alt=""
                                className="h-full w-full rounded object-contain"
                              />
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="submit"
                        disabled={saving}
                        className="btn-seal px-4 py-2 text-xs"
                      >
                        {saving ? 'Saving…' : 'Save Profile'}
                      </button>
                      {saveMessage && (
                        <span className="text-xs font-semibold text-emerald-300">
                          {saveMessage}
                        </span>
                      )}
                    </div>
                  </form>
                </section>
              )}

              {/* Admin-only password reset */}
              {isOwnProfile && currentUser?.isAdmin && (
                <section className="space-y-3 rounded-xl border border-gold-seal/55 bg-night-deep/70 p-4">
                  <div>
                    <p className="text-[0.65rem] font-bold uppercase tracking-[0.2em] text-gold-bright">
                      Admin Controls
                    </p>
                    <h3 className="mt-0.5 text-sm font-bold text-moon-cream">
                      Reset a Player&apos;s Password
                    </h3>
                    <p className="text-[0.7rem] text-moon-dim">
                      Updates the target account&apos;s password and signs out all of their active sessions.
                    </p>
                  </div>
                  <form
                    onSubmit={handleAdminReset}
                    className="grid grid-cols-1 gap-2 sm:grid-cols-3"
                  >
                    <input
                      type="text"
                      value={resetTarget}
                      onChange={(e) => setResetTarget(e.target.value)}
                      placeholder="Target username"
                      required
                      className="paper-input px-3 py-2 text-xs"
                    />
                    <input
                      type="password"
                      value={resetPassword}
                      onChange={(e) => setResetPassword(e.target.value)}
                      placeholder="New password (8+ chars)"
                      required
                      className="paper-input px-3 py-2 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={resetting}
                      className="btn-tab btn-tab-gold px-3 py-2 text-xs"
                    >
                      {resetting ? 'Resetting…' : 'Reset Password'}
                    </button>
                  </form>
                  {resetFeedback && (
                    <p
                      className={`text-xs font-semibold ${
                        resetFeedback.ok ? 'text-emerald-300' : 'text-rose-200'
                      }`}
                    >
                      {resetFeedback.text}
                    </p>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
