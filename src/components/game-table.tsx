"use client";

import { useState } from "react";
import type { GameAction } from "@/game/actions";
import { CHARM_RULES, WIN_EMBERS, type CharmKind } from "@/game/manifest";
import type { PlayerViewData } from "@/game/view-schema";
import type { RoomView } from "@/lib/rooms";
import { PlayerAvatar } from "./avatars";

type Event = PlayerViewData["events"][number];
type Observation = PlayerViewData["observations"][number];

const charmName: Record<CharmKind, string> = {
  veil: "Veil", mask: "Mask", ink: "Ink", lantern: "Lantern", bell: "Bell", mirror: "Mirror", ember: "Ember",
};

const charmText: Record<CharmKind, string> = {
  veil: "Charms aimed at you this watch fizzle.",
  mask: "For the rest of the round you appear as the opposite side to Lanterns and Bells.",
  ink: "Your target’s charm this watch fizzles if it hasn’t resolved yet.",
  lantern: "Privately learn which side your target appears to be on.",
  bell: "Announce to everyone whether you and your target appear to share a side.",
  mirror: "Privately see your target’s charms, then you may trade one of yours for one of theirs.",
  ember: "Gain 1 ember immediately.",
};

const sideName = { lantern: "Lantern", moth: "Moth" } as const;

function useNames(view: RoomView, game: PlayerViewData) {
  return (seat: number) => {
    const player = game.players[seat];
    const member = view.roster.find((entry) => entry.userId === player.id);
    const name = member?.username ?? "Former player";
    return seat === game.you ? `${name} (you)` : name;
  };
}

function describeEvent(event: Event, name: (seat: number) => string): string {
  switch (event.type) {
    case "reveal": {
      const parts = event.plays.map(({ actor, kind, target }) => kind === null
        ? `${name(actor)} passed`
        : `${name(actor)} played ${charmName[kind]}${target === null ? "" : ` on ${name(target)}`}`);
      return `Watch ${event.watch} revealed: ${parts.join("; ")}.`;
    }
    case "resolve": {
      const owner = name(event.actor).endsWith(" (you)") ? "Your" : `${name(event.actor)}’s`;
      const subject = `${owner} ${charmName[event.kind]}${event.target === null ? "" : ` on ${name(event.target)}`}`;
      if (event.outcome === "fizzled") return `${subject} fizzled (${event.fizzledBy === "veil" ? "Veil" : "Ink"}).`;
      if (event.bellSame !== null) return `Bell: ${name(event.actor)} and ${name(event.target!)} ring ${event.bellSame ? "the same" : "differently"}.`;
      if (event.traded !== null) return event.traded
        ? `${name(event.actor)} traded a charm with ${name(event.target!)}.`
        : `${name(event.actor)} looked at ${name(event.target!)}’s charms.`;
      if (event.kind === "ember") return `${name(event.actor)} gained an ember.`;
      return `${subject} resolved.`;
    }
    case "council": {
      const votes = event.votes.map(({ voter, target }) => target === null
        ? `${name(voter)} abstained` : `${name(voter)} → ${name(target)}`).join("; ");
      const outcome = event.exiled === null
        ? "Nobody was exiled."
        : `${name(event.exiled)} was exiled and was a ${sideName[event.exiledAllegiance!]}.`;
      return `Council votes: ${votes}. ${outcome}`;
    }
    case "awards":
      return event.awards.length
        ? `Awards: ${event.awards.map(({ seat, amount }) => `${name(seat)} +${amount}`).join(", ")}.`
        : "No awards this round.";
  }
}

function describeObservation(item: Observation, name: (seat: number) => string): string {
  switch (item.kind) {
    case "allies": return `Fellow Moths: ${item.seats.map(name).join(", ")}.`;
    case "lantern": return `Watch ${item.watch}: ${name(item.subject)} appears to be a ${sideName[item.appears]}.`;
    case "mirror": return `Watch ${item.watch}: ${name(item.subject)} holds ${item.cards.length
      ? item.cards.map(({ kind }) => charmName[kind]).join(", ") : "no charms"}.`;
    case "trade": return `Watch ${item.watch}: you gave ${charmName[item.gave.kind]} to ${name(item.with)} and got ${charmName[item.got.kind]}.`;
  }
}

function seatOrder(game: PlayerViewData) {
  // Opponents clockwise after you along the top; you at the bottom.
  const count = game.players.length;
  const order: number[] = [];
  for (let step = 1; step < count; step++) {
    const seat = (game.you + step) % count;
    if (!game.players[seat].retired) order.push(seat);
  }
  return order;
}

