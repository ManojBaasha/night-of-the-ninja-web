"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { authPath } from "@/lib/identity";
import type { RoomCommand, RoomView } from "@/lib/rooms";
import { useRoom } from "@/client/useRoom";
import { PlayerAvatar } from "./avatars";
import { GameTable } from "./game-table";
import { newRoomRequest, useRoomWrite } from "./use-room-write";

const startHelp = {
  TOO_FEW: "At least four players are needed.",
  OFFLINE: "All players must be connected.",
  UNREADY: "Every player needs to mark themselves ready.",
  START_UNAVAILABLE: "Starting a match is unavailable right now.",
};

function ShareInvite({ code }: { code: string }) {
  const [feedback, setFeedback] = useState("");
  const [fallback, setFallback] = useState("");
  const [pending, setPending] = useState(false);

  async function share() {
    const url = new URL(`/join/${code}`, window.location.origin).href;
    setPending(true);
    setFeedback("");
    setFallback("");
    try {
      if (navigator.share) {
        try {
          await navigator.share({ title: "Moonlit Table invitation", url });
          return;
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") return;
        }
      }
      await navigator.clipboard.writeText(url);
      setFeedback("Invitation link copied.");
    } catch {
      setFallback(url);
      setFeedback("Select the link below to copy it.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="invite-panel">
      <div><span className="field-hint">Room code</span><p className="invite-code">{code}</p></div>
      <button className="button secondary" type="button" disabled={pending} onClick={share}>Share invite</button>
      {feedback && <p className="invite-feedback field-hint" role="status">{feedback}</p>}
      {fallback && <label className="field invite-feedback">Invitation link
        <input readOnly value={fallback} onFocus={(event) => event.currentTarget.select()} />
      </label>}
    </div>
  );
}

type Choice<Command extends RoomCommand = RoomCommand> =
  Command extends RoomCommand ? Pick<Command, "kind" | "payload"> : never;

function LobbyContents({ roomId, view, sessionId, delivery }: {
  roomId: string;
  view: RoomView;
  sessionId: string;
  delivery: ReturnType<typeof useRoom>;
}) {
  const router = useRouter();
  const [exitConfirmation, setExitConfirmation] = useState<string>();
  const [voteConfirmation, setVoteConfirmation] = useState<string>();
  const self = view.roster.find((member) => member.userId === view.selfId);
  const isHost = view.hostId === view.selfId;
  const vote = view.publicBoard.departureVote;
  const voteKey = vote && [view.rosterEpoch, vote.kind, ...vote.targets].join("/");
  const exitKey = view.matchId ?? view.status;
  const action = useRoomWrite(`/api/rooms/${roomId}/commands`, view.selfId, (result) => {
    if (result.view) delivery.accept(result.view, sessionId);
    else router.replace("/");
  }, {
    id: sessionId,
    onError(code) {
      if (code === "SIGN_IN_REQUIRED" || code === "SESSION_CHANGED") delivery.deny("signedOut");
      else if (code === "SEAT_UNAVAILABLE") delivery.deny("denied");
      else void delivery.refresh();
    },
  });
  const disabled = action.pending || action.uncertain || delivery.reconnecting;

  function command(choice: Choice) {
    const input: RoomCommand = {
      ...newRoomRequest(),
      matchId: view.matchId,
      stepId: view.stepId,
      expectedRevision: view.revision,
      rosterEpoch: view.rosterEpoch,
      ...choice,
    };
    void action.send(input);
  }

  const game = view.privateSelf;

  return (
    <>
      {delivery.reconnecting && <p className="notice" role="status">Reconnecting…</p>}
      {game ? <GameTable view={view} game={game} disabled={disabled}
        send={(payload) => command({ kind: "GAME", payload })} /> : <>
      <ShareInvite code={view.publicBoard.code} />
      <div className="roster-heading">
        <h2>Players</h2>
        <span className="player-count">{view.roster.length} / 11</span>
      </div>
      <ul className="room-roster" aria-label="Players">
        {view.roster.map((member) => (
          <li key={member.userId}>
            <span className="roster-avatar"><PlayerAvatar id={member.avatarId} /></span>
            <div>
              <strong>{member.username}</strong>
              {member.userId === view.selfId && <span className="roster-you"> (you)</span>}
              <div className="roster-labels">
                {member.userId === view.hostId && <span>Host</span>}
                <span>{member.connected ? "Connected" : "Offline"}</span>
              </div>
            </div>
            <span className={`ready-tag ${member.ready ? "is-ready" : ""}`}>{member.ready ? "Ready" : "Not ready"}</span>
          </li>
        ))}
      </ul>
      </>}

      <div className="room-actions">
        {view.legalActions.includes("REOPEN") && (
          <button className="button primary" type="button" disabled={disabled}
            onClick={() => command({ kind: "REOPEN", payload: {} })}>Back to lobby for a rematch</button>
        )}
        {view.status === "results" && !view.legalActions.includes("REOPEN") &&
          <p className="field-hint">Waiting for the host to reopen the lobby.</p>}
        {view.legalActions.includes("READY") && self && (
          <button className="button primary" type="button" disabled={disabled}
            onClick={() => command({ kind: "READY", payload: { ready: !self.ready } })}>
            {self.ready ? "Mark not ready" : "Mark ready"}
          </button>
        )}
        {isHost && view.status === "lobby" && (
          <>
            <button className="button secondary" type="button"
              disabled={!view.legalActions.includes("START") || disabled}
              aria-describedby={view.publicBoard.startBlock ? "start-help" : undefined}
              onClick={() => command({ kind: "START", payload: {} })}>Start match</button>
            {view.publicBoard.startBlock && <p className="field-hint" id="start-help">{startHelp[view.publicBoard.startBlock]}</p>}
          </>
        )}
        {vote && (
          <div className="leave-panel">
            <p>{vote.kind === "RETIRE_VOTE" ? "Players eligible for retirement" : "Players who are still offline"}</p>
            <ul>{vote.targets.map((id) => <li key={id}>{view.roster.find((member) => member.userId === id)?.username}</li>)}</ul>
            {voteConfirmation === voteKey ? (
              <>
                <p>{vote.kind === "RETIRE_VOTE"
                  ? "If everyone connected agrees to each retirement, all listed players lose their seats together."
                  : "If everyone connected agrees, this match ends without results and the room returns to the lobby."}</p>
                {vote.kind === "RETIRE_VOTE" ? vote.targets.map((targetId) => {
                  const yes = !vote.votedFor.includes(targetId);
                  const name = view.roster.find((member) => member.userId === targetId)?.username;
                  return <button className="button secondary" type="button" key={targetId} disabled={disabled}
                    onClick={() => command({ kind: "RETIRE_VOTE", payload: { targetId, yes } })}>
                    {yes ? `Confirm retirement of ${name}` : `Withdraw vote for ${name}`}
                  </button>;
                }) : <button className="button secondary" type="button" disabled={disabled}
                  onClick={() => command({ kind: "ABANDON_VOTE", payload: { yes: vote.votedFor.length === 0 } })}>
                  {vote.votedFor.length ? "Withdraw vote to abandon" : "Confirm abandon vote"}
                </button>}
                <button className="button quiet" type="button" onClick={() => setVoteConfirmation(undefined)}>Close vote</button>
              </>
            ) : <button className="button secondary" type="button" disabled={disabled} onClick={() => setVoteConfirmation(voteKey ?? undefined)}>
              {vote.kind === "RETIRE_VOTE" ? "Review retirement vote" : "Review abandon vote"}
            </button>}
          </div>
        )}
        {action.message && <p className="notice error" role="alert">{action.message}</p>}
        {action.uncertain && <button className="button secondary" type="button" disabled={delivery.reconnecting}
          onClick={action.retry}>Retry last action</button>}
        <button className="button secondary" type="button" onClick={delivery.refresh} disabled={action.pending}>Refresh lobby</button>
        {(view.legalActions.includes("LEAVE") || view.legalActions.includes("FORFEIT")) && (exitConfirmation === exitKey ? (
          <div className="leave-panel">
            <p>{view.status === "playing"
              ? "Forfeiting permanently releases your match seat. You can’t rejoin this match."
              : "Leaving releases your seat and resets the remaining players’ readiness."}</p>
            <button className="button danger" type="button" disabled={disabled}
              onClick={() => command({ kind: view.status === "playing" ? "FORFEIT" : "LEAVE", payload: {} })}>
              {view.status === "playing" ? "Confirm forfeit" : "Confirm leave"}
            </button>
            <button className="button secondary" type="button" onClick={() => setExitConfirmation(undefined)}>Stay in room</button>
          </div>
        ) : <button className="button quiet" type="button" disabled={disabled} onClick={() => setExitConfirmation(exitKey)}>
          {view.status === "playing" ? "Forfeit match" : "Leave room"}
        </button>)}
      </div>
    </>
  );
}

export function RoomLobby({ roomId }: { roomId: string }) {
  const delivery = useRoom(roomId);
  const { resource, refresh } = delivery;
  const router = useRouter();
  const pathname = usePathname();
  const status = resource.kind === "ready" ? resource.data.status : undefined;
  const inMatch = status === "playing" || status === "results";

  // /room/[id] is the lobby and /play/[id] the table; both share one connection component.
  useEffect(() => {
    if (!status) return;
    const wanted = `/${inMatch ? "play" : "room"}/${roomId}`;
    if (pathname !== wanted) router.replace(wanted);
  }, [status, inMatch, pathname, roomId, router]);

  return (
    <section className="account-card">
      <h1>{inMatch ? (status === "results" ? "Results" : "Lanterns & Moths") : "Private lobby"}</h1>
      {resource.kind === "loading" && <p role="status">Checking your seat…</p>}
      {resource.kind === "ready" && <LobbyContents key={resource.sessionId} roomId={roomId} view={resource.data}
        sessionId={resource.sessionId} delivery={delivery} />}
      {resource.kind === "signedOut" && <Link className="button primary" href={authPath("/login", "/")}>Sign in to resume</Link>}
      {resource.kind === "denied" && <><p className="notice error" role="alert">You don’t have a seat in this room.</p>
        <Link className="button secondary" href="/">Back to home</Link></>}
      {resource.kind === "unavailable" && <><p className="notice error" role="alert">Couldn’t load the lobby.</p>
        <button className="button secondary" type="button" onClick={refresh}>Try again</button></>}
    </section>
  );
}
