import { useEffect, useState } from 'react';
import type { AuthUser } from '@notn/shared';
import { AuthModal } from './components/AuthModal.js';
import { GameTable } from './components/GameTable.js';
import { GuidebookModal } from './components/GuidebookModal.js';
import { HomeScreen } from './components/HomeScreen.js';
import { LeaderboardModal } from './components/LeaderboardModal.js';
import { LobbyScreen } from './components/LobbyScreen.js';
import { ProfileModal } from './components/ProfileModal.js';
import { SeatMenuModal } from './components/SeatMenuModal.js';
import {
  hasSeenTutorial,
  TutorialOverlay,
} from './components/TutorialOverlay.js';
import { useGameRoom } from './hooks/useGameRoom.js';
import { fetchCurrentUser } from './lib/api.js';
import { soundManager } from './lib/audio.js';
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

  const [currentUser, setCurrentUser] = useState<AuthUser | null>(
    () => demoFixture?.demoUser ?? null,
  );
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
  const [tutorialOpen, setTutorialOpen] = useState<boolean>(
    () => Boolean(demoFixture?.openTutorial),
  );
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(
    () => Boolean(demoFixture?.openAuth),
  );
  const [profileModalId, setProfileModalId] = useState<string | null>(
    () => demoFixture?.demoProfile?.id ?? null,
  );
  const [leaderboardOpen, setLeaderboardOpen] = useState<boolean>(
    () => Boolean(demoFixture?.demoLeaderboard),
  );
  const [seatMenuOpen, setSeatMenuOpen] = useState(false);
  const [muted, setMuted] = useState<boolean>(() => soundManager.isMuted());

  // Load authenticated account session (if HttpOnly cookie is present)
  useEffect(() => {
    if (demoFixture) return;
    let cancelled = false;
    fetchCurrentUser().then((user) => {
      if (cancelled || !user) return;
      setCurrentUser(user);
      setPlayerName(user.displayName);
      savePlayerName(user.displayName);
      // If user opened a room share link while logged in on a new device, enter immediately
      const fromUrl = getRoomCodeFromUrl();
      if (fromUrl) {
        setRoomCode((prev) => prev ?? fromUrl);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [demoFixture]);

  const effectivePlayerName = currentUser ? currentUser.displayName : playerName;

  const room = useGameRoom(
    demoFixture ? null : roomCode,
    effectivePlayerName,
    initialRejoinCode,
  );

  // Auto-open the short skippable first-game tutorial the first time a player enters an active round
  useEffect(() => {
    if (demoFixture) return;
    if (room.view && room.view.phase !== 'LOBBY' && !hasSeenTutorial()) {
      setTutorialOpen(true);
    }
  }, [demoFixture, room.view?.phase]);

  const handleToggleMute = () => {
    setMuted(soundManager.toggleMute());
  };

  const handleAuthenticated = (user: AuthUser) => {
    setCurrentUser(user);
    setPlayerName(user.displayName);
    savePlayerName(user.displayName);
  };

  const handleSignedOut = () => {
    setCurrentUser(null);
  };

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
            currentUser={currentUser}
            error={null}
            muted={muted}
            onToggleMute={handleToggleMute}
            onAction={() => {}}
            onOpenGuidebook={() => setGuidebookOpen(true)}
            onOpenSeatMenu={() => setSeatMenuOpen(true)}
            onOpenLeaderboard={() => setLeaderboardOpen(true)}
            onOpenProfile={(id) => setProfileModalId(id)}
            onLeaveHome={() => {}}
          />
        ) : (
          <GameTable
            view={demoFixture.view}
            playerId={demoFixture.playerId}
            secondsLeft={demoFixture.view.deadline !== null ? 14 : null}
            error={null}
            muted={muted}
            onToggleMute={handleToggleMute}
            onAction={() => {}}
            onOpenGuidebook={() => setGuidebookOpen(true)}
            onOpenSeatMenu={() => setSeatMenuOpen(true)}
            onReturnHome={() => {}}
            initialExplainCard={demoFixture.explainCard ?? null}
          />
        )}
        <GuidebookModal
          open={guidebookOpen}
          initialTab={demoFixture.guidebookTab ?? 'cards'}
          onClose={() => setGuidebookOpen(false)}
        />
        <TutorialOverlay
          open={tutorialOpen}
          onClose={() => setTutorialOpen(false)}
        />
        <AuthModal
          open={authModalOpen}
          onClose={() => setAuthModalOpen(false)}
          onAuthenticated={handleAuthenticated}
        />
        <ProfileModal
          open={profileModalId !== null}
          profileId={profileModalId}
          currentUser={currentUser}
          demoProfile={demoFixture.demoProfile ?? null}
          onClose={() => setProfileModalId(null)}
          onUserUpdated={handleAuthenticated}
          onSignedOut={handleSignedOut}
        />
        <LeaderboardModal
          open={leaderboardOpen}
          currentUser={currentUser}
          demoLeaderboard={demoFixture.demoLeaderboard ?? null}
          onClose={() => setLeaderboardOpen(false)}
          onSelectProfile={(id) => {
            setLeaderboardOpen(false);
            setProfileModalId(id);
          }}
          onRequireSignIn={() => {
            setLeaderboardOpen(false);
            setAuthModalOpen(true);
          }}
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
      <div className="safe-shell flex flex-col items-center justify-center bg-night-deep px-4 text-center">
        <div className="paper-panel paper-deckled max-w-sm space-y-4 overflow-hidden rounded-2xl border border-seal-crimson/70 p-6">
          <h1 className="font-brush relative text-xl text-moon-cream">
            {room.kickedReason ? 'Removed from Room' : 'Seat Moved to Another Device'}
          </h1>
          <p className="relative text-sm text-moon-muted">
            {room.kickedReason ?? room.replacedReason}
          </p>
          <button
            type="button"
            onClick={handleLeaveHome}
            className="btn-seal relative px-5 py-2.5 text-sm"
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
          currentUser={currentUser}
          muted={muted}
          onToggleMute={handleToggleMute}
          onEnterRoom={handleEnterRoom}
          onOpenGuidebook={() => setGuidebookOpen(true)}
          onOpenTutorial={() => setTutorialOpen(true)}
          onOpenAuth={() => setAuthModalOpen(true)}
          onOpenProfile={() => {
            if (currentUser) setProfileModalId(currentUser.id);
          }}
          onOpenLeaderboard={() => setLeaderboardOpen(true)}
        />
        <GuidebookModal
          open={guidebookOpen}
          onClose={() => setGuidebookOpen(false)}
        />
        <TutorialOverlay
          open={tutorialOpen}
          onClose={() => setTutorialOpen(false)}
        />
        <AuthModal
          open={authModalOpen}
          onClose={() => setAuthModalOpen(false)}
          onAuthenticated={handleAuthenticated}
        />
        <ProfileModal
          open={profileModalId !== null}
          profileId={profileModalId}
          currentUser={currentUser}
          onClose={() => setProfileModalId(null)}
          onUserUpdated={handleAuthenticated}
          onSignedOut={handleSignedOut}
        />
        <LeaderboardModal
          open={leaderboardOpen}
          currentUser={currentUser}
          onClose={() => setLeaderboardOpen(false)}
          onSelectProfile={(id) => {
            setLeaderboardOpen(false);
            setProfileModalId(id);
          }}
          onRequireSignIn={() => {
            setLeaderboardOpen(false);
            setAuthModalOpen(true);
          }}
        />
      </>
    );
  }

  // Connecting spinner
  if (!room.view) {
    return (
      <div className="safe-shell flex flex-col items-center justify-center gap-3 bg-night-deep px-4 text-center">
        <p className="font-brush text-2xl tracking-[0.2em] text-gold-bright">
          {roomCode}
        </p>
        <p className="text-sm text-moon-muted">
          {room.status === 'connecting'
            ? 'Connecting to room…'
            : 'Reconnecting to room…'}
        </p>
        {room.error && <p className="text-xs text-rose-200">{room.error}</p>}
        <button
          type="button"
          onClick={handleLeaveHome}
          className="btn-tab px-3 py-1.5 text-xs"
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
          currentUser={currentUser}
          error={room.error}
          muted={muted}
          onToggleMute={handleToggleMute}
          onAction={room.sendAction}
          onOpenGuidebook={() => setGuidebookOpen(true)}
          onOpenSeatMenu={() => setSeatMenuOpen(true)}
          onOpenLeaderboard={() => setLeaderboardOpen(true)}
          onOpenProfile={(id) => setProfileModalId(id)}
          onLeaveHome={handleLeaveHome}
        />
      ) : (
        <GameTable
          view={room.view}
          playerId={room.playerId}
          secondsLeft={room.secondsLeft}
          error={room.error}
          muted={muted}
          onToggleMute={handleToggleMute}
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
      <TutorialOverlay
        open={tutorialOpen}
        onClose={() => setTutorialOpen(false)}
      />
      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />
      <ProfileModal
        open={profileModalId !== null}
        profileId={profileModalId}
        currentUser={currentUser}
        onClose={() => setProfileModalId(null)}
        onUserUpdated={handleAuthenticated}
        onSignedOut={handleSignedOut}
      />
      <LeaderboardModal
        open={leaderboardOpen}
        currentUser={currentUser}
        onClose={() => setLeaderboardOpen(false)}
        onSelectProfile={(id) => {
          setLeaderboardOpen(false);
          setProfileModalId(id);
        }}
        onRequireSignIn={() => {
          setLeaderboardOpen(false);
          setAuthModalOpen(true);
        }}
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
