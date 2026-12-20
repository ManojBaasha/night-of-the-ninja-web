"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { profileSchema } from "@/lib/identity";
import { historyMatchSchema, meResponseSchema, type HistoryMatch, type MeResponse } from "@/lib/stats";
import { notifySessionChange } from "@/lib/session-events";
import { z } from "zod";
import { AvatarPicker, PlayerAvatar } from "./avatars";
import { usePrivateResource } from "./use-private-resource";

const login = "/login";
const historySchema = z.strictObject({ matches: z.array(historyMatchSchema) });

export function ProfileScreen() {
  const { resource, refresh } = usePrivateResource("/api/me", meResponseSchema);

  useEffect(() => {
    if (resource.kind === "signedOut") window.location.replace(login);
  }, [resource.kind]);

  if (resource.kind === "ready") return <ProfileBody me={resource.data} />;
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

function percent(rate: number) {
  return `${Math.round(rate * 100)}%`;
}

function ProfileBody({ me }: { me: MeResponse }) {
  const [selected, setSelected] = useState(me.avatarId);
  const [saved, setSaved] = useState(me.avatarId);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  const history = usePrivateResource("/api/me/history", historySchema);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || selected === saved) return;
    setBusy(true);
    setFeedback(undefined);
    try {
      const response = await fetch("/api/me/avatar", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatarId: selected, expectedUserId: me.id }),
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

  const { stats } = me;
  return (
    <div className="profile">
      <p className="signed-in">Signed in as <strong>{me.username}</strong></p>
      <form className="account-form" method="post" onSubmit={save}>
        <AvatarPicker value={selected} onChange={setSelected} disabled={busy} />
        {feedback ? <p className={`notice ${feedback.error ? "error" : ""}`} role={feedback.error ? "alert" : "status"}>{feedback.text}</p> : null}
        <button className="button primary" disabled={busy || selected === saved}>Save avatar</button>
        <button className="button secondary" type="button" disabled={busy} onClick={signOut}>Sign out</button>
      </form>

      <section className="stats-panel" aria-label="Your stats">
        <h2>Stats</h2>
        <dl className="stats-grid">
          <div><dt>Games</dt><dd>{stats.games}</dd></div>
          <div><dt>Wins</dt><dd>{stats.wins}</dd></div>
          <div><dt>Win rate</dt><dd>{percent(stats.winRate)}</dd></div>
          <div><dt>Rounds</dt><dd>{stats.rounds}</dd></div>
          <div><dt>Survived</dt><dd>{stats.survived}</dd></div>
          <div><dt>Eliminations</dt><dd>{stats.eliminations}</dd></div>
          <div><dt>Mean points</dt><dd>{stats.games === 0 ? "—" : stats.meanPoints.toFixed(1)}</dd></div>
          <div><dt>Current streak</dt><dd>{stats.currentWinStreak}</dd></div>
          <div><dt>Best streak</dt><dd>{stats.bestWinStreak}</dd></div>
        </dl>
      </section>

      <section className="history-panel" aria-label="Recent matches">
        <h2>Last matches</h2>
        {history.resource.kind === "ready" && history.resource.data.matches.length === 0 && (
          <p className="field-hint">No finished matches yet.</p>
        )}
        {history.resource.kind === "ready" && (
          <ul className="history-list">
            {history.resource.data.matches.map((match) => (
              <HistoryCard key={match.matchId} match={match} selfId={me.id} />
            ))}
          </ul>
        )}
        {history.resource.kind === "loading" && <p role="status">Loading history…</p>}
      </section>

      <p className="profile-links">
        <Link className="text-link" href="/leaderboard" prefetch={false}>Leaderboard</Link>
        {" · "}
        <Link className="text-link" href="/" prefetch={false}>Home</Link>
      </p>
    </div>
  );
}

function HistoryCard({ match, selfId }: { match: HistoryMatch; selfId: string }) {
  const when = new Date(match.finishedAt).toLocaleString(undefined, {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });
  return (
    <li className="history-card">
      <div className="history-head">
        <span>{when}</span>
        <span>{match.self.won ? "Won" : match.self.forfeited ? "Forfeited" : "Finished"} · {match.self.points} pts</span>
      </div>
      <ol className="history-standings">
        {match.standings.map((row) => (
          <li key={row.userId} className={row.won ? "is-winner" : undefined}>
            <span className="roster-avatar"><PlayerAvatar id={row.avatarId} /></span>
            <span>
              <strong>{row.username}</strong>
              {row.userId === selfId ? " (you)" : ""}
              {row.forfeited ? " · forfeit" : ""}
            </span>
            <span>{row.points}</span>
          </li>
        ))}
      </ol>
    </li>
  );
}
