import "server-only";
import { createHash, randomInt } from "node:crypto";
import type { JSONValue, Sql } from "postgres";
import { inviteAlphabet, type CreateRoom, type JoinRoom, type RoomAck, type RoomCommand } from "@/lib/rooms";
import { AuthResponseError } from "@/server/auth/http";
import {
  activeRoom, lockActor, lockRoom, projectRoom, readRoster, receipt, recordReceipt, startBlock,
  type RoomRow, type RoomTx,
} from "./store";

export type MatchAdapter = {
  rulesVersion: string;
  initialize(orderedUserIds: readonly string[]): { state: JSONValue; stepId: string };
};

const receiptLifetime = 24 * 60 * 60 * 1000;

function generateCode() {
  return Array.from({ length: 6 }, () => inviteAlphabet[randomInt(inviteAlphabet.length)]).join("");
}

function shuffleSeats(userIds: string[], indexBelow: (limit: number) => number) {
  for (let i = userIds.length - 1; i > 0; i--) {
    const j = indexBelow(i + 1);
    [userIds[i], userIds[j]] = [userIds[j], userIds[i]];
  }
  return userIds;
}

export function roomService(db: Sql, options: {
  adapter?: MatchAdapter;
  now?: () => number;
  indexBelow?: (limit: number) => number;
  generateCode?: () => string;
} = {}) {
  const { adapter, now = Date.now, indexBelow = randomInt, generateCode: nextCode = generateCode } = options;

  function hashRequest(scope: string, input: CreateRoom) {
    const age = now() - Date.parse(input.issuedAt);
    if (!Number.isFinite(age) || age < 0 || age >= receiptLifetime) {
      throw new AuthResponseError(409, "REQUEST_TIME_INVALID");
    }
    return createHash("sha256").update(JSON.stringify([scope, input])).digest("hex");
  }

  async function attachView(sql: RoomTx, actor: string, ack: RoomAck): Promise<RoomAck> {
    const view = await projectRoom(sql, ack.roomId, actor, Boolean(adapter));
    return view ? { ...ack, view } : ack;
  }

  async function create(actor: string, input: CreateRoom) {
    const hash = hashRequest("create", input);
    return db.begin(async (sql) => {
      await lockActor(sql, actor);
      const previous = await receipt(sql, actor, input.requestId, hash);
      if (previous) {
        await lockRoom(sql, { id: previous.roomId });
        return attachView(sql, actor, previous);
      }
      if (await activeRoom(sql, actor)) throw new AuthResponseError(409, "ALREADY_SEATED");

      for (let attempt = 0; attempt < 8; attempt++) {
        const [room] = await sql<{ id: string }[]>`
          insert into private.rooms (code, host_id) values (${nextCode()}, ${actor})
          on conflict (code) do nothing returning id
        `;
        if (!room) continue;
        await sql`insert into private.members (room_id, user_id) values (${room.id}, ${actor})`;
        return attachView(sql, actor, await recordReceipt(sql, actor, input.requestId, hash, room.id));
      }
      throw new AuthResponseError(503, "ROOM_CODE_UNAVAILABLE");
    });
  }

  async function join(actor: string, input: JoinRoom) {
    const hash = hashRequest("join", input);
    return db.begin(async (sql) => {
      await lockActor(sql, actor);
      const previous = await receipt(sql, actor, input.requestId, hash);
      if (previous) {
        await lockRoom(sql, { id: previous.roomId });
        return attachView(sql, actor, previous);
      }

      const room = await lockRoom(sql, { code: input.code });
      if (!room) throw new AuthResponseError(404, "INVITE_UNKNOWN");
      const membership = await activeRoom(sql, actor);
      if (membership === room.id) {
        const [member] = await sql<{ connected: boolean }[]>`
          select connected from private.members where room_id = ${room.id} and user_id = ${actor}
        `;
        // Later milestones reconcile timeouts and retirement under this same room lock.
        if (room.status === "closed" || !(await projectRoom(sql, room.id, actor, Boolean(adapter)))) {
          throw new AuthResponseError(403, "SEAT_UNAVAILABLE");
        }
        await sql`
          update private.members set last_seen = now(), connected = true
          where room_id = ${room.id} and user_id = ${actor}
        `;
        if (!member.connected) {
          await sql`
            update private.rooms set revision = revision + 1, roster_epoch = roster_epoch + 1,
              host_id = coalesce(host_id, ${actor}) where id = ${room.id}
          `;
        }
      } else {
        if (membership) throw new AuthResponseError(409, "ALREADY_SEATED");
        if (room.status !== "lobby") throw new AuthResponseError(409, "ROOM_LOCKED");
        const members = await readRoster(sql, room.id, null);
        if (members.length >= 11) throw new AuthResponseError(409, "ROOM_FULL");

        await sql`
          insert into private.members (room_id, user_id) values (${room.id}, ${actor})
          on conflict (room_id, user_id) do update
            set joined_at = now(), last_seen = now(), ready = false, connected = true, active = true
        `;
        await resetReadiness(sql, room.id);
        await sql`
          update private.rooms set revision = revision + 1, roster_epoch = roster_epoch + 1,
            host_id = coalesce(host_id, ${actor}) where id = ${room.id}
        `;
      }
      return attachView(sql, actor, await recordReceipt(sql, actor, input.requestId, hash, room.id));
    });
  }

  async function leave(sql: RoomTx, room: RoomRow, actor: string) {
    if (room.status !== "lobby" && room.status !== "results") {
      throw new AuthResponseError(409, "ROOM_LOCKED");
    }
    await sql`
      update private.members set active = false, ready = false, connected = false
      where room_id = ${room.id} and user_id = ${actor}
    `;
    await resetReadiness(sql, room.id);
    const members = await readRoster(sql, room.id, null);
    const host = room.host_id === actor ? members.find((member) => member.connected)?.userId ?? null : room.host_id;
    await sql`
      update private.rooms set status = ${members.length ? room.status : "closed"}, host_id = ${host},
        revision = revision + 1, roster_epoch = roster_epoch + 1, topic = gen_random_uuid()
      where id = ${room.id}
    `;
  }

  async function start(sql: RoomTx, room: RoomRow, actor: string) {
    if (room.host_id !== actor) throw new AuthResponseError(403, "HOST_REQUIRED");
    if (room.status !== "lobby") throw new AuthResponseError(409, "ROOM_LOCKED");
    const members = await readRoster(sql, room.id, null);
    const block = startBlock(members, Boolean(adapter));
    if (block || !adapter) throw new AuthResponseError(409, block ?? "START_UNAVAILABLE");

    const seats = shuffleSeats(members.map(({ userId }) => userId), indexBelow);
    const { state, stepId } = adapter.initialize(seats);
    const [match] = await sql<{ id: string }[]>`
      insert into private.matches (room_id, rules_version, status, step_id, state)
      values (${room.id}, ${adapter.rulesVersion}, 'live', ${stepId}, ${sql.json(state)})
      returning id
    `;
    const rows = seats.map((userId, index) => ({ match_id: match.id, user_id: userId, seat_no: index + 1 }));
    await sql`insert into private.seats ${sql(rows, "match_id", "user_id", "seat_no")}`;
    await sql`
      update private.rooms set status = 'playing', match_id = ${match.id}, revision = revision + 1
      where id = ${room.id}
    `;
  }

  async function command(actor: string, roomId: string, input: RoomCommand) {
    const hash = hashRequest(`room:${roomId}`, input);
    return db.begin(async (sql) => {
      await lockActor(sql, actor);
      const room = await lockRoom(sql, { id: roomId });
      if (!room) throw new AuthResponseError(403, "SEAT_UNAVAILABLE");

      let stepId: string | null = null;
      if (room.match_id) {
        const [match] = await sql<{ step_id: string }[]>`
          select step_id from private.matches where id = ${room.match_id} for no key update
        `;
        stepId = match.step_id;
      }

      const previous = await receipt(sql, actor, input.requestId, hash);
      if (previous) return attachView(sql, actor, previous);
      const view = await projectRoom(sql, room.id, actor, Boolean(adapter));
      if (!view) throw new AuthResponseError(403, "SEAT_UNAVAILABLE");
      if (room.match_id !== input.matchId || stepId !== input.stepId ||
          room.roster_epoch !== input.rosterEpoch || room.revision < input.expectedRevision ||
          (input.kind !== "READY" && room.revision !== input.expectedRevision)) {
        throw new AuthResponseError(409, "ROOM_CHANGED");
      }

      if (input.kind === "START") await start(sql, room, actor);
      if (input.kind === "LEAVE") await leave(sql, room, actor);
      if (input.kind === "READY") {
        if (!view.legalActions.includes("READY")) throw new AuthResponseError(409, "READY_UNAVAILABLE");
        await sql`
          update private.members set ready = ${input.payload.ready}
          where room_id = ${room.id} and user_id = ${actor}
        `;
        await sql`update private.rooms set revision = revision + 1 where id = ${room.id}`;
      }
      return attachView(sql, actor, await recordReceipt(sql, actor, input.requestId, hash, room.id));
    });
  }

  async function view(actor: string, roomId: string) {
    const result = await db.begin("isolation level repeatable read read only", (sql) =>
      projectRoom(sql, roomId, actor, Boolean(adapter)),
    );
    if (!result) throw new AuthResponseError(403, "SEAT_UNAVAILABLE");
    return result;
  }

  return { create, join, command, view, activeRoom: (actor: string) => db.begin((sql) => activeRoom(sql, actor)) };
}

async function resetReadiness(sql: RoomTx, roomId: string) {
  await sql`update private.members set ready = false where room_id = ${roomId} and active and ready`;
}
