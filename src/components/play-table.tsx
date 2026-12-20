"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRoom } from "@/client/useRoom";
import { cardName, cardNight, cardText, factionName, houseName, nightNames } from "@/lib/cards";
import { authPath } from "@/lib/identity";
import type {
  GameEvent, GameObservation, PlayChoice, PlayChoiceOption, PrivateSelf, PublicGame, ResultRow,
} from "@/lib/play";
import type { RoomView } from "@/lib/rooms";
import { PlayerAvatar } from "./avatars";
import { DepartureVote, ExitControl } from "./room-departure";
import { useRoomCommand, type RoomChoice, type RoomDelivery } from "./use-room-command";

type Names = (seatId: string) => string;
type Seat = PublicGame["seats"][number];
type Option = { key: string; label: string; detail?: string };
type Group = { id: string; label: string; mode: "one" | "two" | "any"; options: Option[]; empty?: string };
type Plan = { groups: Group[]; choice: PlayChoice | null; summary: string | null };
type Selection = Record<string, string[]>;

const soundKey = "moonlit-table-sound";

function possessive(name: string) {
  return name === "You" ? "Your" : `${name}’s`;
}

function namesFor(view: RoomView): Names {
  const known = new Map(view.roster.map((member) => [member.userId, member.username]));
  for (const row of view.publicBoard.results ?? []) known.set(row.userId, row.username);
  const seats = view.publicBoard.game?.seats ?? [];
  return (id) => {
    if (id === view.selfId) return "You";
    return known.get(id) ?? `Seat ${seats.find((seat) => seat.seatId === id)?.seatNo ?? "?"}`;
  };
}

function shortName(name: string) {
  return name.length > 9 ? `${name.slice(0, 8)}…` : name;
}

