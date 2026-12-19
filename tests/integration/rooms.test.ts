import { randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";
import { afterAll, describe, expect, it, vi } from "vitest";
import { roomCommandSchema, type RoomView } from "@/lib/rooms";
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
    // Explicit fixture. Automatic disconnect detection belongs to the next milestone.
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
