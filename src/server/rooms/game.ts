import "server-only";
import type { JSONValue } from "postgres";
import { AuthResponseError } from "@/server/auth/http";
import type { MatchAdapter } from "./departure";
import { resetReadiness } from "./presence";
import type { RoomRow, RoomTx } from "./store";

/**
 * Applies one player's game action under the room and match locks. A move that
 * ends the match writes every result row and completes the match in the same
 * transaction, so concurrent final submissions yield exactly one result set.
 */
export async function playGame(sql: RoomTx, room: RoomRow, actor: string, action: unknown, now: Date, adapter?: MatchAdapter) {
  if (room.status !== "playing" || !room.match_id || !adapter?.apply) throw new AuthResponseError(409, "GAME_UNAVAILABLE");
  const [match] = await sql<{ state: JSONValue; step_id: string }[]>`
    select state, step_id from private.matches
    where id = ${room.match_id} and status = 'live' and rules_version = ${adapter.rulesVersion}
    for no key update
  `;
  if (!match?.state) throw new AuthResponseError(409, "GAME_UNAVAILABLE");

  const result = adapter.apply({ state: match.state, stepId: match.step_id, userId: actor, action });
  if (!result.ok) throw new AuthResponseError(409, `GAME_${result.error}`);
  const { state, stepId } = result.snapshot;
  await sql`
    update private.matches set state = ${sql.json(state)}, step_id = ${stepId} where id = ${room.match_id}
  `;

  const rows = adapter.results?.(state);
  if (!rows) {
    await sql`update private.rooms set revision = revision + 1 where id = ${room.id}`;
    return;
  }
  const records = rows.map((row) => ({
    match_id: room.match_id, user_id: row.userId, seat_no: row.seatNo, place: row.place,
    embers: row.embers, winner: row.winner, forfeit: row.forfeit, rounds: row.rounds,
  }));
  await sql`
    insert into private.results ${sql(records, "match_id", "user_id", "seat_no", "place", "embers", "winner", "forfeit", "rounds")}
  `;
  await sql`
    update private.matches set status = 'completed', ended_at = ${now} where id = ${room.match_id} and status = 'live'
  `;
  await sql`update private.rooms set status = 'results', revision = revision + 1 where id = ${room.id}`;
}

/**
 * Host returns a finished room to its lobby for a rematch. Forfeited players
 * are already inactive. Readiness resets, joins reopen, and the completed
 * match's canonical state is discarded now that results are stored.
 */
export async function reopenRoom(sql: RoomTx, room: RoomRow, actor: string) {
  if (room.host_id !== actor) throw new AuthResponseError(403, "HOST_REQUIRED");
  if (room.status !== "results" || !room.match_id) throw new AuthResponseError(409, "ROOM_LOCKED");
  await sql`update private.matches set state = null where id = ${room.match_id} and status = 'completed'`;
  await resetReadiness(sql, room.id);
  await sql`
    update private.rooms set status = 'lobby', match_id = null, revision = revision + 1,
      roster_epoch = roster_epoch + 1
    where id = ${room.id}
  `;
}