function Instruction({ game, name }: { game: PlayerViewData; name: (seat: number) => string }) {
  const waiting = game.progress ? ` ${game.progress.locked} of ${game.progress.required} locked in.` : "";
  switch (game.phase) {
    case "commit":
      return <p>{game.legal ? `Watch ${game.watch}: choose a charm to play, or pass.` : `Your choice is locked in. Waiting for the others.`}{waiting}</p>;
    case "mirror":
      return <p>{game.legal ? "Your Mirror shows their charms. Trade one, or keep yours." : `Waiting for ${name(game.waitingFor!)} to finish a Mirror.`}</p>;
    case "vote":
      return <p>{game.legal ? "Council: vote to exile a player, or abstain." : "Your vote is locked in. Waiting for the council."}{waiting}</p>;
    case "recap":
      return <p>{game.legal ? "Round over. Continue when you’re ready." : "Waiting for everyone to continue."}{waiting}</p>;
    case "ended":
      return <p>The match is over.</p>;
  }
}

function CommitPanel({ game, legal, name, seatOfUser, disabled, send }: {
  game: PlayerViewData;
  legal: Extract<NonNullable<PlayerViewData["legal"]>, { type: "COMMIT" }>;
  name: (seat: number) => string;
  seatOfUser: (id: string) => number;
  disabled: boolean;
  send: (action: GameAction) => void;
}) {
  const [card, setCard] = useState<string>();
  const [target, setTarget] = useState<string>();
  const option = legal.options.find((entry) => entry.card === card);
  const ready = option && (option.targets === null || (target !== undefined && option.targets.includes(target)));
  return (
    <div className="game-panel">
      <fieldset className="choice-group">
        <legend>Charm</legend>
        {legal.options.map((entry) => (
          <label key={entry.card} className={`choice ${card === entry.card ? "is-selected" : ""}`}>
            <input type="radio" name="charm" value={entry.card} checked={card === entry.card}
              onChange={() => { setCard(entry.card); setTarget(undefined); }} />
            <span><strong>{charmName[entry.kind]}</strong> <span className="field-hint">speed {CHARM_RULES[entry.kind].speed}</span>
              <br /><span className="field-hint">{charmText[entry.kind]}</span></span>
          </label>
        ))}
      </fieldset>
      {option?.targets && (
        <fieldset className="choice-group">
          <legend>Target</legend>
          {option.targets.map((id) => (
            <label key={id} className={`choice ${target === id ? "is-selected" : ""}`}>
              <input type="radio" name="target" value={id} checked={target === id} onChange={() => setTarget(id)} />
              <span>{name(seatOfUser(id))}</span>
            </label>
          ))}
        </fieldset>
      )}
      <button className="button primary" type="button" disabled={disabled || !ready}
        onClick={() => send({ type: "COMMIT", card: card!, target: option?.targets ? target! : null })}>
        {option ? `Play ${charmName[option.kind]}${target ? ` on ${name(seatOfUser(target))}` : ""}` : "Choose a charm"}
      </button>
      <button className="button secondary" type="button" disabled={disabled}
        onClick={() => send({ type: "COMMIT", card: null, target: null })}>Pass this watch</button>
      {game.hand.length === 0 && <p className="field-hint">You have no charms left. Pass to continue.</p>}
    </div>
  );
}

function TradePanel({ game, legal, disabled, send }: {
  game: PlayerViewData;
  legal: Extract<NonNullable<PlayerViewData["legal"]>, { type: "TRADE" }>;
  disabled: boolean;
  send: (action: GameAction) => void;
}) {
  const [give, setGive] = useState<string>();
  const [take, setTake] = useState<string>();
  const mirror = [...game.observations].reverse().find((item) => item.kind === "mirror");
  const theirs = mirror?.kind === "mirror" ? mirror.cards : [];
  const kindOf = (id: string, list: { id: string; kind: CharmKind }[]) => list.find((entry) => entry.id === id)?.kind;
  return (
    <div className="game-panel">
      <fieldset className="choice-group">
        <legend>Give one of yours</legend>
        {legal.give.map((id) => (
          <label key={id} className={`choice ${give === id ? "is-selected" : ""}`}>
            <input type="radio" name="give" checked={give === id} onChange={() => setGive(id)} />
            <span>{charmName[kindOf(id, game.hand)!]}</span>
          </label>
        ))}
      </fieldset>
      <fieldset className="choice-group">
        <legend>Take one of theirs</legend>
        {legal.take.map((id) => (
          <label key={id} className={`choice ${take === id ? "is-selected" : ""}`}>
            <input type="radio" name="take" checked={take === id} onChange={() => setTake(id)} />
            <span>{charmName[kindOf(id, theirs) ?? "ember"]}</span>
          </label>
        ))}
      </fieldset>
      <button className="button primary" type="button" disabled={disabled || !give || !take}
        onClick={() => send({ type: "TRADE", give: give!, take: take! })}>Trade</button>
      <button className="button secondary" type="button" disabled={disabled}
        onClick={() => send({ type: "TRADE", give: null, take: null })}>Keep my charms</button>
    </div>
  );
}

