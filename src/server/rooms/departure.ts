import "server-only";
import type { JSONValue } from "postgres";
import type { RoomCommand } from "@/lib/rooms";
import { AuthResponseError } from "@/server/auth/http";
import { invalidateVotes, resetReadiness } from "./presence";
import { departureOptions, readRoster, type RoomRow, type RoomTx } from "./store";

export type MatchState = { state: JSONValue; stepId: string };
export type MatchAdapter = {
  rulesVersion: string;
  initialize(orderedUserIds: readonly string[]): MatchState;
  // Invoked once with all departures under the room and match locks. The
  // reducer owns checkpoint restore, frozen balances, recap and fresh entropy.
  retire(input: {
    state: JSONValue;
    departingUserIds: readonly string[];
    remainingUserIds: readonly string[];
  }): MatchState;
  // Gameplay hooks. Optional so the room-only test adapter can omit them.
  apply?(input: { state: JSONValue; stepId: string; userId: string; action: unknown }):
    { ok: true; snapshot: MatchState } | { ok: false; error: string };
  view?(state: JSONValue, userId: string): unknown;
  results?(state: JSONValue): readonly {
    userId: string; seatNo: number; place: number | null; embers: number;
    winner: boolean; forfeit: boolean; rounds: number;
  }[] | null;
};

async function removeMembers(sql: RoomTx, roomId: string, departed: readonly string[]) {
  await sql`
    update private.members set active = false, connected = false, ready = false, retirement_eligible = false
    where room_id = ${roomId} and user_id in ${sql([...departed])}
  `;
  await invalidateVotes(sql, roomId);
}

async function updateRoomAfterRemoval(sql: RoomTx, room: RoomRow, status: RoomRow["status"], matchId: string | null) {
  const roster = await readRoster(sql, room.id, null);
  const host = roster.find((member) => member.userId === room.host_id && member.connected)
    ?? roster.find((member) => member.connected);
  await sql`
    update private.rooms set status = ${roster.length ? status : "closed"}, host_id = ${host?.userId ?? null},
      match_id = ${matchId}, revision = revision + 1, roster_epoch = roster_epoch + 1, topic = gen_random_uuid()
    where id = ${room.id}
  `;
}

export async function leaveRoom(sql: RoomTx, room: RoomRow, actor: string) {
  if (room.status !== "lobby" && room.status !== "results") throw new AuthResponseError(409, "ROOM_LOCKED");
  await removeMembers(sql, room.id, [actor]);
  await resetReadiness(sql, room.id);
  await updateRoomAfterRemoval(sql, room, room.status, room.match_id);
}

async function retireSeats(
  sql: RoomTx, room: RoomRow, matchId: string, departed: string[], now: Date,
  adapter: MatchAdapter | undefined, abandon: boolean,
) {
  await removeMembers(sql, room.id, departed);
  await sql`
    update private.seats set retired = true, retired_at = ${now}
    where match_id = ${matchId} and user_id in ${sql(departed)} and not retired
  `;
  const remaining = await readRoster(sql, room.id, matchId);
  if (abandon || remaining.length < 4) {
    await sql`
      update private.matches set status = 'void', state = null, ended_at = ${now} where id = ${matchId}
    `;
    await resetReadiness(sql, room.id);
    await updateRoomAfterRemoval(sql, room, "lobby", null);
  } else {
    if (!adapter) throw new AuthResponseError(409, "DEPARTURE_UNAVAILABLE");
    const [match] = await sql<{ state: JSONValue; step_id: string }[]>`
      select state, step_id from private.matches where id = ${matchId} and rules_version = ${adapter.rulesVersion}
    `;
    if (!match) throw new AuthResponseError(409, "DEPARTURE_UNAVAILABLE");
    const next = adapter.retire({
      state: match.state,
      departingUserIds: departed,
      remainingUserIds: remaining.map(({ userId }) => userId),
    });
    if (next.stepId === match.step_id) throw new Error("Departure must rotate the match step");
    await sql`
      update private.matches set state = ${sql.json(next.state)}, step_id = ${next.stepId} where id = ${matchId}
    `;
    await updateRoomAfterRemoval(sql, room, "playing", matchId);
  }
}

type DepartureCommand = Extract<RoomCommand, { kind: "FORFEIT" | "RETIRE_VOTE" | "ABANDON_VOTE" }>;

export async function applyDeparture(
  sql: RoomTx, room: RoomRow, actor: string, input: DepartureCommand, now: Date, adapter?: MatchAdapter,
) {
  const matchId = room.match_id;
  if (room.status !== "playing" || !matchId) throw new AuthResponseError(409, "ROOM_LOCKED");
  if (input.kind === "FORFEIT") {
    await retireSeats(sql, room, matchId, [actor], now, adapter, false);
    return;
  }

  const options = await departureOptions(sql, room.id);
  if (!options || options.kind !== input.kind || !options.voters.includes(actor)) {
    throw new AuthResponseError(409, "VOTE_UNAVAILABLE");
  }
  const kind = input.kind === "ABANDON_VOTE" ? "ABANDON" : "RETIRE";
  const target = input.kind === "RETIRE_VOTE" ? input.payload.targetId : room.id;
  if (input.kind === "RETIRE_VOTE" && !options.targets.includes(target)) {
    throw new AuthResponseError(422, "VOTE_TARGET_INVALID");
  }

  const changes = input.payload.yes ? await sql`
    insert into private.votes (room_id, target_id, voter_id, kind, roster_epoch)
    values (${room.id}, ${target}, ${actor}, ${kind}, ${room.roster_epoch})
    on conflict do nothing returning voter_id
  ` : await sql`
    delete from private.votes where room_id = ${room.id} and target_id = ${target} and voter_id = ${actor}
      and kind = ${kind} and roster_epoch = ${room.roster_epoch} returning voter_id
  `;
  if (!changes.length) return;

  const votes = await sql<{ target_id: string; voter_id: string }[]>`
    select target_id, voter_id from private.votes
    where room_id = ${room.id} and kind = ${kind} and roster_epoch = ${room.roster_epoch}
  `;
  const targets = kind === "ABANDON" ? [room.id] : options.targets;
  if (targets.every((id) => options.voters.every((voter) =>
    votes.some((vote) => vote.target_id === id && vote.voter_id === voter)))) {
    await retireSeats(sql, room, matchId, options.targets, now, adapter, kind === "ABANDON");
  } else {
    await sql`update private.rooms set revision = revision + 1 where id = ${room.id}`;
  }
}
