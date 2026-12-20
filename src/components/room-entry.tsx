"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { authPath } from "@/lib/identity";
import { activeRoomSchema, parseInvitation } from "@/lib/rooms";
import { usePrivateResource } from "./use-private-resource";
import { newRoomRequest, useRoomWrite } from "./use-room-write";

const membershipEndpoint = "/api/rooms";

function ErrorNotice({ message }: { message: string }) {
  return message ? <p className="notice error" role="alert">{message}</p> : null;
}

function CreateRoom({ actor, refresh }: { actor: string; refresh: () => void }) {
  const router = useRouter();
  const action = useRoomWrite(membershipEndpoint, actor, ({ roomId, view }) => {
    if (view) router.push(`/room/${roomId}`);
    else refresh();
  });
  return (
    <>
      <button className="button primary" type="button" disabled={action.pending}
        onClick={() => action.uncertain ? action.retry() : action.send(newRoomRequest())}>
        {action.pending ? "Creating room…" : action.uncertain ? "Retry create room" : "Create room"}
      </button>
      <ErrorNotice message={action.message} />
    </>
  );
}

export function HomeRooms() {
  const router = useRouter();
  const { resource, refresh } = usePrivateResource(membershipEndpoint, activeRoomSchema);
  const [message, setMessage] = useState("");

  function locate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = new FormData(event.currentTarget).get("invitation");
    const path = typeof input === "string" ? parseInvitation(input, window.location.origin) : undefined;
    if (!path) {
      setMessage("Enter a six-character code or a link from this site.");
      return;
    }
    router.push(path);
  }

  return (
    <div className="room-actions">
      {resource.kind === "ready" && (resource.data.roomId ? (
        <Link prefetch={false} className="button primary" href={`/room/${resource.data.roomId}`}>Resume room</Link>
      ) : <CreateRoom key={resource.data.selfId} actor={resource.data.selfId} refresh={refresh} />)}
      {resource.kind === "signedOut" && (
        <Link className="button primary" href={authPath("/login", "/")}>Sign in to create a room</Link>
      )}
      {resource.kind === "loading" && <p className="field-hint" role="status">Checking your seat…</p>}
      {(resource.kind === "denied" || resource.kind === "unavailable") && (
        <button className="button secondary" type="button" onClick={refresh}>Check for an active room</button>
      )}
      <form method="post" className="join-code" onSubmit={locate}>
        <label className="field">
          Room code or invitation link
          <input name="invitation" autoCapitalize="characters" autoComplete="off" spellCheck={false} required />
        </label>
        <button className="button secondary">Join by code</button>
      </form>
      <ErrorNotice message={message} />
      <div className="entry-links">
        {resource.kind === "signedOut" && <Link href={authPath("/signup", "/")}>Create an account</Link>}
        {resource.kind === "ready" && <Link href="/avatar">Your profile</Link>}
        {resource.kind === "ready" && <>{" · "}<Link href="/leaderboard">Leaderboard</Link></>}
      </div>
    </div>
  );
}

function JoinAction({ code, actor }: { code: string; actor: string }) {
  const router = useRouter();
  const action = useRoomWrite("/api/rooms/join", actor, ({ roomId, view }) => {
    router.push(view ? `/room/${roomId}` : "/");
  });
  return (
    <>
      <button type="button" className="button primary" disabled={action.pending}
        onClick={() => action.uncertain ? action.retry() : action.send({ ...newRoomRequest(), code })}>
        {action.pending ? "Joining…" : action.uncertain ? "Retry join" : "Join room"}
      </button>
      <ErrorNotice message={action.message} />
    </>
  );
}

export function InviteEntry({ code }: { code: string }) {
  const { resource, refresh } = usePrivateResource(membershipEndpoint, activeRoomSchema);
  const signIn = authPath("/login", `/join/${code}`);

  useEffect(() => {
    if (resource.kind === "signedOut") window.location.replace(signIn);
  }, [resource.kind, signIn]);

  if (resource.kind === "ready") return <JoinAction code={code} actor={resource.data.selfId} />;
  if (resource.kind === "signedOut") return <Link className="button primary" href={signIn}>Sign in</Link>;
  if (resource.kind === "loading") return <p role="status">Checking your session…</p>;
  return <button className="button secondary" type="button" onClick={refresh}>Try again</button>;
}