function VotePanel({ legal, name, seatOfUser, disabled, send }: {
  legal: Extract<NonNullable<PlayerViewData["legal"]>, { type: "VOTE" }>;
  name: (seat: number) => string;
  seatOfUser: (id: string) => number;
  disabled: boolean;
  send: (action: GameAction) => void;
}) {
  const [target, setTarget] = useState<string>();
  return (
    <div className="game-panel">
      <fieldset className="choice-group">
        <legend>Exile</legend>
        {legal.targets.map((id) => (
          <label key={id} className={`choice ${target === id ? "is-selected" : ""}`}>
            <input type="radio" name="exile" checked={target === id} onChange={() => setTarget(id)} />
            <span>{name(seatOfUser(id))}</span>
          </label>
        ))}
      </fieldset>
      <button className="button primary" type="button" disabled={disabled || !target}
        onClick={() => send({ type: "VOTE", target: target! })}>
        {target ? `Vote to exile ${name(seatOfUser(target))}` : "Choose a player"}
      </button>
      <button className="button secondary" type="button" disabled={disabled}
        onClick={() => send({ type: "VOTE", target: null })}>Abstain</button>
    </div>
  );
}

function PrivateTray({ game, name, shown, setShown }: {
  game: PlayerViewData; name: (seat: number) => string; shown: boolean; setShown: (shown: boolean) => void;
}) {
  if (!shown) {
    return (
      <div className="private-tray is-covered">
        <p>Your side and charms are covered.</p>
        <button className="button secondary" type="button" onClick={() => setShown(true)}>Show my cards</button>
      </div>
    );
  }
  const notes = game.observations.map((item) => ({ seq: item.seq, text: describeObservation(item, name) }));
  return (
    <div className="private-tray">
      <div className="tray-row">
        <p>You are a <strong className={`side-${game.allegiance}`}>{sideName[game.allegiance]}</strong>.</p>
        <button className="button quiet" type="button" onClick={() => setShown(false)}>Hide</button>
      </div>
      <ul className="hand" aria-label="Your charms">
        {game.hand.map(({ id, kind }) => (
          <li key={id} className="charm"><strong>{charmName[kind]}</strong>
            <span className="field-hint">{charmText[kind]}</span></li>
        ))}
        {game.hand.length === 0 && <li className="field-hint">No charms in hand.</li>}
      </ul>
      {game.myCommit && <p className="field-hint">Locked: {game.myCommit.card === null ? "pass"
        : charmName[game.hand.find(({ id }) => id === game.myCommit!.card)?.kind ?? "ember"]}
        {game.myCommit.target !== null && ` on ${name(game.myCommit.target)}`}.</p>}
      {game.myVote && <p className="field-hint">Your vote: {game.myVote.target === null ? "abstain" : name(game.myVote.target)}.</p>}
      {notes.length > 0 && <>
        <h3>Your notes</h3>
        <ul className="notes">{notes.map(({ seq, text }) => <li key={seq}>{text}</li>)}</ul>
      </>}
    </div>
  );
}

