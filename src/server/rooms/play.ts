import "server-only";
import type { RoomCommand } from "@/lib/rooms";
import { AuthResponseError } from "@/server/auth/http";
import { commitMatch, lockMatch, type MatchAdapter } from "./match";
import { invalidateVotes, resetReadiness } from "./presence";
import type { RoomRow, RoomTx } from "./store";

type GameplayCommand = Extract<RoomCommand, { kind: "CHOOSE" | "CONTINUE" }>;

// Applies one seat's gameplay input under the room and match locks. The
// reducer validates actor, step, stage and candidates; a completed match is
// finalized in the same transaction.
export async function applyGameplay(
  sql: RoomTx, room: RoomRow, actor: string, input: GameplayCommand, now: Date, adapter?: MatchAdapter,
) {
  if (room.status !== "playing" || !room.match_id || !adapter) throw new AuthResponseError(409, "ROOM_LOCKED");
  const match = await lockMatch(sql, room.match_id, adapter.rulesVersion);
  if (!match) throw new AuthResponseError(409, "ROOM_LOCKED");
  const next = adapter.apply({
    state: match.state,
    entropyKey: match.entropyKey,
    actor,
    input: input.kind === "CONTINUE" ? { type: "CONTINUE" } : input.payload.choice,
  });
  if (await commitMatch(sql, room, match, next, now) === "void") throw new Error("Gameplay cannot void a match");
  await sql`update private.rooms set revision = revision + 1 where id = ${room.id}`;
}

// The host returns a finished table to a fresh lobby. History and results stay
// with the completed match; the room forgets it and everyone readies again.
export async function reopenRoom(sql: RoomTx, room: RoomRow, actor: string) {
  if (room.host_id !== actor) throw new AuthResponseError(403, "HOST_REQUIRED");
  if (room.status !== "results") throw new AuthResponseError(409, "ROOM_LOCKED");
  await resetReadiness(sql, room.id);
  await invalidateVotes(sql, room.id);
  await sql`
    update private.rooms set status = 'lobby', match_id = null, revision = revision + 1,
      roster_epoch = roster_epoch + 1
    where id = ${room.id}
  `;
}