function listNames(ids: string[], name: Names) {
  const names = ids.map(name);
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

function ordinal(place: number) {
  const suffix = place % 10 === 1 && place !== 11 ? "st" : place % 10 === 2 && place !== 12 ? "nd"
    : place % 10 === 3 && place !== 13 ? "rd" : "th";
  return `${place}${suffix}`;
}

function nightOfCard(cardId: string) {
  const night = cardNight(cardId);
  return night ? `${nightNames[night]} night` : "Special";
}

function describeOutcome(outcome: NonNullable<PublicGame["recap"]>["outcome"], name: Names) {
  switch (outcome.kind) {
    case "house":
      return `House ${factionName(outcome.house)} wins the round.`;
    case "override":
      return `${possessive(name(outcome.holder))} Mastermind decides the round for ${factionName(outcome.house)}.`;
    case "tie":
      return "The round is tied.";
    default: {
      const unreachable: never = outcome;
      throw new Error(`Unhandled outcome ${JSON.stringify(unreachable)}`);
    }
  }
}

function describeTokenMove(event: Extract<GameEvent, { kind: "tokenMoved" }>, name: Names) {
  const cause = event.cause;
  switch (cause) {
    case "steal":
      return `${name(event.to)} stole a token from ${event.from === "supply" ? "the supply" : name(event.from)}.`;
    case "martyr":
      return `${name(event.to)} gained Honor as a Martyr.`;
    case "award":
      return `${name(event.to)} gained Honor.`;
    default: {
      const unreachable: never = cause;
      throw new Error(`Unhandled cause ${String(unreachable)}`);
    }
  }
}

function describeEvent(event: GameEvent, name: Names): string {
  switch (event.kind) {
    case "roundStarted":
      return `Round ${event.round} begins with ${event.seats} players.`;
    case "draftPassed":
      return "Remaining cards passed to the next player.";
    case "draftComplete":
      return "Draft complete.";
    case "declarationsRevealed": {
      const night = `${nightNames[event.night]} night`;
      const plays = event.cards.map((card) => `${name(card.seatId)} played ${cardName(card.cardId)}`);
      const passers = listNames(event.passed, name);
      if (plays.length === 0) {
        return passers ? `${night}: ${passers} passed.` : `${night}: nobody played a card.`;
      }
      const played = `${night}: ${plays.join(", ")}.`;
      return passers ? `${played} ${passers} passed.` : played;
    }
    case "resolving":
      return `${possessive(name(event.seatId))} ${cardName(event.cardId)} ${event.nested ? "is played immediately" : "resolves"}.`;
    case "cancelled":
      return `${possessive(name(event.seatId))} ${cardName(event.cardId)} is cancelled.`;
    case "targeted":
      return `${possessive(name(event.seatId))} ${cardName(event.cardId)} targets ${event.targets.map(name).join(" and ")}.`;
    case "houseRevealed":
      return `${possessive(name(event.seatId))} House is revealed: ${houseName(event.houseId)}.`;
    case "houseCovered":
      return "Revealed Houses are covered again.";
    case "mastermindRevealed":
      return `${name(event.seatId)} revealed the Mastermind.`;
    case "recovered":
      return event.played
        ? `${name(event.seatId)} recovered and played ${cardName(event.played)}.`
        : `${name(event.seatId)} recovered a card and kept it.`;
    case "tokenMoved":
      return describeTokenMove(event, name);
    case "tokensExchanged":
      return `${name(event.seatIds[0])} and ${name(event.seatIds[1])} exchanged tokens.`;
    case "attempt":
      return `${name(event.attacker)} attacked ${event.attacker !== event.target ? name(event.target) : name(event.attacker) === "You" ? "yourself" : "themselves"} with ${cardName(event.cardId)}.`;
    case "reaction":
      return `${name(event.seatId)} reacted with ${cardName(event.cardId)}.`;
    case "died":
      return `${name(event.seatId)} ${event.seatId === event.by ? "fell" : name(event.seatId) === "You" ? "were eliminated" : "was eliminated"}.`;
    case "effectEnded":
      return `${cardName(event.cardId)} finished.`;
    case "nightEnded":
      return event.early ? "The night ended early." : "The night ended.";
    case "awards":
      return `${describeOutcome(event.outcome, name)} ${event.recipients.length} ${event.recipients.length === 1 ? "player gains" : "players gain"} Honor.`;
    case "seatsDeparted":
      return `${event.seatIds.map(name).join(" and ")} left the match.${event.roundVoided ? " The round restarts." : ""}`;
    default: {
      const unreachable: never = event;
      throw new Error(`Unhandled event ${JSON.stringify(unreachable)}`);
    }
  }
}

function describeObservation(entry: GameObservation, name: Names) {
  const source = entry.source === "deal" ? "Dealt" : cardName(entry.source);
  switch (entry.kind) {
    case "house":
      return `${source}: ${possessive(name(entry.subject))} House is ${houseName(entry.houseId)}.`;
    case "pair":
      return `${source}: ${possessive(name(entry.subjects[0]))} House is ${houseName(entry.houseIds[0])}, ${possessive(name(entry.subjects[1]))} is ${houseName(entry.houseIds[1])}.`;
    case "mystic":
      return `${source}: ${possessive(name(entry.subject))} House is ${houseName(entry.houseId)}; ${entry.cardId ? `they hold ${cardName(entry.cardId)}` : "they hold no cards"}.`;
    case "token":
      return `${source}: one of ${possessive(name(entry.subject))} tokens is worth ${entry.value}.`;
    case "swap":
      return `${source}: you ${entry.swapped ? "swapped" : "kept"} the Houses of ${name(entry.subjects[0])} and ${name(entry.subjects[1])}.`;
    default: {
      const unreachable: never = entry;
      throw new Error(`Unhandled observation ${JSON.stringify(unreachable)}`);
    }
  }
}

function cardOption(cardId: string): Option {
  return { key: cardId, label: cardName(cardId), detail: `${nightOfCard(cardId)} · ${cardText(cardId)}` };
}

function seatOption(seatId: string, name: Names, seats: Seat[]): Option {
  const seatNo = seats.find((seat) => seat.seatId === seatId)?.seatNo;
  return { key: seatId, label: `${name(seatId)} · seat ${seatNo ?? "?"}` };
}

function yesNo(id: string, label: string, yes: string, no: string, sel: Selection, build: (yes: boolean) => PlayChoice): Plan {
  const picked = sel[id]?.[0];
  return {
    groups: [{ id, label, mode: "one", options: [{ key: "yes", label: yes }, { key: "no", label: no }] }],
    choice: picked ? build(picked === "yes") : null,
    summary: picked ? (picked === "yes" ? yes : no) : null,
  };
}

function planFor(option: PlayChoiceOption, sel: Selection, self: PrivateSelf, name: Names, seats: Seat[]): Plan {
  const one = (id: string) => sel[id]?.[0];
  switch (option.type) {
    case "PICK": {
      const card = one("pick");
      return {
        groups: [{ id: "pick", label: "Card to keep (choose one)", mode: "one", options: option.cardIds.map(cardOption) }],
        choice: card ? { type: "PICK", cardId: card } : null,
        summary: card ? `keep ${cardName(card)}` : null,
      };
    }
    case "DECLARE": {
      const cards = option.cardIds.filter((id) => sel.declare?.includes(id));
      return {
        groups: [{
          id: "declare", label: "Cards to play (choose any)", mode: "any", options: option.cardIds.map(cardOption),
          empty: "You have no cards for this night.",
        }],
        choice: { type: "DECLARE", cardIds: cards },
        summary: cards.length ? `play ${cards.map(cardName).join(" and ")}` : "pass",
      };
    }
    case "TARGET": {
      const seat = one("target");
      return {
        groups: [{ id: "target", label: "Target (choose one)", mode: "one", options: option.seatIds.map((id) => seatOption(id, name, seats)) }],
        choice: seat ? { type: "TARGET", seatId: seat } : null,
        summary: seat ? `target ${name(seat)}` : null,
      };
    }
    case "PAIR": {
      const pair = sel.pair ?? [];
      return {
        groups: [{ id: "pair", label: "Two players (choose two)", mode: "two", options: option.seatIds.map((id) => seatOption(id, name, seats)) }],
        choice: pair.length === 2 ? { type: "PAIR", seatIds: [pair[0], pair[1]] } : null,
        summary: pair.length === 2 ? `look at ${name(pair[0])} and ${name(pair[1])}` : null,
      };
    }
    case "SWAP":
      return yesNo("swap", "Swap their Houses? (choose one)", "Swap Houses", "Keep Houses", sel, (yes) => ({ type: "SWAP", yes }));
    case "EXPOSE":
      return yesNo("expose", "Expose that House? (choose one)", "Expose", "Keep hidden", sel, (yes) => ({ type: "EXPOSE", yes }));
    case "STRIKE":
      return yesNo("strike", "Strike? (choose one)", "Strike", "Hold back", sel, (yes) => ({ type: "STRIKE", yes }));
    case "RECOVER": {
      const picked = one("recover");
      const [cardId, mode] = picked?.split("|") ?? [];
      return {
        groups: [{
          id: "recover", label: "Recovered card (choose one)", mode: "one",
          options: option.options.flatMap((entry) => entry.modes.map((each) => ({
            key: `${entry.cardId}|${each}`,
            label: `${cardName(entry.cardId)} — ${each === "immediate" ? "play now" : "keep"}`,
            detail: `${nightOfCard(entry.cardId)} · ${cardText(entry.cardId)}`,
          }))),
        }],
        choice: cardId && (mode === "immediate" || mode === "keep") ? { type: "RECOVER", cardId, mode } : null,
        summary: cardId ? `${mode === "immediate" ? "play" : "keep"} ${cardName(cardId)}` : null,
      };
    }
    case "INSPECT": {
      const picked = one("inspect")?.split("|");
      const options: Option[] = [
        ...option.houseSeatIds.map((id) => ({ key: `house|${id}`, label: `${possessive(name(id))} House` })),
        ...option.tokens.flatMap((entry) => entry.tokenHandles.map((handle, index) => ({
          key: `token|${entry.seatId}|${handle}`, label: `${possessive(name(entry.seatId))} token ${index + 1}`,
        }))),
      ];
      let choice: PlayChoice | null = null;
      if (picked?.[0] === "house") choice = { type: "INSPECT", item: "house", seatId: picked[1] };
      if (picked?.[0] === "token") choice = { type: "INSPECT", item: "token", seatId: picked[1], tokenHandle: picked[2] };
      return {
        groups: [{ id: "inspect", label: "Inspect (choose one)", mode: "one", options }],
        choice,
        summary: picked ? `inspect ${options.find((entry) => entry.key === one("inspect"))?.label ?? ""}` : null,
      };
    }
    case "TRADE": {
      const exchange = one("exchange");
      const groups: Group[] = [{
        id: "exchange", label: "Exchange (choose one)", mode: "one",
        options: [
          { key: "none", label: "No exchange" },
          ...(option.giveHandles.length && option.takeHandles.length ? [{ key: "swap", label: "Exchange tokens" }] : []),
        ],
      }];
      if (exchange === "swap") {
        groups.push({
          id: "give", label: "Your token to give (choose one)", mode: "one",
          options: option.giveHandles.map((handle, index) => {
            const value = self.tokens.find((token) => token.handle === handle)?.value;
            return { key: handle, label: `Your token ${index + 1}${value ? ` (${value} Honor)` : ""}` };
          }),
        }, {
          id: "take", label: "Their token to take (choose one)", mode: "one",
          options: option.takeHandles.map((handle, index) => ({ key: handle, label: `Their token ${index + 1}` })),
        });
      }
      const give = one("give");
      const take = one("take");
      let choice: PlayChoice | null = null;
      if (exchange === "none") choice = { type: "TRADE", exchange: "none" };
      if (exchange === "swap" && give && take) choice = { type: "TRADE", exchange: "swap", giveHandle: give, takeHandle: take };
      return { groups, choice, summary: choice ? (exchange === "none" ? "no exchange" : "exchange tokens") : null };
    }
    case "STEAL": {
      const picked = one("steal")?.split("|");
      const options: Option[] = [
        { key: "none", label: "Don’t steal" },
        ...option.targets.flatMap((entry) => entry.tokenHandles.map((handle, index) => ({
          key: `take|${entry.seatId}|${handle}`, label: `Take ${possessive(name(entry.seatId))} token ${index + 1}`,
        }))),
      ];
      let choice: PlayChoice | null = null;
      if (picked?.[0] === "none") choice = { type: "STEAL", steal: "none" };
      if (picked?.[0] === "take") choice = { type: "STEAL", steal: "take", seatId: picked[1], tokenHandle: picked[2] };
      return {
        groups: [{ id: "steal", label: "Steal (choose one)", mode: "one", options }],
        choice,
        summary: picked ? (picked[0] === "none" ? "don’t steal" : "steal a token") : null,
      };
    }
    case "REACT": {
      const picked = one("react");
      return {
        groups: [{
          id: "react", label: "Reaction (choose one)", mode: "one",
          options: [{ key: "pass", label: "Pass" }, ...option.cardIds.map((id) => ({ ...cardOption(id), key: `card|${id}`, label: `Play ${cardName(id)}` }))],
        }],
        choice: picked === "pass" ? { type: "REACT", react: "pass" }
          : picked ? { type: "REACT", react: "card", cardId: picked.slice(5) } : null,
        summary: picked === "pass" ? "pass" : picked ? `play ${cardName(picked.slice(5))}` : null,
      };
    }
    default: {
      const unreachable: never = option;
      throw new Error(`Unhandled option ${JSON.stringify(unreachable)}`);
    }
  }
}

function toggleKey(group: Group, current: string[], key: string) {
  switch (group.mode) {
    case "one":
      return [key];
    case "two":
      return current.includes(key) ? current.filter((entry) => entry !== key) : [...current, key].slice(-2);
    case "any":
      return current.includes(key) ? current.filter((entry) => entry !== key) : [...current, key];
    default: {
      const unreachable: never = group.mode;
      throw new Error(`Unhandled mode ${String(unreachable)}`);
    }
  }
}

function phaseLabel(game: PublicGame) {
  const phase = game.phase;
  switch (phase.kind) {
    case "draft":
      return `Draft · pick ${phase.pick} of 2`;
    case "declare":
      return `${nightNames[phase.night]} night · play cards`;
    case "resolve":
      return `${nightNames[phase.night]} night · resolving`;
    case "recap":
      return "Round recap";
    default: {
      const unreachable: never = phase;
      throw new Error(`Unhandled phase ${JSON.stringify(unreachable)}`);
    }
  }
}

function instruction(game: PublicGame, self: PrivateSelf, canContinue: boolean, name: Names) {
  const mine = self.choices.length > 0;
  const prompt = game.prompt;
  if (!prompt) return "Resolving…";
  switch (prompt.kind) {
    case "barrier":
      if (prompt.barrier === "recap") {
        return canContinue ? "Round over. Continue when you’re ready." : `${prompt.submitted} of ${prompt.required} ready for the next round`;
      }
      if (mine) {
        return prompt.barrier === "draft"
          ? "Choose a card to keep"
          : `Play your ${game.phase.kind === "declare" ? nightNames[game.phase.night] : ""} cards or pass`;
      }
      return `${prompt.submitted} of ${prompt.required} locked in`;
    case "waiting":
      return prompt.seatId === self.seatId
        ? `Your move: resolve ${cardName(prompt.cardId)}`
        : `Waiting for ${name(prompt.seatId)} (${cardName(prompt.cardId)})`;
    case "reaction":
      return prompt.target === self.seatId
        ? `${prompt.attacker === self.seatId ? "You attacked yourself" : `${name(prompt.attacker)} attacked you`}. Choose a reaction.`
        : `Waiting for ${name(prompt.target)} to react`;
    default: {
      const unreachable: never = prompt;
      throw new Error(`Unhandled prompt ${JSON.stringify(unreachable)}`);
    }
  }
}

function arcPlacement(index: number, count: number): CSSProperties {
  if (count <= 7) {
    const angle = count === 1 ? Math.PI / 2 : ((200 - (index * 220) / (count - 1)) * Math.PI) / 180;
    return { left: `${50 + 41 * Math.cos(angle)}%`, top: `${54 - 44 * Math.sin(angle)}%` };
  }
  const top = Math.min(5, Math.ceil(count / 2));
  const bottom = count - top;
  const left = Math.ceil(bottom / 2);
  if (index < left) return { gridRow: 2, gridColumn: left - index };
  if (index < left + top) return { gridRow: 1, gridColumn: index - left + 1 };
  return { gridRow: 2, gridColumn: 5 - (index - left - top) };
}

function SeatChip({ seat, name, view, game, style }: {
  seat: Seat; name: string; view: RoomView; game: PublicGame; style: CSSProperties;
}) {
  const [expanded, setExpanded] = useState(false);
  const member = view.roster.find((entry) => entry.userId === seat.seatId);
  const prompt = game.prompt;
  const acting = (prompt?.kind === "waiting" && prompt.seatId === seat.seatId) ||
    (prompt?.kind === "reaction" && prompt.target === seat.seatId);
  const played = game.table.filter((card) => card.seatId === seat.seatId && card.status !== "flipped");
  const states = [
    !seat.active ? "left the match" : seat.alive === false ? "out this round" : null,
    member && !member.connected ? "offline" : null,
    seat.house ? `House ${houseName(seat.house)} revealed` : null,
    `${seat.tokenCount} Honor ${seat.tokenCount === 1 ? "token" : "tokens"}`,
    acting ? "acting now" : null,
    view.hostId === seat.seatId ? "host" : null,
  ].filter(Boolean);
  return (
    <li className={`seat-chip${seat.alive === false || !seat.active ? " is-out" : ""}${acting ? " is-acting" : ""}`} style={style}>
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
        aria-label={`${name}, seat ${seat.seatNo}: ${states.join(", ")}`}>
        <span className="seat-avatar"><PlayerAvatar id={member?.avatarId ?? ((seat.seatNo % 12) + 1)} /></span>
        <span className="seat-name">{expanded ? name : shortName(name)}</span>
        <span className="seat-meta">
          <span>#{seat.seatNo}</span>
          <span aria-hidden="true">◆{seat.tokenCount}</span>
        </span>
        {seat.alive === false && <span className="seat-flag" aria-hidden="true">✕ Out</span>}
        {!seat.active && <span className="seat-flag" aria-hidden="true">Left</span>}
        {member && !member.connected && <span className="seat-flag" aria-hidden="true">Offline</span>}
        {seat.house && <span className="seat-house" aria-hidden="true">{houseName(seat.house)}</span>}
        {played.length > 0 && <span className="seat-cards" aria-hidden="true">{played.map((card) => cardName(card.cardId)).join(", ")}</span>}
      </button>
    </li>
  );
}

function useCue(enabled: boolean, trigger: string | null) {
  const audio = useRef<AudioContext | undefined>(undefined);
  useEffect(() => {
    if (!enabled || !trigger || typeof AudioContext === "undefined") return;
    const context = audio.current ??= new AudioContext();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const now = context.currentTime;
    oscillator.frequency.value = 587;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.06, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.3);
  }, [enabled, trigger]);
  useEffect(() => () => void audio.current?.close(), []);
}

