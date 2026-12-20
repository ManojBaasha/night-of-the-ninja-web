import { useState } from 'react';
import type { PublicPlayerView, WaitingGuestInfo } from '@notn/shared';

interface SeatMenuModalProps {
  open: boolean;
  onClose: () => void;
  roomCode: string;
  playerId: string | null;
  isHost: boolean;
  rejoinCode: string | null;
  players: PublicPlayerView[];
  waitingGuests: WaitingGuestInfo[];
  onClaimWithRejoinCode: (code: string) => void;
  onReassignSeat: (targetPlayerId: string, targetConnectionId: string) => void;
}

function formatCode(code: string): string {
  const clean = code.replace(/[^A-Z0-9]/gi, '').toUpperCase();
  return clean.length === 6 ? `${clean.slice(0, 3)}-${clean.slice(3)}` : clean;
}

export function SeatMenuModal({
  open,
  onClose,
  roomCode,
  playerId,
  isHost,
  rejoinCode,
  players,
  waitingGuests,
  onClaimWithRejoinCode,
  onReassignSeat,
}: SeatMenuModalProps) {
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [inputCode, setInputCode] = useState('');
  const [selectedSeatId, setSelectedSeatId] = useState<string>('');
  const [selectedGuestId, setSelectedGuestId] = useState<string>('');

  if (!open) return null;

  const disconnectedSeats = players.filter((p) => !p.connected);
  const effectiveSeatId = selectedSeatId || disconnectedSeats[0]?.id || '';
  const effectiveGuestId = selectedGuestId || waitingGuests[0]?.connectionId || '';

  const handleCopy = async () => {
    if (!rejoinCode) return;
    try {
      await navigator.clipboard.writeText(formatCode(rejoinCode));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be unavailable over plain HTTP LAN
    }
  };

  const handleClaim = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = inputCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean.length < 4) return;
    onClaimWithRejoinCode(clean);
    setInputCode('');
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Seat & Rejoin Menu"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-night-deep/80 p-3 backdrop-blur-sm sm:items-center"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="paper-panel paper-deckled w-full max-w-md space-y-4 overflow-hidden rounded-2xl border p-4"
      >
        <div className="relative flex items-center justify-between border-b border-night-rim/50 pb-3">
          <div>
            <h2 className="font-brush text-base text-gold-bright">
              Seat & Device Transfer
            </h2>
            <p className="text-[0.7rem] text-moon-dim">
              Room {roomCode} · Private device controls
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-tab px-2.5 py-1 text-xs"
          >
            Close
          </button>
        </div>

        {/* Private Rejoin Code for currently seated player */}
        {playerId && rejoinCode && (
          <section className="paper-sheet relative space-y-2 rounded-xl border border-gold-seal/45 p-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-gold-bright">
                Your Private Rejoin Code
              </h3>
              <button
                type="button"
                onClick={() => setRevealed((r) => !r)}
                className="text-[0.7rem] font-semibold text-gold-bright underline underline-offset-2"
              >
                {revealed ? 'Hide' : 'Reveal'}
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-night-rim/45 bg-night-deep/75 px-3 py-2">
              <span
                data-testid="private-rejoin-code"
                className="font-mono text-lg font-black tracking-[0.2em] text-moon-cream"
              >
                {revealed ? formatCode(rejoinCode) : '•••-•••'}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="btn-tab btn-tab-gold px-2.5 py-1 text-[0.7rem]"
              >
                {copied ? 'Copied!' : 'Copy'}
              </button>
            </div>
            <p className="text-[0.7rem] text-moon-muted">
              Keep this secret! Enter it on another phone or laptop to take over
              your seat (this device will be disconnected automatically).
            </p>
          </section>
        )}

        {/* Take over a seat with a rejoin code (shown to spectators/guests) */}
        {!playerId && (
          <form
            onSubmit={handleClaim}
            className="paper-sheet relative space-y-2 rounded-xl border border-night-rim/55 p-3"
          >
            <h3 className="text-xs font-bold uppercase tracking-wider text-moon-cream">
              Claim Your Seat With Rejoin Code
            </h3>
            <div className="flex gap-2">
              <input
                type="text"
                value={inputCode}
                onChange={(e) =>
                  setInputCode(
                    e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''),
                  )
                }
                maxLength={7}
                placeholder="ABC-234"
                className="paper-input flex-1 px-3 py-2 font-mono text-sm font-bold uppercase tracking-widest text-gold-bright"
              />
              <button
                type="submit"
                className="btn-seal px-3.5 py-2 text-xs"
              >
                Rejoin
              </button>
            </div>
            <p className="text-[0.7rem] text-moon-muted">
              Or ask the host to reassign your disconnected seat to this device.
            </p>
          </form>
        )}

        {/* Host-only: Reassign a disconnected seat to a waiting new connection */}
        {isHost && (
          <section className="paper-sheet relative space-y-2.5 rounded-xl border border-night-rim/55 p-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-gold-bright">
              Host · Reassign Disconnected Seat
            </h3>
            {disconnectedSeats.length === 0 ? (
              <p className="text-xs text-moon-muted">
                All seated players are currently connected.
              </p>
            ) : waitingGuests.length === 0 ? (
              <p className="text-xs text-moon-muted">
                {disconnectedSeats.length} seat(s) disconnected. Have the player
                open the room link on their new device first so it appears here.
              </p>
            ) : (
              <div className="space-y-2">
                <label className="block text-[0.7rem] text-moon-muted">
                  Disconnected Seat
                  <select
                    value={effectiveSeatId}
                    onChange={(e) => setSelectedSeatId(e.target.value)}
                    className="paper-input mt-1 w-full px-2.5 py-1.5 text-xs"
                  >
                    {disconnectedSeats.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} (Seat #{p.seat + 1})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-[0.7rem] text-moon-muted">
                  New Connected Device
                  <select
                    value={effectiveGuestId}
                    onChange={(e) => setSelectedGuestId(e.target.value)}
                    className="paper-input mt-1 w-full px-2.5 py-1.5 text-xs"
                  >
                    {waitingGuests.map((g) => (
                      <option key={g.connectionId} value={g.connectionId}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </label>

                <button
                  type="button"
                  disabled={!effectiveSeatId || !effectiveGuestId}
                  onClick={() => {
                    onReassignSeat(effectiveSeatId, effectiveGuestId);
                    onClose();
                  }}
                  className="btn-seal w-full px-3 py-2 text-xs"
                >
                  Reassign Seat to Device
                </button>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
