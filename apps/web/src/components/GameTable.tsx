import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import type { GameAction, NinjaCard, PlayerGameView } from '@notn/shared';
import { soundManager } from '../lib/audio.js';
import { classifyToastEvent, type ToastNotice } from '../lib/log-format.js';
import {
  buildSeatNotes,
  type SeatGuess,
  type SeatNotesSummary,
} from '../lib/seat-notes.js';
import {
  CATEGORY_STYLES,
  formatHouse,
  houseBadgeClass,
  isDawnPhase,
  phaseTitle,
  phaseToCategory,
} from '../lib/theme.js';
import { CardExplainModal } from './CardExplainModal.js';
import { NinjaCardFrame } from './CardFrame.js';
import { CenterPrompt } from './CenterPrompt.js';
import { CountdownRing } from './CountdownRing.js';
import { EventToast } from './EventToast.js';
import { IntelDrawer } from './IntelDrawer.js';
import { CategoryIcon, HouseIcon, ShurikenTokenIcon } from './PhaseIcon.js';
import {
  DesktopRecentEventsColumn,
  MobileLatestEventStrip,
} from './RecentEventsPanel.js';
import { SeatNotesModal } from './SeatNotesModal.js';
import { SeatTable } from './SeatTable.js';
import { TableBackground } from './TableBackground.js';

interface GameTableProps {
  view: PlayerGameView;
  playerId: string | null;
  secondsLeft: number | null;
  error: string | null;
  muted: boolean;
  onToggleMute: () => void;
  onAction: (action: GameAction) => void;
  onOpenGuidebook: () => void;
  onOpenSeatMenu: () => void;
  onReturnHome: () => void;
  initialExplainCard?: NinjaCard | null;
}

function getStepDurationSeconds(view: PlayerGameView): number {
  const s = view.settings;
  if (view.phase === 'HOUSE_VIEW') return Math.round(s.houseViewMs / 1000);
  if (view.phase === 'DRAFT_PICK_1' || view.phase === 'DRAFT_PICK_2') {
    return Math.round(s.draftPickMs / 1000);
  }
  if (view.phase === 'HOUSE_REVEAL') return Math.round(s.revealBeatMs / 1000);
  if (view.phase === 'SCORING') return Math.round(s.scoringBeatMs / 1000);
  if (view.nightStep === 'ANNOUNCE' || view.nightStep === 'PHASE_END') {
    return Math.round(s.phaseBeatMs / 1000);
  }
  if (view.nightStep === 'DECLARE') return Math.round(s.declareMs / 1000);
  if (view.nightStep === 'REACT') return Math.round(s.reactionMs / 1000);
  return Math.round(s.resolveActionMs / 1000);
}

function isPlayerActionNeeded(view: PlayerGameView): boolean {
  const pr = view.prompt;
  if (!pr) return false;
  if (pr.kind === 'HOUSE_VIEW') return !pr.ready;
  if (pr.kind === 'DRAFT_PICK') return !pr.alreadyPicked;
  if (pr.kind === 'DECLARE_PHASE') return pr.canAct && !pr.alreadyDeclared;
  if (
    pr.kind === 'PICK_TARGET' ||
    pr.kind === 'PICK_TWO_TARGETS' ||
    pr.kind === 'DECIDE_SWAP' ||
    pr.kind === 'GRAVE_DIGGER_PICK' ||
    pr.kind === 'DECIDE_REVEAL' ||
    pr.kind === 'SPIRIT_MERCHANT_PEEK' ||
    pr.kind === 'SPIRIT_MERCHANT_SWAP' ||
    pr.kind === 'THIEF_STEAL' ||
    pr.kind === 'SHINOBI_DECIDE_KILL' ||
    pr.kind === 'REACT_TO_KILL'
  ) {
    return true;
  }
  return false;
}

