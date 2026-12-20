import { useState } from 'react';
import type { GameAction, PlayerGameView } from '@notn/shared';
import { buildJoinLink } from '../lib/session.js';
import { buildResponsiveSrcSet, getStandeeArtBase } from '../lib/theme.js';
import { TableBackground } from './TableBackground.js';

interface LobbyScreenProps {
  view: PlayerGameView;
  playerId: string | null;
  error: string | null;
  muted: boolean;
  onToggleMute: () => void;
  onAction: (action: GameAction) => void;
  onOpenGuidebook: () => void;
  onOpenSeatMenu: () => void;
  onLeaveHome: () => void;
}

export function LobbyScreen({
  view,
  playerId,
  error,
  muted,
  onToggleMute,
  onAction,
  onOpenGuidebook,
  onOpenSeatMenu,
  onLeaveHome,
}: LobbyScreenProps) {
  const [copied, setCopied] = useState(false);
  const isHost = playerId !== null && view.hostId === playerId;
  const canStart = view.players.length >= 4 && view.players.length <= 11;
  const joinLink = buildJoinLink(view.roomCode);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(joinLink);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be blocked on plain HTTP LAN
    }
  };

  return (
    <div className="safe-shell relative flex flex-col items-center justify-center px-4 py-6">
      <TableBackground mood="night" />

      <div className="paper-panel paper-deckled relative z-10 w-full max-w-xl space-y-5 overflow-hidden rounded-2xl border p-5 backdrop-blur-md">
        {/* Room code & link */}
        <div className="relative flex flex-wrap items-center justify-between gap-3 border-b border-night-rim/45 pb-4">
          <div>
            <p className="text-[0.68rem] font-semibold uppercase tracking-widest text-moon-dim">
              Room Code
            </p>
            <div className="font-brush text-4xl tracking-[0.18em] text-gold-bright">
              {view.roomCode}
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={handleCopy}
              className="btn-tab btn-tab-gold px-3 py-2 text-xs"
            >
              {copied ? 'Link Copied!' : 'Copy Link'}
            </button>
            <button
              type="button"
              onClick={onOpenSeatMenu}
              className="btn-tab px-2.5 py-2 text-xs"
            >
              Seat Code
            </button>
            <button
              type="button"
              onClick={onOpenGuidebook}
              className="btn-tab px-2.5 py-2 text-xs"
            >
              Rulebook
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? 'Unmute sound' : 'Mute sound'}
              className="btn-tab px-2.5 py-2 text-xs"
            >
              {muted ? 'Muted' : 'Sound'}
            </button>
          </div>
        </div>

        <div className="relative rounded-lg border border-night-rim/45 bg-night-deep/65 px-3 py-2 text-[0.7rem] text-moon-dim break-all">
          Share link: <span className="text-moon-cream">{joinLink}</span>
        </div>

        {error && (
          <div className="relative rounded-lg border border-seal-crimson/70 bg-seal-crimson/25 px-3 py-2 text-xs text-moon-cream">
            {error}
          </div>
        )}

        {/* Seated players with their standees */}
        <div className="relative">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="font-bold uppercase tracking-wider text-moon-cream">
              Shinobi Seated ({view.players.length}/11)
            </span>
            <span className="text-moon-muted">
              {view.players.length < 4
                ? `Need ${4 - view.players.length} more to start`
                : view.players.length % 2 === 1
                  ? 'Odd count · Ronin active'
                  : 'Even count · Lotus vs. Crane'}
            </span>
          </div>

          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {view.players.map((p) => {
              const standeeBase = getStandeeArtBase(p.seat);
              return (
                <li
                  key={p.id}
                  className="paper-sheet flex items-center justify-between rounded-xl border border-night-rim/60 px-2.5 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <div className="flex h-10 w-10 shrink-0 items-end justify-center overflow-hidden rounded-lg border border-gold-seal/35 bg-gradient-to-b from-moon-cream/30 via-night-mist/30 to-night-deep/55 p-0.5">
                      <img
                        src={`${standeeBase}-320.webp`}
                        srcSet={buildResponsiveSrcSet(standeeBase)}
                        sizes="48px"
                        alt=""
                        className="h-full w-full object-contain drop-shadow"
                      />
                    </div>
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        p.connected ? 'bg-emerald-400' : 'bg-moon-dim/60'
                      }`}
                    />
                    <span className="truncate text-sm font-semibold text-moon-cream">
                      {p.name}
                    </span>
                    {p.id === view.hostId && (
                      <span className="rounded border border-gold-seal/50 bg-gold-seal/20 px-1.5 py-0.5 text-[0.62rem] font-bold text-gold-bright">
                        Host
                      </span>
                    )}
                    {p.id === playerId && (
                      <span className="rounded border border-night-rim bg-night-mist/70 px-1.5 py-0.5 text-[0.62rem] font-semibold text-moon-cream">
                        You
                      </span>
                    )}
                  </div>

                  {isHost && p.id !== playerId && (
                    <button
                      type="button"
                      onClick={() =>
                        onAction({
                          type: 'KICK_PLAYER',
                          playerId: playerId!,
                          targetPlayerId: p.id,
                        })
                      }
                      className="btn-seal-crimson px-2 py-1 text-[0.65rem]"
                    >
                      Kick
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        {/* Footer controls */}
        <div className="relative flex flex-wrap items-center justify-between gap-2 border-t border-night-rim/45 pt-4">
          <button
            type="button"
            onClick={() => {
              if (playerId) {
                onAction({ type: 'LEAVE_PLAYER', playerId });
              }
              onLeaveHome();
            }}
            className="btn-tab px-3 py-2 text-xs"
          >
            Leave Lobby
          </button>

          {isHost ? (
            <button
              type="button"
              disabled={!canStart}
              onClick={() =>
                onAction({
                  type: 'START_GAME',
                  playerId: playerId!,
                  stepId: view.stepId,
                })
              }
              className="btn-seal px-5 py-2.5 text-sm"
            >
              Start Game
            </button>
          ) : (
            <span className="text-xs text-moon-muted">
              Waiting for host to start…
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
