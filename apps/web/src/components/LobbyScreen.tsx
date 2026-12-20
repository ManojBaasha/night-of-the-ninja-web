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

      <div className="relative z-10 w-full max-w-xl space-y-5 rounded-2xl border border-amber-300/30 bg-stone-950/84 p-5 shadow-2xl backdrop-blur-md">
        {/* Room code & link */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-800 pb-4">
          <div>
            <p className="text-[0.68rem] font-semibold uppercase tracking-widest text-stone-400">
              Room Code
            </p>
            <div className="font-brush text-4xl tracking-[0.18em] text-amber-300">
              {view.roomCode}
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={handleCopy}
              className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
            >
              {copied ? 'Link Copied!' : 'Copy Link'}
            </button>
            <button
              type="button"
              onClick={onOpenSeatMenu}
              className="rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-2 text-xs font-semibold text-sky-200 hover:bg-stone-800"
            >
              Seat Code
            </button>
            <button
              type="button"
              onClick={onOpenGuidebook}
              className="rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-2 text-xs font-semibold text-stone-200 hover:bg-stone-800"
            >
              Rulebook
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? 'Unmute sound' : 'Mute sound'}
              className="rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-2 text-xs font-semibold text-stone-200 hover:bg-stone-800"
            >
              {muted ? 'Muted' : 'Sound'}
            </button>
          </div>
        </div>

        <div className="rounded-lg bg-stone-900/75 px-3 py-2 text-[0.7rem] text-stone-400 break-all">
          Share link: <span className="text-stone-200">{joinLink}</span>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        {/* Seated players with their standees */}
        <div>
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="font-bold uppercase tracking-wider text-stone-200">
              Shinobi Seated ({view.players.length}/11)
            </span>
            <span className="text-stone-400">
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
                  className="flex items-center justify-between rounded-xl border border-stone-800 bg-stone-900/85 px-2.5 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <div className="flex h-10 w-10 shrink-0 items-end justify-center overflow-hidden rounded-lg border border-amber-200/25 bg-gradient-to-b from-amber-100/30 via-stone-300/15 to-stone-900/50 p-0.5">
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
                        p.connected ? 'bg-emerald-400' : 'bg-stone-500'
                      }`}
                    />
                    <span className="truncate text-sm font-semibold text-stone-100">
                      {p.name}
                    </span>
                    {p.id === view.hostId && (
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[0.62rem] font-bold text-amber-300">
                        Host
                      </span>
                    )}
                    {p.id === playerId && (
                      <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[0.62rem] font-semibold text-sky-200">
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
                      className="rounded-md border border-rose-500/40 bg-rose-950/40 px-2 py-1 text-[0.65rem] font-semibold text-rose-200 hover:bg-rose-900/60"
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
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-800 pt-4">
          <button
            type="button"
            onClick={() => {
              if (playerId) {
                onAction({ type: 'LEAVE_PLAYER', playerId });
              }
              onLeaveHome();
            }}
            className="rounded-lg border border-stone-700 bg-stone-900 px-3 py-2 text-xs font-semibold text-stone-300 hover:bg-stone-800"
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
              className="rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-bold text-stone-950 shadow-lg transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Start Game
            </button>
          ) : (
            <span className="text-xs text-stone-400">
              Waiting for host to start…
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
