"use client";

import { useEffect, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { authPath, profileSchema, type Profile } from "@/lib/identity";
import { notifySessionChange, sessionChannel, sessionEventKey } from "@/lib/session-events";
import { AvatarPicker } from "./avatars";

type SessionView =
  | { kind: "loading" | "unavailable" }
  | { kind: "signedIn"; profile: Profile };

export function AvatarScreen({ returnTo }: { returnTo?: string }) {
  const [view, setView] = useState<SessionView>({ kind: "loading" });
  const [retry, setRetry] = useState(0);
  const login = authPath("/login", returnTo);

  useEffect(() => {
    let lookup: AbortController | undefined;

    function cover() {
      lookup?.abort();
      flushSync(() => setView({ kind: "loading" }));
    }

    async function verify() {
      if (document.visibilityState === "hidden") return;
      lookup?.abort();
      const next = new AbortController();
      lookup = next;

      try {
        const response = await fetch("/api/me", { cache: "no-store", signal: next.signal });
        if (next.signal.aborted) return;
        if (response.status === 401) {
          window.location.replace(login);
          return;
        }
        if (!response.ok) throw new Error("Session check failed");
        const profile = profileSchema.parse(await response.json());
        if (!next.signal.aborted) setView({ kind: "signedIn", profile });
      } catch {
        if (!next.signal.aborted) setView({ kind: "unavailable" });
      }
    }

    function recheck() {
      cover();
      void verify();
    }

    function onStorage(event: StorageEvent) {
      if (event.key === sessionEventKey) recheck();
    }

    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) recheck();
    }

    const channel = "BroadcastChannel" in window ? new BroadcastChannel(sessionChannel) : undefined;
    channel?.addEventListener("message", recheck);
    window.addEventListener("storage", onStorage);
    window.addEventListener("pagehide", cover);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);
    void verify();

    return () => {
      lookup?.abort();
      channel?.close();
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pagehide", cover);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, [login, retry]);

  if (view.kind === "signedIn") {
    return <AvatarEditor profile={view.profile} login={login} invited={Boolean(returnTo)} />;
  }
  if (view.kind === "unavailable") {
    return (
      <>
        <p className="notice error" role="alert">Couldn’t verify your session.</p>
        <button className="button secondary" onClick={() => {
          setView({ kind: "loading" });
          setRetry(retry + 1);
        }}>Try again</button>
      </>
    );
  }
  return <p role="status">Checking your session…</p>;
}

function AvatarEditor({ profile, login, invited }: { profile: Profile; login: string; invited: boolean }) {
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
      {invited ? <p className="notice">Invitation ready. Room joining will be available when rooms open.</p> : null}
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
