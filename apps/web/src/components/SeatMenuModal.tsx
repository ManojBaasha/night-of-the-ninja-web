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
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3 backdrop-blur-sm sm:items-center"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md space-y-4 rounded-2xl border border-stone-700 bg-stone-950 p-4 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-stone-800 pb-3">
          <div>
            <h2 className="text-sm font-bold text-amber-200">
              Seat & Device Transfer
            </h2>
            <p className="text-[0.7rem] text-stone-400">
              Room {roomCode} · Private device controls
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1 text-xs font-semibold text-stone-200 hover:bg-stone-800"
          >
            Close
          </button>
        </div>

        {/* Private Rejoin Code for currently seated player */}
        {playerId && rejoinCode && (
          <section className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-950/20 p-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                Your Private Rejoin Code
              </h3>
              <button
                type="button"
                onClick={() => setRevealed((r) => !r)}
                className="text-[0.7rem] font-semibold text-amber-200 underline"
              >
                {revealed ? 'Hide' : 'Reveal'}
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg bg-black/50 px-3 py-2">
              <span
                data-testid="private-rejoin-code"
                className="font-mono text-lg font-black tracking-[0.2em] text-stone-100"
              >
                {revealed ? formatCode(rejoinCode) : '•••-•••'}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="rounded-md border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 text-[0.7rem] font-semibold text-amber-200 hover:bg-amber-500/25"
              >
                {copied ? 'Copied!' : 'Copy'}
              </button>
            </div>
            <p className="text-[0.7rem] text-stone-400">
              Keep this secret! Enter it on another phone or laptop to take over
              your seat (this device will be disconnected automatically).
            </p>
          </section>
        )}

        {/* Take over a seat with a rejoin code (shown to spectators/guests) */}
        {!playerId && (
          <form
            onSubmit={handleClaim}
            className="space-y-2 rounded-xl border border-stone-800 bg-stone-900/70 p-3"
          >
            <h3 className="text-xs font-bold uppercase tracking-wider text-stone-200">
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
                className="flex-1 rounded-lg border border-stone-700 bg-stone-950 px-3 py-2 font-mono text-sm font-bold uppercase tracking-widest text-amber-200 placeholder:text-stone-600 focus:border-amber-400 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-stone-950 hover:bg-amber-400"
              >
                Rejoin
              </button>
            </div>
            <p className="text-[0.7rem] text-stone-400">
              Or ask the host to reassign your disconnected seat to this device.
            </p>
          </form>
        )}

        {/* Host-only: Reassign a disconnected seat to a waiting new connection */}
        {isHost && (
          <section className="space-y-2.5 rounded-xl border border-stone-800 bg-stone-900/70 p-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-sky-300">
              Host · Reassign Disconnected Seat
            </h3>
            {disconnectedSeats.length === 0 ? (
              <p className="text-xs text-stone-400">
                All seated players are currently connected.
              </p>
            ) : waitingGuests.length === 0 ? (
              <p className="text-xs text-stone-400">
                {disconnectedSeats.length} seat(s) disconnected. Have the player
                open the room link on their new device first so it appears here.
              </p>
            ) : (
              <div className="space-y-2">
                <label className="block text-[0.7rem] text-stone-300">
                  Disconnected Seat
                  <select
                    value={effectiveSeatId}
                    onChange={(e) => setSelectedSeatId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-xs text-stone-100"
                  >
                    {disconnectedSeats.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} (Seat #{p.seat + 1})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-[0.7rem] text-stone-300">
                  New Connected Device
                  <select
                    value={effectiveGuestId}
                    onChange={(e) => setSelectedGuestId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-xs text-stone-100"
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
                  className="w-full rounded-lg bg-sky-500 px-3 py-2 text-xs font-bold text-stone-950 hover:bg-sky-400 disabled:opacity-40"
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
