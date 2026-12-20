import { useState } from 'react';
import {
  ROOM_SETTINGS_PRESETS,
  type GameAction,
  type PlayerGameView,
  type RoomSettings,
  type RoomSettingsPresetKey,
} from '@notn/shared';
import { buildResponsiveSrcSet, getStandeeArtBase } from '../lib/theme.js';
import { ShurikenTokenIcon } from './PhaseIcon.js';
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

const PRESET_LABELS: Record<RoomSettingsPresetKey, string> = {
  RELAXED: 'Relaxed',
  NORMAL: 'Normal',
  FAST: 'Fast',
};

const TIMER_FIELDS: {
  key: keyof Pick<
    RoomSettings,
    | 'houseViewMs'
    | 'draftPickMs'
    | 'declareMs'
    | 'resolveActionMs'
    | 'reactionMs'
    | 'revealBeatMs'
  >;
  label: string;
  minSec: number;
  maxSec: number;
  decisionStep: boolean;
}[] = [
  { key: 'houseViewMs', label: 'House View', minSec: 3, maxSec: 120, decisionStep: true },
  { key: 'draftPickMs', label: 'Draft Picks', minSec: 5, maxSec: 180, decisionStep: true },
  { key: 'declareMs', label: 'Night Play / Pass', minSec: 5, maxSec: 120, decisionStep: true },
  { key: 'resolveActionMs', label: 'Target Choices', minSec: 5, maxSec: 180, decisionStep: true },
  { key: 'reactionMs', label: 'Reaction Window', minSec: 3, maxSec: 60, decisionStep: true },
  { key: 'revealBeatMs', label: 'Reveal', minSec: 2, maxSec: 60, decisionStep: false },
];