function PrivateDetails({ self, name }: { self: PrivateSelf; name: Names }) {
  const points = self.tokens.reduce((total, token) => total + token.value, 0);
  return (
    <div className="private-details">
      <p><strong>Your House:</strong> {self.house.covered ? "Hidden from you" : houseName(self.house.houseId)}</p>
      <p><strong>Your Honor:</strong> {self.tokens.length
        ? `${self.tokens.map((token) => token.value).join(" + ")} = ${points}` : "no tokens yet"}</p>
      <h3>Your hand</h3>
      {self.hand.length ? (
        <ul className="hand" aria-label="Your hand">
          {self.hand.map((card) => (
            <li key={card.cardId} className={card.status === "expired" ? "is-expired" : undefined}>
              <strong>{cardName(card.cardId)}</strong>
              <span>{card.status === "expired" ? "Expired" : nightOfCard(card.cardId)}</span>
            </li>
          ))}
        </ul>
      ) : <p className="field-hint">No cards in hand.</p>}
      {self.draft?.selection && <p>Kept this pick: <strong>{cardName(self.draft.selection)}</strong></p>}
      {self.declaration && <p>{self.declaration.length
        ? `You played ${self.declaration.map(cardName).join(" and ")}.` : "You passed this night."}</p>}
      {self.recoverSample && <p>Recovered from the discard: {self.recoverSample.map(cardName).join(" or ")}.</p>}
      {self.reward && <p>Round reward: {self.reward.join(" + ")} Honor.</p>}
      {self.observations.length > 0 && <>
        <h3>What you know</h3>
        <ul className="observations">
          {self.observations.map((entry) => <li key={entry.seq}>{describeObservation(entry, name)}</li>)}
        </ul>
      </>}
    </div>
  );
}

