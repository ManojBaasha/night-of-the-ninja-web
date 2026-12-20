import { useEffect, useState } from 'react';
import type { GameAction, NinjaCard, PlayerGameView } from '@notn/shared';
import { formatHouse, houseBadgeClass, phaseTitle } from '../lib/theme.js';
import { CardExplainModal } from './CardExplainModal.js';
import { NinjaCardFrame } from './CardFrame.js';
import { CenterPrompt } from './CenterPrompt.js';
import { IntelDrawer } from './IntelDrawer.js';
import { SeatTable } from './SeatTable.js';
import { TableBackground } from './TableBackground.js';

interface GameTableProps {
  view: PlayerGameView;
  playerId: string | null;
  secondsLeft: number | null;
  error: string | null;
  onAction: (action: GameAction) => void;
  onOpenGuidebook: () => void;
  onOpenSeatMenu: () => void;
  onReturnHome: () => void;
  initialExplainCard?: NinjaCard | null;
}

export function GameTable({
  view,
  playerId,
  secondsLeft,
  error,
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

  useEffect(() => {
    setSelectedTargets([]);
  }, [view.stepId]);

  const isHost = playerId !== null && view.hostId === playerId;
  const self = view.self;
  const prompt = view.prompt;

  // Determine seat highlights and click-to-target bindings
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
      <TableBackground />

      {/* Top HUD Bar */}
      <header className="safe-top z-30 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-stone-800/80 bg-stone-950/90 px-3 py-2 backdrop-blur-md">
        <div className="flex items-center gap-2">
          <span className="rounded bg-amber-500/15 px-2 py-0.5 font-mono text-xs font-bold tracking-widest text-amber-300">
            {view.roomCode}
          </span>
          <span className="text-xs font-bold text-stone-100">
            R{view.roundNumber} · {phaseTitle(view.phase)}
          </span>
          {view.paused && (
            <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[0.65rem] font-bold uppercase text-rose-200">
              Paused
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {view.submissionProgress && (
            <span
              data-testid="submission-progress"
              className="rounded-lg border border-stone-700 bg-stone-900 px-2 py-1 text-[0.7rem] font-semibold text-stone-200"
            >
              Locked: {view.submissionProgress.submitted}/{view.submissionProgress.total}
            </span>
          )}

          {secondsLeft !== null && !view.paused && (
            <span className="rounded-lg border border-amber-500/40 bg-amber-950/40 px-2 py-1 font-mono text-[0.7rem] font-bold text-amber-200">
              {secondsLeft}s
            </span>
          )}

          {isHost && view.phase !== 'GAME_OVER' && (
            <button
              type="button"
              onClick={() =>
                onAction({ type: 'TOGGLE_PAUSE', playerId: playerId! })
              }
              className="rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1 text-[0.7rem] font-semibold text-stone-200 hover:bg-stone-800"
            >
              {view.paused ? 'Resume' : 'Pause'}
            </button>
          )}

          <button
            type="button"
            onClick={() => setIntelOpen(true)}
            className="rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1 text-[0.7rem] font-semibold text-amber-200 hover:bg-stone-800"
          >
            Intel ({self?.knowledge.length ?? 0})
          </button>

          <button
            type="button"
            onClick={onOpenSeatMenu}
            className="rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1 text-[0.7rem] font-semibold text-sky-200 hover:bg-stone-800"
          >
            Seat
          </button>

          <button
            type="button"
            onClick={onOpenGuidebook}
            className="rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1 text-[0.7rem] font-semibold text-stone-200 hover:bg-stone-800"
          >
            Guide
          </button>
        </div>
      </header>

      {error && (
        <div className="z-30 bg-rose-950/90 px-3 py-1.5 text-center text-xs font-medium text-rose-200">
          {error}
        </div>
      )}

      {/* Main Responsive Table (Phone Seat Grid / Desktop Percentage Seat Ring) */}
      <SeatTable
        players={view.players}
        selfId={playerId}
        hostId={view.hostId}
        activeActorId={activeActorId}
        highlightedTargetIds={highlightedTargetIds}
        selectableTargetIds={selectableTargetIds}
        selectedTargetIds={selectedTargets}
        onSelectSeat={handleSeatClick}
        centerContent={
          <CenterPrompt
            view={view}
            playerId={playerId}
            secondsLeft={secondsLeft}
            selectedTargets={selectedTargets}
            onToggleTarget={handleSeatClick}
            onAction={onAction}
            onExplainCard={setExplainCard}
            onReturnHome={onReturnHome}
          />
        }
      />

      {/* Sticky Bottom Hand Tray */}
      <footer
        data-testid="bottom-hand-tray"
        className="safe-bottom z-30 shrink-0 border-t border-stone-800/90 bg-stone-950/95 px-3 pt-2 backdrop-blur-md"
      >
        {self ? (
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
            {/* Secret House + Private Honor summary */}
            <div className="flex shrink-0 flex-col gap-1.5">
              <button
                type="button"
                onClick={() => setOwnHouseHidden((h) => !h)}
                className={`rounded-lg border px-2.5 py-1 text-left text-xs font-bold transition ${
                  self.houseInspectionLocked && !self.seenHouseCard
                    ? 'border-rose-500/40 bg-rose-950/40 text-rose-200'
                    : ownHouseHidden || !self.seenHouseCard
                      ? 'border-stone-700 bg-stone-900 text-stone-300'
                      : houseBadgeClass(self.seenHouseCard)
                }`}
              >
                {self.houseInspectionLocked && !self.seenHouseCard
                  ? 'House: Covered'
                  : ownHouseHidden
                    ? 'House: Hidden (tap)'
                    : self.seenHouseCard
                      ? formatHouse(self.seenHouseCard)
                      : 'House: —'}
              </button>

              <div className="flex items-center gap-1.5 text-[0.7rem] text-amber-300">
                <span className="font-bold">★ {self.totalHonor} pts</span>
                {self.tokens.length > 0 && (
                  <span className="text-stone-400">
                    ({self.tokens.join('+')})
                  </span>
                )}
              </div>
            </div>

            {/* Hand cards (5:7 aspect ratio, tap any card to explain!) */}
            <div className="flex items-center gap-2 overflow-x-auto py-0.5">
              {self.hand.length === 0 ? (
                <span className="text-xs text-stone-500">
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
          <div className="text-center text-xs text-stone-400">
            Spectator Mode · Public table view only
          </div>
        )}
      </footer>

      <IntelDrawer
        open={intelOpen}
        onClose={() => setIntelOpen(false)}
        players={view.players}
        knowledge={self?.knowledge ?? []}
        shapeshifterActed={self?.shapeshifterActedThisRound ?? false}
        log={view.log}
      />

      <CardExplainModal card={explainCard} onClose={() => setExplainCard(null)} />
    </div>
  );
}