export function GameTable({
  view,
  playerId,
  secondsLeft,
  error,
  muted,
  onToggleMute,
  onAction,
  onOpenGuidebook,
  onOpenSeatMenu,
  onReturnHome,
  initialExplainCard = null,
}: GameTableProps) {
  const [intelOpen, setIntelOpen] = useState(false);
  const [explainCard, setExplainCard] = useState<NinjaCard | null>(initialExplainCard);
  const [selectedTargets, setSelectedTargets] = useState<string[]>([]);
  const [ownHouseHidden, setOwnHouseHidden] = useState(false);
  // Private client-only per-seat guesses (never transmitted to server; cleared every round)
  const [seatGuesses, setSeatGuesses] = useState<Record<string, SeatGuess>>({});
  const [activeNotesPlayerId, setActiveNotesPlayerId] = useState<string | null>(null);
  const [activeToast, setActiveToast] = useState<ToastNotice | null>(null);

  // Clear private seat guesses automatically whenever a new round starts (or game ends)
  const prevRoundRef = useRef(view.roundNumber);
  useEffect(() => {
    if (view.roundNumber !== prevRoundRef.current) {
      prevRoundRef.current = view.roundNumber;
      setSeatGuesses({});
    }
  }, [view.roundNumber]);

  // Trigger short toasts for newly arrived Kills, House flips, and Honor gained
  const seenLogIdsRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (seenLogIdsRef.current === null) {
      seenLogIdsRef.current = new Set(view.log.map((e) => e.id));
      return;
    }
    let latestToast: ToastNotice | null = null;
    for (const entry of view.log) {
      if (!seenLogIdsRef.current.has(entry.id)) {
        seenLogIdsRef.current.add(entry.id);
        const notice = classifyToastEvent(entry);
        if (notice) latestToast = notice;
      }
    }
    if (latestToast) {
      setActiveToast(latestToast);
      const tid = window.setTimeout(() => {
        setActiveToast((cur) => (cur?.id === latestToast!.id ? null : cur));
      }, 3_400);
      return () => window.clearTimeout(tid);
    }
    return undefined;
  }, [view.log]);

  const notesByPlayerId = useMemo<Record<string, SeatNotesSummary>>(() => {
    const out: Record<string, SeatNotesSummary> = {};
    for (const p of view.players) {
      out[p.id] = buildSeatNotes(p, view, seatGuesses[p.id] ?? null);
    }
    return out;
  }, [view, seatGuesses]);

  const handleSetGuess = (targetPlayerId: string, guess: SeatGuess | null) => {
    setSeatGuesses((prev) => {
      const next = { ...prev };
      if (guess === null) {
        delete next[targetPlayerId];
      } else {
        next[targetPlayerId] = guess;
      }
      return next;
    });
  };

  // Audio reactive cues (fixed cues on state transitions; zero timing leaks)
  const prevPhaseRef = useRef(view.phase);
  const prevStepRef = useRef(view.nightStep);
  const prevAliveCountRef = useRef(view.players.filter((p) => p.alive).length);
  const prevTotalTokensRef = useRef(
    view.players.reduce((sum, p) => sum + p.tokenCount, 0),
  );

  useEffect(() => {
    setSelectedTargets([]);
  }, [view.stepId]);

  useEffect(() => {
    if (view.phase !== prevPhaseRef.current) {
      if (view.phase.startsWith('NIGHT_')) {
        soundManager.play('phase-drum');
      } else if (view.phase === 'DRAFT_PICK_1' || view.phase === 'DRAFT_PICK_2') {
        soundManager.play('card-deal');
      } else if (view.phase === 'HOUSE_VIEW') {
        soundManager.play('house-flip');
      } else if (view.phase === 'HOUSE_REVEAL') {
        soundManager.play('reveal-gong');
      } else if (view.phase === 'GAME_OVER') {
        soundManager.play('victory');
      }
      prevPhaseRef.current = view.phase;
    }

    if (view.nightStep !== prevStepRef.current) {
      if (view.nightStep === 'REACT') {
        soundManager.play('react-bell');
      }
      prevStepRef.current = view.nightStep;
    }

    const aliveNow = view.players.filter((p) => p.alive).length;
    if (aliveNow < prevAliveCountRef.current) {
      soundManager.play('kill-slash');
      window.setTimeout(() => soundManager.play('standee-fall'), 140);
    }
    prevAliveCountRef.current = aliveNow;

    const tokensNow = view.players.reduce((sum, p) => sum + p.tokenCount, 0);
    if (tokensNow > prevTotalTokensRef.current) {
      soundManager.play('honor-chime');
    }
    prevTotalTokensRef.current = tokensNow;
  }, [view.phase, view.nightStep, view.players]);

  const isHost = playerId !== null && view.hostId === playerId;
  const self = view.self;
  const prompt = view.prompt;
  const myTurn = isPlayerActionNeeded(view);
  const activeCat = phaseToCategory(view.phase);
  const phaseStyle = activeCat ? CATEGORY_STYLES[activeCat] : null;
  const totalSeconds = getStepDurationSeconds(view);

  let activeActorId: string | null = null;
  let highlightedTargetIds: string[] = [];
  let selectableTargetIds: string[] = [];

  if (prompt) {
    if (prompt.kind === 'WAITING_FOR_ACTION') {
      activeActorId = prompt.actorId;
      highlightedTargetIds = prompt.targetIds;
    } else if (prompt.kind === 'WAITING_FOR_REACTION') {
      activeActorId = prompt.attackerId;
      highlightedTargetIds = [prompt.targetId];
    } else if (prompt.kind === 'REACT_TO_KILL') {
      activeActorId = prompt.attackerId;
      if (playerId) highlightedTargetIds = [playerId];
    } else if (prompt.kind === 'PICK_TARGET') {
      activeActorId = playerId;
      selectableTargetIds = prompt.validTargetIds;
    } else if (prompt.kind === 'PICK_TWO_TARGETS') {
      activeActorId = playerId;
      selectableTargetIds = prompt.validTargetIds;
    }
  }

  const handleSeatClick = (targetId: string) => {
    if (!playerId || !prompt) return;
    if (prompt.kind === 'PICK_TARGET' && prompt.validTargetIds.includes(targetId)) {
      soundManager.play('card-play');
      onAction({
        type: 'SELECT_TARGET',
        playerId,
        targetId,
        stepId: view.stepId,
      });
    } else if (
      prompt.kind === 'PICK_TWO_TARGETS' &&
      prompt.validTargetIds.includes(targetId)
    ) {
      setSelectedTargets((prev) => {
        if (prev.includes(targetId)) return prev.filter((id) => id !== targetId);
        if (prev.length >= 2) return [prev[1]!, targetId];
        return [...prev, targetId];
      });
    }
  };

  return (
    <div className="safe-shell relative flex h-[100dvh] flex-col overflow-hidden">
      <TableBackground mood={isDawnPhase(view.phase) ? 'dawn' : 'night'} />

      {/* Top HUD Bar */}
      <header
        className={`safe-top relative z-30 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2 shadow-md backdrop-blur-md transition-colors ${
          myTurn
            ? 'border-gold-seal/70 bg-night-indigo/92'
            : 'border-night-rim/50 bg-night-indigo/86'
        }`}
      >
        <div className="flex items-center gap-2">
          <span className="rounded border border-gold-seal/45 bg-night-slate/90 px-2 py-0.5 font-mono text-xs font-bold tracking-widest text-gold-bright">
            {view.roomCode}
          </span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-0.5 text-xs font-bold ${
              phaseStyle
                ? phaseStyle.badge
                : 'border-night-rim/70 bg-night-slate/90 text-moon-cream'
            }`}
          >
            {activeCat && <CategoryIcon category={activeCat} className="h-3.5 w-3.5" />}
            <span>
              R{view.roundNumber} · {phaseTitle(view.phase)}
            </span>
          </span>
          {view.paused && (
            <span className="rounded bg-seal-crimson/40 px-1.5 py-0.5 text-[0.65rem] font-bold uppercase text-moon-cream ring-1 ring-seal-crimson/70">
              Paused
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {view.submissionProgress && (
            <span
              data-testid="submission-progress"
              className="rounded-lg border border-night-rim/65 bg-night-deep/75 px-2 py-1 text-[0.7rem] font-semibold text-moon-cream"
            >
              Locked: {view.submissionProgress.submitted}/{view.submissionProgress.total}
            </span>
          )}

          {(secondsLeft !== null || view.paused) && view.phase !== 'GAME_OVER' ? (
            <CountdownRing
              secondsLeft={secondsLeft ?? 0}
              totalSeconds={totalSeconds}
              paused={view.paused}
            />
          ) : (
            !view.settings.timersEnabled &&
            view.phase !== 'GAME_OVER' && (
              <span className="rounded-full border border-night-rim/60 bg-night-deep/75 px-2 py-0.5 text-[0.68rem] font-semibold text-moon-dim">
                Timers Off
              </span>
            )
          )}

          {isHost &&
            view.phase !== 'GAME_OVER' &&
            (view.deadline !== null || view.paused) && (
              <button
                type="button"
                onClick={() =>
                  onAction({ type: 'TOGGLE_PAUSE', playerId: playerId! })
                }
                className="btn-tab px-2.5 py-1 text-[0.7rem]"
              >
                {view.paused ? 'Resume' : 'Pause'}
              </button>
            )}

          <button
            type="button"
            onClick={() => setIntelOpen(true)}
            className="btn-tab btn-tab-gold px-2.5 py-1 text-[0.7rem]"
          >
            Intel ({self?.knowledge.length ?? 0})
          </button>

          <button
            type="button"
            onClick={onOpenSeatMenu}
            className="btn-tab px-2.5 py-1 text-[0.7rem]"
          >
            Seat
          </button>

          <button
            type="button"
            onClick={onOpenGuidebook}
            className="btn-tab px-2.5 py-1 text-[0.7rem]"
          >
            Guide
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute sound' : 'Mute sound'}
            className="btn-tab px-2.5 py-1 text-[0.7rem]"
          >
            {muted ? 'Muted' : 'SFX'}
          </button>
        </div>
      </header>

      {error && (
        <div className="relative z-30 border-b border-seal-crimson/60 bg-seal-crimson/85 px-3 py-1.5 text-center text-xs font-medium text-moon-cream">
          {error}
        </div>
      )}

      {/* Floating Event Toast (Kills, House flips, Honor gained) */}
      <EventToast toast={activeToast} />

      {/* Main Responsive Table + Slim Desktop Recent Events Column */}
      <div className="relative z-10 flex min-h-0 flex-1 overflow-hidden">
        <SeatTable
          players={view.players}
          selfId={playerId}
          hostId={view.hostId}
          activeActorId={activeActorId}
          highlightedTargetIds={highlightedTargetIds}
          selectableTargetIds={selectableTargetIds}
          selectedTargetIds={selectedTargets}
          notesByPlayerId={notesByPlayerId}
          onSelectSeat={handleSeatClick}
          onOpenSeatNotes={(pid) => setActiveNotesPlayerId(pid)}
          centerContent={
            <CenterPrompt
              view={view}
              playerId={playerId}
              secondsLeft={secondsLeft}
              isMyTurn={myTurn}
              selectedTargets={selectedTargets}
              onToggleTarget={handleSeatClick}
              onAction={onAction}
              onExplainCard={setExplainCard}
              onReturnHome={onReturnHome}
            />
          }
        />

        <DesktopRecentEventsColumn
          log={view.log}
          onOpenFullLog={() => setIntelOpen(true)}
        />
      </div>

      {/* Phone One-Line Latest Event Strip above Hand Tray */}
      <MobileLatestEventStrip
        log={view.log}
        onOpenFullLog={() => setIntelOpen(true)}
      />

      {/* Sticky Bottom Hand Tray */}
      <footer
        data-testid="bottom-hand-tray"
        className="safe-bottom relative z-30 shrink-0 border-t border-night-rim/55 bg-night-indigo/90 px-3 pt-2 shadow-[0_-8px_22px_rgba(6,11,20,0.45)] backdrop-blur-md"
      >
        {self ? (
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
            {/* Secret House + Private Honor Shurikens */}
            <div className="flex shrink-0 flex-col gap-1.5">
              <button
                type="button"
                onClick={() => {
                  soundManager.play('house-flip');
                  setOwnHouseHidden((h) => !h);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-left text-xs font-bold shadow-sm transition ${
                  self.houseInspectionLocked && !self.seenHouseCard
                    ? 'border-seal-crimson/70 bg-seal-crimson/30 text-moon-cream'
                    : ownHouseHidden || !self.seenHouseCard
                      ? 'border-night-rim bg-night-slate text-moon-muted'
                      : houseBadgeClass(self.seenHouseCard)
                }`}
              >
                {self.seenHouseCard && !ownHouseHidden && (
                  <HouseIcon house={self.seenHouseCard.house} className="h-3.5 w-3.5" />
                )}
                <span>
                  {self.houseInspectionLocked && !self.seenHouseCard
                    ? 'House: Covered'
                    : ownHouseHidden
                      ? 'House: Hidden (tap)'
                      : self.seenHouseCard
                        ? formatHouse(self.seenHouseCard)
                        : 'House: —'}
                </span>
              </button>

              <motion.div
                key={self.totalHonor}
                initial={{ scale: 1.2 }}
                animate={{ scale: 1 }}
                transition={{ duration: 0.25 }}
                className="inline-flex items-center gap-1.5 text-[0.72rem] text-gold-bright"
              >
                <ShurikenTokenIcon className="h-4 w-4" />
                <span className="font-bold">{self.totalHonor} pts</span>
                {self.tokens.length > 0 && (
                  <span className="text-moon-dim">
                    ({self.tokens.join('+')})
                  </span>
                )}
              </motion.div>
            </div>

            {/* Hand cards (5:7 aspect ratio, tap any card to explain!) */}
            <div className="flex items-center gap-2 overflow-x-auto py-0.5">
              {self.hand.length === 0 ? (
                <span className="text-xs text-moon-dim">
                  No cards in hand
                </span>
              ) : (
                self.hand.map((card) => (
                  <NinjaCardFrame
                    key={card.id}
                    card={card}
                    size="sm"
                    onClick={() => setExplainCard(card)}
                    onExplain={setExplainCard}
                  />
                ))
              )}
            </div>
          </div>
        ) : (
          <div className="text-center text-xs text-moon-muted">
            Spectator Mode · Public table view only
          </div>
        )}
      </footer>

      <IntelDrawer
        open={intelOpen}
        onClose={() => setIntelOpen(false)}
        roundNumber={view.roundNumber}
        players={view.players}
        knowledge={self?.knowledge ?? []}
        shapeshifterActed={self?.shapeshifterActedThisRound ?? false}
        log={view.log}
      />

      <SeatNotesModal
        player={
          activeNotesPlayerId
            ? (view.players.find((p) => p.id === activeNotesPlayerId) ?? null)
            : null
        }
        notes={
          activeNotesPlayerId
            ? (notesByPlayerId[activeNotesPlayerId] ?? null)
            : null
        }
        onSetGuess={handleSetGuess}
        onClose={() => setActiveNotesPlayerId(null)}
      />

      <CardExplainModal card={explainCard} onClose={() => setExplainCard(null)} />
    </div>
  );
}
