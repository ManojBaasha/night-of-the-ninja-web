import { useState } from 'react';
import { TableBackground } from './TableBackground.js';

interface HomeScreenProps {
  initialName: string;
  initialRoomCode?: string;
  onEnterRoom: (roomCode: string, name: string, rejoinCode?: string) => void;
  onOpenGuidebook: () => void;
}

export function HomeScreen({
  initialName,
  initialRoomCode = '',
  onEnterRoom,
  onOpenGuidebook,
}: HomeScreenProps) {
  const [name, setName] = useState(initialName);
  const [roomCode, setRoomCode] = useState(initialRoomCode);
  const [showRejoin, setShowRejoin] = useState(false);
  const [rejoinCode, setRejoinCode] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Enter your display name first.');
      return;
    }
    setError(null);
    setCreating(true);
    try {
      const res = await fetch('/api/rooms', { method: 'POST' });
      if (!res.ok) throw new Error('Could not create room.');
      const data = (await res.json()) as { roomCode: string };
      onEnterRoom(data.roomCode, trimmed);
    } catch {
      setError('Could not reach the game server. Make sure wrangler dev is running.');
    } finally {
      setCreating(false);
    }
  };

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    const cleanCode = roomCode.trim().toUpperCase().replace(/[^A-Z]/g, '');
    if (!trimmed) {
      setError('Enter your display name first.');
      return;
    }
    if (cleanCode.length !== 4) {
      setError('Enter a valid 4-letter room code.');
      return;
    }
    setError(null);
    onEnterRoom(cleanCode, trimmed);
  };

  const handleRejoin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanRoom = roomCode.trim().toUpperCase().replace(/[^A-Z]/g, '');
    const cleanRejoin = rejoinCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleanRoom.length !== 4) {
      setError('Enter the 4-letter room code above first.');
      return;
    }
    if (cleanRejoin.length < 4) {
      setError('Enter your 6-character private rejoin code.');
      return;
    }
    setError(null);
    onEnterRoom(cleanRoom, name.trim() || 'Player', cleanRejoin);
  };

  return (
    <div className="safe-shell relative flex flex-col items-center justify-center px-4 py-8">
      <TableBackground />

      <div className="w-full max-w-md space-y-6 rounded-2xl border border-stone-700/80 bg-stone-950/90 p-6 shadow-2xl backdrop-blur-md">
        <div className="text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-amber-400">
            4–11 Players · Social Deduction
          </p>
          <h1 className="mt-1 text-3xl font-black tracking-tight text-stone-50">
            Night of the Ninja
          </h1>
          <p className="mt-1 text-xs text-stone-400">
            House Lotus vs. House Crane · First to 10 Honor wins
          </p>
        </div>

        <div className="space-y-3">
          <label className="block">
            <span className="text-xs font-semibold uppercase tracking-wider text-stone-300">
              Your Name
            </span>
            <input
              type="text"
              value={name}
              maxLength={32}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Kenji"
              className="mt-1 w-full rounded-xl border border-stone-700 bg-stone-900 px-3.5 py-2.5 text-sm text-stone-100 placeholder:text-stone-500 focus:border-amber-400 focus:outline-none"
            />
          </label>

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          <button
            type="button"
            disabled={creating}
            onClick={handleCreate}
            className="w-full rounded-xl bg-amber-500 px-4 py-3 text-sm font-bold text-stone-950 shadow-lg transition hover:bg-amber-400 disabled:opacity-50"
          >
            {creating ? 'Creating Room…' : 'Create New Room'}
          </button>
        </div>

        <div className="relative flex items-center py-1">
          <div className="flex-1 border-t border-stone-800" />
          <span className="px-3 text-[0.68rem] uppercase tracking-widest text-stone-500">
            or join with code
          </span>
          <div className="flex-1 border-t border-stone-800" />
        </div>

        <form onSubmit={handleJoin} className="flex gap-2">
          <input
            type="text"
            value={roomCode}
            maxLength={4}
            onChange={(e) =>
              setRoomCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))
            }
            placeholder="ABCD"
            aria-label="4-letter room code"
            className="w-28 rounded-xl border border-stone-700 bg-stone-900 px-3 py-2.5 text-center font-mono text-base font-bold uppercase tracking-[0.25em] text-amber-200 placeholder:text-stone-600 focus:border-amber-400 focus:outline-none"
          />
          <button
            type="submit"
            className="flex-1 rounded-xl border border-stone-600 bg-stone-800 px-4 py-2.5 text-sm font-bold text-stone-100 transition hover:bg-stone-700"
          >
            Join Room
          </button>
        </form>

        <div className="space-y-2 pt-1 text-center">
          <button
            type="button"
            onClick={() => setShowRejoin((v) => !v)}
            className="text-xs font-semibold text-stone-400 underline hover:text-amber-300"
          >
            {showRejoin ? 'Hide rejoin code form' : 'Switching devices? Rejoin with seat code'}
          </button>

          {showRejoin && (
            <form onSubmit={handleRejoin} className="flex gap-2 pt-1">
              <input
                type="text"
                value={rejoinCode}
                maxLength={7}
                onChange={(e) =>
                  setRejoinCode(
                    e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''),
                  )
                }
                placeholder="Rejoin: ABC-234"
                aria-label="Private rejoin code"
                className="flex-1 rounded-xl border border-stone-700 bg-stone-900 px-3 py-2 font-mono text-xs font-bold uppercase tracking-widest text-amber-200 placeholder:text-stone-600 focus:border-amber-400 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-bold text-stone-950 hover:bg-sky-400"
              >
                Take Seat
              </button>
            </form>
          )}
        </div>

        <div className="flex justify-center pt-1">
          <button
            type="button"
            onClick={onOpenGuidebook}
            className="rounded-lg border border-stone-700 bg-stone-900/80 px-3.5 py-2 text-xs font-semibold text-amber-200 hover:bg-stone-800"
          >
            Open Guidebook & Rules
          </button>
        </div>
      </div>
    </div>
  );
}
