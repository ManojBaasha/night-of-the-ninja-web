import "server-only";
import { readRoster, type RoomRow, type RoomTx } from "./store";

export async function resetReadiness(sql: RoomTx, roomId: string) {
  await sql`update private.members set ready = false where room_id = ${roomId} and active and ready`;
}

export async function invalidateVotes(sql: RoomTx, roomId: string) {
  await sql`delete from private.votes where room_id = ${roomId}`;
}

export async function reconcilePresence(sql: RoomTx, room: RoomRow, now: Date, returning?: string) {
  let reconnected = false;
  if (returning) {
    const [member] = await sql<{ connected: boolean }[]>`
      select connected from private.members where room_id = ${room.id} and user_id = ${returning} and active
    `;
    if (member) {
      reconnected = !member.connected;
      await sql`
        update private.members set last_seen = greatest(last_seen, ${now}), connected = true, retirement_eligible = false
        where room_id = ${room.id} and user_id = ${returning}
      `;
    }
  }

  const disconnected = await sql`
    update private.members set connected = false, ready = false
    where room_id = ${room.id} and active and connected and last_seen <= ${now}::timestamptz - interval '60 seconds'
    returning user_id
  `;
  const expired = room.status === "lobby" ? await sql`
    update private.members set active = false, connected = false, ready = false, retirement_eligible = false
    where room_id = ${room.id} and active and not connected
      and last_seen <= ${now}::timestamptz - interval '180 seconds'
    returning user_id
  ` : [];
  const eligible = room.status === "playing" ? await sql`
    update private.members set retirement_eligible = true
    where room_id = ${room.id} and active and not connected and not retirement_eligible
      and last_seen <= ${now}::timestamptz - interval '180 seconds'
    returning user_id
  ` : [];

  const rosterChanged = reconnected || disconnected.length > 0 || expired.length > 0;
  if (!rosterChanged) {
    if (!eligible.length) return room;
    const [votingOpened] = await sql`
      select 1
      where exists (select 1 from private.members where room_id = ${room.id} and active and connected)
        and not exists (
          select 1 from private.members where room_id = ${room.id} and active and not connected and not retirement_eligible
        )
    `;
    if (!votingOpened) return room;
  }

  if (expired.length) await resetReadiness(sql, room.id);
  if (rosterChanged) await invalidateVotes(sql, room.id);
  const roster = await readRoster(sql, room.id, null);
  const host = roster.find((member) => member.userId === room.host_id && member.connected)
    ?? roster.find((member) => member.connected);
  const status = room.status === "lobby" && !roster.length ? "closed" : room.status;
  const [updated] = await sql<{ topic: string }[]>`
    update private.rooms set revision = revision + 1, roster_epoch = roster_epoch + ${rosterChanged ? 1 : 0},
      host_id = ${host?.userId ?? null}, status = ${status},
      topic = case when ${expired.length > 0} then gen_random_uuid() else topic end
    where id = ${room.id} returning topic
  `;
  return {
    ...room, status, host_id: host?.userId ?? null, topic: updated.topic,
    revision: room.revision + 1, roster_epoch: room.roster_epoch + Number(rosterChanged),
  };
}
