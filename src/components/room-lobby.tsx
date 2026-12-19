"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { authPath } from "@/lib/identity";
import { roomViewSchema, type RoomCommand, type RoomView } from "@/lib/rooms";
import { PlayerAvatar } from "./avatars";
import { usePrivateResource } from "./use-private-resource";
import { newRoomRequest, useRoomWrite } from "./use-room-write";

const startHelp = {
  TOO_FEW: "At least four players are needed.",
  OFFLINE: "All players must be connected.",
  UNREADY: "Every player needs to mark themselves ready.",
  START_UNAVAILABLE: "Starting a match will be available when gameplay is ready.",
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

function LobbyContents({ roomId, view, refresh }: { roomId: string; view: RoomView; refresh: () => void }) {
  const router = useRouter();
  const [confirmLeave, setConfirmLeave] = useState(false);
  const self = view.roster.find((member) => member.userId === view.selfId);
  const isHost = view.hostId === view.selfId;
  const action = useRoomWrite(`/api/rooms/${roomId}/commands`, view.selfId, (result) => {
    if (result.view) refresh();
    else router.replace("/");
  });

  function command(choice: { kind: "READY"; payload: { ready: boolean } } | { kind: "LEAVE" | "START"; payload: Record<string, never> }) {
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

  return (
    <>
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

      <div className="room-actions">
        {view.legalActions.includes("READY") && self && (
          <button className="button primary" type="button" disabled={action.pending || action.uncertain}
            onClick={() => command({ kind: "READY", payload: { ready: !self.ready } })}>
            {self.ready ? "Mark not ready" : "Mark ready"}
          </button>
        )}
        {isHost && view.status === "lobby" && (
          <>
            <button className="button secondary" type="button"
              disabled={!view.legalActions.includes("START") || action.pending || action.uncertain}
              aria-describedby={view.publicBoard.startBlock ? "start-help" : undefined}
              onClick={() => command({ kind: "START", payload: {} })}>Start match</button>
            {view.publicBoard.startBlock && <p className="field-hint" id="start-help">{startHelp[view.publicBoard.startBlock]}</p>}
          </>
        )}
        {action.message && <p className="notice error" role="alert">{action.message}</p>}
        {action.uncertain && <button className="button secondary" type="button" onClick={action.retry}>Retry last action</button>}
        <button className="button secondary" type="button" onClick={refresh} disabled={action.pending}>Refresh lobby</button>
        {view.legalActions.includes("LEAVE") && (confirmLeave ? (
          <div className="leave-panel">
            <p>Leaving releases your seat and resets the remaining players’ readiness.</p>
            <button className="button danger" type="button" disabled={action.pending || action.uncertain}
              onClick={() => command({ kind: "LEAVE", payload: {} })}>Confirm leave</button>
            <button className="button secondary" type="button" onClick={() => setConfirmLeave(false)}>Stay in room</button>
          </div>
        ) : <button className="button quiet" type="button" disabled={action.pending || action.uncertain}
          onClick={() => setConfirmLeave(true)}>Leave room</button>)}
      </div>
    </>
  );
}

export function RoomLobby({ roomId }: { roomId: string }) {
  const { resource, refresh } = usePrivateResource(`/api/rooms/${roomId}`, roomViewSchema);
  return (
    <section className="account-card">
      <h1>Private lobby</h1>
      {resource.kind === "loading" && <p role="status">Checking your seat…</p>}
      {resource.kind === "ready" && <LobbyContents key={resource.data.selfId} roomId={roomId} view={resource.data} refresh={refresh} />}
      {resource.kind === "signedOut" && <Link className="button primary" href={authPath("/login", "/")}>Sign in to resume</Link>}
      {resource.kind === "denied" && <><p className="notice error" role="alert">You don’t have a seat in this room.</p>
        <Link className="button secondary" href="/">Back to home</Link></>}
      {resource.kind === "unavailable" && <><p className="notice error" role="alert">Couldn’t load the lobby.</p>
        <button className="button secondary" type="button" onClick={refresh}>Try again</button></>}
    </section>
  );
}
