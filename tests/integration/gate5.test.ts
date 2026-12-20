// Gate 5 privacy (P1–P4, P6–P8) and recovery (F3–F11, F14) cases with the real
// Lanterns & Moths engine behind the room service, against disposable local Supabase.
// "Two worlds" fixtures rewrite the canonical match row directly in the local
// database, then compare every seat's integrated room view. Synthetic data only.
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { loadEnvFile } from "node:process";
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  createGameAdapter, kindOf, mothCount, type CharmKind, type GameAction, type MatchState,
} from "@/game";
import { roomCommandSchema, type RoomCommand, type RoomView } from "@/lib/rooms";
import { roomService, type MatchAdapter } from "@/server/rooms/service";

vi.mock("server-only", () => ({}));

if (existsSync(".env.local")) loadEnvFile(".env.local");
const apiUrl = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321");
const dbUrl = new URL(process.env.DATABASE_URL ?? "postgresql://night_app@127.0.0.1:54322/postgres");
if (apiUrl.origin !== "http://127.0.0.1:54321" ||
    dbUrl.hostname !== "127.0.0.1" || dbUrl.port !== "54322" || dbUrl.username !== "night_app") {
  throw new Error("Gate 5 integration tests require disposable local Supabase and the app role.");
}

const auth = createClient(apiUrl.origin, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const sql = postgres(dbUrl.href, { max: 6, prepare: false });
afterAll(() => sql.end());

const engine = () => createGameAdapter({ seed: () => randomBytes(32).toString("base64url"), stepId: () => randomUUID() });
const forbiddenKeys = ["rng", "deck", "spent", "commits", "checkpoint", "masked", "cursor", "barrier", "seed", "stats"];
type GameKind = "START" | "LEAVE" | "FORFEIT" | "READY" | "RETIRE_VOTE" | "ABANDON_VOTE" | "GAME" | "REOPEN";

async function actors(count: number) {
  const ids: string[] = [];
  for (let index = 0; index < count; index++) {
    const username = `Gate5_${randomBytes(5).toString("hex")}`;
    const { data, error } = await auth.auth.admin.createUser({
      email: `${username.toLowerCase()}@players.example.com`,
      password: randomBytes(20).toString("hex"),
      email_confirm: true,
      app_metadata: { username, avatar_id: 1 + (index % 12) },
    });
    if (error || !data.user) throw new Error("Could not create local fixture identity");
    ids.push(data.user.id);
  }
  return ids;
}

function harness(base: MatchAdapter = engine()) {
  let clock = Date.now();
  const retire = vi.fn(base.retire);
  const adapter: MatchAdapter = { ...base, retire };
  const signal = vi.fn<(roomId: string, revision: number) => Promise<void>>(async () => {});
  const service = roomService(sql, { adapter, now: () => clock, signal });
  const envelope = () => ({ requestId: randomUUID(), issuedAt: new Date(clock).toISOString() });

  function input(view: RoomView, kind: GameKind, payload: object = {}): RoomCommand {
    return roomCommandSchema.parse({
      ...envelope(), matchId: view.matchId, stepId: view.stepId,
      rosterEpoch: view.rosterEpoch, expectedRevision: view.revision, kind, payload,
    });
  }

  async function table(count: number) {
    const ids = await actors(count);
    const created = await service.create(ids[0], envelope());
    const id = created.roomId;
    for (const user of ids.slice(1)) await service.join(user, { ...envelope(), code: created.view!.publicBoard.code });
    const lobby = await service.view(ids[0], id);
    await Promise.all(ids.map((user) => service.command(user, id, input(lobby, "READY", { ready: true }))));
    const ready = await service.view(ids[0], id);
    await service.command(ids[0], id, input(ready, "START"));
    return { ids, id, host: ids[0] };
  }

  const all = (users: string[], id: string) => Promise.all(users.map((user) => service.view(user, id)));
  const play = (id: string, view: RoomView, action: GameAction) => service.command(view.selfId, id, input(view, "GAME", action));

  /** Keep `present` connected while the clock passes 180 s, then retire `absent` by unanimous vote. */
  async function retireByVote(id: string, absent: string[], present: string[]) {
    for (const seconds of [59, 59, 59, 3]) {
      clock += seconds * 1000;
      for (const user of present) await service.heartbeat(user, id);
    }
    for (const target of absent) {
      const view = await service.view(present[0], id);
      expect(view.publicBoard.departureVote).toMatchObject({ kind: "RETIRE_VOTE" });
      for (const user of present) await service.command(user, id, input(view, "RETIRE_VOTE", { targetId: target, yes: true }));
    }
  }

  return {
    service, input, table, all, play, retire, signal, retireByVote, adapter,
    move: (seconds: number) => { clock += seconds * 1000; },
    now: () => clock,
  };
}

async function canonical(roomId: string) {
  const [row] = await sql<{ id: string; state: MatchState | null; step_id: string; status: string }[]>`
    select m.id, m.state, m.step_id, m.status from private.matches m
    join private.rooms r on r.match_id = m.id where r.id = ${roomId}
  `;
  return { matchId: row.id, state: row.state!, stepId: row.step_id, status: row.status };
}

async function rewrite(matchId: string, state: MatchState, stepId?: string) {
  await sql`
    update private.matches set state = ${sql.json(state as never)}, step_id = coalesce(${stepId ?? null}, step_id)
    where id = ${matchId}
  `;
}

async function resultRows(matchId: string) {
  return sql<{ user_id: string; seat_no: number; place: number | null; embers: number; winner: boolean; forfeit: boolean }[]>`
    select user_id, seat_no, place, embers, winner, forfeit from private.results where match_id = ${matchId} order by seat_no
  `;
}

/** Put a charm of `kind` into `slot` of a seat's hand, swapping with the deck or spent pile (conserves all 40). */
function give(state: MatchState, seat: number, slot: number, kind: CharmKind) {
  const round = state.round;
  const current = round.hands[seat][slot];
  if (kindOf(current) === kind) return current;
  // Prefer the deck or spent pile; otherwise take it from the last other seat that holds one.
  const zones = [round.deck, round.spent, ...round.hands.filter((_, other) => other !== seat).reverse()];
  const zone = zones.find((cards) => cards.some((id) => kindOf(id) === kind));
  if (!zone) throw new Error(`No spare ${kind}`);
  const index = zone.findIndex((id) => kindOf(id) === kind);
  const id = zone[index];
  zone[index] = current;
  round.hands[seat][slot] = id;
  return id;
}

/** Fields that legitimately differ between replayed worlds: revisions and fresh random step IDs. */
function comparable(view: RoomView) {
  const { revision: _revision, stepId: _step, ...rest } = view;
  void _revision; void _step;
  return rest;
}

function differing(a: RoomView[], b: RoomView[]) {
  return a.flatMap((view, index) => (isDeepStrictEqual(comparable(view), comparable(b[index])) ? [] : [view.selfId]));
}

/** Universal per-seat payload audit applied to every captured view. */
function audit(view: RoomView) {
  const text = JSON.stringify(view);
  for (const key of forbiddenKeys) expect(text, `forbidden key ${key}`).not.toContain(`"${key}":`);
  const self = view.privateSelf;
  if (!self) {
    expect(text.match(/"c\d{2}"/g) ?? []).toEqual([]);
    return;
  }
  expect(self.players[self.you].id).toBe(view.selfId);
  const allowed = new Set<string>(self.hand.map(({ id }) => id));
  if (self.myCommit?.card) allowed.add(self.myCommit.card);
  for (const note of self.observations) {
    if (note.kind === "mirror") for (const { id } of note.cards) allowed.add(id);
    if (note.kind === "trade") { allowed.add(note.gave.id); allowed.add(note.got.id); }
  }
  for (const match of text.matchAll(/"(c\d{2})"/g)) expect(allowed.has(match[1]), `unauthorized charm id in ${self.phase}`).toBe(true);
  if (self.phase !== "recap" && self.phase !== "ended") expect(self.recap).toBeNull();
  if (self.progress) expect(Object.keys(self.progress).sort()).toEqual(["locked", "required"]);
}

/** Deterministic cooperative policy: pass, keep, everyone votes the lowest eligible ID, continue. */
function cooperative(view: RoomView): GameAction | null {
  const legal = view.privateSelf?.legal;
  if (!legal) return null;
  switch (legal.type) {
    case "COMMIT": return { type: "COMMIT", card: null, target: null };
    case "TRADE": return { type: "TRADE", give: null, take: null };
    case "VOTE": return { type: "VOTE", target: [...legal.targets].sort()[0] ?? null };
    case "CONTINUE": return { type: "CONTINUE" };
  }
}

function mixed(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T,>(items: readonly T[]) => items[Math.floor(next() * items.length)];
  return (view: RoomView): GameAction | null => {
    const legal = view.privateSelf?.legal;
    if (!legal) return null;
    switch (legal.type) {
      case "COMMIT": {
        if (next() < 0.2 || legal.options.length === 0) return { type: "COMMIT", card: null, target: null };
        const option = pick(legal.options);
        return { type: "COMMIT", card: option.card, target: option.targets ? pick(option.targets) : null };
      }
      case "TRADE":
        return next() < 0.6 ? { type: "TRADE", give: pick(legal.give), take: pick(legal.take) } : { type: "TRADE", give: null, take: null };
      case "VOTE": return { type: "VOTE", target: next() < 0.15 ? null : [...legal.targets].sort()[next() < 0.7 ? 0 : 1] ?? null };
      case "CONTINUE": return { type: "CONTINUE" };
    }
  };
}

/** Drive moves until `done`, one acting seat at a time, auditing every view of every seat. */
async function drive(h: ReturnType<typeof harness>, id: string, users: string[], policy: (view: RoomView) => GameAction | null,
  done: (views: RoomView[]) => boolean, onViews?: (views: RoomView[]) => void) {
  for (let guard = 0; guard < 3000; guard++) {
    const views = await h.all(users, id);
    views.forEach(audit);
    onViews?.(views);
    if (done(views)) return views;
    const index = views.findIndex((view) => policy(view));
    expect(index, "some seat must be able to act").toBeGreaterThanOrEqual(0);
    await h.play(id, views[index], policy(views[index])!);
  }
  throw new Error("drive guard exceeded");
}

const inPhase = (phase: string) => (views: RoomView[]) => views[0].privateSelf?.phase === phase;

async function queueUnderRoomLock(roomId: string, first: () => Promise<unknown>, second: () => Promise<unknown>) {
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

describe("Gate 5 privacy with the real engine", () => {
  it("P1 changes only the owner's projection when one hidden hand card or allegiance changes", async () => {
    const h = harness();
    const { ids, id } = await h.table(4);
    const { matchId, state } = await canonical(id);
    const before = await h.all(ids, id);
    before.forEach(audit);

    const handWorld = structuredClone(state);
    const owner = 2;
    const held = new Set(handWorld.round.hands[owner].map(kindOf));
    const swapKind = (["veil", "mask", "ink", "lantern", "bell", "mirror", "ember"] as const).find((kind) => !held.has(kind) && handWorld.round.deck.some((id) => kindOf(id) === kind))!;
    give(handWorld, owner, 0, swapKind);
    await rewrite(matchId, handWorld);
    const afterHand = await h.all(ids, id);
    expect(differing(before, afterHand)).toEqual([handWorld.players[owner].id]);

    const sideWorld = structuredClone(state);
    const flipped = sideWorld.round.allegiance.findIndex((side) => side === "lantern");
    sideWorld.round.allegiance[flipped] = "moth";
    await rewrite(matchId, sideWorld);
    const afterSide = await h.all(ids, id);
    expect(differing(before, afterSide)).toEqual([sideWorld.players[flipped].id]);
    await rewrite(matchId, state);
    expect(differing(before, await h.all(ids, id))).toEqual([]);
  });

  it("P2 isolates a Lantern reading to actor and subject, and Mirror trade details to actor and target", async () => {
    const h = harness();
    const { id } = await h.table(4);
    const { matchId, state, stepId } = await canonical(id);
    const users = state.players.map((player) => player.id);
    // Seat 0 lights seat 1; seat 2 mirrors seat 3; seats 1 and 3 pass.
    const crafted = structuredClone(state);
    give(crafted, 0, 0, "lantern");
    give(crafted, 2, 0, "mirror");

    async function world(subjectSide: "lantern" | "moth", trade: number | null) {
      const copy = structuredClone(crafted);
      copy.round.allegiance[1] = subjectSide;
      await rewrite(matchId, copy, stepId);
      const views = await h.all(users, id);
      const card = (seat: number) => copy.round.hands[seat][0];
      await h.play(id, views[0], { type: "COMMIT", card: card(0), target: users[1] });
      await h.play(id, views[1], { type: "COMMIT", card: null, target: null });
      await h.play(id, views[2], { type: "COMMIT", card: card(2), target: users[3] });
      await h.play(id, views[3], { type: "COMMIT", card: null, target: null });
      const paused = await h.all(users, id);
      paused.forEach(audit);
      expect(paused.map((view) => view.privateSelf!.phase)).toEqual(["mirror", "mirror", "mirror", "mirror"]);
      expect(paused.map((view) => view.privateSelf!.waitingFor)).toEqual([2, 2, 2, 2]);
      const legal = paused[2].privateSelf!.legal;
      if (legal?.type !== "TRADE") throw new Error("Mirror actor must hold the trade choice");
      await h.play(id, paused[2], trade === null
        ? { type: "TRADE", give: null, take: null }
        : { type: "TRADE", give: legal.give[trade], take: legal.take[trade] });
      const after = await h.all(users, id);
      after.forEach(audit);
      return after;
    }

    const lanternA = await world("lantern", null);
    const lanternB = await world("moth", null);
    expect(lanternA[0].privateSelf!.observations.find((note) => note.kind === "lantern")).toMatchObject({ subject: 1, appears: "lantern" });
    expect(lanternB[0].privateSelf!.observations.find((note) => note.kind === "lantern")).toMatchObject({ subject: 1, appears: "moth" });
    expect(differing(lanternA, lanternB).sort()).toEqual([users[0], users[1]].sort());

    const tradeA = await world("lantern", 0);
    const tradeB = await world("lantern", 1);
    expect(differing(tradeA, tradeB).sort()).toEqual([users[2], users[3]].sort());
    for (const view of [...tradeA, ...tradeB]) {
      const resolved = view.privateSelf!.events.find((event) => event.type === "resolve" && event.kind === "mirror");
      expect(resolved).toMatchObject({ traded: true });
    }
    expect(tradeA[3].privateSelf!.observations.find((note) => note.kind === "trade")).toBeTruthy();
    expect(tradeA[1].privateSelf!.observations.some((note) => note.kind === "trade" || note.kind === "mirror")).toBe(false);
  });

  it("P3/P4 expose only aggregate progress during barriers, identically for a pass or a play", async () => {
    const h = harness();
    const { id } = await h.table(4);
    const { matchId, state, stepId } = await canonical(id);
    const users = state.players.map((player) => player.id);
    const crafted = structuredClone(state);
    ["veil", "mask", "ember"].forEach((kind, slot) => give(crafted, 0, slot, kind as CharmKind));
    ["lantern", "ink", "bell"].forEach((kind, slot) => give(crafted, 1, slot, kind as CharmKind));
    await rewrite(matchId, crafted, stepId);

    const opening = await h.all(users, id);
    opening.forEach(audit);
    for (const view of opening) {
      expect(view.privateSelf).toMatchObject({ phase: "commit", watch: 1, progress: { locked: 0, required: 4 }, myCommit: null });
      expect(view.privateSelf!.legal?.type).toBe("COMMIT");
    }
    const shape = (view: RoomView) => {
      const { hand: _h, allegiance: _a, allies: _al, observations: _o, legal: _l, you: _y, myCommit: _m, ...rest } = view.privateSelf!;
      void _h; void _a; void _al; void _o; void _l; void _y; void _m;
      return rest;
    };
    for (const view of opening) expect(shape(view)).toEqual(shape(opening[0]));

    async function lockSeat0(action: GameAction) {
      await rewrite(matchId, crafted, stepId);
      await h.play(id, (await h.service.view(users[0], id)), action);
      await h.play(id, (await h.service.view(users[1], id)), { type: "COMMIT", card: crafted.round.hands[1][0], target: users[2] });
      return h.all(users.slice(2), id);
    }
    const passed = await lockSeat0({ type: "COMMIT", card: null, target: null });
    const played = await lockSeat0({ type: "COMMIT", card: crafted.round.hands[0][2], target: null });
    passed.forEach(audit);
    played.forEach(audit);
    expect(differing(passed, played)).toEqual([]);
    for (const view of passed) {
      expect(view.privateSelf!.progress).toEqual({ locked: 2, required: 4 });
      expect(view.privateSelf!.queue).toEqual([]);
      expect(view.privateSelf!.events).toEqual([]);
    }
    const unlocked = opening.slice(2).map(comparable).map(({ privateSelf, ...rest }) => ({ ...rest, privateSelf: { ...privateSelf!, progress: null } }));
    const locked = passed.map(comparable).map(({ privateSelf, ...rest }) => ({ ...rest, privateSelf: { ...privateSelf!, progress: null } }));
    expect(locked).toEqual(unlocked);
  });

  it("P6 denies outsiders and retired seats and rotates the topic away from them", async () => {
    const h = harness();
    const { ids, id } = await h.table(5);
    const [outsider] = await actors(1);
    await expect(h.service.view(outsider, id)).rejects.toMatchObject({ status: 403, code: "SEAT_UNAVAILABLE" });
    await expect(h.service.topic(outsider, id)).rejects.toMatchObject({ status: 403 });
    const before = await h.service.view(ids[1], id);
    const leaver = ids[4];
    await h.service.command(leaver, id, h.input(await h.service.view(leaver, id), "FORFEIT"));
    await expect(h.service.view(leaver, id)).rejects.toMatchObject({ status: 403, code: "SEAT_UNAVAILABLE" });
    await expect(h.service.topic(leaver, id)).rejects.toMatchObject({ status: 403 });
    await expect(h.service.heartbeat(leaver, id)).rejects.toMatchObject({ status: 403 });
    const after = await h.service.view(ids[1], id);
    expect(after.topic).not.toBe(before.topic);
    audit(after);
  });

  it("P8 rejects invalid targets, unheld cards, wrong actors and stale steps without secrets or any state change", async () => {
    const h = harness();
    const { ids, id } = await h.table(5);
    await h.service.command(ids[4], id, h.input(await h.service.view(ids[4], id), "FORFEIT"));
    const { matchId, state, stepId } = await canonical(id);
    const users = state.players.map((player) => player.id);
    const active = users.filter((_, seat) => !state.players[seat].retired);
    const crafted = structuredClone(state);
    const seat = users.indexOf(active[0]);
    give(crafted, seat, 0, "lantern");
    give(crafted, seat, 1, "veil");
    await rewrite(matchId, crafted, stepId);
    const frozen = await canonical(id);
    const view = await h.service.view(active[0], id);
    const notHeld = crafted.round.deck[0];

    const cases: [string, GameAction, string][] = [
      ["unheld card", { type: "COMMIT", card: notHeld, target: active[1] }, "GAME_CARD_NOT_HELD"],
      ["Lantern on self", { type: "COMMIT", card: crafted.round.hands[seat][0], target: active[0] }, "GAME_INVALID_TARGET"],
      ["Lantern on retired seat", { type: "COMMIT", card: crafted.round.hands[seat][0], target: ids[4] }, "GAME_INVALID_TARGET"],
      ["Lantern on unknown user", { type: "COMMIT", card: crafted.round.hands[seat][0], target: randomUUID() }, "GAME_INVALID_TARGET"],
      ["Veil with a target", { type: "COMMIT", card: crafted.round.hands[seat][1], target: active[1] }, "GAME_INVALID_TARGET"],
      ["wrong phase", { type: "TRADE", give: null, take: null }, "GAME_WRONG_PHASE"],
      ["wrong phase vote", { type: "VOTE", target: null }, "GAME_WRONG_PHASE"],
    ];
    for (const [label, action, code] of cases) {
      const error = await h.play(id, view, action).then(() => null, (reason: unknown) => reason as Record<string, unknown>);
      expect(error, label).toMatchObject({ status: 409, code });
      expect(Object.keys(error!).sort(), label).toEqual(["code", "retryAfter", "status"]);
      expect(JSON.stringify(error)).not.toMatch(/c\d{2}|lantern"|moth"/);
      const now = await canonical(id);
      expect(now.state, label).toEqual(frozen.state);
      expect(now.stepId, label).toBe(frozen.stepId);
    }

    // Wrong actor during a Mirror pause, then a stale step after it resolves.
    const mirror = structuredClone(frozen.state);
    give(mirror, seat, 2, "mirror");
    await rewrite(matchId, mirror);
    for (const user of active) {
      const current = await h.service.view(user, id);
      const mine = user === active[0];
      await h.play(id, current, mine
        ? { type: "COMMIT", card: mirror.round.hands[seat][2], target: active[1] }
        : { type: "COMMIT", card: null, target: null });
    }
    const paused = await h.all(active, id);
    expect(paused[1].privateSelf!.phase).toBe("mirror");
    const pausedState = await canonical(id);
    await expect(h.play(id, paused[1], { type: "TRADE", give: null, take: null })).rejects.toMatchObject({ code: "GAME_NOT_REQUIRED" });
    expect(await canonical(id)).toEqual(pausedState);
    await h.play(id, paused[0], { type: "TRADE", give: null, take: null });
    const afterTrade = await canonical(id);
    await expect(h.play(id, paused[0], { type: "TRADE", give: null, take: null })).rejects.toMatchObject({ code: "ROOM_CHANGED" });
    expect(await canonical(id)).toEqual(afterTrade);
    const extra = { ...h.input(paused[0], "GAME", { type: "CONTINUE" }), payload: { type: "CONTINUE", peek: true } } as unknown;
    expect(() => roomCommandSchema.parse(extra)).toThrow();
  });

  it("audits every seat's payload at every step of a mixed-policy 5-seat match through the final standings", async () => {
    const h = harness();
    const { ids, id } = await h.table(5);
    const { matchId, state } = await canonical(id);
    // Start near the target so the audit covers end-of-match payloads within the time budget.
    const quick = structuredClone(state);
    quick.players.forEach((player) => { player.embers = 3; });
    quick.round.checkpoint = quick.round.checkpoint.map(() => 3);
    await rewrite(matchId, quick);
    const phases = new Set<string>();
    const views = await drive(h, id, ids, mixed(7), (current) => current[0].status === "results",
      (current) => current.forEach((view) => view.privateSelf && phases.add(view.privateSelf.phase)));
    expect([...phases].sort()).toEqual(expect.arrayContaining(["commit", "ended", "recap", "vote"]));
    const standings = views.map((view) => view.privateSelf!.standings);
    for (const entry of standings) expect(entry).toEqual(standings[0]);
    expect(await resultRows(matchId)).toHaveLength(5);
  }, 180_000);
});

describe("Gate 5 recovery with the real engine", () => {
  it("F3 replays a lost GAME acknowledgement once and rejects a changed payload under the same request ID", async () => {
    const h = harness();
    const { ids, id } = await h.table(4);
    const view = await h.service.view(ids[0], id);
    const option = view.privateSelf!.legal!.type === "COMMIT" ? view.privateSelf!.legal!.options[0] : null;
    const first = h.input(view, "GAME", { type: "COMMIT", card: option?.card ?? null, target: option?.targets?.[0] ?? null });
    const ack = await h.service.command(ids[0], id, first);
    const committed = await canonical(id);
    const replay = await h.service.command(ids[0], id, first);
    expect(replay.appliedRevision).toBe(ack.appliedRevision);
    expect(await canonical(id)).toEqual(committed);
    const changed = roomCommandSchema.parse({ ...first, payload: { type: "COMMIT", card: null, target: null } });
    await expect(h.service.command(ids[0], id, changed))
      .rejects.toMatchObject({ code: "REQUEST_ID_REUSED" });
    expect(await canonical(id)).toEqual(committed);
    expect((await h.service.view(ids[0], id)).privateSelf!.progress).toEqual({ locked: 1, required: 4 });
  });

  it("F4 transfers hosting at 60 s mid-match without touching the game, and the returning host keeps the same hand", async () => {
    const h = harness();
    const { ids: [host, ...others], id } = await h.table(4);
    const before = await canonical(id);
    const hostView = await h.service.view(host, id);
    h.move(59);
    for (const user of others) await h.service.heartbeat(user, id);
    expect((await h.service.view(others[1], id)).hostId).toBe(host);
    h.move(1);
    for (const user of others) await h.service.heartbeat(user, id);
    expect((await h.service.view(others[1], id)).hostId).toBe(others[0]);
    expect(await canonical(id)).toEqual(before);
    await h.service.heartbeat(host, id);
    const returned = await h.service.view(host, id);
    expect(returned.hostId).toBe(others[0]);
    expect(returned.privateSelf).toEqual(hostView.privateSelf);
  });

  it("F5 reconnect first invalidates the deciding retirement vote and leaves the match untouched", async () => {
    const h = harness();
    const { ids: [absent, ...others], id } = await h.table(5);
    const original = await canonical(id);
    for (const seconds of [59, 59, 59, 3]) {
      h.move(seconds);
      for (const user of others) await h.service.heartbeat(user, id);
    }
    const eligible = await h.service.view(others[0], id);
    const votes = others.map(() => h.input(eligible, "RETIRE_VOTE", { targetId: absent, yes: true }));
    await Promise.all(others.slice(0, -1).map((user, index) => h.service.command(user, id, votes[index])));
    const [first, second] = await queueUnderRoomLock(id, () => h.service.heartbeat(absent, id),
      () => h.service.command(others.at(-1)!, id, votes.at(-1)!));
    expect(first.status).toBe("fulfilled");
    expect(second).toMatchObject({ status: "rejected", reason: { code: "ROOM_CHANGED" } });
    expect(h.retire).not.toHaveBeenCalled();
    expect(await canonical(id)).toEqual(original);
    expect((await h.service.view(absent, id)).privateSelf!.players.every((player) => !player.retired)).toBe(true);
  });

  it("F5 retirement first redeals the round for four with fresh entropy and denies the old seat", async () => {
    const h = harness();
    const { ids: [absent, ...others], id } = await h.table(5);
    const original = await canonical(id);
    for (const seconds of [59, 59, 59, 3]) {
      h.move(seconds);
      for (const user of others) await h.service.heartbeat(user, id);
    }
    const eligible = await h.service.view(others[0], id);
    const votes = others.map(() => h.input(eligible, "RETIRE_VOTE", { targetId: absent, yes: true }));
    await Promise.all(others.slice(0, -1).map((user, index) => h.service.command(user, id, votes[index])));
    const [winner, late] = await queueUnderRoomLock(id, () => h.service.command(others.at(-1)!, id, votes.at(-1)!),
      () => h.service.heartbeat(absent, id));
    expect(winner.status).toBe("fulfilled");
    expect(late).toMatchObject({ status: "rejected", reason: { code: "SEAT_UNAVAILABLE" } });
    expect(h.retire).toHaveBeenCalledTimes(1);
    await expect(h.service.view(absent, id)).rejects.toMatchObject({ status: 403 });
    const after = await canonical(id);
    expect(after.matchId).toBe(original.matchId);
    expect(after.stepId).not.toBe(original.stepId);
    expect(after.state.rng).not.toEqual(original.state.rng);
    expect(after.state.round.number).toBe(1);
    expect(after.state.players.find((player) => player.id === absent)).toMatchObject({ retired: true });
    const views = await h.all(others, id);
    views.forEach(audit);
    for (const view of views) expect(view.privateSelf).toMatchObject({ phase: "commit", watch: 1, progress: { locked: 0, required: 4 } });
  });

  it("F6 resumes every pending choice exactly and acknowledges already accepted moves without resampling", async () => {
    const h = harness();
    const { id } = await h.table(4);
    const { matchId, state, stepId } = await canonical(id);
    const users = state.players.map((player) => player.id);
    const crafted = structuredClone(state);
    give(crafted, 0, 0, "mirror");
    give(crafted, 1, 0, "lantern");
    await rewrite(matchId, crafted, stepId);

    /** Interrupt: the seat goes away for 30 s, returns, and must see an identical pending screen and unchanged state. */
    async function interrupt(user: string) {
      const shown = await h.service.view(user, id);
      const stored = await canonical(id);
      h.move(30);
      for (const other of users) await h.service.heartbeat(other, id);
      const resumed = await h.service.view(user, id);
      expect(resumed.privateSelf).toEqual(shown.privateSelf);
      expect(resumed.stepId).toBe(shown.stepId);
      expect(await canonical(id)).toEqual(stored);
      return resumed;
    }
    /** Lost acknowledgement: replay acknowledges; a fresh different submission cannot add a second move. */
    async function lostAck(user: string, action: GameAction, other: GameAction) {
      const view = await interrupt(user);
      const move = h.input(view, "GAME", action);
      await h.service.command(user, id, move);
      const accepted = await canonical(id);
      await expect(h.service.command(user, id, move)).resolves.toBeTruthy();
      expect(await canonical(id)).toEqual(accepted);
      await h.play(id, view, other).then(
        () => { throw new Error("second move accepted"); },
        (error: { code: string }) => expect(["GAME_NOT_REQUIRED", "ROOM_CHANGED", "GAME_WRONG_PHASE"]).toContain(error.code),
      );
      expect(await canonical(id)).toEqual(accepted);
    }

    const pass: GameAction = { type: "COMMIT", card: null, target: null };
    // Pick (commit barrier).
    await lostAck(users[0], { type: "COMMIT", card: crafted.round.hands[0][0], target: users[2] }, pass);
    await lostAck(users[1], { type: "COMMIT", card: crafted.round.hands[1][0], target: users[3] }, pass);
    await lostAck(users[2], pass, pass);
    const last = await interrupt(users[3]);
    await h.play(id, last, pass);
    // Inspection: the Lantern reading and the Mirror view are immutable across interruptions.
    const inspecting = await interrupt(users[1]);
    expect(inspecting.privateSelf!.observations.some((note) => note.kind === "lantern")).toBe(true);
    // Nested recovery: the Mirror pause resumes for its actor only.
    const paused = await interrupt(users[0]);
    expect(paused.privateSelf).toMatchObject({ phase: "mirror", waitingFor: 0 });
    expect(paused.privateSelf!.observations.some((note) => note.kind === "mirror")).toBe(true);
    const legal = paused.privateSelf!.legal;
    if (legal?.type !== "TRADE") throw new Error("expected a trade choice");
    await lostAck(users[0], { type: "TRADE", give: legal.give[0], take: legal.take[0] }, { type: "TRADE", give: null, take: null });
    // Watch 2 then the council vote barrier.
    for (const user of users) await h.play(id, await h.service.view(user, id), pass);
    const voters = await h.all(users, id);
    expect(voters[0].privateSelf!.phase).toBe("vote");
    for (const [index, user] of users.entries()) {
      const target = voters[index].privateSelf!.legal!.type === "VOTE" ? [...(voters[index].privateSelf!.legal as { targets: string[] }).targets].sort()[0] : null;
      await lostAck(user, { type: "VOTE", target }, { type: "VOTE", target: null });
    }
    // Recap.
    const recap = await h.all(users, id);
    expect(recap[0].privateSelf!.phase).toBe("recap");
    for (const user of users.slice(0, 3)) await lostAck(user, { type: "CONTINUE" }, { type: "CONTINUE" });
    const waiting = await interrupt(users[3]);
    expect(waiting.privateSelf).toMatchObject({ phase: "recap", confirmed: false });
  }, 120_000);

  it("F7 accepts at most one commitment when one account submits different choices from two tabs at once", async () => {
    const h = harness();
    const { ids, id } = await h.table(4);
    const tabA = await h.service.view(ids[0], id);
    const tabB = await h.service.view(ids[0], id);
    const options = tabA.privateSelf!.legal!.type === "COMMIT" ? tabA.privateSelf!.legal!.options : [];
    const play = options.find((option) => !option.targets) ?? options[0];
    const settled = await Promise.allSettled([
      h.play(id, tabA, { type: "COMMIT", card: null, target: null }),
      h.play(id, tabB, { type: "COMMIT", card: play.card, target: play.targets?.[0] ?? null }),
    ]);
    expect(settled.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
    expect(settled.find((outcome) => outcome.status === "rejected")).toMatchObject({ reason: { code: "GAME_NOT_REQUIRED" } });
    const { state } = await canonical(id);
    const seat = state.players.findIndex((player) => player.id === ids[0]);
    const winner = settled[0].status === "fulfilled" ? null : play.card;
    expect(state.round.commits[seat]?.card ?? null).toBe(winner);
    expect((await h.service.view(ids[1], id)).privateSelf!.progress).toEqual({ locked: 1, required: 4 });
  });

  it("F8 releases 11 confirmations together and makes exactly one transition with no lost picks", async () => {
    const h = harness();
    const { ids, id } = await h.table(11);
    const views = await h.all(ids, id);
    const commands = views.map((view) => h.input(view, "GAME", { type: "COMMIT", card: null, target: null }));
    const sent: number[] = [];
    const done: number[] = [];
    const gate = new Promise<void>((resolve) => setTimeout(resolve, 20));
    const outcomes = await Promise.allSettled(ids.map(async (user, index) => {
      await gate;
      sent.push(performance.now());
      const ack = await h.service.command(user, id, commands[index]);
      done.push(performance.now());
      return ack;
    }));
    expect(outcomes.every((outcome) => outcome.status === "fulfilled")).toBe(true);
    const dispatchSpread = Math.max(...sent) - Math.min(...sent);
    const completionSpread = Math.max(...done) - Math.min(...sent);
    mkdirSync("test-results", { recursive: true });
    writeFileSync("test-results/gate5-f8.json", JSON.stringify({
      case: "F8", seats: 11, dispatchSpreadMs: Math.round(dispatchSpread * 10) / 10, completionSpreadMs: Math.round(completionSpread),
    }));
    expect(dispatchSpread).toBeLessThan(100);
    const after = await h.all(ids, id);
    after.forEach(audit);
    const reveal = after[0].privateSelf!.events.filter((event) => event.type === "reveal");
    expect(reveal).toHaveLength(1);
    expect(reveal[0].type === "reveal" && reveal[0].plays).toHaveLength(11);
    expect(new Set(after.map((view) => view.stepId)).size).toBe(1);
    expect(after[0].stepId).not.toBe(views[0].stepId);
    expect(after.every((view) => view.privateSelf!.watch === 2 && view.privateSelf!.progress?.locked === 0)).toBe(true);
  }, 120_000);

  it("F9 rolls back an interrupted final scoring, then writes exactly one result set on retry and replay", async () => {
    const base = engine();
    let failures = 0;
    const flaky: MatchAdapter = {
      ...base,
      results: (state) => {
        const rows = base.results!(state as never);
        if (rows && failures === 0) {
          failures++;
          throw new Error("Injected interruption before results commit");
        }
        return rows;
      },
    };
    const h = harness(flaky);
    const { ids, id } = await h.table(4);
    const { matchId, state } = await canonical(id);
    const near = structuredClone(state);
    near.players.forEach((player) => { player.embers = 9; });
    near.round.checkpoint = near.round.checkpoint.map(() => 9);
    await rewrite(matchId, near);
    await drive(h, id, ids, cooperative, inPhase("vote"));
    let finalMove: { user: string; input: RoomCommand } | undefined;
    for (let guard = 0; guard < 50 && !finalMove; guard++) {
      const views = await h.all(ids, id);
      const index = views.findIndex((view) => cooperative(view));
      const move = h.input(views[index], "GAME", cooperative(views[index])!);
      const before = await canonical(id);
      const outcome = await h.service.command(ids[index], id, move).then(() => "ok", (error: Error) => error.message);
      if (outcome === "ok") continue;
      expect(outcome).toContain("Injected interruption");
      const rolledBack = await canonical(id);
      expect(rolledBack).toEqual(before);
      expect(rolledBack.status).toBe("live");
      expect(await resultRows(matchId)).toHaveLength(0);
      expect((await h.service.view(ids[0], id)).status).toBe("playing");
      finalMove = { user: ids[index], input: move };
    }
    expect(finalMove, "the scoring move must be reached").toBeTruthy();
    const ack = await h.service.command(finalMove!.user, id, finalMove!.input);
    const rows = await resultRows(matchId);
    expect(rows).toHaveLength(4);
    expect((await h.service.view(ids[0], id)).status).toBe("results");
    const replay = await h.service.command(finalMove!.user, id, finalMove!.input);
    expect(replay.appliedRevision).toBe(ack.appliedRevision);
    expect(await resultRows(matchId)).toEqual(rows);
  }, 120_000);

  it("F10/P7 retires 6→5 mid-round, 5→4 at recap and 4→3 mid-round with checkpoints, awards and a void without stats", async () => {
    const h = harness();
    const { ids, id } = await h.table(6);
    let active = [...ids];

    // Round 1 to the next deal so round 2 has prior awards to preserve.
    await drive(h, id, active, cooperative, (views) => views[0].privateSelf!.round === 2);
    const opening = await h.all(active, id);
    const checkpoint = opening[0].privateSelf!.players.map((player) => player.embers);
    expect(checkpoint.some((embers) => embers > 0)).toBe(true);

    // Round 2, watch 1: seat A plays Ember (+1), seat B reads seat C with a Lantern.
    const { matchId, state } = await canonical(id);
    const users = state.players.map((player) => player.id);
    const [a, b, c] = [0, 1, 2];
    const crafted = structuredClone(state);
    give(crafted, a, 0, "ember");
    give(crafted, b, 0, "lantern");
    await rewrite(matchId, crafted);
    for (const [seat, user] of users.entries()) {
      const view = await h.service.view(user, id);
      const action: GameAction = seat === a ? { type: "COMMIT", card: crafted.round.hands[a][0], target: null }
        : seat === b ? { type: "COMMIT", card: crafted.round.hands[b][0], target: users[c] }
          : { type: "COMMIT", card: null, target: null };
      await h.play(id, view, action);
    }
    const watch2 = await h.all(users, id);
    expect(watch2[0].privateSelf).toMatchObject({ round: 2, watch: 2 });
    expect(watch2[0].privateSelf!.players[a].embers).toBe(checkpoint[a] + 1);
    expect(watch2[b].privateSelf!.observations.some((note) => note.kind === "lantern")).toBe(true);
    expect(watch2[0].privateSelf!.events.length).toBeGreaterThan(0);

    // 6→5 mid-round by retirement vote: the unfinished round is restored and redealt.
    const first = users[5];
    active = users.filter((user) => user !== first);
    await h.retireByVote(id, [first], active);
    expect(h.retire).toHaveBeenCalledTimes(1);
    const redealt = await h.all(active, id);
    redealt.forEach(audit);
    for (const view of redealt) {
      const self = view.privateSelf!;
      expect(self).toMatchObject({ round: 2, watch: 1, phase: "commit", progress: { locked: 0, required: 5 } });
      expect(self.players.map((player) => player.embers)).toEqual(checkpoint);
      expect(self.players[5].retired).toBe(true);
      expect(self.events).toEqual([]);
      expect(self.observations.every((note) => note.kind === "allies")).toBe(true);
      expect(self.hand).toHaveLength(3);
    }
    const afterFirst = await canonical(id);
    expect(afterFirst.state.round.allegiance.filter((side) => side === "moth")).toHaveLength(mothCount(5));

    // Play round 2 to recap; the public exile fact is visible to everyone.
    const recap = await drive(h, id, active, cooperative, inPhase("recap"));
    const council = (view: RoomView) => view.privateSelf!.events.find((event) => event.type === "council");
    for (const view of recap) expect(council(view)).toMatchObject({ exiled: expect.any(Number), exiledAllegiance: expect.any(String) });
    const awarded = recap[0].privateSelf!.players.map((player) => player.embers);

    // 5→4 at recap by forfeit after the other four confirmed: awards kept, next round starts.
    const second = active[4];
    const stayers = active.slice(0, 4);
    for (const user of stayers.slice(0, 3)) await h.play(id, await h.service.view(user, id), { type: "CONTINUE" });
    const beforeForfeit = await h.service.view(stayers[3], id);
    expect(council(beforeForfeit)).toBeTruthy();
    await h.play(id, beforeForfeit, { type: "CONTINUE" });
    const stillRecap = await h.service.view(stayers[0], id);
    expect(stillRecap.privateSelf).toMatchObject({ phase: "recap" });
    expect(council(stillRecap)).toEqual(council(recap[0]));
    await h.service.command(second, id, h.input(await h.service.view(second, id), "FORFEIT"));
    active = stayers;
    const round3 = await h.all(active, id);
    round3.forEach(audit);
    for (const view of round3) {
      const self = view.privateSelf!;
      expect(self).toMatchObject({ round: 3, phase: "commit", watch: 1 });
      expect(self.players.filter((_, seat) => !self.players[seat].retired).length).toBe(4);
      expect(self.players.map((player) => player.embers)).toEqual(awarded);
      expect(council(view)).toBeUndefined();
      expect(self.observations.every((note) => note.kind === "allies")).toBe(true);
    }

    // 4→3 mid-round: the match voids, nothing is scored and the room returns to its lobby.
    await h.play(id, round3[0], { type: "COMMIT", card: null, target: null });
    const third = active[3];
    const remaining = active.slice(0, 3);
    const retireCalls = h.retire.mock.calls.length;
    for (const seconds of [59, 59, 59, 3]) {
      h.move(seconds);
      for (const user of remaining) await h.service.heartbeat(user, id);
    }
    // Retiring below four seats is offered as a unanimous abandon vote, which voids the match.
    const abandon = await h.service.view(remaining[0], id);
    expect(abandon.publicBoard.departureVote).toEqual({ kind: "ABANDON_VOTE", targets: [third], votedFor: [] });
    for (const user of remaining) await h.service.command(user, id, h.input(abandon, "ABANDON_VOTE", { yes: true }));
    expect(h.retire.mock.calls.length).toBe(retireCalls);
    const lobby = await h.service.view(remaining[0], id);
    expect(lobby).toMatchObject({ status: "lobby", matchId: null, privateSelf: null });
    const [match] = await sql<{ status: string; state: unknown }[]>`select status, state from private.matches where id = ${matchId}`;
    expect(match).toEqual({ status: "void", state: null });
    expect(await resultRows(matchId)).toHaveLength(0);
  }, 240_000);

  it("F11 retires two missing seats atomically into one redeal and voids an all-offline match only by vote", async () => {
    const h = harness();
    const { ids, id } = await h.table(7);
    const [first, second, ...voters] = ids;
    const original = await canonical(id);
    for (const seconds of [59, 59, 59, 3]) {
      h.move(seconds);
      for (const user of voters) await h.service.heartbeat(user, id);
    }
    const eligible = await h.service.view(voters[0], id);
    expect(eligible.publicBoard.departureVote?.targets.slice().sort()).toEqual([first, second].sort());
    for (const target of [first, second]) {
      const view = await h.service.view(voters[0], id);
      expect(await canonical(id)).toMatchObject({ stepId: original.stepId });
      for (const user of voters) await h.service.command(user, id, h.input(view, "RETIRE_VOTE", { targetId: target, yes: true }));
    }
    expect(h.retire).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ departingUserIds: expect.arrayContaining([first, second]) }));
    const redealt = await h.all(voters, id);
    redealt.forEach(audit);
    for (const view of redealt) {
      expect(view.privateSelf!.players.filter((player) => player.retired).map((player) => player.id).sort()).toEqual([first, second].sort());
      expect(view.privateSelf).toMatchObject({ round: 1, watch: 1, progress: { locked: 0, required: 5 } });
    }

    // Everyone goes silent: no automatic abandonment; the sole returner must vote to void.
    const silent = await canonical(id);
    h.move(180);
    const paused = await h.service.view(voters[0], id);
    expect(paused.status).toBe("playing");
    expect(await canonical(id)).toEqual(silent);
    await h.service.heartbeat(voters[2], id);
    const returned = await h.service.view(voters[2], id);
    expect(returned.publicBoard.departureVote).toMatchObject({ kind: "ABANDON_VOTE" });
    const abandoned = await h.service.command(voters[2], id, h.input(returned, "ABANDON_VOTE", { yes: true }));
    expect(abandoned.view).toMatchObject({ status: "lobby", matchId: null });
    expect(await resultRows(original.matchId)).toHaveLength(0);
  });

  it("F14 rejects a previous match's command after rematch and leaves the new game and old results unchanged", async () => {
    const h = harness();
    const { ids, id, host } = await h.table(4);
    const { matchId, state } = await canonical(id);
    const near = structuredClone(state);
    near.players.forEach((player) => { player.embers = 9; });
    near.round.checkpoint = near.round.checkpoint.map(() => 9);
    await rewrite(matchId, near);
    const ended = await drive(h, id, ids, cooperative, (views) => views[0].status === "results");
    const oldRows = await resultRows(matchId);
    expect(oldRows).toHaveLength(4);
    const stale = ended.find((view) => view.selfId === ids[1])!;
    expect(stale.matchId).toBe(matchId);

    const reopened = await h.service.command(host, id, h.input(ended.find((view) => view.selfId === host)!, "REOPEN"));
    expect(reopened.view).toMatchObject({ status: "lobby", matchId: null });
    await expect(h.play(id, stale, { type: "CONTINUE" })).rejects.toMatchObject({ code: "ROOM_CHANGED" });

    const lobby = await h.service.view(host, id);
    await Promise.all(ids.map((user) => h.service.command(user, id, h.input(lobby, "READY", { ready: true }))));
    await h.service.command(host, id, h.input(await h.service.view(host, id), "START"));
    const fresh = await canonical(id);
    expect(fresh.matchId).not.toBe(matchId);
    await expect(h.play(id, stale, { type: "COMMIT", card: null, target: null })).rejects.toMatchObject({ code: "ROOM_CHANGED" });
    expect(await canonical(id)).toEqual(fresh);
    expect(await resultRows(matchId)).toEqual(oldRows);
    const [old] = await sql<{ status: string; state: unknown }[]>`select status, state from private.matches where id = ${matchId}`;
    expect(old).toEqual({ status: "completed", state: null });
  }, 120_000);
});
