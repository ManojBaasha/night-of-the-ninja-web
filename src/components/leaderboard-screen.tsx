"use client";

import Link from "next/link";
import { useEffect } from "react";
import { leaderboardEntrySchema } from "@/lib/stats";
import { z } from "zod";
import { PlayerAvatar } from "./avatars";
import { usePrivateResource } from "./use-private-resource";

const login = "/login";
const boardSchema = z.strictObject({ entries: z.array(leaderboardEntrySchema) });

function percent(rate: number) {
  return `${Math.round(rate * 100)}%`;
}

export function LeaderboardScreen() {
  const { resource, refresh } = usePrivateResource("/api/leaderboard", boardSchema);

  useEffect(() => {
    if (resource.kind === "signedOut") window.location.replace(login);
  }, [resource.kind]);

  if (resource.kind === "signedOut") return null;
  if (resource.kind === "unavailable" || resource.kind === "denied") {
    return (
      <>
        <p className="notice error" role="alert">Couldn’t load the leaderboard.</p>
        <button className="button secondary" onClick={refresh}>Try again</button>
      </>
    );
  }
  if (resource.kind !== "ready") return <p role="status">Loading standings…</p>;

  const { entries } = resource.data;
  return (
    <div className="leaderboard">
      {entries.length === 0 ? (
        <p className="field-hint">No finished matches yet. Play a game to appear here.</p>
      ) : (
        <ol className="leaderboard-list" aria-label="Leaderboard">
          {entries.map((entry, index) => (
            <li key={entry.userId}>
              <span className="leaderboard-rank">{index + 1}</span>
              <span className="roster-avatar"><PlayerAvatar id={entry.avatarId} /></span>
              <span className="leaderboard-name">
                <strong>{entry.username}</strong>
                <span className="field-hint">{entry.stats.wins} wins · {percent(entry.stats.winRate)} · {entry.stats.games} games</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      <p className="profile-links">
        <Link className="text-link" href="/avatar" prefetch={false}>Your profile</Link>
        {" · "}
        <Link className="text-link" href="/" prefetch={false}>Home</Link>
      </p>
    </div>
  );
}
