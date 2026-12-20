import { useState } from 'react';
import type { AuthUser } from '@notn/shared';
import { ApiError, loginAccount, signupAccount } from '../lib/api.js';

interface AuthModalProps {
  open: boolean;
  initialMode?: 'login' | 'signup';
  onClose: () => void;
  onAuthenticated: (user: AuthUser) => void;
}

export function AuthModal({
  open,
  initialMode = 'login',
  onClose,
  onAuthenticated,
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const user =
        mode === 'signup'
          ? await signupAccount(username, password)
          : await loginAccount(username, password);
      setUsername('');
      setPassword('');
      onAuthenticated(user);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Could not reach the server. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-night-deep/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'signup' ? 'Create Account' : 'Sign In'}
      data-testid="auth-modal"
    >
      <div className="paper-panel paper-deckled relative w-full max-w-md space-y-4 overflow-hidden rounded-2xl border p-5 sm:p-6">
        <div className="relative flex items-start justify-between gap-3">
          <div>
            <p className="text-[0.68rem] font-semibold uppercase tracking-[0.2em] text-gold-bright">
              Clan Ledger
            </p>
            <h2 className="font-brush mt-0.5 text-2xl text-moon-cream">
              {mode === 'signup' ? 'Create Account' : 'Sign In'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-tab px-2.5 py-1 text-xs"
            aria-label="Close sign in dialog"
          >
            Close
          </button>
        </div>

        {/* Mode switch */}
        <div className="relative flex gap-2 rounded-xl border border-night-rim/55 bg-night-deep/65 p-1">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`flex-1 rounded-lg px-3 py-2 text-xs font-bold transition ${
              mode === 'login'
                ? 'bg-gold-seal text-night-deep shadow-sm'
                : 'text-moon-muted hover:text-moon-cream'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError(null);
            }}
            className={`flex-1 rounded-lg px-3 py-2 text-xs font-bold transition ${
              mode === 'signup'
                ? 'bg-gold-seal text-night-deep shadow-sm'
                : 'text-moon-muted hover:text-moon-cream'
            }`}
          >
            Sign Up
          </button>
        </div>

        <form onSubmit={handleSubmit} className="relative space-y-3">
          <label className="block">
            <span className="text-xs font-semibold uppercase tracking-wider text-moon-muted">
              Username
            </span>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              maxLength={24}
              required
              placeholder="letters, numbers, _ or -"
              className="paper-input mt-1 w-full px-3.5 py-2.5 text-sm"
            />
          </label>

          <label className="block">
            <span className="text-xs font-semibold uppercase tracking-wider text-moon-muted">
              Password
            </span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              maxLength={128}
              required
              placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'}
              className="paper-input mt-1 w-full px-3.5 py-2.5 text-sm"
            />
          </label>

          <p className="text-[0.72rem] leading-relaxed text-moon-dim">
            {mode === 'signup'
              ? 'No email needed. Your login username stays private — choose your public display name and standee in your profile.'
              : 'Signing in links your stats and lets you reclaim your seat automatically if you switch devices mid-game.'}
          </p>

          {error && (
            <div className="rounded-lg border border-seal-crimson/70 bg-seal-crimson/25 px-3 py-2 text-xs text-moon-cream">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="btn-seal w-full px-4 py-2.5 text-sm"
          >
            {submitting
              ? mode === 'signup'
                ? 'Creating Account…'
                : 'Signing In…'
              : mode === 'signup'
                ? 'Create Account'
                : 'Sign In'}
          </button>
        </form>

        <div className="relative border-t border-night-rim/45 pt-3 text-center">
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-semibold text-moon-muted underline decoration-night-rim underline-offset-4 transition hover:text-gold-bright"
          >
            Continue playing as Guest
          </button>
        </div>
      </div>
    </div>
  );
}
