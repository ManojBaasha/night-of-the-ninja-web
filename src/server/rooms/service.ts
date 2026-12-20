import "server-only";
import { createHash, randomInt } from "node:crypto";
import type { Sql } from "postgres";
import { inviteAlphabet, type CreateRoom, type JoinRoom, type RoomAck, type RoomCommand } from "@/lib/rooms";
import { AuthResponseError } from "@/server/auth/http";
import {
  activeRoom, hasRoomSeat, lockActor, lockRoom, projectRoom, readRoster, receipt, recordReceipt, startBlock,
  type RoomRow, type RoomTx,
} from "./store";

import { applyDeparture, leaveRoom } from "./departure";
import type { MatchAdapter } from "./match";
import { applyGameplay, reopenRoom } from "./play";
import { invalidateVotes, reconcilePresence, resetReadiness } from "./presence";

export type { MatchAdapter, MatchState } from "./match";

const receiptLifetime = 24 * 60 * 60 * 1000;
const futureClockSkew = 5 * 60 * 1000;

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
  signal?: (roomId: string, revision: number) => Promise<void>;
} = {}) {
  const { adapter, now = Date.now, indexBelow = randomInt, generateCode: nextCode = generateCode } = options;

  function hashRequest(scope: string, input: CreateRoom) {
    const age = now() - Date.parse(input.issuedAt);
    if (!Number.isFinite(age) || age < -futureClockSkew || age >= receiptLifetime) {
      throw new AuthResponseError(409, "REQUEST_TIME_INVALID");
    }
    return createHash("sha256").update(JSON.stringify([scope, input])).digest("hex");
  }

  // Keep legitimate presence changes even when an action just became stale.
  // Domain failures roll back the action savepoint and are returned after commit.
  async function roomTransaction<T>(action: (sql: RoomTx, observe: (room: RoomRow) => void) => Promise<T>) {
    const result = await db.begin(async (sql) => {
      let original: RoomRow | undefined;
      let outcome: { value: T } | { error: AuthResponseError };
      try {
        outcome = { value: await action(sql, (room) => { original = room; }) };
      } catch (error) {
        if (!(error instanceof AuthResponseError)) throw error;
        outcome = { error };
      }
      const latest = original && await lockRoom(sql, { id: original.id });
      const changed = latest && latest.revision !== original?.revision ? latest : undefined;
      return { outcome, changed };
    });
    if (result.changed) await options.signal?.(result.changed.id, result.changed.revision);
    if ("error" in result.outcome) throw result.outcome.error;
    return result.outcome.value;
  }

  async function attachView(sql: RoomTx, actor: string, ack: RoomAck): Promise<RoomAck> {
    const view = await projectRoom(sql, ack.roomId, actor, adapter);
    return view ? { ...ack, view } : ack;
  }

  async function replayReceipt(
    sql: RoomTx, actor: string, ack: RoomAck, observe: (room: RoomRow) => void,
  ) {
    const locked = await lockRoom(sql, { id: ack.roomId });
    if (!locked || !(await hasRoomSeat(sql, locked, actor))) return ack;
    observe(locked);
    await reconcilePresence(sql, locked, new Date(now()));
    return attachView(sql, actor, ack);
  }

  async function create(actor: string, input: CreateRoom) {
    const hash = hashRequest("create", input);
    return roomTransaction(async (sql, observe) => {
      await lockActor(sql, actor);
      const previous = await receipt(sql, actor, input.requestId, hash);
      if (previous) return replayReceipt(sql, actor, previous, observe);
      if (await activeRoom(sql, actor)) throw new AuthResponseError(409, "ALREADY_SEATED");

      for (let attempt = 0; attempt < 8; attempt++) {
        const [room] = await sql<{ id: string }[]>`
          insert into private.rooms (code, host_id) values (${nextCode()}, ${actor})
          on conflict (code) do nothing returning id
        `;
        if (!room) continue;
        await sql`
          insert into private.members (room_id, user_id, joined_at, last_seen)
          values (${room.id}, ${actor}, clock_timestamp(), ${new Date(now())})
        `;
        return attachView(sql, actor, await recordReceipt(sql, actor, input.requestId, hash, room.id));
      }
      throw new AuthResponseError(503, "ROOM_CODE_UNAVAILABLE");
    });
  }

  async function join(actor: string, input: JoinRoom) {
    const hash = hashRequest("join", input);
    return roomTransaction(async (sql, observe) => {
      await lockActor(sql, actor);
      const previous = await receipt(sql, actor, input.requestId, hash);
      if (previous) return replayReceipt(sql, actor, previous, observe);

      const locked = await lockRoom(sql, { code: input.code });
      if (!locked) throw new AuthResponseError(404, "INVITE_UNKNOWN");
      const membership = await activeRoom(sql, actor);
      if (membership && membership !== locked.id) throw new AuthResponseError(409, "ALREADY_SEATED");

      observe(locked);
      const instant = new Date(now());
      const resuming = membership === locked.id;
      if (resuming && !(await hasRoomSeat(sql, locked, actor))) throw new AuthResponseError(403, "SEAT_UNAVAILABLE");
      const room = await reconcilePresence(sql, locked, instant, resuming ? actor : undefined);
      return sql.savepoint(async (tx) => {
        if (!resuming) {
          if (room.status !== "lobby") throw new AuthResponseError(409, "ROOM_LOCKED");
          const members = await readRoster(tx, room.id, null);
          if (members.length >= 11) throw new AuthResponseError(409, "ROOM_FULL");

          await tx`
            insert into private.members (room_id, user_id, joined_at, last_seen)
            values (${room.id}, ${actor}, clock_timestamp(), ${instant})
            on conflict (room_id, user_id) do update
              set joined_at = excluded.joined_at, last_seen = excluded.last_seen, ready = false,
                  connected = true, active = true, retirement_eligible = false
          `;
          await resetReadiness(tx, room.id);
          await invalidateVotes(tx, room.id);
          await tx`
            update private.rooms set revision = revision + 1, roster_epoch = roster_epoch + 1,
              host_id = coalesce(host_id, ${actor}) where id = ${room.id}
          `;
        }
        return attachView(tx, actor, await recordReceipt(tx, actor, input.requestId, hash, room.id));
      });
    });
  }

  async function start(sql: RoomTx, room: RoomRow, actor: string) {
    if (room.host_id !== actor) throw new AuthResponseError(403, "HOST_REQUIRED");
    if (room.status !== "lobby") throw new AuthResponseError(409, "ROOM_LOCKED");
    const members = await readRoster(sql, room.id, null);
    const block = startBlock(members, Boolean(adapter));
    if (block || !adapter) throw new AuthResponseError(409, block ?? "START_UNAVAILABLE");

    const seats = shuffleSeats(members.map(({ userId }) => userId), indexBelow);
    const { state, stepId, entropyKey = null } = adapter.initialize(seats);
    const [match] = await sql<{ id: string }[]>`
      insert into private.matches (room_id, rules_version, status, step_id, state, entropy_key)
      values (${room.id}, ${adapter.rulesVersion}, 'live', ${stepId}, ${sql.json(state)}, ${entropyKey})
      returning id
    `;
    const rows = seats.map((userId, index) => ({ match_id: match.id, user_id: userId, seat_no: index + 1 }));
    await sql`insert into private.seats ${sql(rows, "match_id", "user_id", "seat_no")}`;
    await sql`
      update private.rooms set status = 'playing', match_id = ${match.id}, revision = revision + 1
      where id = ${room.id}
    `;
  }

  async function command(actor: string, roomId: string, input: RoomCommand): Promise<RoomAck> {
    const hash = hashRequest(`room:${roomId}`, input);
    return roomTransaction(async (sql, observe) => {
      await lockActor(sql, actor);
      const locked = await lockRoom(sql, { id: roomId });
      if (!locked) throw new AuthResponseError(403, "SEAT_UNAVAILABLE");

      let stepId: string | null = null;
      if (locked.match_id) {
        const [match] = await sql<{ step_id: string }[]>`
          select step_id from private.matches where id = ${locked.match_id} for no key update
        `;
        stepId = match.step_id;
      }

      const previous = await receipt(sql, actor, input.requestId, hash);
      if (!(await hasRoomSeat(sql, locked, actor))) {
        if (previous) return previous;
        throw new AuthResponseError(403, "SEAT_UNAVAILABLE");
      }

      observe(locked);
      const instant = new Date(now());
      const room = await reconcilePresence(sql, locked, instant);
      if (previous) return attachView(sql, actor, previous);
      if (!(await hasRoomSeat(sql, room, actor))) throw new AuthResponseError(403, "SEAT_UNAVAILABLE");

      return sql.savepoint(async (tx) => {
        // Gameplay is bound to its match and step, so roster churn elsewhere
        // never invalidates a choice for the same input barrier.
        const gameplay = input.kind === "CHOOSE" || input.kind === "CONTINUE";
        const simultaneous = gameplay || input.kind === "READY" || input.kind === "RETIRE_VOTE" ||
          input.kind === "ABANDON_VOTE";
        if (room.match_id !== input.matchId || stepId !== input.stepId ||
            (!gameplay && room.roster_epoch !== input.rosterEpoch) || room.revision < input.expectedRevision ||
            (!simultaneous && room.revision !== input.expectedRevision)) {
          throw new AuthResponseError(409, "ROOM_CHANGED");
        }

        switch (input.kind) {
          case "START":
            await start(tx, room, actor);
            break;
          case "LEAVE":
            await leaveRoom(tx, room, actor);
            break;
          case "CHOOSE":
          case "CONTINUE":
            await applyGameplay(tx, room, actor, input, instant, adapter);
            break;
          case "REOPEN":
            await reopenRoom(tx, room, actor);
            break;
          case "READY": {
            const [member] = await tx<{ connected: boolean }[]>`
              select connected from private.members where room_id = ${room.id} and user_id = ${actor}
            `;
            if (room.status !== "lobby" || !member.connected) throw new AuthResponseError(409, "READY_UNAVAILABLE");
            const updated = await tx`
              update private.members set ready = ${input.payload.ready}
              where room_id = ${room.id} and user_id = ${actor} and ready <> ${input.payload.ready}
              returning user_id
            `;
            if (updated.length) await tx`update private.rooms set revision = revision + 1 where id = ${room.id}`;
            break;
          }
          case "FORFEIT":
          case "RETIRE_VOTE":
          case "ABANDON_VOTE":
            await applyDeparture(tx, room, actor, input, instant, adapter);
            break;
          default: {
            const unreachable: never = input;
            throw new Error(`Unhandled room command ${JSON.stringify(unreachable)}`);
          }
        }
        return attachView(tx, actor, await recordReceipt(tx, actor, input.requestId, hash, room.id));
      });
    });
  }

  async function access<T>(
    actor: string, roomId: string, read: (sql: RoomTx, room: RoomRow) => Promise<T>, renew = false,
  ) {
    return roomTransaction(async (sql, observe) => {
      const locked = await lockRoom(sql, { id: roomId });
      if (!locked || !(await hasRoomSeat(sql, locked, actor))) throw new AuthResponseError(403, "SEAT_UNAVAILABLE");
      observe(locked);
      const room = await reconcilePresence(sql, locked, new Date(now()), renew ? actor : undefined);
      if (room.roster_epoch !== locked.roster_epoch && !(await hasRoomSeat(sql, room, actor))) {
        throw new AuthResponseError(403, "SEAT_UNAVAILABLE");
      }
      return read(sql, room);
    });
  }

  function view(actor: string, roomId: string) {
    return access(actor, roomId, async (sql) => {
      const result = await projectRoom(sql, roomId, actor, adapter);
      if (!result) throw new AuthResponseError(403, "SEAT_UNAVAILABLE");
      return result;
    });
  }

  function heartbeat(actor: string, roomId: string, renew = true) {
    return access(actor, roomId, async (sql, room) => {
      const [member] = await sql<{ connected: boolean }[]>`
        select connected from private.members where room_id = ${room.id} and user_id = ${actor}
      `;
      return { revision: room.revision, rosterEpoch: room.roster_epoch, topic: room.topic, connected: member.connected };
    }, renew);
  }

  function topic(actor: string, roomId: string) {
    return access(actor, roomId, async (_sql, room) => room.topic);
  }

  async function activeMembership(actor: string) {
    const id = await db.begin((sql) => activeRoom(sql, actor));
    if (!id) return null;
    try {
      await topic(actor, id);
      return id;
    } catch (error) {
      if (error instanceof AuthResponseError && error.code === "SEAT_UNAVAILABLE") return null;
      throw error;
    }
  }

  return { create, join, command, view, heartbeat, topic, activeRoom: activeMembership };
}
