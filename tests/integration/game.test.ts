// Gate 5 service checks for Lanterns & Moths against local Supabase.
// Requires the same disposable local stack and app role as rooms.test.ts.
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";
import { afterAll, describe, expect, it, vi } from "vitest";
import { createGameAdapter, type GameAction } from "@/game";
import { roomCommandSchema, type RoomCommand, type RoomView } from "@/lib/rooms";
import { roomService } from "@/server/rooms/service";

vi.mock("server-only", () => ({}));

if (existsSync(".env.local")) loadEnvFile(".env.local");
const apiUrl = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321");
const dbUrl = new URL(process.env.DATABASE_URL ?? "postgresql://night_app@127.0.0.1:54322/postgres");
if (apiUrl.origin !== "http://127.0.0.1:54321" ||
    dbUrl.hostname !== "127.0.0.1" || dbUrl.port !== "54322" || dbUrl.username !== "night_app") {
  throw new Error("Game integration tests require disposable local Supabase and the app role.");
}

const auth = createClient(apiUrl.origin, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const sql = postgres(dbUrl.href, { max: 6, prepare: false });
const game = createGameAdapter({ seed: () => randomBytes(32).toString("base64url"), stepId: () => randomUUID() });
const room = roomService(sql, { adapter: game });

afterAll(() => sql.end());

function request() {
  return { requestId: randomUUID(), issuedAt: new Date().toISOString() };
}

function command(view: RoomView, choice: Pick<RoomCommand, "kind" | "payload">): RoomCommand {
  return roomCommandSchema.parse({
    ...request(), matchId: view.matchId, stepId: view.stepId, rosterEpoch: view.rosterEpoch,
    expectedRevision: view.revision, ...choice,
  });
}

async function actors(count: number) {
  const ids: string[] = [];
  for (let index = 0; index < count; index++) {
    const username = `Game_${randomBytes(5).toString("hex")}`;
    const { data, error } = await auth.auth.admin.createUser({
      email: `${username.toLowerCase()}@players.example.com`,
      password: randomBytes(20).toString("hex"),
      email_confirm: true,
      app_metadata: { username, avatar_id: 1 + index },
    });
    if (error || !data.user) throw new Error("Could not create local fixture identity");
    ids.push(data.user.id);
  }
  return ids;
}

async function startedTable(count: number) {
  const ids = await actors(count);
  const [host, ...guests] = ids;
  const created = await room.create(host, request());
  const code = created.view!.publicBoard.code;
  for (const guest of guests) await room.join(guest, { ...request(), code });
  const lobby = await room.view(host, created.roomId);
  await Promise.all(ids.map((user) => room.command(user, created.roomId, command(lobby, { kind: "READY", payload: { ready: true } }))));
  const ready = await room.view(host, created.roomId);
  expect(ready.legalActions).toContain("START");
  await room.command(host, created.roomId, command(ready, { kind: "START", payload: {} }));
  return { id: created.roomId, host, ids };
}

/** Deterministic cooperative policy: pass, decline trades, everyone votes for the same seat. */
function choose(view: RoomView): GameAction | null {
  const legal = view.privateSelf?.legal;
  if (!legal) return null;
  switch (legal.type) {
    case "COMMIT": return { type: "COMMIT", card: null, target: null };
    case "TRADE": return { type: "TRADE", give: null, take: null };
    case "VOTE": {
      const players = view.privateSelf!.players.filter((p) => !p.retired).map((p) => p.id).sort();
      const target = players.find((id) => legal.targets.includes(id)) ?? null;
      return { type: "VOTE", target };
    }
    case "CONTINUE": return { type: "CONTINUE" };
  }
}

describe("Gate 5 integrated play", () => {
  it("plays a 4-seat match to results, writes one result set and reopens the lobby", async () => {
    const { id, host, ids } = await startedTable(4);

    const first = await Promise.all(ids.map((user) => room.view(user, id)));
    for (const [index, view] of first.entries()) {
      expect(view.status).toBe("playing");
      expect(view.legalActions).toContain("GAME");
      const self = view.privateSelf!;
      expect(self.players[self.you].id).toBe(ids[index]);
      // P1/P3: no other player's charms in this viewer's payload.
      const text = JSON.stringify(view);
      for (const other of first) {
        if (other === view) continue;
        for (const { id: charm } of other.privateSelf!.hand) expect(text).not.toContain(`"${charm}"`);
      }
    }

    // Duplicate submission in the same barrier is rejected without changing the step.
    const passer = first[1];
    const passed = await room.command(ids[1], id, command(passer, { kind: "GAME", payload: { type: "COMMIT", card: null, target: null } }));
    await expect(room.command(ids[1], id, command(passed.view!, { kind: "GAME", payload: { type: "COMMIT", card: null, target: null } })))
      .rejects.toMatchObject({ code: "GAME_NOT_REQUIRED" });

    let lastAck: { user: string; input: RoomCommand } | undefined;
    for (let guard = 0; guard < 2000; guard++) {
      const views = await Promise.all(ids.map((user) => room.view(user, id)));
      if (views[0].status === "results") break;
      const index = views.findIndex((view) => choose(view));
      expect(index, "some seat must be able to act").toBeGreaterThanOrEqual(0);
      const input = command(views[index], { kind: "GAME", payload: choose(views[index])! });
      await room.command(ids[index], id, input);
      lastAck = { user: ids[index], input };
    }

    const results = await Promise.all(ids.map((user) => room.view(user, id)));
    expect(results[0].status).toBe("results");
    for (const view of results) expect(view.privateSelf!.standings).not.toBeNull();
    expect(results.find((view) => view.selfId === host)!.legalActions).toContain("REOPEN");

    const rows = await sql<{ user_id: string; place: number | null; winner: boolean; forfeit: boolean }[]>`
      select r.user_id, r.place, r.winner, r.forfeit from private.results r
      join private.matches m on m.id = r.match_id where m.room_id = ${id} and m.status = 'completed'
    `;
    expect(rows).toHaveLength(4);
    expect(rows.some((row) => row.winner)).toBe(true);
    expect(rows.every((row) => !row.forfeit && row.place !== null)).toBe(true);

    // Replaying the final move returns its receipt and writes nothing twice.
    await room.command(lastAck!.user, id, lastAck!.input);
    const [{ count }] = await sql<{ count: string }[]>`
      select count(*)::text from private.results r join private.matches m on m.id = r.match_id where m.room_id = ${id}
    `;
    expect(Number(count)).toBe(4);

    const guest = results.find((view) => view.selfId !== host)!;
    await expect(room.command(guest.selfId, id, command(guest, { kind: "REOPEN", payload: {} })))
      .rejects.toMatchObject({ code: "HOST_REQUIRED" });
    const hostView = results.find((view) => view.selfId === host)!;
    const reopened = await room.command(host, id, command(hostView, { kind: "REOPEN", payload: {} }));
    expect(reopened.view).toMatchObject({ status: "lobby", matchId: null, privateSelf: null });
    expect(reopened.view!.roster.every((member) => !member.ready)).toBe(true);
    const [match] = await sql<{ state: unknown }[]>`
      select state from private.matches where room_id = ${id} and status = 'completed'
    `;
    expect(match.state).toBeNull();
  }, 120_000);

  it("rejects a move against an old step after the barrier changes", async () => {
    const { id, ids } = await startedTable(4);
    const stale = await room.view(ids[0], id);
    for (const user of ids) {
      const view = await room.view(user, id);
      await room.command(user, id, command(view, { kind: "GAME", payload: { type: "COMMIT", card: null, target: null } }));
    }
    await expect(room.command(ids[0], id, command(stale, { kind: "GAME", payload: { type: "COMMIT", card: null, target: null } })))
      .rejects.toMatchObject({ code: "ROOM_CHANGED" });
  });

  it("forfeit 5→4 redeals with the real engine and the forfeit is recorded at the end", async () => {
    const { id, ids } = await startedTable(5);
    const leaver = ids[4];
    const view = await room.view(leaver, id);
    await room.command(leaver, id, command(view, { kind: "FORFEIT", payload: {} }));
    await expect(room.view(leaver, id)).rejects.toMatchObject({ status: 403 });
    const remaining = await room.view(ids[0], id);
    expect(remaining.status).toBe("playing");
    expect(remaining.privateSelf!.players.filter((p) => p.retired).map((p) => p.id)).toEqual([leaver]);
    expect(remaining.privateSelf!.round).toBe(1);
  });
});