function Results({ game, name }: { game: PlayerViewData; name: (seat: number) => string }) {
  const standings = game.standings ?? [];
  const winners = standings.filter(({ winner }) => winner).map(({ seat }) => name(seat));
  return (
    <div className="results">
      <h2>{winners.length > 1 ? "Shared victory" : "Victory"}</h2>
      <p>{winners.join(" and ")} {winners.length > 1 ? "win" : "wins"}.</p>
      <ol className="standings">
        {standings.map((row) => (
          <li key={row.seat} className={row.winner ? "is-winner" : ""}>
            <span className="place">{row.place ?? "—"}</span>
            <span>{name(row.seat)}{row.place === null && " (forfeit)"}</span>
            <span className="embers">{row.embers} embers</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function GameControls({ game, name, seatOfUser, disabled, send }: {
  game: PlayerViewData;
  name: (seat: number) => string;
  seatOfUser: (id: string) => number;
  disabled: boolean;
  send: (action: GameAction) => void;
}) {
  // Covered by default on every step; charm and trade choices stay hidden with the hand.
  const [shown, setShown] = useState(false);
  const legal = game.legal;
  const needsCards = legal?.type === "COMMIT" || legal?.type === "TRADE";
  return (
    <div className="game-controls">
      <PrivateTray game={game} name={name} shown={shown} setShown={setShown} />
      {needsCards && !shown && <p className="field-hint">Show your cards to choose a charm.</p>}
      {legal?.type === "COMMIT" && !shown && <button className="button secondary" type="button" disabled={disabled}
        onClick={() => send({ type: "COMMIT", card: null, target: null })}>Pass this watch</button>}
      {legal?.type === "COMMIT" && shown &&
        <CommitPanel game={game} legal={legal} name={name} seatOfUser={seatOfUser} disabled={disabled} send={send} />}
      {legal?.type === "TRADE" && shown && <TradePanel game={game} legal={legal} disabled={disabled} send={send} />}
      {legal?.type === "VOTE" && <VotePanel legal={legal} name={name} seatOfUser={seatOfUser} disabled={disabled} send={send} />}
      {legal?.type === "CONTINUE" && <button className="button primary" type="button" disabled={disabled}
        onClick={() => send({ type: "CONTINUE" })}>Continue to next round</button>}
    </div>
  );
}

export function GameTable({ view, game, disabled, send }: {
  view: RoomView;
  game: PlayerViewData;
  disabled: boolean;
  send: (action: GameAction) => void;
}) {
  const name = useNames(view, game);
  const seatOfUser = (id: string) => game.players.findIndex((player) => player.id === id);
  const avatar = (seat: number) => view.roster.find((entry) => entry.userId === game.players[seat].id)?.avatarId ?? 1;
  const revealed = new Map(game.recap?.allegiances.map(({ seat, allegiance }) => [seat, allegiance]));
  // Remount private controls on every new step so selections and covers never carry over.
  const stepKey = `${view.stepId}:${game.phase}:${game.round}:${game.watch}`;

  return (
    <section className="game" aria-label="Lanterns and Moths table">
      <header className="game-status">
        <span>Round {game.round}</span>
        <span>{game.phase === "commit" || game.phase === "mirror" ? `Watch ${game.watch} of 2`
          : game.phase === "vote" ? "Council" : game.phase === "recap" ? "Recap" : "Final"}</span>
        <span>First to {WIN_EMBERS} embers</span>
      </header>

      <ol className="seat-ring" aria-label="Players">
        {seatOrder(game).map((seat) => (
          <li key={seat} className={`seat ${game.waitingFor === seat ? "is-waiting" : ""}`}>
            <span className="seat-avatar"><PlayerAvatar id={avatar(seat)} /></span>
            <span className="seat-name">{name(seat)}</span>
            <span className="seat-meta">
              {game.players[seat].embers} ✦{seat === game.leader && " · leads"}
              {revealed.has(seat) && ` · ${sideName[revealed.get(seat)!]}`}
            </span>
          </li>
        ))}
      </ol>

      <div className="game-center" aria-live="polite">
        <Instruction game={game} name={name} />
        {game.events.length > 0 && (
          <ol className="event-log" aria-label="This round">
            {game.events.map((event, index) => <li key={index}>{describeEvent(event, name)}</li>)}
          </ol>
        )}
      </div>

      <div className="self-seat">
        <span className="seat-avatar"><PlayerAvatar id={avatar(game.you)} /></span>
        <span className="seat-name">{name(game.you)}</span>
        <span className="seat-meta">{game.players[game.you].embers} ✦{game.leader === game.you && " · leads"}</span>
      </div>

      {game.phase === "ended" ? <Results game={game} name={name} /> : (
        <GameControls key={stepKey} game={game} name={name} seatOfUser={seatOfUser} disabled={disabled} send={send} />
      )}

      <details className="charm-guide">
        <summary>How charms work</summary>
        <ul>{(Object.keys(charmName) as CharmKind[]).map((kind) => (
          <li key={kind}><strong>{charmName[kind]}</strong> (speed {CHARM_RULES[kind].speed}) — {charmText[kind]}</li>
        ))}</ul>
        <p className="field-hint">Each round most players are Lanterns and a few are Moths. Exiling a Moth gives every Lantern
          2 embers and each accurate voter 1 more. Exiling a Lantern gives every Moth 3; exiling nobody gives every Moth 2.</p>
      </details>
    </section>
  );
}
