import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type {
  GameAction,
  NinjaCard,
  PlayerGameView,
  PublicPlayerView,
} from '@notn/shared';
import {
  CATEGORY_STYLES,
  formatHouse,
  houseBadgeClass,
  phaseTitle,
  phaseToCategory,
} from '../lib/theme.js';
import { soundManager } from '../lib/audio.js';
import { HouseCardFrame, NinjaCardFrame } from './CardFrame.js';
import { CategoryIcon, HouseIcon, ShurikenTokenIcon } from './PhaseIcon.js';

interface CenterPromptProps {
  view: PlayerGameView;
  playerId: string | null;
  secondsLeft: number | null;
  isMyTurn: boolean;
  selectedTargets: string[];
  onToggleTarget: (targetId: string) => void;
  onAction: (action: GameAction) => void;
  onExplainCard: (card: NinjaCard) => void;
  onReturnHome: () => void;
}

function nameOf(players: PublicPlayerView[], id: string): string {
  return players.find((p) => p.id === id)?.name ?? id;
}

function YourTurnPill({ label = 'Your Turn' }: { label?: string }) {
  return (
    <div className="mb-1 flex justify-center">
      <span
        data-testid="your-turn-badge"
        className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/80 bg-amber-400 px-3 py-0.5 text-[0.68rem] font-black uppercase tracking-widest text-stone-950 shadow-[0_0_16px_rgba(251,191,36,0.45)]"
      >
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-stone-950" />
        {label}
      </span>
    </div>
  );
}

