import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";
import { afterAll, describe, expect, it, vi } from "vitest";
import { inviteAlphabet, roomCommandSchema, type RoomView } from "@/lib/rooms";
import { roomService, type MatchAdapter } from "@/server/rooms/service";

vi.mock("server-only", () => ({}));

if (existsSync(".env.local")) loadEnvFile(".env.local");
const apiUrl = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321");
const dbUrl = new URL(process.env.DATABASE_URL ?? "postgresql://night_app@127.0.0.1:54322/postgres");
if (apiUrl.origin !== "http://127.0.0.1:54321" ||
    dbUrl.hostname !== "127.0.0.1" || dbUrl.port !== "54322" || dbUrl.username !== "night_app") {
  throw new Error("Room integration tests require disposable local Supabase and the app role.");
}

const auth = createClient(apiUrl.origin, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const sql = postgres(dbUrl.href, { max: 6, prepare: false });
const time = Date.now();
const stateSentinel = "TEST_ADAPTER_PRIVATE_SENTINEL";
const adapter: MatchAdapter = {
  rulesVersion: "test-room-adapter",
  initialize: (ids) => ({ state: { stateSentinel, actors: [...ids] }, stepId: randomUUID() }),
  retire: ({ remainingUserIds }) => ({ state: { stateSentinel, actors: [...remainingUserIds] }, stepId: randomUUID() }),
  apply: () => { throw new Error("The room adapter has no gameplay"); },
  project: () => null,
};
const entropy = vi.fn<(limit: number) => number>(() => 0);
const room = roomService(sql, { adapter, now: () => time, indexBelow: entropy });
const production = roomService(sql, { now: () => time });

afterAll(() => sql.end());

function request(issuedAt = time) {
  return { requestId: randomUUID(), issuedAt: new Date(issuedAt).toISOString() };
}

function command(view: RoomView, kind: "START" | "LEAVE" | "READY", ready = true) {
  return roomCommandSchema.parse({
    ...request(),
    matchId: view.matchId,
    stepId: view.stepId,
    rosterEpoch: view.rosterEpoch,
    expectedRevision: view.revision,
    kind,
    payload: kind === "READY" ? { ready } : {},
  });
}

async function actor() {
  const username = `Room_${randomBytes(5).toString("hex")}`;
  const { data, error } = await auth.auth.admin.createUser({
    email: `${username.toLowerCase()}@players.example.com`,
    password: randomBytes(20).toString("hex"),
    email_confirm: true,
    app_metadata: { username, avatar_id: 1 },
  });
  if (error || !data.user) throw new Error("Could not create local fixture identity");
  return data.user.id;
}

async function actors(count: number) {
  const ids: string[] = [];
  for (let index = 0; index < count; index++) ids.push(await actor());
  return ids;
}

async function populate(ids: string[]) {
  const [host, ...guests] = ids;
  const created = await room.create(host, request());
  const code = created.view!.publicBoard.code;
  for (const guest of guests) await room.join(guest, { ...request(), code });
  return { id: created.roomId, code, host, guests };
}

async function readyEveryone(id: string, ids: string[]) {
  // Use the same revision to verify that concurrent readiness accepts older revisions for the same roster.
  const view = await room.view(ids[0], id);
  await Promise.all(ids.map((user) => room.command(user, id, command(view, "READY"))));
}

describe("Gate 2 transactional rooms", () => {
  it("allocates seat 11 once and resumes the winning seat in a full room", async () => {
    const ids = await actors(12);
    const { id, code, host } = await populate(ids.slice(0, 10));
    const contenders = ids.slice(10);
    const result = await Promise.allSettled(contenders.map((user) => room.join(user, { ...request(), code })));
    expect(result.map((item) => item.status).sort()).toEqual(["fulfilled", "rejected"]);
    const loser = result.findIndex((item) => item.status === "rejected");
    expect(result[loser]).toMatchObject({ reason: { status: 409, code: "ROOM_FULL" } });
    const full = await room.view(host, id);
    expect(full.roster).toHaveLength(11);
    const resumed = await room.join(contenders[1 - loser], { ...request(), code });
    expect(resumed.view).toMatchObject({ revision: full.revision, rosterEpoch: full.rosterEpoch });
    expect(resumed.view!.roster).toHaveLength(11);
  });

  it("allows only one active room when an account races itself", async () => {
    const [hostA, hostB, user] = await actors(3);
    const first = await populate([hostA]);
    const second = await populate([hostB]);
    const outcomes = await Promise.allSettled([first, second].map(({ code }) => room.join(user, { ...request(), code })));
    expect(outcomes.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(outcomes.find(({ status }) => status === "rejected")).toMatchObject({ reason: { status: 409, code: "ALREADY_SEATED" } });
    const active = await room.activeRoom(user);
    expect([first.id, second.id]).toContain(active);
    for (const candidate of [first, second]) {
      const view = await room.view(candidate.host, candidate.id);
      expect(view.roster.some(({ userId }) => userId === user)).toBe(candidate.id === active);
    }
  });

  it("replays successful requests after a lost response without applying them twice", async () => {
    const [host, guest] = await actors(2);
    const creation = request();
    const firstCreate = await room.create(host, creation);
    const lostJoin = { ...request(), code: firstCreate.view!.publicBoard.code };
    const joined = await room.join(guest, lostJoin);
    const id = firstCreate.roomId;
    const replayedCreate = await room.create(host, creation);
    expect(replayedCreate.roomId).toBe(id);
    expect(replayedCreate.appliedRevision).toBe(firstCreate.appliedRevision);
    expect(replayedCreate.view!.roster).toHaveLength(2);
    expect(await room.join(guest, lostJoin)).toEqual(joined);
    await expect(room.join(guest, { ...lostJoin, code: "ZZZZZZ" })).rejects.toMatchObject({ code: "REQUEST_ID_REUSED" });

    const ready = command(joined.view!, "READY");
    const saved = await room.command(guest, id, ready);
    expect(await room.command(guest, id, ready)).toEqual(saved);
    await expect(room.command(guest, id, { ...ready, kind: "READY", payload: { ready: false } }))
      .rejects.toMatchObject({ code: "REQUEST_ID_REUSED" });

    const leave = command(saved.view!, "LEAVE");
    const departed = await room.command(guest, id, leave);
    expect(Object.keys(departed).sort()).toEqual(["appliedRevision", "roomId"]);
    expect(await room.command(guest, id, leave)).toEqual(departed);
    await expect(room.view(guest, id)).rejects.toMatchObject({ status: 403 });
    await expect(room.command(guest, id, command(saved.view!, "READY"))).rejects.toMatchObject({ status: 403 });
    await expect(room.join(guest, lostJoin)).resolves.toEqual({ roomId: id, appliedRevision: joined.appliedRevision });
  });

  it("transfers hosting on voluntary departure and closes an empty lobby", async () => {
    const ids = await actors(3);
    const { id, code, host } = await populate(ids);
    await readyEveryone(id, ids);
    const before = await room.view(host, id);
    await room.command(host, id, command(before, "LEAVE"));

    const next = await room.view(ids[1], id);
    expect(next.hostId).toBe(ids[1]);
    expect(next.topic).not.toBe(before.topic);
    expect(next.roster.every(({ ready }) => !ready)).toBe(true);
    await room.command(ids[1], id, command(next, "LEAVE"));
    const last = await room.view(ids[2], id);
    expect(last.hostId).toBe(ids[2]);
    await room.command(ids[2], id, command(last, "LEAVE"));

    await expect(room.join(host, { ...request(), code })).rejects.toMatchObject({ code: "ROOM_LOCKED" });
    await expect(room.view(ids[2], id)).rejects.toMatchObject({ status: 403 });
  });

  it("rejects stale request time and retries a generated code collision", async () => {
    const [first, second] = await actors(2);
    const occupied = await populate([first]);
    await expect(room.create(second, request(time - 24 * 60 * 60 * 1000))).rejects.toMatchObject({ code: "REQUEST_TIME_INVALID" });
    const otherCode = Array.from(randomBytes(6), (byte) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[byte & 31]).join("");
    const collision = vi.fn<() => string>().mockReturnValueOnce(occupied.code).mockReturnValue(otherCode);
    const candidate = roomService(sql, { generateCode: collision });
    const created = await candidate.create(second, request());
    expect(collision).toHaveBeenCalledTimes(2);
    expect(created.view!.publicBoard.code).toBe(otherCode);
  });

  it("rejects non-host, three-seat, unready, offline and production starts then starts four seats with the adapter", async () => {
    const ids = await actors(5);
    const { id, host, code } = await populate(ids.slice(0, 3));
    const three = await room.view(host, id);
    const third = await room.view(ids[1], id);
    await expect(room.command(ids[1], id, command(third, "START"))).rejects.toMatchObject({ status: 403, code: "HOST_REQUIRED" });
    await expect(room.command(host, id, command(three, "START"))).rejects.toMatchObject({ code: "TOO_FEW" });

    const priorReady = await room.command(host, id, command(three, "READY"));
    const joined = await room.join(ids[3], { ...request(), code });
    expect(joined.view!.roster.every(({ ready }) => !ready)).toBe(true);
    await expect(room.command(host, id, command(priorReady.view!, "READY"))).rejects.toMatchObject({ code: "ROOM_CHANGED" });
    const four = await room.view(host, id);
    await expect(room.command(host, id, command(four, "START"))).rejects.toMatchObject({ code: "UNREADY" });

    await readyEveryone(id, ids.slice(0, 4));
    // Explicit offline fixture for the Start validation regression.
    await sql.begin(async (tx) => {
      await tx`select id from private.rooms where id = ${id} for no key update`;
      await tx`
        update private.members set connected = false, ready = false,
          last_seen = now() - interval '61 seconds' where room_id = ${id} and user_id = ${ids[3]}
      `;
      await tx`update private.rooms set revision = revision + 1, roster_epoch = roster_epoch + 1 where id = ${id}`;
    });
    const offline = await room.view(host, id);
    await expect(room.command(host, id, command(offline, "START"))).rejects.toMatchObject({ code: "OFFLINE" });

    const returning = await room.join(ids[3], { ...request(), code });
    expect(returning.view!.roster.find(({ userId }) => userId === ids[3])).toMatchObject({ connected: true, ready: false });
    await room.command(ids[3], id, command(returning.view!, "READY"));
    const ready = await production.view(host, id);
    expect(ready.legalActions).not.toContain("START");
    await expect(production.command(host, id, command(ready, "START"))).rejects.toMatchObject({ code: "START_UNAVAILABLE" });

    const input = command(ready, "START");
    const first = await room.command(host, id, input);
    const started = first.view!;
    expect(started.status).toBe("playing");
    expect(started.roster).toHaveLength(4);
    expect(await room.command(host, id, input)).toEqual(first);
    expect(await room.view(host, id)).toEqual(started);
    expect(JSON.stringify(started)).not.toContain(stateSentinel);
    await expect(room.join(ids[4], { ...request(), code })).rejects.toMatchObject({ code: "ROOM_LOCKED" });
    await expect(room.view(ids[4], id)).rejects.toMatchObject({ status: 403 });
  });

  it("shuffles 11 immutable seats once and rotates the same clockwise ring relative to each viewer", async () => {
    const ids = await actors(11);
    const { id, host } = await populate(ids);
    await readyEveryone(id, ids);
    const lobby = await room.view(host, id);
    entropy.mockClear();
    const input = command(lobby, "START");
    const [first, replay] = await Promise.all([room.command(host, id, input), room.command(host, id, input)]);
    expect(first).toEqual(replay);
    expect(entropy.mock.calls.flat()).toEqual([11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
    const shuffled = first.view!.roster.slice().sort((a, b) => a.seatNo! - b.seatNo!);
    const order = shuffled.map(({ userId }) => userId);
    expect(order.slice().sort()).toEqual(ids.slice().sort());
    const original = lobby.roster.map(({ userId }) => userId);
    expect(order).toEqual([...original.slice(1), original[0]]);
    expect(shuffled.map(({ seatNo }) => seatNo)).toEqual(Array.from({ length: 11 }, (_, index) => index + 1));

    for (let index = 0; index < order.length; index++) {
      const view = await room.view(order[index], id);
      expect(view.roster.map(({ userId }) => userId)).toEqual([...order.slice(index + 1), ...order.slice(0, index + 1)]);
      expect(view.roster.at(-1)?.userId).toBe(view.selfId);
      expect(view.matchId).toBe(first.view!.matchId);
      expect(JSON.stringify(view)).not.toContain(stateSentinel);
    }
  });
});

describe("Gate 3 transaction and recovery matrix", () => {
  function setupClock() {
    let clock = Date.now();
    const signal = vi.fn<(roomId: string, revision: number) => Promise<void>>(async () => {});
    const retire = vi.fn(adapter.retire);
    const service = roomService(sql, { adapter: { ...adapter, retire }, now: () => clock, signal });
    const envelope = () => request(clock);

    function input(
      view: RoomView,
      kind: "START" | "LEAVE" | "FORFEIT" | "READY" | "RETIRE_VOTE" | "ABANDON_VOTE",
      payload: object = {},
    ) {
      return roomCommandSchema.parse({
        ...envelope(), matchId: view.matchId, stepId: view.stepId,
        rosterEpoch: view.rosterEpoch, expectedRevision: view.revision, kind, payload,
      });
    }

    async function table(count: number, playing = false) {
      const ids = await actors(count);
      const created = await service.create(ids[0], envelope());
      const id = created.roomId;
      for (const user of ids.slice(1)) await service.join(user, { ...envelope(), code: created.view!.publicBoard.code });
      if (playing) {
        const lobby = await service.view(ids[0], id);
        await Promise.all(ids.map((user) => service.command(user, id, input(lobby, "READY", { ready: true }))));
        const ready = await service.view(ids[0], id);
        await service.command(ids[0], id, input(ready, "START"));
      }
      return { ids, id };
    }

    return {
      service, input, signal, retire, table, envelope,
      move: (seconds: number) => { clock += seconds * 1000; },
      time: () => clock,
    };
  }

  it("F3 allows five minutes of positive skew, preserves the 24-hour expiry and rejects reused IDs", async () => {
    const { service, move, time, input } = setupClock();
    const [host, guest] = await actors(2);
    const boundary = request(time() + 300_000);
    const tooEarly = request(time() + 300_001);
    const farPast = request(time() - 86_400_000);
    await expect(service.create(host, tooEarly)).rejects.toMatchObject({ code: "REQUEST_TIME_INVALID" });
    await expect(service.create(host, farPast)).rejects.toMatchObject({ code: "REQUEST_TIME_INVALID" });

    const accepted = await service.create(host, boundary);
    const code = accepted.view!.publicBoard.code;
    const slightlyBehind = { ...request(time() - 125_000), code };
    const joined = await service.join(guest, slightlyBehind);
    expect(await service.join(guest, slightlyBehind)).toEqual(joined);
    await expect(service.create(host, { ...boundary, issuedAt: new Date(time()).toISOString() }))
      .rejects.toMatchObject({ code: "REQUEST_ID_REUSED" });

    const ready = { ...input(joined.view!, "READY", { ready: true }), issuedAt: boundary.issuedAt };
    const applied = await service.command(guest, joined.roomId, ready);
    expect(await service.command(guest, joined.roomId, ready)).toEqual(applied);
    await expect(service.command(guest, joined.roomId, { ...ready, kind: "READY", payload: { ready: false } }))
      .rejects.toMatchObject({ code: "REQUEST_ID_REUSED" });

    move(86_700);
    await expect(service.create(host, boundary)).rejects.toMatchObject({ code: "REQUEST_TIME_INVALID" });
    await expect(service.command(guest, joined.roomId, ready)).rejects.toMatchObject({ code: "REQUEST_TIME_INVALID" });
  });

  it("makes one atomic signal claim within the 500ms window and ignores an obsolete revision", async () => {
    const { service, table, input } = setupClock();
    const claim = async (id: string, revision: number) => {
      const [entry] = await sql<{ retry: number | null }[]>`
        select private.signal_room_change(${id}, ${revision}) as retry
      `;
      return entry.retry;
    };
    const readSignal = async (id: string) => {
      const [entry] = await sql<{ sent: Date | null }[]>`
        select last_signal_at as sent from private.rooms where id = ${id}
      `;
      return entry.sent;
    };
    const { ids: [host, guest], id } = await table(2);
    const original = await service.view(host, id);
    const claims = await Promise.all(Array.from({ length: 6 }, () => claim(id, original.revision)));
    expect(claims.filter((retry) => retry === null)).toHaveLength(1);
    const first = await readSignal(id);
    expect(first).toBeInstanceOf(Date);
    const ready = await service.command(guest, id, input(original, "READY", { ready: true }));
    expect(await claim(id, ready.appliedRevision)).toBeGreaterThan(0);
    expect(await readSignal(id)).toEqual(first);
    await new Promise((resolve) => setTimeout(resolve, 525));
    expect(await claim(id, original.revision)).toBeNull();
    expect(await readSignal(id)).toEqual(first);
    expect(await claim(id, ready.appliedRevision)).toBeNull();
    expect((await readSignal(id))!.getTime()).toBeGreaterThan(first!.getTime());
  });

  it("claims the current revision when the last signal was 26 days ago", async () => {
    const code = Array.from({ length: 6 }, () => inviteAlphabet[randomInt(inviteAlphabet.length)]).join("");
    const [room] = await sql<{ id: string; revision: string }[]>`
      insert into private.rooms (code, revision, last_signal_at)
      values (${code}, 7, clock_timestamp() - interval '26 days')
      returning id, revision
    `;

    const [claim] = await sql<{ retry: number | null }[]>`
      select private.signal_room_change(${room.id}, ${room.revision}) as retry
    `;
    expect(claim.retry).toBeNull();

    const [state] = await sql<{ revision: string; refreshed: boolean }[]>`
      select revision, last_signal_at >= transaction_timestamp() - interval '5 seconds' as refreshed
      from private.rooms where id = ${room.id}
    `;
    expect(state).toEqual({ revision: room.revision, refreshed: true });
  });

  it("F4 keeps the host at 59s, transfers at 60s, retains the successor and never signals a timestamp-only refresh", async () => {
    const { service, table, move, signal, input } = setupClock();
    const { ids: [host, successor, third, fourth], id } = await table(4);
    const before = await service.view(host, id);
    await service.command(host, id, input(before, "READY", { ready: true }));
    const ready = await service.view(host, id);
    signal.mockClear();
    move(59);
    for (const user of [successor, third, fourth]) {
      await expect(service.heartbeat(user, id)).resolves.toMatchObject({
        revision: ready.revision, rosterEpoch: ready.rosterEpoch, connected: true,
      });
    }
    expect((await service.view(third, id)).hostId).toBe(host);
    expect(signal).not.toHaveBeenCalled();
    move(1);
    const changed = await service.heartbeat(third, id);
    expect(changed.revision).toBe(ready.revision + 1);
    expect(changed.rosterEpoch).toBe(ready.rosterEpoch + 1);
    expect(changed.topic).toBe(ready.topic);
    const forwarded = await service.view(third, id);
    expect(forwarded.hostId).toBe(successor);
    expect(forwarded.roster.find((member) => member.userId === host)).toMatchObject({ connected: false, ready: false });
    await service.heartbeat(host, id);
    const returned = await service.view(host, id);
    expect(returned.hostId).toBe(successor);
    expect(returned.roster.find((member) => member.userId === host)).toMatchObject({ connected: true, ready: false });
    expect(signal.mock.calls).toEqual([[id, changed.revision], [id, returned.revision]]);
  });

  it("expires a lobby seat at 180s on a room read and rotates the topic with one invalidation", async () => {
    const { service, table, move } = setupClock();
    const { ids: [host, guest], id } = await table(2);
    const original = await service.view(guest, id);
    move(59);
    await service.heartbeat(guest, id);
    move(59);
    await service.heartbeat(guest, id);
    move(59);
    await service.heartbeat(guest, id);
    move(2);
    expect((await service.view(guest, id)).roster).toHaveLength(2);
    move(1);
    const remaining = await service.view(guest, id);
    expect(remaining.roster).toHaveLength(1);
    expect(remaining.hostId).toBe(guest);
    expect(remaining.topic).not.toBe(original.topic);
    await expect(service.heartbeat(host, id)).rejects.toMatchObject({ code: "SEAT_UNAVAILABLE" });
  });

  it("F5 enables retirement at exactly 180s and reconnect first invalidates the deciding vote", async () => {
    const { service, table, move, input, retire } = setupClock();
    const { ids: [host, ...others], id } = await table(5, true);
    const original = await service.view(host, id);
    for (const seconds of [59, 59, 59, 2]) {
      move(seconds);
      for (const user of others) await service.heartbeat(user, id);
    }
    const early = await service.view(others[0], id);
    expect(early.publicBoard.departureVote).toBeNull();
    await expect(service.command(others[0], id, input(early, "RETIRE_VOTE", { targetId: host, yes: true })))
      .rejects.toMatchObject({ code: "VOTE_UNAVAILABLE" });
    move(1);
    const eligible = await service.view(others[0], id);
    expect(eligible.publicBoard.departureVote).toEqual({ kind: "RETIRE_VOTE", targets: [host], votedFor: [] });
    expect(eligible.revision).toBe(early.revision + 1);
    expect(eligible.rosterEpoch).toBe(early.rosterEpoch);
    const votes = others.map(() => input(eligible, "RETIRE_VOTE", { targetId: host, yes: true }));
    await Promise.all(others.slice(0, -1).map((user, index) => service.command(user, id, votes[index])));
    // Hold the room lock while the heartbeat queues ahead of the final vote.
    await queueUnderRoomLock(id, () => service.heartbeat(host, id),
      () => service.command(others.at(-1)!, id, votes.at(-1)!)).then(([first, second]) => {
      expect(first.status).toBe("fulfilled");
      expect(second).toMatchObject({ status: "rejected", reason: { code: "ROOM_CHANGED" } });
    });
    const returned = await service.view(host, id);
    expect(returned).toMatchObject({ topic: original.topic, stepId: original.stepId, hostId: others[0] });
    expect(returned.publicBoard.departureVote).toBeNull();
    expect(retire).not.toHaveBeenCalled();
  });

  it("F5 retirement first rotates the topic and step, denies the old seat and applies the adapter once", async () => {
    const { service, table, move, input, retire } = setupClock();
    const { ids: [host, ...others], id } = await table(5, true);
    const original = await service.view(others[0], id);
    for (const seconds of [59, 59, 59, 3]) {
      move(seconds);
      for (const user of others) await service.heartbeat(user, id);
    }
    const eligible = await service.view(others[0], id);
    const votes = others.map(() => input(eligible, "RETIRE_VOTE", { targetId: host, yes: true }));
    await Promise.all(others.slice(0, -1).map((user, index) => service.command(user, id, votes[index])));
    const [winner, late] = await queueUnderRoomLock(id, () => service.command(others.at(-1)!, id, votes.at(-1)!),
      () => service.heartbeat(host, id));
    expect(winner.status).toBe("fulfilled");
    expect(late).toMatchObject({ status: "rejected", reason: { code: "SEAT_UNAVAILABLE" } });
    await expect(service.view(host, id)).rejects.toMatchObject({ status: 403 });
    const after = await service.view(others[0], id);
    expect(after.matchId).toBe(original.matchId);
    expect(after.topic).not.toBe(original.topic);
    expect(after.stepId).not.toBe(original.stepId);
    expect(after.roster.map(({ seatNo }) => seatNo)).toEqual(original.roster.filter(({ userId }) => userId !== host).map(({ seatNo }) => seatNo));
    expect(JSON.stringify(after)).not.toContain(stateSentinel);
    await expect(service.command(others.at(-1)!, id, votes.at(-1)!)).resolves.toMatchObject({ view: { revision: after.revision } });
    expect(retire).toHaveBeenCalledTimes(1);
  });

  it("F11 requires all missing seats to qualify, invalidates votes when a voter drops and retires multiple seats atomically", async () => {
    const { service, table, move, input, retire } = setupClock();
    const { ids, id } = await table(7, true);
    const [first, second, ...voters] = ids;
    move(30);
    for (const user of [second, ...voters]) await service.heartbeat(user, id);
    for (const seconds of [50, 50, 50]) {
      move(seconds);
      for (const user of voters) await service.heartbeat(user, id);
    }
    expect((await service.view(voters[0], id)).publicBoard.departureVote).toBeNull();
    move(30);
    const eligible = await service.view(voters[0], id);
    expect(eligible.publicBoard.departureVote?.targets).toEqual([first, second]);
    const yes = (view: RoomView, targetId: string) => input(view, "RETIRE_VOTE", { targetId, yes: true });
    const vote = await service.command(voters[0], id, yes(eligible, first));
    expect(vote.view!.publicBoard.departureVote?.votedFor).toEqual([first]);
    move(29);
    for (const user of voters) await service.heartbeat(user, id);
    move(59);
    for (const user of voters.slice(0, -1)) await service.heartbeat(user, id);
    move(1);
    await service.heartbeat(voters[0], id);
    await expect(service.command(voters[1], id, yes(eligible, first))).rejects.toMatchObject({ code: "ROOM_CHANGED" });
    expect((await service.view(voters[0], id)).publicBoard.departureVote).toBeNull();
    await service.heartbeat(voters.at(-1)!, id);
    const restarted = await service.view(voters[0], id);
    expect(restarted.publicBoard.departureVote?.votedFor).toEqual([]);
    for (const user of voters) await service.command(user, id, yes(restarted, first));
    expect((await service.view(voters[0], id)).roster).toHaveLength(7);
    expect(retire).not.toHaveBeenCalled();
    const beforeSecond = await service.view(voters[0], id);
    for (const user of voters) await service.command(user, id, yes(beforeSecond, second));
    const after = await service.view(voters[0], id);
    expect(after.roster).toHaveLength(5);
    expect(after.rosterEpoch).toBe(beforeSecond.rosterEpoch + 1);
    expect(after.topic).not.toBe(beforeSecond.topic);
    expect(retire).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ departingUserIds: [first, second] }));
  });

  it("F11 never abandons an all-offline match without a vote and lets the sole returning player void it", async () => {
    const { service, table, move, input, retire } = setupClock();
    const { ids: [host, first, second, third], id } = await table(4, true);
    const original = await service.view(host, id);
    move(180);
    const paused = await service.view(host, id);
    expect(paused).toMatchObject({ status: "playing", hostId: null, topic: original.topic, stepId: original.stepId });
    expect(paused.publicBoard.departureVote).toBeNull();
    expect(paused.roster.every(({ connected }) => !connected)).toBe(true);
    await service.heartbeat(second, id);
    const returned = await service.view(second, id);
    expect(returned.hostId).toBe(second);
    expect(returned.publicBoard.departureVote).toEqual({ kind: "ABANDON_VOTE", targets: [host, first, third], votedFor: [] });
    const abandoned = await service.command(second, id, input(returned, "ABANDON_VOTE", { yes: true }));
    expect(abandoned.view).toMatchObject({ status: "lobby", matchId: null, stepId: null, hostId: second });
    expect(abandoned.view!.topic).not.toBe(original.topic);
    expect(abandoned.view!.roster.map(({ userId }) => userId)).toEqual([second]);
    expect(await sql`select status, state from private.matches where id = ${original.matchId}`).toEqual([{ status: "void", state: null }]);
    expect(retire).not.toHaveBeenCalled();
  });

  it("F11 requires each of three connected players to uphold their abandon vote", async () => {
    const { service, table, move, input, retire } = setupClock();
    const { ids: [first, second, third, ...absent], id } = await table(5, true);
    for (const seconds of [59, 59, 59, 3]) {
      move(seconds);
      for (const user of [first, second, third]) await service.heartbeat(user, id);
    }
    const eligible = await service.view(first, id);
    expect(eligible.publicBoard.departureVote).toEqual({ kind: "ABANDON_VOTE", targets: absent, votedFor: [] });
    const vote = (yes: boolean) => input(eligible, "ABANDON_VOTE", { yes });
    await service.command(first, id, vote(true));
    await service.command(second, id, vote(true));
    const withdrawn = await service.command(first, id, vote(false));
    expect(withdrawn.view?.publicBoard.departureVote?.votedFor).toEqual([]);
    const pending = await service.command(third, id, vote(true));
    expect(pending.view).toMatchObject({ status: "playing", topic: eligible.topic, stepId: eligible.stepId });
    const finished = await service.command(first, id, vote(true));
    expect(finished.view).toMatchObject({ status: "lobby", matchId: null, stepId: null });
    expect(finished.view!.roster.map(({ userId }) => userId)).toEqual([first, second, third]);
    expect(retire).not.toHaveBeenCalled();
  });

  it("confirms a permanent exit and voids a four-seat fixture without clearing remaining memberships", async () => {
    const { service, table, input, retire } = setupClock();
    const { ids: [host, guest], id } = await table(4, true);
    const before = await service.view(host, id);
    const forfeit = input(before, "FORFEIT");
    const ack = await service.command(host, id, forfeit);
    expect(ack).not.toHaveProperty("view");
    expect(await service.command(host, id, forfeit)).toEqual(ack);
    await expect(service.view(host, id)).rejects.toMatchObject({ status: 403 });
    const after = await service.view(guest, id);
    expect(after).toMatchObject({ status: "lobby", matchId: null, hostId: guest });
    expect(after.roster).toHaveLength(3);
    expect(after.topic).not.toBe(before.topic);
    expect(retire).not.toHaveBeenCalled();
  });
});

async function queueUnderRoomLock(roomId: string, first: () => Promise<unknown>, second: () => Promise<unknown>) {
  // Both callers reach an actual Postgres row lock. Observe lock waits on this
  // app role before releasing the blocker, so test ordering does not depend on timer races.
  let work: Promise<PromiseSettledResult<unknown>[]> | undefined;
  await sql.begin(async (tx) => {
    await tx`select id from private.rooms where id = ${roomId} for no key update`;
    const one = first();
    work = Promise.allSettled([one]);
    await waitForRoomLock(1);
    work = Promise.allSettled([one, second()]);
    await waitForRoomLock(2);
  });
  return work!;
}

async function waitForRoomLock(count: number) {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    const [current] = await sql<{ waiting: number }[]>`
      select count(*)::int as waiting from pg_catalog.pg_stat_activity
      where usename = current_user and datname = current_database()
        and wait_event_type = 'Lock' and query like '%from private.rooms where%for no key update%'
    `;
    if (current.waiting >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("Expected real PostgreSQL room lock wait");
}