function detectActivePreset(settings: RoomSettings): RoomSettingsPresetKey | 'CUSTOM' {
  if (!settings.timersEnabled) return 'CUSTOM';
  for (const key of ['RELAXED', 'NORMAL', 'FAST'] as const) {
    const p = ROOM_SETTINGS_PRESETS[key];
    if (
      settings.houseViewMs === p.houseViewMs &&
      settings.draftPickMs === p.draftPickMs &&
      settings.declareMs === p.declareMs &&
      settings.resolveActionMs === p.resolveActionMs &&
      settings.reactionMs === p.reactionMs &&
      settings.revealBeatMs === p.revealBeatMs
    ) {
      return key;
    }
  }
  return 'CUSTOM';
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
  const settings = view.settings;
  const activePreset = detectActivePreset(settings);

  const joinLink =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?room=${view.roomCode}`
      : `/?room=${view.roomCode}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(joinLink);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be blocked on plain HTTP LAN
    }
  };

  const updateSettings = (patch: Partial<RoomSettings>) => {
    if (!isHost || !playerId) return;
    onAction({
      type: 'UPDATE_SETTINGS',
      playerId,
      settings: patch,
    });
  };

  const applyPreset = (presetKey: RoomSettingsPresetKey) => {
    updateSettings({ ...ROOM_SETTINGS_PRESETS[presetKey] });
  };

  const handleTimerSecondsChange = (
    key: (typeof TIMER_FIELDS)[number]['key'],
    minSec: number,
    maxSec: number,
    raw: string,
  ) => {
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.max(minSec, Math.min(maxSec, parsed));
    updateSettings({ [key]: clamped * 1_000 });
  };

  const handleHonorChange = (next: number) => {
    const clamped = Math.max(4, Math.min(30, next));
    updateSettings({ winningHonorScore: clamped });
  };

  return (
    <div className="safe-shell relative flex flex-col items-center justify-center px-4 py-6">
      <TableBackground mood="night" />

      <div className="paper-panel paper-deckled relative z-10 w-full max-w-2xl space-y-5 overflow-hidden rounded-2xl border p-5 backdrop-blur-md">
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

        {/* Room Settings (Host editable; read-only for everyone else; locked once game starts) */}
        <section
          data-testid="room-settings-panel"
          className="paper-sheet relative space-y-3 rounded-xl border border-night-rim/60 p-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-night-rim/40 pb-2.5">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-gold-bright">
                Room Settings
              </h2>
              <p className="text-[0.68rem] text-moon-dim">
                {isHost
                  ? 'Shared by all players (no-tell timing). Locks when match starts.'
                  : 'Read-only · Configured by host before match starts.'}
              </p>
            </div>

            {/* Honor to Win */}
            <div className="flex items-center gap-1.5 rounded-lg border border-gold-seal/45 bg-night-deep/65 px-2.5 py-1">
              <ShurikenTokenIcon className="h-3.5 w-3.5" />
              <span className="text-[0.68rem] font-semibold text-moon-muted">
                Honor to Win
              </span>
              {isHost ? (
                <div className="ml-1 flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Decrease Honor to Win"
                    disabled={settings.winningHonorScore <= 4}
                    onClick={() => handleHonorChange(settings.winningHonorScore - 1)}
                    className="btn-tab h-6 w-6 text-xs"
                  >
                    −
                  </button>
                  <span
                    data-testid="setting-winning-honor"
                    className="min-w-6 text-center font-mono text-xs font-extrabold text-gold-bright"
                  >
                    {settings.winningHonorScore}
                  </span>
                  <button
                    type="button"
                    aria-label="Increase Honor to Win"
                    disabled={settings.winningHonorScore >= 30}
                    onClick={() => handleHonorChange(settings.winningHonorScore + 1)}
                    className="btn-tab h-6 w-6 text-xs"
                  >
                    +
                  </button>
                </div>
              ) : (
                <span
                  data-testid="setting-winning-honor"
                  className="ml-1 font-mono text-xs font-extrabold text-gold-bright"
                >
                  {settings.winningHonorScore}
                </span>
              )}
            </div>
          </div>

          {/* Presets & Timers On/Off */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['RELAXED', 'NORMAL', 'FAST'] as const).map((presetKey) => {
                const isActive = activePreset === presetKey;
                return (
                  <button
                    key={presetKey}
                    type="button"
                    disabled={!isHost}
                    onClick={() => applyPreset(presetKey)}
                    className={`px-2.5 py-1 text-[0.7rem] ${
                      isActive ? 'btn-seal' : 'btn-tab'
                    }`}
                  >
                    {PRESET_LABELS[presetKey]}
                  </button>
                );
              })}
              {activePreset === 'CUSTOM' && settings.timersEnabled && (
                <span className="rounded border border-night-rim/60 bg-night-deep/65 px-2 py-1 text-[0.66rem] font-semibold text-moon-muted">
                  Custom
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={!isHost}
              onClick={() => updateSettings({ timersEnabled: !settings.timersEnabled })}
              aria-pressed={!settings.timersEnabled}
              className={`px-2.5 py-1 text-[0.7rem] ${
                settings.timersEnabled ? 'btn-tab btn-tab-gold' : 'btn-seal'
              }`}
            >
              {settings.timersEnabled ? 'Timers: On' : 'Timers: Off'}
            </button>
          </div>

          {/* Per-step timer lengths */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {TIMER_FIELDS.map((field) => {
              const sec = Math.round(settings[field.key] / 1_000);
              const disabledByOff = !settings.timersEnabled && field.decisionStep;
              return (
                <label
                  key={field.key}
                  className={`flex items-center justify-between gap-2 rounded-lg border border-night-rim/45 bg-night-deep/55 px-2.5 py-1.5 text-[0.7rem] ${
                    disabledByOff ? 'opacity-50' : ''
                  }`}
                >
                  <span className="truncate font-medium text-moon-muted">
                    {field.label}
                  </span>
                  {isHost ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <input
                        type="number"
                        min={field.minSec}
                        max={field.maxSec}
                        value={sec}
                        disabled={disabledByOff}
                        onChange={(e) =>
                          handleTimerSecondsChange(
                            field.key,
                            field.minSec,
                            field.maxSec,
                            e.target.value,
                          )
                        }
                        aria-label={`${field.label} seconds`}
                        className="paper-input w-12 px-1.5 py-0.5 text-right font-mono text-xs font-bold text-moon-cream disabled:opacity-60"
                      />
                      <span className="text-[0.65rem] text-moon-dim">s</span>
                    </div>
                  ) : (
                    <span className="shrink-0 font-mono text-xs font-bold text-moon-cream">
                      {disabledByOff ? 'Off' : `${sec}s`}
                    </span>
                  )}
                </label>
              );
            })}
          </div>

          {!settings.timersEnabled && (
            <p className="text-[0.68rem] text-gold-bright">
              Decision timers are off — every step waits for players to lock in (short Reveal & phase beats still auto-advance).
            </p>
          )}
        </section>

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