export function CenterPrompt({
  view,
  playerId,
  secondsLeft,
  isMyTurn,
  selectedTargets,
  onToggleTarget,
  onAction,
  onExplainCard,
  onReturnHome,
}: CenterPromptProps) {
  const [houseCovered, setHouseCovered] = useState(false);
  const [selectedDeclareIds, setSelectedDeclareIds] = useState<string[]>([]);
  const [smTargetId, setSmTargetId] = useState<string | null>(null);
  const [smMyIdx, setSmMyIdx] = useState(0);
  const [smTheirIdx, setSmTheirIdx] = useState(0);
  const [thiefTokenIdx, setThiefTokenIdx] = useState(0);
  const [gdSelectedCardId, setGdSelectedCardId] = useState<string | null>(null);

  useEffect(() => {
    setSelectedDeclareIds([]);
    setSmTargetId(null);
    setSmMyIdx(0);
    setSmTheirIdx(0);
    setThiefTokenIdx(0);
    setGdSelectedCardId(null);
  }, [view.stepId]);

  const prompt = view.prompt;
  const self = view.self;
  const stepId = view.stepId;
  const activeCat = phaseToCategory(view.phase);

  const turnFrameClass = isMyTurn
    ? 'ring-2 ring-amber-400/80 shadow-[0_0_28px_rgba(251,191,36,0.22)]'
    : '';

  const dispatchAction = (action: GameAction, sfx?: 'card-play' | 'card-deal' | 'house-flip') => {
    if (sfx) soundManager.play(sfx);
    onAction(action);
  };

  const renderContent = () => {
    // GAME OVER STANDINGS
    if (view.phase === 'GAME_OVER') {
      const standings = view.finalStandings ?? [];
      return (
        <div className="space-y-3 rounded-2xl border-2 border-amber-400/60 bg-stone-950/90 p-3.5 shadow-2xl backdrop-blur-md">
          <div className="text-center">
            <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-amber-300">
              <ShurikenTokenIcon className="h-4 w-4" />
              Match Complete
            </p>
            <h2 className="font-brush mt-0.5 text-2xl text-stone-50">
              Final Standings
            </h2>
            <p className="mt-0.5 text-xs text-stone-300">
              Winner{view.winnerIds.length > 1 ? 's' : ''}:{' '}
              <span className="font-bold text-amber-300">
                {view.winnerIds.map((id) => nameOf(view.players, id)).join(' & ')}
              </span>
            </p>
          </div>

          <ol className="space-y-1.5">
            {standings.map((row) => (
              <li
                key={row.playerId}
                className={`flex items-center justify-between rounded-xl border px-3 py-1.5 ${
                  row.place === 1
                    ? 'border-amber-400/70 bg-amber-950/40'
                    : 'border-stone-800 bg-stone-900/75'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-black ${
                      row.place === 1
                        ? 'bg-amber-400 text-stone-950'
                        : 'bg-stone-800 text-stone-200'
                    }`}
                  >
                    #{row.place}
                  </span>
                  <div>
                    <div className="text-sm font-bold text-stone-100">
                      {row.name}
                    </div>
                    <div className="text-[0.65rem] text-stone-400">
                      Tokens:{' '}
                      {row.tokens.length > 0 ? row.tokens.join(', ') : 'None'}
                    </div>
                  </div>
                </div>
                <div className="inline-flex items-center gap-1 text-base font-black text-amber-300">
                  <ShurikenTokenIcon className="h-4 w-4" />
                  {row.score} pts
                </div>
              </li>
            ))}
          </ol>

          <div className="flex justify-center pt-1">
            <button
              type="button"
              onClick={onReturnHome}
              className="rounded-xl bg-amber-500 px-5 py-2 text-xs font-bold text-stone-950 hover:bg-amber-400"
            >
              Back to Home
            </button>
          </div>
        </div>
      );
    }

    // HOUSE REVEAL & SCORING
    if (view.phase === 'HOUSE_REVEAL' || view.phase === 'SCORING') {
      const summary = view.lastRoundSummary;
      const revealedEntries = summary
        ? Object.entries(summary.revealedHouses)
        : [];

      return (
        <div className="space-y-3 rounded-2xl border-2 border-amber-400/50 bg-stone-950/92 p-4 text-center shadow-2xl backdrop-blur-md">
          <p className="inline-flex items-center gap-1.5 text-[0.7rem] font-bold uppercase tracking-widest text-amber-300">
            <CategoryIcon category="REVEAL" className="h-3.5 w-3.5" />
            Round {view.roundNumber} ·{' '}
            {view.phase === 'HOUSE_REVEAL' ? 'Dawn House Reveal' : 'Honor Scoring'}
          </p>

          {summary && (
            <>
              <h2 className="font-brush text-2xl text-stone-50">
                {summary.winningHouse
                  ? `House ${summary.winningHouse === 'LOTUS' ? 'Lotus' : 'Crane'} Wins!`
                  : summary.mastermindPlayerId
                    ? 'Ronin Mastermind — No House Wins!'
                    : 'Total Tie!'}
              </h2>

              {summary.mastermindPlayerId && (
                <p className="rounded-lg border border-yellow-400/50 bg-yellow-950/45 px-2.5 py-1.5 text-xs font-semibold text-yellow-200">
                  Mastermind triggered by{' '}
                  {nameOf(view.players, summary.mastermindPlayerId)}!
                </p>
              )}

              <div className="flex flex-wrap justify-center gap-1.5">
                {revealedEntries.map(([pid, house]) => (
                  <span
                    key={pid}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-semibold ${houseBadgeClass(house)}`}
                  >
                    <HouseIcon house={house.house} className="h-3 w-3" />
                    {nameOf(view.players, pid)}: {formatHouse(house)}
                  </span>
                ))}
              </div>

              <div className="rounded-xl border border-stone-800 bg-stone-900/85 p-2.5 text-xs text-stone-300">
                <span className="mr-1 inline-flex items-center gap-1 font-semibold text-amber-300">
                  <ShurikenTokenIcon className="h-3.5 w-3.5" />
                  Honor Awarded:
                </span>
                {summary.awardedPlayerIds.length > 0
                  ? summary.awardedPlayerIds
                      .map((id) => nameOf(view.players, id))
                      .join(', ')
                  : 'None'}
              </div>

              {self && (
                <p className="text-xs text-stone-300">
                  Your secret Honor total:{' '}
                  <span className="font-bold text-amber-300">
                    {self.totalHonor} pts
                  </span>{' '}
                  ({self.tokens.length} token{self.tokens.length === 1 ? '' : 's'})
                </p>
              )}
            </>
          )}

          {secondsLeft !== null && (
            <p className="text-[0.7rem] text-stone-400">
              Continuing in {secondsLeft}s…
            </p>
          )}
        </div>
      );
    }

    if (!prompt) return null;

    // HOUSE VIEW
    if (prompt.kind === 'HOUSE_VIEW') {
      return (
        <div
          className={`flex flex-col items-center gap-2.5 rounded-2xl border border-stone-700/80 bg-stone-950/90 p-3.5 text-center shadow-2xl backdrop-blur-md ${turnFrameClass}`}
        >
          {isMyTurn && <YourTurnPill label="Inspect & Confirm" />}
          <div>
            <p className="text-[0.7rem] font-bold uppercase tracking-widest text-amber-400">
              Round {view.roundNumber} · Secret Allegiance
            </p>
            <h2 className="font-brush text-xl text-stone-50">
              Inspect Your House Card
            </h2>
          </div>

          {self ? (
            <>
              <HouseCardFrame
                card={self.seenHouseCard}
                covered={houseCovered}
                coveredLabel="Tap to Reveal"
                size="md"
                onClick={() => {
                  soundManager.play('house-flip');
                  setHouseCovered((c) => !c);
                }}
              />
              <button
                type="button"
                disabled={prompt.ready}
                onClick={() =>
                  dispatchAction(
                    {
                      type: 'READY_HOUSE_VIEW',
                      playerId: playerId!,
                      stepId,
                    },
                    'card-play',
                  )
                }
                className="rounded-xl bg-amber-500 px-6 py-2 text-sm font-bold text-stone-950 transition hover:bg-amber-400 disabled:bg-stone-700 disabled:text-stone-300"
              >
                {prompt.ready ? 'Ready · Waiting for others…' : 'Ready for Draft'}
              </button>
            </>
          ) : (
            <p className="text-xs text-stone-400">
              Spectating · Players are viewing their secret House cards.
            </p>
          )}
        </div>
      );
    }

    // NINJA DRAFT (1 of 3, then 1 of 2) — horizontal slide animation for passing left
    if (prompt.kind === 'DRAFT_PICK') {
      const pack = self?.draftPack ?? [];
      return (
        <div
          className={`space-y-3 rounded-2xl border border-stone-700/80 bg-stone-950/92 p-4 text-center shadow-2xl backdrop-blur-md ${turnFrameClass}`}
        >
          {isMyTurn && <YourTurnPill label={`Draft Pick ${prompt.pickNumber}/2`} />}
          <div>
            <p className="text-[0.7rem] font-bold uppercase tracking-widest text-amber-400">
              Ninja Draft · Pick {prompt.pickNumber} of 2
            </p>
            <h2 className="font-brush text-lg text-stone-100">
              {prompt.alreadyPicked
                ? 'Card locked in — waiting for others…'
                : prompt.pickNumber === 1
                  ? 'Keep 1 Ninja card (pass 2 left)'
                  : 'Keep 1 more card (discard the last)'}
            </h2>
          </div>

          {!prompt.alreadyPicked && self && pack.length > 0 && (
            <motion.div
              key={`draft-pack-${prompt.pickNumber}`}
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.28, ease: 'easeOut' }}
              className="flex flex-wrap items-center justify-center gap-2.5"
            >
              {pack.map((card) => (
                <NinjaCardFrame
                  key={card.id}
                  card={card}
                  size="md"
                  onClick={() =>
                    dispatchAction(
                      {
                        type: 'DRAFT_PICK',
                        playerId: playerId!,
                        cardId: card.id,
                        stepId,
                      },
                      'card-deal',
                    )
                  }
                  onExplain={onExplainCard}
                />
              ))}
            </motion.div>
          )}

          {self && self.hand.length > 0 && (
            <p className="text-[0.7rem] text-stone-300">
              First keep pinned in your hand tray below ({self.hand[0]!.name}).
            </p>
          )}
        </div>
      );
    }

    // FIXED PHASE BEATS (ANNOUNCE / PHASE_END — identical fixed duration animation, no leak!)
    if (prompt.kind === 'PHASE_BEAT') {
      const style = activeCat ? CATEGORY_STYLES[activeCat] : null;
      return (
        <div
          className={`rounded-2xl border-2 bg-stone-950/92 px-5 py-6 text-center shadow-2xl backdrop-blur-md ${
            style ? style.border : 'border-amber-400/50'
          }`}
        >
          <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.2em] text-amber-300">
            {activeCat && <CategoryIcon category={activeCat} className="h-4 w-4" />}
            {prompt.beat === 'ANNOUNCE' ? 'Phase Begins' : 'Phase Complete'}
          </p>
          <h2 className="font-brush mt-1 text-2xl text-stone-50">
            {phaseTitle(view.phase)}
          </h2>
          {secondsLeft !== null && (
            <p className="mt-2 text-xs text-stone-400">
              Advancing in {secondsLeft}s…
            </p>
          )}
        </div>
      );
    }

    // NIGHT DECLARE (No-Tell Play or Pass for every living player)
    if (prompt.kind === 'DECLARE_PHASE') {
      const matchingSet = new Set(prompt.matchingCardIds);
      const matchingCards = (self?.hand ?? []).filter((c) => matchingSet.has(c.id));
      const style = activeCat ? CATEGORY_STYLES[activeCat] : null;

      const toggleCard = (id: string) => {
        setSelectedDeclareIds((prev) =>
          prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
        );
      };

      return (
        <div
          className={`space-y-3 rounded-2xl border bg-stone-950/92 p-4 text-center shadow-2xl backdrop-blur-md ${
            style ? style.border : 'border-stone-700/80'
          } ${turnFrameClass}`}
        >
          {isMyTurn && <YourTurnPill label="Your Turn · Play or Pass" />}
          <div>
            <p className="inline-flex items-center gap-1.5 text-[0.7rem] font-bold uppercase tracking-widest text-amber-300">
              {activeCat && <CategoryIcon category={activeCat} className="h-3.5 w-3.5" />}
              {phaseTitle(view.phase)} · Declare
            </p>
            <h2 className="font-brush text-xl text-stone-50">
              {!prompt.canAct
                ? 'Waiting for living players to declare…'
                : prompt.alreadyDeclared
                  ? 'Locked in — waiting for others…'
                  : 'Play a card for this phase, or Pass?'}
            </h2>
          </div>

          {prompt.canAct && !prompt.alreadyDeclared && (
            <>
              {matchingCards.length > 0 ? (
                <div className="flex flex-wrap justify-center gap-2.5">
                  {matchingCards.map((card) => (
                    <NinjaCardFrame
                      key={card.id}
                      card={card}
                      size="md"
                      selected={selectedDeclareIds.includes(card.id)}
                      onClick={() => toggleCard(card.id)}
                      onExplain={onExplainCard}
                    />
                  ))}
                </div>
              ) : (
                <p className="rounded-lg bg-stone-900/85 px-3 py-2 text-xs text-stone-300">
                  No matching card in hand. Tap Pass to keep timing hidden from the table.
                </p>
              )}

              <div className="flex flex-wrap justify-center gap-2 pt-1">
                {matchingCards.length > 0 && selectedDeclareIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      dispatchAction(
                        {
                          type: 'DECLARE_PHASE_CARDS',
                          playerId: playerId!,
                          cardIds: selectedDeclareIds,
                          stepId,
                        },
                        'card-play',
                      )
                    }
                    className="rounded-xl bg-amber-500 px-5 py-2 text-sm font-bold text-stone-950 hover:bg-amber-400"
                  >
                    Play Selected ({selectedDeclareIds.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    dispatchAction(
                      {
                        type: 'DECLARE_PHASE_CARDS',
                        playerId: playerId!,
                        cardIds: [],
                        stepId,
                      },
                      'card-deal',
                    )
                  }
                  className="rounded-xl border border-stone-600 bg-stone-800 px-5 py-2 text-sm font-bold text-stone-100 hover:bg-stone-700"
                >
                  Pass
                </button>
              </div>
            </>
          )}
        </div>
      );
    }

    // WAITING FOR ACTION WITH NAMED TARGETS
    if (prompt.kind === 'WAITING_FOR_ACTION') {
      const actorName = nameOf(view.players, prompt.actorId);
      const targetNames = prompt.targetIds.map((id) => nameOf(view.players, id));
      return (
        <div className="space-y-2 rounded-2xl border border-sky-400/50 bg-stone-950/92 p-4 text-center shadow-2xl backdrop-blur-md">
          <p className="inline-flex items-center gap-1.5 text-[0.7rem] font-bold uppercase tracking-widest text-sky-300">
            {activeCat && <CategoryIcon category={activeCat} className="h-3.5 w-3.5" />}
            {phaseTitle(view.phase)} · Resolving
          </p>
          <h2 className="font-brush text-xl text-stone-50">
            Waiting for {actorName}
          </h2>
          <p className="text-xs text-stone-300">
            Resolving{' '}
            <span className="font-bold text-amber-200">
              {prompt.cardKind.replace(/_/g, ' ')}
            </span>
            {targetNames.length > 0 ? (
              <>
                {' '}
                on{' '}
                <span className="font-bold text-rose-200">
                  {targetNames.join(' & ')}
                </span>
              </>
            ) : (
              ' — choosing a target…'
            )}
          </p>
        </div>
      );
    }

    // WAITING FOR REACTION
    if (prompt.kind === 'WAITING_FOR_REACTION') {
      return (
        <div className="space-y-2 rounded-2xl border-2 border-rose-500/60 bg-stone-950/92 p-4 text-center shadow-2xl backdrop-blur-md">
          <p className="inline-flex items-center gap-1.5 text-[0.7rem] font-bold uppercase tracking-widest text-rose-300">
            <CategoryIcon category="REACTION" className="h-3.5 w-3.5" />
            Lethal Attack · Reaction Window
          </p>
          <h2 className="font-brush text-xl text-stone-50">
            Waiting for {nameOf(view.players, prompt.targetId)} to react…
          </h2>
          <p className="text-xs text-stone-300">
            <span className="font-bold text-amber-200">
              {nameOf(view.players, prompt.attackerId)}
            </span>{' '}
            ({prompt.sourceCardKind.replace(/_/g, ' ')}) targeted{' '}
            <span className="font-bold text-rose-200">
              {nameOf(view.players, prompt.targetId)}
            </span>
            !
          </p>
        </div>
      );
    }

    // REACT TO KILL (Target's no-tell reaction prompt)
    if (prompt.kind === 'REACT_TO_KILL') {
      const reactCards = (self?.hand ?? []).filter((c) =>
        prompt.playableReactionCardIds.includes(c.id),
      );
      return (
        <div className="space-y-3 rounded-2xl border-2 border-rose-500 bg-stone-950/95 p-4 text-center shadow-[0_0_32px_rgba(244,63,94,0.3)] backdrop-blur-md">
          <YourTurnPill label="React Now!" />
          <div>
            <p className="inline-flex items-center gap-1.5 text-[0.7rem] font-bold uppercase tracking-widest text-rose-400">
              <CategoryIcon category="REACTION" className="h-3.5 w-3.5" />
              Under Attack!
            </p>
            <h2 className="font-brush text-xl text-stone-50">
              {nameOf(view.players, prompt.attackerId)} chose to KILL you!
            </h2>
            <p className="mt-0.5 text-xs text-stone-300">
              {reactCards.length > 0
                ? 'Play one reaction card (Mirror Monk OR Martyr), or accept fate.'
                : 'You have no reaction card. Tap Accept Fate to resolve.'}
            </p>
          </div>

          {reactCards.length > 0 && (
            <div className="flex flex-wrap justify-center gap-2.5">
              {reactCards.map((card) => (
                <NinjaCardFrame
                  key={card.id}
                  card={card}
                  size="md"
                  onClick={() =>
                    dispatchAction(
                      {
                        type: 'REACT_TO_KILL',
                        playerId: playerId!,
                        cardId: card.id,
                        stepId,
                      },
                      'card-play',
                    )
                  }
                  onExplain={onExplainCard}
                />
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() =>
              dispatchAction({
                type: 'REACT_TO_KILL',
                playerId: playerId!,
                cardId: null,
                stepId,
              })
            }
            className="rounded-xl border border-rose-400/50 bg-rose-950/70 px-5 py-2 text-sm font-bold text-rose-100 hover:bg-rose-900/75"
          >
            {reactCards.length > 0 ? 'Do Not React (Die)' : 'Accept Fate'}
          </button>
        </div>
      );
    }

    // ACTOR: PICK SINGLE TARGET
    if (prompt.kind === 'PICK_TARGET') {
      return (
        <div
          className={`space-y-3 rounded-2xl border-2 border-amber-400/70 bg-stone-950/92 p-4 text-center shadow-2xl backdrop-blur-md ${turnFrameClass}`}
        >
          <YourTurnPill label="Choose Target" />
          <p className="inline-flex items-center gap-1.5 text-[0.7rem] font-bold uppercase tracking-widest text-amber-300">
            {activeCat && <CategoryIcon category={activeCat} className="h-3.5 w-3.5" />}
            {prompt.cardKind.replace(/_/g, ' ')}
          </p>
          <h2 className="font-brush text-lg text-stone-100">
            Choose a target (tap a seat or button below)
          </h2>
          <div className="flex flex-wrap justify-center gap-2">
            {prompt.validTargetIds.map((tid) => (
              <button
                key={tid}
                type="button"
                onClick={() =>
                  dispatchAction(
                    {
                      type: 'SELECT_TARGET',
                      playerId: playerId!,
                      targetId: tid,
                      stepId,
                    },
                    'card-play',
                  )
                }
                className="rounded-xl border border-amber-400/50 bg-stone-900 px-3 py-2 text-xs font-bold text-stone-100 hover:bg-amber-500 hover:text-stone-950"
              >
                {nameOf(view.players, tid)}
                {tid === playerId ? ' (You)' : ''}
              </button>
            ))}
          </div>
        </div>
      );
    }

    // ACTOR: SHAPESHIFTER PICK TWO TARGETS
    if (prompt.kind === 'PICK_TWO_TARGETS') {
      return (
        <div
          className={`space-y-3 rounded-2xl border-2 border-rose-400/70 bg-stone-950/92 p-4 text-center shadow-2xl backdrop-blur-md ${turnFrameClass}`}
        >
          <YourTurnPill label="Pick 2 Targets" />
          <p className="inline-flex items-center gap-1.5 text-[0.7rem] font-bold uppercase tracking-widest text-rose-300">
            <CategoryIcon category="TRICKSTER" className="h-3.5 w-3.5" />
            Shapeshifter
          </p>
          <h2 className="font-brush text-lg text-stone-100">
            Select 2 distinct players ({selectedTargets.length}/2)
          </h2>
          <div className="flex flex-wrap justify-center gap-2">
            {prompt.validTargetIds.map((tid) => {
              const isSel = selectedTargets.includes(tid);
              return (
                <button
                  key={tid}
                  type="button"
                  onClick={() => onToggleTarget(tid)}
                  className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                    isSel
                      ? 'border-amber-400 bg-amber-500 text-stone-950'
                      : 'border-stone-700 bg-stone-900 text-stone-100 hover:border-amber-400/60'
                  }`}
                >
                  {nameOf(view.players, tid)}
                  {tid === playerId ? ' (You)' : ''}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            disabled={selectedTargets.length !== 2}
            onClick={() =>
              dispatchAction(
                {
                  type: 'SELECT_TWO_TARGETS',
                  playerId: playerId!,
                  targetAId: selectedTargets[0]!,
                  targetBId: selectedTargets[1]!,
                  stepId,
                },
                'house-flip',
              )
            }
            className="rounded-xl bg-amber-500 px-5 py-2 text-xs font-bold text-stone-950 disabled:opacity-40"
          >
            Inspect Both Houses
          </button>
        </div>
      );
    }

    // ACTOR: SHAPESHIFTER DECIDE SWAP
    if (prompt.kind === 'DECIDE_SWAP') {
      return (
        <div
          className={`space-y-3 rounded-2xl border-2 border-rose-400/70 bg-stone-950/95 p-4 text-center shadow-2xl backdrop-blur-md ${turnFrameClass}`}
        >
          <YourTurnPill label="Swap or Keep?" />
          <p className="text-[0.7rem] font-bold uppercase tracking-widest text-rose-300">
            Shapeshifter · Private Peek
          </p>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <div className="flex flex-col items-center gap-1">
              <span className="text-xs font-bold text-stone-200">
                {nameOf(view.players, prompt.targetAId)}
              </span>
              <HouseCardFrame card={prompt.houseA} size="sm" />
            </div>
            <span className="text-lg font-black text-amber-400">⇄</span>
            <div className="flex flex-col items-center gap-1">
              <span className="text-xs font-bold text-stone-200">
                {nameOf(view.players, prompt.targetBId)}
              </span>
              <HouseCardFrame card={prompt.houseB} size="sm" />
            </div>
          </div>
          <div className="flex justify-center gap-2">
            <button
              type="button"
              onClick={() =>
                dispatchAction(
                  { type: 'SHAPESHIFTER_DECIDE', playerId: playerId!, swap: true, stepId },
                  'house-flip',
                )
              }
              className="rounded-xl bg-rose-500 px-4 py-2 text-xs font-bold text-white hover:bg-rose-400"
            >
              Swap Houses
            </button>
            <button
              type="button"
              onClick={() =>
                dispatchAction(
                  { type: 'SHAPESHIFTER_DECIDE', playerId: playerId!, swap: false, stepId },
                  'card-deal',
                )
              }
              className="rounded-xl border border-stone-600 bg-stone-800 px-4 py-2 text-xs font-bold text-stone-100 hover:bg-stone-700"
            >
              Keep As-Is
            </button>
          </div>
        </div>
      );
    }

    // ACTOR: GRAVE DIGGER PICK
    if (prompt.kind === 'GRAVE_DIGGER_PICK') {
      const selectedId = gdSelectedCardId ?? prompt.offeredCards[0]?.id ?? null;
      const canPlayNow =
        selectedId !== null && prompt.immediatelyPlayableCardIds.includes(selectedId);

      return (
        <div
          className={`space-y-3 rounded-2xl border-2 border-rose-400/70 bg-stone-950/95 p-4 text-center shadow-2xl backdrop-blur-md ${turnFrameClass}`}
        >
          <YourTurnPill label="Recover 1 Discard" />
          <p className="text-[0.7rem] font-bold uppercase tracking-widest text-rose-300">
            Grave Digger · Discard Pile
          </p>
          <h2 className="font-brush text-lg text-stone-100">
            Pick 1 discarded card to play now or keep
          </h2>
          <div className="flex flex-wrap justify-center gap-2.5">
            {prompt.offeredCards.map((card) => (
              <NinjaCardFrame
                key={card.id}
                card={card}
                size="md"
                selected={selectedId === card.id}
                onClick={() => setGdSelectedCardId(card.id)}
                onExplain={onExplainCard}
              />
            ))}
          </div>
          {selectedId && (
            <div className="flex flex-wrap justify-center gap-2">
              {canPlayNow && (
                <button
                  type="button"
                  onClick={() =>
                    dispatchAction(
                      {
                        type: 'GRAVE_DIGGER_PICK',
                        playerId: playerId!,
                        cardId: selectedId,
                        playImmediately: true,
                        stepId,
                      },
                      'card-play',
                    )
                  }
                  className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-stone-950 hover:bg-amber-400"
                >
                  Play Immediately
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  dispatchAction(
                    {
                      type: 'GRAVE_DIGGER_PICK',
                      playerId: playerId!,
                      cardId: selectedId,
                      playImmediately: false,
                      stepId,
                    },
                    'card-deal',
                  )
                }
                className="rounded-xl border border-stone-600 bg-stone-800 px-4 py-2 text-xs font-bold text-stone-100 hover:bg-stone-700"
              >
                Keep in Hand
              </button>
            </div>
          )}
        </div>
      );
    }

    // ACTOR: TROUBLEMAKER DECIDE REVEAL
    if (prompt.kind === 'DECIDE_REVEAL') {
      return (
        <div
          className={`flex flex-col items-center gap-3 rounded-2xl border-2 border-rose-400/70 bg-stone-950/95 p-4 text-center shadow-2xl backdrop-blur-md ${turnFrameClass}`}
        >
          <YourTurnPill label="Expose or Keep Hidden?" />
          <p className="text-[0.7rem] font-bold uppercase tracking-widest text-rose-300">
            Troublemaker · Private Peek
          </p>
          <p className="text-xs text-stone-200">
            <span className="font-bold">{nameOf(view.players, prompt.targetId)}</span> is:
          </p>
          <HouseCardFrame card={prompt.houseCard} size="sm" />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() =>
                dispatchAction(
                  { type: 'TROUBLEMAKER_DECIDE', playerId: playerId!, reveal: true, stepId },
                  'house-flip',
                )
              }
              className="rounded-xl bg-rose-500 px-4 py-2 text-xs font-bold text-white hover:bg-rose-400"
            >
              Expose Publicly
            </button>
            <button
              type="button"
              onClick={() =>
                dispatchAction(
                  { type: 'TROUBLEMAKER_DECIDE', playerId: playerId!, reveal: false, stepId },
                  'card-deal',
                )
              }
              className="rounded-xl border border-stone-600 bg-stone-800 px-4 py-2 text-xs font-bold text-stone-100 hover:bg-stone-700"
            >
              Keep Hidden
            </button>
          </div>
        </div>
      );
    }

    // ACTOR: SPIRIT MERCHANT PEEK
    if (prompt.kind === 'SPIRIT_MERCHANT_PEEK') {
      const activeTargetId = smTargetId ?? prompt.validTargetIds[0] ?? null;
      const activeTarget = view.players.find((p) => p.id === activeTargetId);

      return (
        <div
          className={`space-y-3 rounded-2xl border-2 border-rose-400/70 bg-stone-950/95 p-4 text-center shadow-2xl backdrop-blur-md ${turnFrameClass}`}
        >
          <YourTurnPill label="Inspect House or Token" />
          <p className="text-[0.7rem] font-bold uppercase tracking-widest text-rose-300">
            Spirit Merchant · Inspect
          </p>
          <div className="flex flex-wrap justify-center gap-1.5">
            {prompt.validTargetIds.map((tid) => (
              <button
                key={tid}
                type="button"
                onClick={() => setSmTargetId(tid)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold ${
                  activeTargetId === tid
                    ? 'border-amber-400 bg-amber-500 text-stone-950'
                    : 'border-stone-700 bg-stone-900 text-stone-200'
                }`}
              >
                {nameOf(view.players, tid)} ({view.players.find((p) => p.id === tid)?.tokenCount ?? 0})
              </button>
            ))}
          </div>

          {activeTarget && (
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  dispatchAction(
                    {
                      type: 'SPIRIT_MERCHANT_PEEK',
                      playerId: playerId!,
                      targetId: activeTarget.id,
                      peekType: 'HOUSE',
                      stepId,
                    },
                    'house-flip',
                  )
                }
                className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-stone-950"
              >
                Peek House
              </button>
              {Array.from({ length: activeTarget.tokenCount }, (_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() =>
                    dispatchAction(
                      {
                        type: 'SPIRIT_MERCHANT_PEEK',
                        playerId: playerId!,
                        targetId: activeTarget.id,
                        peekType: 'TOKEN',
                        tokenIndex: idx,
                        stepId,
                      },
                      'card-deal',
                    )
                  }
                  className="rounded-xl border border-amber-400/50 bg-stone-900 px-3 py-2 text-xs font-bold text-amber-200 hover:bg-amber-950/50"
                >
                  Peek Token #{idx + 1}
                </button>
              ))}
            </div>
          )}
        </div>
      );
    }

    // ACTOR: SPIRIT MERCHANT SWAP
    if (prompt.kind === 'SPIRIT_MERCHANT_SWAP') {
      const myTokens = self?.tokens ?? [];
      return (
        <div
          className={`space-y-3 rounded-2xl border-2 border-rose-400/70 bg-stone-950/95 p-4 text-center shadow-2xl backdrop-blur-md ${turnFrameClass}`}
        >
          <YourTurnPill label="Swap Token?" />
          <p className="text-[0.7rem] font-bold uppercase tracking-widest text-rose-300">
            Spirit Merchant · Optional Token Swap
          </p>
          <p className="text-xs text-amber-100">
            {prompt.peekedHouse
              ? `${nameOf(view.players, prompt.targetId)} is ${formatHouse(prompt.peekedHouse)}.`
              : `${nameOf(view.players, prompt.targetId)}'s Token #${(prompt.peekedTokenIndex ?? 0) + 1} is worth ${prompt.peekedTokenValue} Honor.`}
          </p>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-lg bg-stone-900 p-2">
              <div className="mb-1 text-[0.65rem] text-stone-400">Your Token</div>
              <div className="flex flex-wrap justify-center gap-1">
                {myTokens.map((val, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSmMyIdx(idx)}
                    className={`rounded px-2 py-1 font-bold ${
                      smMyIdx === idx
                        ? 'bg-amber-500 text-stone-950'
                        : 'bg-stone-800 text-stone-200'
                    }`}
                  >
                    {val} pts
                  </button>
                ))}
              </div>
            </div>
            <div className="rounded-lg bg-stone-900 p-2">
              <div className="mb-1 text-[0.65rem] text-stone-400">Their Token</div>
              <div className="flex flex-wrap justify-center gap-1">
                {Array.from({ length: prompt.theirTokenCount }, (_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSmTheirIdx(idx)}
                    className={`rounded px-2 py-1 font-bold ${
                      smTheirIdx === idx
                        ? 'bg-amber-500 text-stone-950'
                        : 'bg-stone-800 text-stone-200'
                    }`}
                  >
                    #{idx + 1}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex justify-center gap-2">
            <button
              type="button"
              onClick={() =>
                dispatchAction(
                  {
                    type: 'SPIRIT_MERCHANT_SWAP',
                    playerId: playerId!,
                    swap: true,
                    myTokenIndex: smMyIdx,
                    theirTokenIndex: smTheirIdx,
                    stepId,
                  },
                  'card-play',
                )
              }
              className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-stone-950"
            >
              Swap Tokens
            </button>
            <button
              type="button"
              onClick={() =>
                dispatchAction({
                  type: 'SPIRIT_MERCHANT_SWAP',
                  playerId: playerId!,
                  swap: false,
                  stepId,
                })
              }
              className="rounded-xl border border-stone-600 bg-stone-800 px-4 py-2 text-xs font-bold text-stone-100"
            >
              No Swap
            </button>
          </div>
        </div>
      );
    }

    // ACTOR: THIEF STEAL
    if (prompt.kind === 'THIEF_STEAL') {
      return (
        <div
          className={`space-y-3 rounded-2xl border-2 border-rose-400/70 bg-stone-950/95 p-4 text-center shadow-2xl backdrop-blur-md ${turnFrameClass}`}
        >
          <YourTurnPill label="Steal an Honor Token" />
          <p className="text-[0.7rem] font-bold uppercase tracking-widest text-rose-300">
            Thief · Your House is Revealed
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {prompt.validTargetIds.map((tid) => {
              const count = view.players.find((p) => p.id === tid)?.tokenCount ?? 1;
              const idx = Math.min(thiefTokenIdx, count - 1);
              return (
                <button
                  key={tid}
                  type="button"
                  onClick={() => {
                    setThiefTokenIdx(idx);
                    dispatchAction(
                      {
                        type: 'THIEF_STEAL',
                        playerId: playerId!,
                        targetId: tid,
                        theirTokenIndex: idx,
                        stepId,
                      },
                      'card-play',
                    );
                  }}
                  className="rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-stone-950 hover:bg-amber-400"
                >
                  Steal from {nameOf(view.players, tid)} ({count})
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() =>
              dispatchAction({
                type: 'THIEF_STEAL',
                playerId: playerId!,
                targetId: null,
                stepId,
              })
            }
            className="rounded-xl border border-stone-600 bg-stone-800 px-4 py-1.5 text-xs font-bold text-stone-200"
          >
            Decline Steal
          </button>
        </div>
      );
    }

    // ACTOR: SHINOBI DECIDE KILL
    if (prompt.kind === 'SHINOBI_DECIDE_KILL') {
      return (
        <div
          className={`flex flex-col items-center gap-3 rounded-2xl border-2 border-indigo-400/80 bg-stone-950/95 p-4 text-center shadow-2xl backdrop-blur-md ${turnFrameClass}`}
        >
          <YourTurnPill label="Kill or Spare?" />
          <p className="inline-flex items-center gap-1.5 text-[0.7rem] font-bold uppercase tracking-widest text-indigo-300">
            <CategoryIcon category="SHINOBI" className="h-3.5 w-3.5" />
            Shinobi · Private Peek
          </p>
          <p className="text-xs text-stone-200">
            <span className="font-bold">{nameOf(view.players, prompt.targetId)}</span> is:
          </p>
          <HouseCardFrame card={prompt.houseCard} size="sm" />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() =>
                dispatchAction(
                  { type: 'SHINOBI_DECIDE', playerId: playerId!, kill: true, stepId },
                  'card-play',
                )
              }
              className="rounded-xl bg-rose-600 px-5 py-2 text-xs font-bold text-white hover:bg-rose-500"
            >
              KILL
            </button>
            <button
              type="button"
              onClick={() =>
                dispatchAction(
                  { type: 'SHINOBI_DECIDE', playerId: playerId!, kill: false, stepId },
                  'card-deal',
                )
              }
              className="rounded-xl border border-stone-600 bg-stone-800 px-5 py-2 text-xs font-bold text-stone-100 hover:bg-stone-700"
            >
              Spare
            </button>
          </div>
        </div>
      );
    }

    return null;
  };

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={`${view.phase}-${view.nightStep ?? 'none'}-${view.stepId}`}
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.97 }}
        transition={{ duration: 0.24, ease: 'easeOut' }}
      >
        {renderContent()}
      </motion.div>
    </AnimatePresence>
  );
}
