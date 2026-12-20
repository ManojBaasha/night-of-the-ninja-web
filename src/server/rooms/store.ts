import "server-only";
import type { JSONValue, TransactionSql } from "postgres";
import { z } from "zod";
import { finalRecapSchema, type ResultRow } from "@/lib/play";
import { roomStatusSchema, roomViewSchema, type RoomView } from "@/lib/rooms";
import { deriveStats } from "@/lib/stats";
import { AuthResponseError } from "@/server/auth/http";
import type { MatchAdapter } from "./match";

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

// Keep the extra five minutes so a forward-skewed request cannot outlive its receipt.
export async function receipt(sql: RoomTx, actor: string, id: string, hash: string) {
  const [row] = await sql`
    select room_id, payload_hash, applied_revision::text
    from private.receipts
    where user_id = ${actor} and request_id = ${id} and created_at >= now() - interval '24 hours 5 minutes'
  `;
  if (!row) return;
  if (row.payload_hash !== hash) throw new AuthResponseError(409, "REQUEST_ID_REUSED");
  return { roomId: z.uuid().parse(row.room_id), appliedRevision: dbRevision.parse(row.applied_revision) };
}

export async function recordReceipt(sql: RoomTx, actor: string, id: string, hash: string, roomId: string) {
  await sql`delete from private.receipts where created_at < now() - interval '24 hours 5 minutes'`;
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

export async function hasRoomSeat(sql: RoomTx, room: RoomRow, actor: string) {
  if (room.status === "closed") return false;
  const [seat] = await sql`
    select 1 from private.members where room_id = ${room.id} and user_id = ${actor} and active
      and (${room.status} = 'lobby' or exists (
        select 1 from private.seats where match_id = ${room.match_id} and user_id = ${actor} and not retired
      ))
  `;
  return Boolean(seat);
}

export async function departureOptions(sql: RoomTx, roomId: string) {
  const roster = await sql<{ user_id: string; connected: boolean; retirement_eligible: boolean }[]>`
    select user_id, connected, retirement_eligible from private.members
    where room_id = ${roomId} and active order by joined_at, user_id
  `;
  const absent = roster.filter((member) => !member.connected);
  if (!absent.length || absent.some((member) => !member.retirement_eligible)) return;
  const voters = roster.filter((member) => member.connected).map((member) => member.user_id);
  if (!voters.length) return;
  return {
    kind: voters.length < 4 ? "ABANDON_VOTE" as const : "RETIRE_VOTE" as const,
    targets: absent.map((member) => member.user_id),
    voters,
  };
}

async function readResults(sql: RoomTx, matchId: string) {
  const rows = await sql<ResultRow[]>`
    select user_id as "userId", p.username, p.avatar_id as "avatarId", s.seat_no as "seatNo",
           points, place, won, forfeited, rounds, survived, eliminations
    from private.results r join private.seats s using (match_id, user_id)
    join private.profiles p using (user_id)
    where r.match_id = ${matchId} order by s.seat_no
  `;
  return rows.map((row) => ({ ...row }));
}

async function readFinalRecap(sql: RoomTx, matchId: string) {
  const [row] = await sql<{ final_recap: unknown }[]>`
    select final_recap from private.matches where id = ${matchId} and status = 'completed'
  `;
  return row?.final_recap ?? null;
}

export async function projectRoom(sql: RoomTx, roomId: string, actor: string, adapter?: MatchAdapter) {
  const adapterEnabled = Boolean(adapter);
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
  if (room.status === "playing") legalActions.push("FORFEIT");
  if (room.status === "results" && room.host_id === actor) legalActions.push("REOPEN");

  // The reducer projection is the only path from match state to a client.
  let game: RoomView["publicBoard"]["game"] = null;
  let privateSelf: RoomView["privateSelf"] = null;
  if (room.status === "playing" && room.match_id && adapter) {
    const [match] = await sql<{ state: JSONValue }[]>`
      select state from private.matches
      where id = ${room.match_id} and status = 'live' and rules_version = ${adapter.rulesVersion}
    `;
    const projection = match && adapter.project(match.state, actor);
    if (projection) {
      game = projection.game;
      privateSelf = projection.self;
      legalActions.push(...projection.actions);
    }
  }
  const results = room.status === "results" && room.match_id ? await readResults(sql, room.match_id) : null;
  const rawRecap = room.status === "results" && room.match_id ? await readFinalRecap(sql, room.match_id) : null;
  const finalRecap = rawRecap ? finalRecapSchema.parse(rawRecap) : null;
  let statsDelta: RoomView["publicBoard"]["statsDelta"] = null;
  if (results && finalRecap && results.some((row) => row.userId === actor)) {
    const history = await sql<{
      matchId: string;
      won: boolean;
      forfeited: boolean;
      points: number;
      rounds: number;
      survived: number;
      eliminations: number;
    }[]>`
      select match_id as "matchId", won, forfeited, points, rounds, survived, eliminations
      from private.results
      where user_id = ${actor}
      order by finished_at asc, match_id asc
    `;
    const after = deriveStats(history);
    const before = deriveStats(history.filter((row) => row.matchId !== room.match_id));
    statsDelta = {
      before: { games: before.games, wins: before.wins, winRate: before.winRate },
      after: { games: after.games, wins: after.wins, winRate: after.winRate },
      awardValues: [...(finalRecap.awards[actor] ?? [])],
    };
  }

  let departureVote: RoomView["publicBoard"]["departureVote"] = null;
  if (room.status === "playing" && viewer.connected) {
    const options = await departureOptions(sql, room.id);
    if (options) {
      const kind = options.kind === "RETIRE_VOTE" ? "RETIRE" : "ABANDON";
      const own = await sql<{ target_id: string }[]>`
        select target_id from private.votes where room_id = ${room.id} and voter_id = ${actor}
          and kind = ${kind} and roster_epoch = ${room.roster_epoch} order by target_id
      `;
      legalActions.push(options.kind);
      departureVote = { kind: options.kind, targets: options.targets, votedFor: own.map(({ target_id }) => target_id) };
    }
  }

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
    publicBoard: {
      code: room.code,
      startBlock: block,
      departureVote,
      game,
      results,
      finalRecap,
      statsDelta,
    },
    privateSelf,
    legalActions,
  });
}
