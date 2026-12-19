"use client";

import { useEffect, useState, type FormEvent } from "react";
import { profileSchema, type Profile } from "@/lib/identity";
import { notifySessionChange } from "@/lib/session-events";
import { AvatarPicker } from "./avatars";
import { usePrivateResource } from "./use-private-resource";

const login = "/login";

export function AvatarScreen() {
  const { resource, refresh } = usePrivateResource("/api/me", profileSchema);

  useEffect(() => {
    if (resource.kind === "signedOut") window.location.replace(login);
  }, [resource.kind]);

  if (resource.kind === "ready") return <AvatarEditor profile={resource.data} />;
  if (resource.kind === "unavailable" || resource.kind === "denied") {
    return (
      <>
        <p className="notice error" role="alert">Couldn’t verify your session.</p>
        <button className="button secondary" onClick={refresh}>Try again</button>
      </>
    );
  }
  return <p role="status">Checking your session…</p>;
}

function AvatarEditor({ profile }: { profile: Profile }) {
  const [selected, setSelected] = useState(profile.avatarId);
  const [saved, setSaved] = useState(profile.avatarId);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || selected === saved) return;
    setBusy(true);
    setFeedback(undefined);
    try {
      const response = await fetch("/api/me/avatar", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatarId: selected, expectedUserId: profile.id }),
      });
      if (response.status === 409 && (await response.json()).code === "MATCH_IN_PROGRESS") {
        setFeedback({ text: "You can change your avatar after the match.", error: true });
        return;
      }
      if (response.status === 401 || response.status === 409) {
        window.location.reload();
        return;
      }
      if (!response.ok) throw new Error("Avatar update failed");
      const updated = profileSchema.parse(await response.json());
      setSaved(updated.avatarId);
      setFeedback({ text: "Avatar saved." });
    } catch {
      setFeedback({ text: "Couldn’t save your avatar. Try again.", error: true });
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    if (busy) return;
    setBusy(true);
    setFeedback(undefined);
    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (!response.ok && (await response.json()).code !== "SIGN_OUT_UNAVAILABLE") {
        throw new Error("Sign-out failed");
      }
      notifySessionChange();
      window.location.replace(login);
    } catch {
      setFeedback({ text: "Couldn’t sign out. Try again.", error: true });
      setBusy(false);
    }
  }

  return (
    <>
      <p className="signed-in">Signed in as <strong>{profile.username}</strong></p>
      <form className="account-form" method="post" onSubmit={save}>
        <AvatarPicker value={selected} onChange={setSelected} disabled={busy} />
        {feedback ? <p className={`notice ${feedback.error ? "error" : ""}`} role={feedback.error ? "alert" : "status"}>{feedback.text}</p> : null}
        <button className="button primary" disabled={busy || selected === saved}>Save avatar</button>
        <button className="button secondary" type="button" disabled={busy} onClick={signOut}>Sign out</button>
      </form>
    </>
  );
}
