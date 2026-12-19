import "server-only";
import type { TransactionSql } from "postgres";
import { z } from "zod";
import { roomStatusSchema, roomViewSchema, type RoomView } from "@/lib/rooms";
import { AuthResponseError } from "@/server/auth/http";

export type RoomTx = TransactionSql;

const dbRevision = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int());
const roomRow = z.object({
  id: z.uuid(),
  code: z.string(),
  host_id: z.uuid().nullable(),
  status: roomStatusSchema,
  revision: dbRevision,
  roster_epoch: dbRevision,
  match_id: z.uuid().nullable(),
  topic: z.uuid(),
});

export type RoomRow = z.infer<typeof roomRow>;
type Roster = RoomView["roster"];

export async function lockActor(sql: RoomTx, actor: string) {
  const [profile] = await sql`select user_id from private.profiles where user_id = ${actor} for no key update`;
  if (!profile) throw new AuthResponseError(401, "SIGN_IN_REQUIRED");
}

export async function lockRoom(sql: RoomTx, key: { id: string } | { code: string }) {
  const condition = "id" in key ? sql`id = ${key.id}` : sql`code = ${key.code}`;
  const [row] = await sql`
    select id, code, host_id, status, revision::text, roster_epoch::text, match_id, topic
    from private.rooms where ${condition} for no key update
  `;
  return row ? roomRow.parse(row) : undefined;
}

export async function activeRoom(sql: RoomTx, actor: string) {
  const [row] = await sql<{ room_id: string }[]>`
    select room_id from private.members where user_id = ${actor} and active
  `;
  return row?.room_id ?? null;
}

export async function receipt(sql: RoomTx, actor: string, id: string, hash: string) {
  const [row] = await sql`
    select room_id, payload_hash, applied_revision::text
    from private.receipts
    where user_id = ${actor} and request_id = ${id} and created_at >= now() - interval '24 hours'
  `;
  if (!row) return;
  if (row.payload_hash !== hash) throw new AuthResponseError(409, "REQUEST_ID_REUSED");
  return { roomId: z.uuid().parse(row.room_id), appliedRevision: dbRevision.parse(row.applied_revision) };
}

export async function recordReceipt(sql: RoomTx, actor: string, id: string, hash: string, roomId: string) {
  await sql`delete from private.receipts where created_at < now() - interval '24 hours'`;
  const [row] = await sql`
    insert into private.receipts (user_id, request_id, payload_hash, room_id, applied_revision)
    select ${actor}, ${id}, ${hash}, id, revision from private.rooms where id = ${roomId}
    returning applied_revision::text
  `;
  return { roomId, appliedRevision: dbRevision.parse(row.applied_revision) };
}

export async function readRoster(sql: RoomTx, roomId: string, matchId: string | null) {
  return sql<Roster>`
    select m.user_id as "userId", p.username, p.avatar_id as "avatarId",
           m.ready, m.connected, s.seat_no as "seatNo"
    from private.members m
    join private.profiles p on p.user_id = m.user_id
    left join private.seats s on s.user_id = m.user_id and s.match_id = ${matchId} and not s.retired
    where m.room_id = ${roomId} and m.active
    order by s.seat_no nulls last, m.joined_at, m.user_id
  `;
}

export function startBlock(roster: Roster, adapterEnabled: boolean) {
  if (roster.length < 4 || roster.length > 11) return "TOO_FEW";
  if (roster.some((member) => !member.connected)) return "OFFLINE";
  if (roster.some((member) => !member.ready)) return "UNREADY";
  return adapterEnabled ? null : "START_UNAVAILABLE";
}

function selfLast(roster: Roster, actor: string) {
  const index = roster.findIndex((member) => member.userId === actor);
  return [...roster.slice(index + 1), ...roster.slice(0, index + 1)];
}

export async function projectRoom(sql: RoomTx, roomId: string, actor: string, adapterEnabled: boolean) {
  const [row] = await sql`
    select r.id, r.code, r.host_id, r.status, r.revision::text, r.roster_epoch::text,
           r.match_id, r.topic, m.step_id
    from private.rooms r
    join private.members viewer on viewer.room_id = r.id and viewer.user_id = ${actor} and viewer.active
    left join private.matches m on m.id = r.match_id
    left join private.seats s on s.match_id = r.match_id and s.user_id = ${actor}
    where r.id = ${roomId} and r.status <> 'closed'
      and (r.status = 'lobby' or (s.user_id is not null and not s.retired))
  `;
  if (!row) return;
  const room = roomRow.parse(row);
  const roster = await readRoster(sql, roomId, room.match_id);
  const viewer = roster.find((member) => member.userId === actor)!;
  const hostLobby = room.host_id === actor && room.status === "lobby";
  const block = hostLobby ? startBlock(roster, adapterEnabled) : null;
  const legalActions: RoomView["legalActions"] = [];
  if (room.status === "lobby" && viewer.connected) legalActions.push("READY");
  if (room.status === "lobby" || room.status === "results") legalActions.push("LEAVE");
  if (hostLobby && block === null) legalActions.push("START");

  return roomViewSchema.parse({
    revision: room.revision,
    rosterEpoch: room.roster_epoch,
    topic: room.topic,
    status: room.status,
    roster: room.match_id ? selfLast(roster, actor) : roster,
    hostId: room.host_id,
    selfId: actor,
    matchId: room.match_id,
    stepId: row.step_id,
    publicBoard: { code: room.code, startBlock: block },
    privateSelf: null,
    legalActions,
  });
}
