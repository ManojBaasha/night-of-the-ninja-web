import { useState } from 'react';
import { GameTable } from './components/GameTable.js';
import { GuidebookModal } from './components/GuidebookModal.js';
import { HomeScreen } from './components/HomeScreen.js';
import { LobbyScreen } from './components/LobbyScreen.js';
import { SeatMenuModal } from './components/SeatMenuModal.js';
import { useGameRoom } from './hooks/useGameRoom.js';
import { getDemoFixture } from './lib/demo-views.js';
import {
  getDemoScreenFromUrl,
  getRoomCodeFromUrl,
  getSavedPlayerName,
  savePlayerName,
  setRoomCodeInUrl,
} from './lib/session.js';

export function App() {
  const demoScreen = getDemoScreenFromUrl();
  const demoFixture = demoScreen ? getDemoFixture(demoScreen) : null;

  const [playerName, setPlayerName] = useState<string>(() => getSavedPlayerName());
  const [roomCode, setRoomCode] = useState<string | null>(() => {
    const fromUrl = getRoomCodeFromUrl();
    return fromUrl && getSavedPlayerName() ? fromUrl : null;
  });
  const [initialRejoinCode, setInitialRejoinCode] = useState<string | null>(null);
  const [prefillCode] = useState<string>(() => getRoomCodeFromUrl() ?? '');
  const [guidebookOpen, setGuidebookOpen] = useState<boolean>(
    () => Boolean(demoFixture?.openGuidebook),
  );
  const [seatMenuOpen, setSeatMenuOpen] = useState(false);

  const room = useGameRoom(
    demoFixture ? null : roomCode,
    playerName,
    initialRejoinCode,
  );

  const handleEnterRoom = (code: string, name: string, rejoinCode?: string) => {
    savePlayerName(name);
    setPlayerName(name);
    setInitialRejoinCode(rejoinCode ?? null);
    setRoomCode(code);
    setRoomCodeInUrl(code);
  };

  const handleLeaveHome = () => {
    setRoomCode(null);
    setInitialRejoinCode(null);
    setSeatMenuOpen(false);
    setRoomCodeInUrl(null);
  };

  // Demo mode for visual/Playwright screenshot verification of every screen
  if (demoFixture) {
    return (
      <>
        {demoFixture.view.phase === 'LOBBY' ? (
          <LobbyScreen
            view={demoFixture.view}
            playerId={demoFixture.playerId}
            error={null}
            onAction={() => {}}
            onOpenGuidebook={() => setGuidebookOpen(true)}
            onOpenSeatMenu={() => setSeatMenuOpen(true)}
            onLeaveHome={() => {}}
          />
        ) : (
          <GameTable
            view={demoFixture.view}
            playerId={demoFixture.playerId}
            secondsLeft={demoFixture.view.deadline !== null ? 14 : null}
            error={null}
            onAction={() => {}}
            onOpenGuidebook={() => setGuidebookOpen(true)}
            onOpenSeatMenu={() => setSeatMenuOpen(true)}
            onReturnHome={() => {}}
            initialExplainCard={demoFixture.explainCard ?? null}
          />
        )}
        <GuidebookModal
          open={guidebookOpen}
          onClose={() => setGuidebookOpen(false)}
        />
        <SeatMenuModal
          open={seatMenuOpen}
          onClose={() => setSeatMenuOpen(false)}
          roomCode={demoFixture.view.roomCode}
          playerId={demoFixture.playerId}
          isHost={demoFixture.view.hostId === demoFixture.playerId}
          rejoinCode="K7M4QP"
          players={demoFixture.view.players}
          waitingGuests={[]}
          onClaimWithRejoinCode={() => {}}
          onReassignSeat={() => {}}
        />
      </>
    );
  }

  // Kicked or replaced-by-another-device notice
  if (room.kickedReason || room.replacedReason) {
    return (
      <div className="safe-shell flex flex-col items-center justify-center px-4 text-center">
        <div className="max-w-sm space-y-4 rounded-2xl border border-rose-500/40 bg-stone-950 p-6 shadow-2xl">
          <h1 className="text-lg font-bold text-rose-200">
            {room.kickedReason ? 'Removed from Room' : 'Seat Moved to Another Device'}
          </h1>
          <p className="text-sm text-stone-300">
            {room.kickedReason ?? room.replacedReason}
          </p>
          <button
            type="button"
            onClick={handleLeaveHome}
            className="rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-bold text-stone-950"
          >
            Back to Home
          </button>
        </div>
      </div>
    );
  }

  // Home screen (not in a room yet)
  if (!roomCode) {
    return (
      <>
        <HomeScreen
          initialName={playerName}
          initialRoomCode={prefillCode}
          onEnterRoom={handleEnterRoom}
          onOpenGuidebook={() => setGuidebookOpen(true)}
        />
        <GuidebookModal
          open={guidebookOpen}
          onClose={() => setGuidebookOpen(false)}
        />
      </>
    );
  }

  // Connecting spinner
  if (!room.view) {
    return (
      <div className="safe-shell flex flex-col items-center justify-center gap-3 px-4 text-center">
        <p className="font-mono text-xl font-bold tracking-[0.25em] text-amber-300">
          {roomCode}
        </p>
        <p className="text-sm text-stone-300">
          {room.status === 'connecting'
            ? 'Connecting to room…'
            : 'Reconnecting to room…'}
        </p>
        {room.error && <p className="text-xs text-rose-300">{room.error}</p>}
        <button
          type="button"
          onClick={handleLeaveHome}
          className="rounded-lg border border-stone-700 bg-stone-900 px-3 py-1.5 text-xs text-stone-300"
        >
          Cancel
        </button>
      </div>
    );
  }

  // Lobby or active GameTable
  return (
    <>
      {room.view.phase === 'LOBBY' ? (
        <LobbyScreen
          view={room.view}
          playerId={room.playerId}
          error={room.error}
          onAction={room.sendAction}
          onOpenGuidebook={() => setGuidebookOpen(true)}
          onOpenSeatMenu={() => setSeatMenuOpen(true)}
          onLeaveHome={handleLeaveHome}
        />
      ) : (
        <GameTable
          view={room.view}
          playerId={room.playerId}
          secondsLeft={room.secondsLeft}
          error={room.error}
          onAction={room.sendAction}
          onOpenGuidebook={() => setGuidebookOpen(true)}
          onOpenSeatMenu={() => setSeatMenuOpen(true)}
          onReturnHome={handleLeaveHome}
        />
      )}
      <GuidebookModal
        open={guidebookOpen}
        onClose={() => setGuidebookOpen(false)}
      />
      <SeatMenuModal
        open={seatMenuOpen}
        onClose={() => setSeatMenuOpen(false)}
        roomCode={room.view.roomCode}
        playerId={room.playerId}
        isHost={room.playerId !== null && room.view.hostId === room.playerId}
        rejoinCode={room.rejoinCode}
        players={room.view.players}
        waitingGuests={room.waitingGuests}
        onClaimWithRejoinCode={room.claimSeatWithRejoinCode}
        onReassignSeat={room.reassignSeat}
      />
    </>
  );
}
