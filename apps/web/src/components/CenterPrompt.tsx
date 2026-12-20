import { useEffect, useState } from 'react';
import type {
  GameAction,
  NinjaCard,
  PlayerGameView,
  PublicPlayerView,
} from '@notn/shared';
import {
  formatHouse,
  houseBadgeClass,
  phaseTitle,
} from '../lib/theme.js';
import { HouseCardFrame, NinjaCardFrame } from './CardFrame.js';

interface CenterPromptProps {
  view: PlayerGameView;
  playerId: string | null;
  secondsLeft: number | null;
  selectedTargets: string[];
  onToggleTarget: (targetId: string) => void;
  onAction: (action: GameAction) => void;
  onExplainCard: (card: NinjaCard) => void;
  onReturnHome: () => void;
}

function nameOf(players: PublicPlayerView[], id: string): string {
  return players.find((p) => p.id === id)?.name ?? id;
}

export function CenterPrompt({
  view,
  playerId,
  secondsLeft,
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

  // Reset local selection state on every new input barrier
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

  // GAME OVER STANDINGS
  if (view.phase === 'GAME_OVER') {
    const standings = view.finalStandings ?? [];
    return (
      <div className="space-y-4 rounded-2xl border border-amber-500/50 bg-stone-950/92 p-4 shadow-2xl backdrop-blur-md">
        <div className="text-center">
          <p className="text-xs font-bold uppercase tracking-widest text-amber-400">
            Match Complete
          </p>
          <h2 className="mt-0.5 text-xl font-black text-stone-50">
            Final Standings
          </h2>
          <p className="mt-0.5 text-xs text-stone-300">
            Winner{view.winnerIds.length > 1 ? 's' : ''}:{' '}
            <span className="font-bold text-amber-300">
              {view.winnerIds.map((id) => nameOf(view.players, id)).join(' & ')}
            </span>
          </p>
        </div>

        <ol className="space-y-2">
          {standings.map((row) => (
            <li
              key={row.playerId}
              className={`flex items-center justify-between rounded-xl border px-3 py-2 ${
                row.place === 1
                  ? 'border-amber-400/60 bg-amber-950/35'
                  : 'border-stone-800 bg-stone-900/70'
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
              <div className="text-base font-black text-amber-300">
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
      <div className="space-y-3 rounded-2xl border border-amber-500/40 bg-stone-950/92 p-4 text-center shadow-2xl backdrop-blur-md">
        <p className="text-[0.7rem] font-bold uppercase tracking-widest text-amber-400">
          Round {view.roundNumber} ·{' '}
          {view.phase === 'HOUSE_REVEAL' ? 'House Reveal' : 'Honor Scoring'}
        </p>

        {summary && (
          <>
            <h2 className="text-lg font-black text-stone-50">
              {summary.winningHouse
                ? `House ${summary.winningHouse === 'LOTUS' ? 'Lotus' : 'Crane'} Wins!`
                : summary.mastermindPlayerId
                  ? 'Ronin Mastermind — No House Wins!'
                  : 'Total Tie!'}
            </h2>

            {summary.mastermindPlayerId && (
              <p className="rounded-lg border border-yellow-400/40 bg-yellow-950/40 px-2.5 py-1.5 text-xs font-semibold text-yellow-200">
                Mastermind triggered by{' '}
                {nameOf(view.players, summary.mastermindPlayerId)}!
              </p>
            )}

            <div className="flex flex-wrap justify-center gap-1.5">
              {revealedEntries.map(([pid, house]) => (
                <span
                  key={pid}
                  className={`rounded-lg border px-2 py-1 text-xs font-semibold ${houseBadgeClass(house)}`}
                >
                  {nameOf(view.players, pid)}: {formatHouse(house)}
                </span>
              ))}
            </div>

            <div className="rounded-xl border border-stone-800 bg-stone-900/80 p-2.5 text-xs text-stone-300">
              <span className="font-semibold text-amber-300">
                Honor Tokens Awarded:{' '}
              </span>
              {summary.awardedPlayerIds.length > 0
                ? summary.awardedPlayerIds
                    .map((id) => nameOf(view.players, id))
                    .join(', ')
                : 'None'}
            </div>

            {self && (
              <p className="text-xs text-stone-400">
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
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-stone-700/80 bg-stone-950/92 p-4 text-center shadow-2xl backdrop-blur-md">
        <div>
          <p className="text-[0.7rem] font-bold uppercase tracking-widest text-amber-400">
            Round {view.roundNumber} · Secret Allegiance
          </p>
          <h2 className="text-base font-bold text-stone-50">
            Inspect Your House Card
          </h2>
        </div>

        {self ? (
          <>
            <HouseCardFrame
              card={self.seenHouseCard}
              covered={houseCovered}
              coveredLabel="Tap to Reveal"
              size="lg"
              onClick={() => setHouseCovered((c) => !c)}
            />
            <button
              type="button"
              disabled={prompt.ready}
              onClick={() =>
                onAction({
                  type: 'READY_HOUSE_VIEW',
                  playerId: playerId!,
                  stepId,
                })
              }
              className="rounded-xl bg-amber-500 px-6 py-2.5 text-sm font-bold text-stone-950 transition hover:bg-amber-400 disabled:bg-stone-700 disabled:text-stone-300"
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

  // NINJA DRAFT (1 of 3, then 1 of 2)
  if (prompt.kind === 'DRAFT_PICK') {
    const pack = self?.draftPack ?? [];
    return (
      <div className="space-y-3 rounded-2xl border border-stone-700/80 bg-stone-950/92 p-4 text-center shadow-2xl backdrop-blur-md">
        <div>
          <p className="text-[0.7rem] font-bold uppercase tracking-widest text-amber-400">
            Ninja Draft · Pick {prompt.pickNumber} of 2
          </p>
          <h2 className="text-sm font-bold text-stone-100">
            {prompt.alreadyPicked
              ? 'Card locked in — waiting for others…'
              : prompt.pickNumber === 1
                ? 'Choose 1 Ninja card to keep (pass 2 left)'
                : 'Choose 1 more Ninja card (discard the last)'}
          </h2>
        </div>

        {!prompt.alreadyPicked && self && pack.length > 0 && (
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {pack.map((card) => (
              <NinjaCardFrame
                key={card.id}
                card={card}
                size="md"
                onClick={() =>
                  onAction({
                    type: 'DRAFT_PICK',
                    playerId: playerId!,
                    cardId: card.id,
                    stepId,
                  })
                }
                onExplain={onExplainCard}
              />
            ))}
          </div>
        )}

        {self && self.hand.length > 0 && (
          <p className="text-[0.7rem] text-stone-400">
            First keep pinned in your hand tray below ({self.hand[0]!.name}).
          </p>
        )}
      </div>
    );
  }

  // FIXED PHASE BEATS (ANNOUNCE / PHASE_END)
  if (prompt.kind === 'PHASE_BEAT') {
    return (
      <div className="rounded-2xl border border-amber-500/40 bg-stone-950/90 px-5 py-6 text-center shadow-2xl backdrop-blur-md">
        <p className="text-xs font-bold uppercase tracking-[0.22em] text-amber-400">
          {prompt.beat === 'ANNOUNCE' ? 'Next Phase' : 'Phase Complete'}
        </p>
        <h2 className="mt-1 text-xl font-black text-stone-50">
          {phaseTitle(view.phase)}
        </h2>
        {secondsLeft !== null && (
          <p className="mt-2 text-xs text-stone-400">Advancing in {secondsLeft}s…</p>
        )}
      </div>
    );
  }

  // NIGHT DECLARE (No-Tell Play or Pass for every living player)
  if (prompt.kind === 'DECLARE_PHASE') {
    const matchingSet = new Set(prompt.matchingCardIds);
    const matchingCards = (self?.hand ?? []).filter((c) => matchingSet.has(c.id));

    const toggleCard = (id: string) => {
      setSelectedDeclareIds((prev) =>
        prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
      );
    };

    return (
      <div className="space-y-3 rounded-2xl border border-stone-700/80 bg-stone-950/92 p-4 text-center shadow-2xl backdrop-blur-md">
        <div>
          <p className="text-[0.7rem] font-bold uppercase tracking-widest text-amber-400">
            {phaseTitle(view.phase)} · Declare
          </p>
          <h2 className="text-base font-bold text-stone-50">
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
              <p className="rounded-lg bg-stone-900/80 px-3 py-2 text-xs text-stone-400">
                You hold no matching card for this phase. Tap Pass to keep timing
                hidden from the table.
              </p>
            )}

            <div className="flex flex-wrap justify-center gap-2 pt-1">
              {matchingCards.length > 0 && selectedDeclareIds.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onAction({
                      type: 'DECLARE_PHASE_CARDS',
                      playerId: playerId!,
                      cardIds: selectedDeclareIds,
                      stepId,
                    })
                  }
                  className="rounded-xl bg-amber-500 px-5 py-2 text-sm font-bold text-stone-950 hover:bg-amber-400"
                >
                  Play Selected ({selectedDeclareIds.length})
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  onAction({
                    type: 'DECLARE_PHASE_CARDS',
                    playerId: playerId!,
                    cardIds: [],
                    stepId,
                  })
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
      <div className="space-y-2 rounded-2xl border border-sky-500/40 bg-stone-950/92 p-4 text-center shadow-2xl backdrop-blur-md">
        <p className="text-[0.7rem] font-bold uppercase tracking-widest text-sky-400">
          {phaseTitle(view.phase)} · Resolving
        </p>
        <h2 className="text-base font-bold text-stone-50">
          Waiting for {actorName}
        </h2>
        <p className="text-xs text-stone-300">
          Resolving <span className="font-bold text-amber-200">{prompt.cardKind.replace(/_/g, ' ')}</span>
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
      <div className="space-y-2 rounded-2xl border border-rose-500/50 bg-stone-950/92 p-4 text-center shadow-2xl backdrop-blur-md">
        <p className="text-[0.7rem] font-bold uppercase tracking-widest text-rose-400">
          Lethal Attack · Reaction Window
        </p>
        <h2 className="text-base font-bold text-stone-50">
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
      <div className="space-y-3 rounded-2xl border-2 border-rose-500 bg-stone-950/95 p-4 text-center shadow-2xl backdrop-blur-md">
        <div>
          <p className="text-[0.7rem] font-bold uppercase tracking-widest text-rose-400">
            Under Attack!
          </p>
          <h2 className="text-base font-black text-stone-50">
            {nameOf(view.players, prompt.attackerId)} chose to KILL you!
          </h2>
          <p className="mt-0.5 text-xs text-stone-300">
            {reactCards.length > 0
              ? 'Play one reaction card (Mirror Monk OR Martyr), or accept fate.'
              : 'You have no reaction card. Tap Continue to resolve.'}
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
                  onAction({
                    type: 'REACT_TO_KILL',
                    playerId: playerId!,
                    cardId: card.id,
                    stepId,
                  })
                }
                onExplain={onExplainCard}
              />
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={() =>
            onAction({
              type: 'REACT_TO_KILL',
              playerId: playerId!,
              cardId: null,
              stepId,
            })
          }
          className="rounded-xl border border-rose-400/50 bg-rose-950/60 px-5 py-2 text-sm font-bold text-rose-100 hover:bg-rose-900/70"
        >
          {reactCards.length > 0 ? 'Do Not React (Die)' : 'Accept Fate'}
        </button>
      </div>
    );
  }

  // ACTOR: PICK SINGLE TARGET
  if (prompt.kind === 'PICK_TARGET') {
    return (
      <div className="space-y-3 rounded-2xl border border-amber-500/50 bg-stone-950/92 p-4 text-center shadow-2xl backdrop-blur-md">
        <p className="text-[0.7rem] font-bold uppercase tracking-widest text-amber-400">
          Your Turn · {prompt.cardKind.replace(/_/g, ' ')}
        </p>
        <h2 className="text-sm font-bold text-stone-100">
          Choose a target player (tap a seat or button below)
        </h2>
        <div className="flex flex-wrap justify-center gap-2">
          {prompt.validTargetIds.map((tid) => (
            <button
              key={tid}
              type="button"
              onClick={() =>
                onAction({
                  type: 'SELECT_TARGET',
                  playerId: playerId!,
                  targetId: tid,
                  stepId,
                })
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
      <div className="space-y-3 rounded-2xl border border-rose-500/50 bg-stone-950/92 p-4 text-center shadow-2xl backdrop-blur-md">
        <p className="text-[0.7rem] font-bold uppercase tracking-widest text-rose-400">
          Your Turn · Shapeshifter
        </p>
        <h2 className="text-sm font-bold text-stone-100">
          Select 2 distinct players ({selectedTargets.length}/2 selected)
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
            onAction({
              type: 'SELECT_TWO_TARGETS',
              playerId: playerId!,
              targetAId: selectedTargets[0]!,
              targetBId: selectedTargets[1]!,
              stepId,
            })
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
      <div className="space-y-3 rounded-2xl border border-rose-500/60 bg-stone-950/95 p-4 text-center shadow-2xl backdrop-blur-md">
        <p className="text-[0.7rem] font-bold uppercase tracking-widest text-rose-400">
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
              onAction({
                type: 'SHAPESHIFTER_DECIDE',
                playerId: playerId!,
                swap: true,
                stepId,
              })
            }
            className="rounded-xl bg-rose-500 px-4 py-2 text-xs font-bold text-white hover:bg-rose-400"
          >
            Swap Houses
          </button>
          <button
            type="button"
            onClick={() =>
              onAction({
                type: 'SHAPESHIFTER_DECIDE',
                playerId: playerId!,
                swap: false,
                stepId,
              })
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
      <div className="space-y-3 rounded-2xl border border-rose-500/60 bg-stone-950/95 p-4 text-center shadow-2xl backdrop-blur-md">
        <p className="text-[0.7rem] font-bold uppercase tracking-widest text-rose-400">
          Grave Digger · Discard Pile
        </p>
        <h2 className="text-sm font-bold text-stone-100">
          Pick 1 discarded card to play now or keep for later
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
                  onAction({
                    type: 'GRAVE_DIGGER_PICK',
                    playerId: playerId!,
                    cardId: selectedId,
                    playImmediately: true,
                    stepId,
                  })
                }
                className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-stone-950 hover:bg-amber-400"
              >
                Play Immediately
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                onAction({
                  type: 'GRAVE_DIGGER_PICK',
                  playerId: playerId!,
                  cardId: selectedId,
                  playImmediately: false,
                  stepId,
                })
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
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-rose-500/60 bg-stone-950/95 p-4 text-center shadow-2xl backdrop-blur-md">
        <p className="text-[0.7rem] font-bold uppercase tracking-widest text-rose-400">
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
              onAction({
                type: 'TROUBLEMAKER_DECIDE',
                playerId: playerId!,
                reveal: true,
                stepId,
              })
            }
            className="rounded-xl bg-rose-500 px-4 py-2 text-xs font-bold text-white hover:bg-rose-400"
          >
            Expose Publicly
          </button>
          <button
            type="button"
            onClick={() =>
              onAction({
                type: 'TROUBLEMAKER_DECIDE',
                playerId: playerId!,
                reveal: false,
                stepId,
              })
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
      <div className="space-y-3 rounded-2xl border border-rose-500/60 bg-stone-950/95 p-4 text-center shadow-2xl backdrop-blur-md">
        <p className="text-[0.7rem] font-bold uppercase tracking-widest text-rose-400">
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
              {nameOf(view.players, tid)} (★{view.players.find((p) => p.id === tid)?.tokenCount ?? 0})
            </button>
          ))}
        </div>

        {activeTarget && (
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() =>
                onAction({
                  type: 'SPIRIT_MERCHANT_PEEK',
                  playerId: playerId!,
                  targetId: activeTarget.id,
                  peekType: 'HOUSE',
                  stepId,
                })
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
                  onAction({
                    type: 'SPIRIT_MERCHANT_PEEK',
                    playerId: playerId!,
                    targetId: activeTarget.id,
                    peekType: 'TOKEN',
                    tokenIndex: idx,
                    stepId,
                  })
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
      <div className="space-y-3 rounded-2xl border border-rose-500/60 bg-stone-950/95 p-4 text-center shadow-2xl backdrop-blur-md">
        <p className="text-[0.7rem] font-bold uppercase tracking-widest text-rose-400">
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
                  ★{val}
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
              onAction({
                type: 'SPIRIT_MERCHANT_SWAP',
                playerId: playerId!,
                swap: true,
                myTokenIndex: smMyIdx,
                theirTokenIndex: smTheirIdx,
                stepId,
              })
            }
            className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-stone-950"
          >
            Swap Tokens
          </button>
          <button
            type="button"
            onClick={() =>
              onAction({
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
      <div className="space-y-3 rounded-2xl border border-rose-500/60 bg-stone-950/95 p-4 text-center shadow-2xl backdrop-blur-md">
        <p className="text-[0.7rem] font-bold uppercase tracking-widest text-rose-400">
          Thief · Steal an Honor Token
        </p>
        <p className="text-xs text-stone-300">
          Your House is revealed. Pick a player with more tokens than you:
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
                  onAction({
                    type: 'THIEF_STEAL',
                    playerId: playerId!,
                    targetId: tid,
                    theirTokenIndex: idx,
                    stepId,
                  });
                }}
                className="rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-stone-950 hover:bg-amber-400"
              >
                Steal from {nameOf(view.players, tid)} (★{count})
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() =>
            onAction({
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
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-indigo-500/60 bg-stone-950/95 p-4 text-center shadow-2xl backdrop-blur-md">
        <p className="text-[0.7rem] font-bold uppercase tracking-widest text-indigo-300">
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
              onAction({
                type: 'SHINOBI_DECIDE',
                playerId: playerId!,
                kill: true,
                stepId,
              })
            }
            className="rounded-xl bg-rose-600 px-5 py-2 text-xs font-bold text-white hover:bg-rose-500"
          >
            KILL
          </button>
          <button
            type="button"
            onClick={() =>
              onAction({
                type: 'SHINOBI_DECIDE',
                playerId: playerId!,
                kill: false,
                stepId,
              })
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
}