// Keyed by step so selections never carry into a later prompt.
function ActionPanel({ option, self, name, seats, disabled, onConfirm }: {
  option: PlayChoiceOption; self: PrivateSelf; name: Names; seats: Seat[]; disabled: boolean;
  onConfirm: (choice: PlayChoice) => void;
}) {
  const [values, setValues] = useState<Selection>({});
  const plan = planFor(option, values, self, name, seats);
  function toggle(group: Group, key: string) {
    const next = { ...values, [group.id]: toggleKey(group, values[group.id] ?? [], key) };
    if (group.id === "exchange" && key === "none") {
      delete next.give;
      delete next.take;
    }
    setValues(next);
  }
  return (
    <div className="action-panel">
      {plan.groups.map((group) => (
        <div role="group" aria-labelledby={`group-${group.id}`} key={group.id} className="choice-group">
          <h3 id={`group-${group.id}`}>{group.label}</h3>
          {group.options.length === 0 && group.empty && <p className="field-hint">{group.empty}</p>}
          <div className="choice-options">
            {group.options.map((entry) => {
              const pressed = (values[group.id] ?? []).includes(entry.key);
              return (
                <button key={entry.key} type="button" className="choice" aria-pressed={pressed} disabled={disabled}
                  onClick={() => toggle(group, entry.key)}>
                  <span className="choice-mark" aria-hidden="true">{pressed ? "✓" : ""}</span>
                  <span className="choice-label">{entry.label}</span>
                  {entry.detail && <span className="choice-detail">{entry.detail}</span>}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <div className="confirm-bar">
        <button type="button" className="button primary" disabled={disabled || !plan.choice}
          onClick={() => plan.choice && onConfirm(plan.choice)}>
          {plan.summary ? `Confirm ${plan.summary}` : "Confirm"}
        </button>
      </div>
    </div>
  );
}

function Recap({ game, name }: { game: PublicGame; name: Names }) {
  const recap = game.recap;
  if (!recap) return null;
  const revealed = Object.entries(recap.revealed);
  return (
    <div className="recap">
      <p><strong>{describeOutcome(recap.outcome, name)}</strong></p>
      {recap.recipients.length > 0 && <p>Honor to {recap.recipients.map(name).join(", ")}.</p>}
      {recap.mastermind && <p>{name(recap.mastermind)} held the Mastermind.</p>}
      {revealed.length > 0 && (
        <ul className="recap-houses" aria-label="Revealed Houses">
          {revealed.map(([seatId, house]) => <li key={seatId}>{name(seatId)}: {houseName(house)}</li>)}
        </ul>
      )}
    </div>
  );
}

function TableView({ view, game, self, delivery, roomId, sessionId }: {
  view: RoomView; game: PublicGame; self: PrivateSelf; delivery: RoomDelivery; roomId: string; sessionId: string;
}) {
  const { action, command, disabled } = useRoomCommand(roomId, view, sessionId, delivery);
  const [revealedStep, setRevealedStep] = useState<string | null>(null);
  const [sound, setSound] = useState(() => typeof localStorage !== "undefined" && localStorage.getItem(soundKey) === "on");
  const name = namesFor(view);
  const stepId = view.stepId ?? "";
  const revealed = revealedStep === stepId;
  const canContinue = view.legalActions.includes("CONTINUE");
  const option = self.choices[0];
  const yourMove = Boolean(option) || canContinue;
  useCue(sound, yourMove ? stepId : null);

  useEffect(() => {
    function cover() {
      if (document.visibilityState !== "visible") setRevealedStep(null);
    }
    document.addEventListener("visibilitychange", cover);
    window.addEventListener("pagehide", cover);
    return () => {
      document.removeEventListener("visibilitychange", cover);
      window.removeEventListener("pagehide", cover);
    };
  }, []);

  const seats = [...game.seats].sort((a, b) => a.seatNo - b.seatNo);
  const selfIndex = seats.findIndex((seat) => seat.seatId === self.seatId);
  const opponents = [...seats.slice(selfIndex + 1), ...seats.slice(0, selfIndex)];
  const selfSeat = seats[selfIndex];
  const dense = opponents.length > 7;
  const events = game.events.slice(-5);
  const queue = game.table.filter((card) => card.status === "queued" || card.status === "resolving");

  function toggleSound() {
    const next = !sound;
    setSound(next);
    localStorage.setItem(soundKey, next ? "on" : "off");
  }

  function confirm(choice: PlayChoice) {
    const input: RoomChoice = { kind: "CHOOSE", payload: { choice } };
    command(input);
  }

  return (
    <div className="play-table">
      <header className="play-status">
        <span className="play-round">Round {game.round}</span>
        <span className="play-phase">{phaseLabel(game)}</span>
        <span className={`play-connection${delivery.reconnecting ? " is-offline" : ""}`} role="status">
          {delivery.reconnecting ? "Reconnecting…" : "Connected"}
        </span>
        <button type="button" className="sound-toggle" aria-pressed={sound} onClick={toggleSound}>
          {sound ? "Sound on" : "Sound off"}
        </button>
      </header>

      <ul className={`table-ring${dense ? " is-dense" : ""}`} aria-label="Other players, clockwise from your left">
        {opponents.map((seat, index) => (
          <SeatChip key={seat.seatId} seat={seat} name={name(seat.seatId)} view={view} game={game}
            style={arcPlacement(index, opponents.length)} />
        ))}
      </ul>

      <section className="table-center" aria-label="Table">
        <h2 className="play-instruction">{instruction(game, self, canContinue, name)}</h2>
        {queue.length > 0 && (
          <ol className="queue" aria-label="Cards in play">
            {queue.map((card) => (
              <li key={`${card.cardId}-${card.seatId}`} className={card.status === "resolving" ? "is-resolving" : undefined}>
                <strong>{cardName(card.cardId)}</strong> · {name(card.seatId)}{card.status === "resolving" ? " · resolving" : ""}
              </li>
            ))}
          </ol>
        )}
        {game.phase.kind === "recap" && <Recap game={game} name={name} />}
        {canContinue && (
          <button type="button" className="button primary" disabled={disabled}
            onClick={() => command({ kind: "CONTINUE", payload: {} })}>Continue</button>
        )}
        <ol className="event-log" aria-label="Recent events" aria-live="polite">
          {events.map((event) => <li key={event.seq}>{describeEvent(event, name)}</li>)}
        </ol>
      </section>

      <section className={`self-tray${yourMove ? " is-turn" : ""}`} aria-label="Your seat">
        <div className="self-heading">
          <span className="seat-avatar"><PlayerAvatar id={view.roster.find((member) => member.userId === self.seatId)?.avatarId ?? 1} /></span>
          <div>
            <strong>You · seat {selfSeat?.seatNo}</strong>
            <span className="field-hint">{self.alive ? "In the round" : "✕ Out this round"}
              {selfSeat?.house ? ` · House ${houseName(selfSeat.house)} revealed` : ""}
              {` · ◆${selfSeat?.tokenCount ?? 0}`}</span>
          </div>
          {revealed && <button type="button" className="button secondary" onClick={() => setRevealedStep(null)}>Hide</button>}
        </div>
        {delivery.reconnecting && <p className="notice" role="status">Reconnecting… your choices are paused.</p>}
        {!revealed ? (
          <button type="button" className="cover-card" onClick={() => setRevealedStep(stepId)}>
            <span className="cover-pattern" aria-hidden="true" />
            <span>Inspect{option ? " your cards and choices" : " your cards"}</span>
            {option && <span className="cover-hint">Your choice is waiting</span>}
          </button>
        ) : (
          <>
            <PrivateDetails self={self} name={name} />
            {option && <ActionPanel key={stepId} option={option} self={self} name={name} seats={seats}
              disabled={disabled} onConfirm={confirm} />}
          </>
        )}
        {action.message && <p className="notice error" role="alert">{action.message}</p>}
        {action.uncertain && <button className="button secondary" type="button" disabled={delivery.reconnecting}
          onClick={action.retry}>Retry last action</button>}
      </section>

      <section className="table-exit" aria-label="Leave the match">
        <DepartureVote view={view} disabled={disabled} command={command} />
        <ExitControl view={view} disabled={disabled} command={command} />
      </section>
    </div>
  );
}

function percent(rate: number) {
  return `${Math.round(rate * 100)}%`;
}

function MatchResults({ view, delivery, roomId, sessionId }: {
  view: RoomView; delivery: RoomDelivery; roomId: string; sessionId: string;
}) {
  const { action, command, disabled } = useRoomCommand(roomId, view, sessionId, delivery);
  const name = namesFor(view);
  const rows: ResultRow[] = [...(view.publicBoard.results ?? [])]
    .sort((a, b) => (a.place ?? 99) - (b.place ?? 99) || a.seatNo - b.seatNo);
  const winners = rows.filter((row) => row.won);
  const mine = rows.find((row) => row.userId === view.selfId);
  const recap = view.publicBoard.finalRecap;
  const delta = view.publicBoard.statsDelta;
  const awards = recap?.awards ?? {};
  return (
    <div className="results">
      <h1>Match complete</h1>
      <p className="results-winners" role="status">
        {winners.length > 1 ? "Winners" : "Winner"}: {winners.map((row) => row.username).join(", ")}
      </p>
      {recap && (
        <section className="results-recap" aria-label="Final round">
          <p><strong>{describeOutcome(recap.outcome, name)}</strong></p>
          {recap.recipients.length > 0 && (
            <p>Honor to {recap.recipients.map((seatId) => name(seatId)).join(", ")}.</p>
          )}
          {recap.mastermind && <p>{name(recap.mastermind)} held the Mastermind.</p>}
        </section>
      )}
      <ol className="standings" aria-label="Final standings">
        {rows.map((row) => {
          const tied = row.place !== null && rows.filter((other) => other.place === row.place).length > 1;
          const honor = awards[row.userId] ?? [];
          return (
            <li key={row.userId} className={row.won ? "is-winner" : undefined}>
              <span className="standing-place">
                {row.place === null ? "—" : `${tied ? "Tied " : ""}${ordinal(row.place)}`}
              </span>
              <span className="roster-avatar"><PlayerAvatar id={row.avatarId} /></span>
              <span className="standing-name">
                <strong>{row.username}</strong>{row.userId === view.selfId && <span className="roster-you"> (you)</span>}
                <span className="field-hint">{row.forfeited ? "Forfeited" : `Seat ${row.seatNo}`}</span>
                {honor.length > 0 && (
                  <span className="field-hint">Final Honor +{honor.join(" + ")}</span>
                )}
              </span>
              <span className="standing-points">{row.points} {row.points === 1 ? "point" : "points"}</span>
              {row.won && <span className="winner-tag">★ Winner</span>}
            </li>
          );
        })}
      </ol>
      {mine && (
        <p className="results-self">
          You scored {mine.points} {mine.points === 1 ? "point" : "points"}, survived {mine.survived} of {mine.rounds} rounds
          and eliminated {mine.eliminations} {mine.eliminations === 1 ? "player" : "players"}.
        </p>
      )}
      {delta && (
        <section className="results-delta" aria-label="Your stats this match">
          <h2>Your stats</h2>
          <dl className="stats-grid results-delta-grid">
            <div>
              <dt>Games</dt>
              <dd>{delta.before.games} → {delta.after.games}</dd>
            </div>
            <div>
              <dt>Wins</dt>
              <dd>{delta.before.wins} → {delta.after.wins}</dd>
            </div>
            <div>
              <dt>Win rate</dt>
              <dd>{percent(delta.before.winRate)} → {percent(delta.after.winRate)}</dd>
            </div>
          </dl>
          {delta.awardValues.length > 0 ? (
            <p className="field-hint">Final-round Honor: +{delta.awardValues.join(" + ")}</p>
          ) : (
            <p className="field-hint">No Honor from the final round.</p>
          )}
        </section>
      )}
      <div className="room-actions">
        {view.legalActions.includes("REOPEN") ? (
          <button type="button" className="button primary" disabled={disabled}
            onClick={() => command({ kind: "REOPEN", payload: {} })}>Open rematch lobby</button>
        ) : <p className="field-hint">Waiting for the host to open the rematch lobby.</p>}
        {action.message && <p className="notice error" role="alert">{action.message}</p>}
        {action.uncertain && <button className="button secondary" type="button" disabled={delivery.reconnecting}
          onClick={action.retry}>Retry last action</button>}
        <ExitControl view={view} disabled={disabled} command={command} />
      </div>
    </div>
  );
}

function PlayContents({ roomId, view, sessionId, delivery }: {
  roomId: string; view: RoomView; sessionId: string; delivery: RoomDelivery;
}) {
  const router = useRouter();
  const inLobby = view.status === "lobby";
  useEffect(() => {
    if (inLobby) router.replace(`/room/${roomId}`);
  }, [inLobby, roomId, router]);

  if (inLobby) return <p role="status">Returning to the lobby…</p>;
  if (view.status === "results") return <MatchResults view={view} delivery={delivery} roomId={roomId} sessionId={sessionId} />;
  const game = view.publicBoard.game;
  const self = view.privateSelf;
  if (view.status !== "playing" || !game || !self) return <p role="status">Setting the table…</p>;
  return <TableView view={view} game={game} self={self} delivery={delivery} roomId={roomId} sessionId={sessionId} />;
}

export function PlayRoom({ roomId }: { roomId: string }) {
  const delivery = useRoom(roomId);
  const { resource, refresh } = delivery;
  return (
    <section className="play-room">
      {resource.kind === "loading" && <p role="status">Checking your seat…</p>}
      {resource.kind === "ready" && <PlayContents key={resource.sessionId} roomId={roomId} view={resource.data}
        sessionId={resource.sessionId} delivery={delivery} />}
      {resource.kind === "signedOut" && <Link className="button primary" href={authPath("/login", "/")}>Sign in to resume</Link>}
      {resource.kind === "denied" && <><p className="notice error" role="alert">You don’t have a seat at this table.</p>
        <Link className="button secondary" href="/">Back to home</Link></>}
      {resource.kind === "unavailable" && <><p className="notice error" role="alert">Couldn’t load the table.</p>
        <button className="button secondary" type="button" onClick={refresh}>Try again</button></>}
    </section>
  );
}
