"use client";

import { useState } from "react";
import type { RoomView } from "@/lib/rooms";
import type { RoomChoice } from "./use-room-command";

type Props = { view: RoomView; disabled: boolean; command: (choice: RoomChoice) => void };

export function DepartureVote({ view, disabled, command }: Props) {
  const [confirmation, setConfirmation] = useState<string>();
  const vote = view.publicBoard.departureVote;
  if (!vote) return null;
  const voteKey = [view.rosterEpoch, vote.kind, ...vote.targets].join("/");
  const nameOf = (id: string) => view.roster.find((member) => member.userId === id)?.username ?? "Former player";
  return (
    <div className="leave-panel">
      <p>{vote.kind === "RETIRE_VOTE" ? "Players eligible for retirement" : "Players who are still offline"}</p>
      <ul>{vote.targets.map((id) => <li key={id}>{nameOf(id)}</li>)}</ul>
      {confirmation === voteKey ? (
        <>
          <p>{vote.kind === "RETIRE_VOTE"
            ? "If everyone connected agrees to each retirement, all listed players lose their seats together."
            : "If everyone connected agrees, this match ends without results and the room returns to the lobby."}</p>
          {vote.kind === "RETIRE_VOTE" ? vote.targets.map((targetId) => {
            const yes = !vote.votedFor.includes(targetId);
            return <button className="button secondary" type="button" key={targetId} disabled={disabled}
              onClick={() => command({ kind: "RETIRE_VOTE", payload: { targetId, yes } })}>
              {yes ? `Confirm retirement of ${nameOf(targetId)}` : `Withdraw vote for ${nameOf(targetId)}`}
            </button>;
          }) : <button className="button secondary" type="button" disabled={disabled}
            onClick={() => command({ kind: "ABANDON_VOTE", payload: { yes: vote.votedFor.length === 0 } })}>
            {vote.votedFor.length ? "Withdraw vote to abandon" : "Confirm abandon vote"}
          </button>}
          <button className="button quiet" type="button" onClick={() => setConfirmation(undefined)}>Close vote</button>
        </>
      ) : <button className="button secondary" type="button" disabled={disabled} onClick={() => setConfirmation(voteKey)}>
        {vote.kind === "RETIRE_VOTE" ? "Review retirement vote" : "Review abandon vote"}
      </button>}
    </div>
  );
}

export function ExitControl({ view, disabled, command }: Props) {
  const [confirmation, setConfirmation] = useState<string>();
  const forfeit = view.legalActions.includes("FORFEIT");
  if (!forfeit && !view.legalActions.includes("LEAVE")) return null;
  const exitKey = view.matchId ?? view.status;
  if (confirmation !== exitKey) {
    return <button className="button quiet" type="button" disabled={disabled} onClick={() => setConfirmation(exitKey)}>
      {forfeit ? "Forfeit match" : "Leave room"}
    </button>;
  }
  return (
    <div className="leave-panel">
      <p>{forfeit
        ? "Forfeiting permanently releases your match seat. You can’t rejoin this match."
        : "Leaving releases your seat and resets the remaining players’ readiness."}</p>
      <button className="button danger" type="button" disabled={disabled}
        onClick={() => command({ kind: forfeit ? "FORFEIT" : "LEAVE", payload: {} })}>
        {forfeit ? "Confirm forfeit" : "Confirm leave"}
      </button>
      <button className="button secondary" type="button" onClick={() => setConfirmation(undefined)}>
        {forfeit ? "Stay in match" : "Stay in room"}
      </button>
    </div>
  );
}
