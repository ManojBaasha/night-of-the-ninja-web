import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { LegalAction, LiveMatch } from "@/game";
import type { PlayChoice } from "@/lib/play";
import { roomCommandSchema, type RoomCommand, type RoomView } from "@/lib/rooms";
import { AuthResponseError } from "@/server/auth/http";
import { nightAdapter, type EntropySecret } from "@/server/game/adapter";
import { roomService } from "@/server/rooms/service";
import { DecisionRng, chooseFor, type Policy } from "../sim/driver";
import { actors, adminConnection, envelope, queueUnderRoomLock, sql } from "./support";

vi.mock("server-only", () => ({}));

afterAll(() => sql.end());

type Clock = { now: number };
type Table = {
  service: ReturnType<typeof roomService>;
  roomId: string;
  matchId: string;
  // Active user IDs in seat order.
  seats: string[];
  host: string;
  clock: Clock;
};
type Decision = PlayChoice | "CONTINUE";

function secretSequence(key = randomBytes(32).toString("hex"), prefix: string = randomUUID()) {
  let serial = 0;
  return (): EntropySecret => ({ streamId: `${prefix}-${serial++}`, key });
}

function roomInput(clock: Clock, view: RoomView, kind: RoomCommand["kind"], payload: object = {}) {
  return roomCommandSchema.parse({
    ...envelope(clock.now), matchId: view.matchId, stepId: view.stepId,
    rosterEpoch: view.rosterEpoch, expectedRevision: view.revision, kind, payload,
  });
}

function gameInput(t: Table, view: RoomView, decision: Decision) {
  return decision === "CONTINUE" ? roomInput(t.clock, view, "CONTINUE") : roomInput(t.clock, view, "CHOOSE", { choice: decision });
}

async function openTable(count: number, secret = secretSequence()): Promise<Table> {
  const clock = { now: Date.now() };
  const service = roomService(sql, { adapter: nightAdapter({ secret }), now: () => clock.now, indexBelow: () => 0 });
  const ids = await actors(count);
  const created = await service.create(ids[0], envelope(clock.now));
  for (const id of ids.slice(1)) {
    await service.join(id, { ...envelope(clock.now), code: created.view!.publicBoard.code });
  }
  const lobby = await service.view(ids[0], created.roomId);
  for (const id of ids) await service.command(id, created.roomId, roomInput(clock, lobby, "READY", { ready: true }));
  const ready = await service.view(ids[0], created.roomId);
  expect(ready.legalActions).toContain("START");
  const started = (await service.command(ids[0], created.roomId, roomInput(clock, ready, "START"))).view!;
  const seats = started.publicBoard.game!.seats.slice().sort((a, b) => a.seatNo - b.seatNo).map(({ seatId }) => seatId);
  return { service, roomId: created.roomId, matchId: started.matchId!, seats, host: ids[0], clock };
}

async function readViews(t: Table) {
  const entries = await Promise.all(t.seats.map(async (id) => [id, await t.service.view(id, t.roomId)] as const));
  return Object.fromEntries(entries) as Record<string, RoomView>;
}

function required(view: RoomView) {
  return view.legalActions.includes("CHOOSE") || view.legalActions.includes("CONTINUE");
}

function decide(view: RoomView, rng: DecisionRng, policy: Policy): Decision {
  if (view.legalActions.includes("CONTINUE")) return "CONTINUE";
  const legal = view.privateSelf!.choices[0];
  return chooseFor(legal as LegalAction, view.selfId, policy, rng) as PlayChoice;
}

async function readMatch(matchId: string) {
  const [row] = await sql<{
    status: string;
    state: LiveMatch | null;
    step_id: string;
    entropy_key: string | null;
    final_recap: {
      outcome: object;
      recipients: string[];
      revealed: Record<string, string>;
      mastermind: string | null;
      tokenCounts: Record<string, number>;
      awards: Record<string, number[]>;
    } | null;
  }[]>`
    select status, state, step_id, entropy_key, final_recap from private.matches where id = ${matchId}
  `;
  return row;
}

async function writeState(matchId: string, state: LiveMatch) {
  await sql`update private.matches set state = ${sql.json(JSON.parse(JSON.stringify(state)))} where id = ${matchId}`;
}

async function editState(t: Table, edit: (state: LiveMatch) => void) {
  const { state } = await readMatch(t.matchId);
  edit(state!);
  await writeState(t.matchId, state!);
}

async function readResults(matchId: string) {
  return sql<{ user_id: string; points: number; place: number | null; won: boolean; forfeited: boolean }[]>`
    select user_id, points, place, won, forfeited from private.results where match_id = ${matchId} order by user_id
  `;
}

function rejection(outcome: PromiseSettledResult<unknown>) {
  if (outcome.status !== "rejected") return undefined;
  if (!(outcome.reason instanceof AuthResponseError)) throw outcome.reason;
  return outcome.reason;
}

class CommandFailure extends Error {
  constructor(readonly actor: string, readonly input: RoomCommand, readonly cause: unknown) {
    super("Unexpected command failure");
  }
}

type DriveOptions = {
  rng: DecisionRng;
  policy: Policy;
  checks?: boolean;
  stopWhen?: (view: RoomView) => boolean;
  onStep?: (views: Record<string, RoomView>) => Promise<void>;
  maxSteps?: number;
};

// Plays through the room service as independent seats. Barrier inputs are
// released together, an extra device races one decision at every step and
// each acknowledged request is replayed after commit.
async function drive(t: Table, options: DriveOptions) {
  const coverage: Record<string, number> = {};
  const bump = (key: string) => { coverage[key] = (coverage[key] ?? 0) + 1; };
  let lastRound = 0;
  let previous: { actor: string; input: RoomCommand } | undefined;
  let last: { actor: string; input: RoomCommand; appliedRevision: number } | undefined;
  for (let steps = 0; steps < (options.maxSteps ?? 4000); steps++) {
    const views = await readViews(t);
    const sample = views[t.seats[0]];
    if (sample.status !== "playing") return { status: sample.status, coverage, steps, last };
    if (options.stopWhen?.(sample)) return { status: "stopped" as const, coverage, steps, last };
    await options.onStep?.(views);
    const game = sample.publicBoard.game!;
    for (const id of t.seats) {
      expect(views[id].stepId).toBe(sample.stepId);
      expect(views[id].publicBoard.game!.prompt).toEqual(game.prompt);
    }

    if (game.phase.kind === "draft" && game.phase.pick === 1 && game.round > lastRound) {
      // P7 and S6 integrated: a new deal clears observations, life, locks and public Houses.
      lastRound = game.round;
      bump("round");
      for (const id of t.seats) {
        const self = views[id].privateSelf!;
        expect(self.observations.map((entry) => [entry.source, entry.kind === "house" ? entry.subject : null]))
          .toEqual([["deal", id]]);
        expect(self.alive).toBe(true);
        expect(self.house.covered).toBe(false);
        expect(self.hand).toEqual([]);
        expect(views[id].publicBoard.game!.seats.filter(({ active }) => active)
          .every(({ house, alive }) => house === null && alive === true)).toBe(true);
        expect(views[id].publicBoard.game!.table).toEqual([]);
      }
    }

    const actorsNow = t.seats.filter((id) => required(views[id]));
    expect(actorsNow.length).toBeGreaterThan(0);
    const submissions = actorsNow.map((id) => {
      const decision = decide(views[id], options.rng, options.policy);
      bump(decision === "CONTINUE" ? "CONTINUE" : decision.type);
      return { actor: id, input: gameInput(t, views[id], decision) };
    });

    if (options.checks) {
      // F6: a reconnecting seat rediscovers the exact pending choice and sample.
      for (const { actor } of submissions) {
        const again = await t.service.view(actor, t.roomId);
        expect(again.stepId).toBe(views[actor].stepId);
        expect(again.privateSelf).toEqual(views[actor].privateSelf);
      }
      if (previous && steps % 7 === 0) {
        const before = await readMatch(t.matchId);
        const stale = { ...previous.input, ...envelope(t.clock.now) };
        await expect(t.service.command(previous.actor, t.roomId, stale)).rejects.toMatchObject({ status: 409 });
        expect((await readMatch(t.matchId)).state).toEqual(before.state);
        bump("staleRejected");
      }
    }

    // Two devices on one account race different or identical decisions.
    const raced = options.checks ? submissions[options.rng.below(submissions.length)] : undefined;
    const second = raced && {
      actor: raced.actor,
      input: { ...gameInput(t, views[raced.actor], decide(views[raced.actor], options.rng, options.policy)), ...envelope(t.clock.now) },
    };
    const all = second ? [...submissions, second] : submissions;
    const outcomes = await Promise.allSettled(all.map(({ actor, input }) => t.service.command(actor, t.roomId, input)));
    outcomes.forEach((outcome, index) => {
      if (outcome.status === "rejected" && !(outcome.reason instanceof AuthResponseError)) {
        throw new CommandFailure(all[index].actor, all[index].input, outcome.reason);
      }
    });
    for (let index = 0; index < submissions.length; index++) {
      const outcome = outcomes[index];
      const pair = raced === submissions[index] ? outcomes.at(-1)! : undefined;
      if (pair) {
        const results = [outcome, pair];
        expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
        const loser = rejection(results.find(({ status }) => status === "rejected")!)!;
        expect(loser.status).toBe(409);
        expect(["CHOICE_LOCKED", "ROOM_CHANGED"]).toContain(loser.code);
        bump("duplicateRejected");
      } else if (outcome.status === "rejected") {
        throw new Error(`Seat input rejected with ${rejection(outcome)?.code}`);
      }
    }
    const accepted = all.flatMap((entry, index) => {
      const outcome = outcomes[index];
      return outcome.status === "fulfilled" ? [{ ...entry, appliedRevision: outcome.value.appliedRevision }] : [];
    });
    if (options.checks) {
      // F3 with gameplay: an identical retry acknowledges the same commit once.
      const replay = accepted[options.rng.below(accepted.length)];
      const again = await t.service.command(replay.actor, t.roomId, replay.input);
      expect(again.appliedRevision).toBe(replay.appliedRevision);
      bump("replayed");
    }
    previous = accepted[0];
    last = accepted.reduce((latest, entry) => entry.appliedRevision > latest.appliedRevision ? entry : latest);
  }
  throw new Error("Match did not finish within the test step budget");
}

function namedSeat(t: Table, view: RoomView) {
  return view.publicBoard.game?.seats.find(({ seatId }) => seatId === view.selfId)?.seatNo;
}

describe("Gate 5 integrated Night of the Ninja", () => {
  it("plays a complete four-seat match with races, reconnects and replays, finalizes once and reopens", async () => {
    const t = await openTable(4);
    const rng = new DecisionRng(`gate5-full-${t.matchId}`);
    const live = await readMatch(t.matchId);
    expect(live.status).toBe("live");
    expect(live.entropy_key).toMatch(/^[0-9a-f]{64}$/);
    for (const id of t.seats) {
      const view = await t.service.view(id, t.roomId);
      const text = JSON.stringify(view);
      expect(text.includes(live.entropy_key!)).toBe(false);
      expect(text.includes(live.state!.entropy.streamId)).toBe(false);
      expect(text).not.toMatch(/honor-|"entropy"|"checkpoint"|"unused"|"houseBox"|"stack"/);
      expect(view.roster.at(-1)?.userId).toBe(view.selfId);
      expect(namedSeat(t, view)).toBe(t.seats.indexOf(id) + 1);
    }

    let paused = false;
    const result = await drive(t, {
      rng, policy: "aggressive", checks: true,
      async onStep(views) {
        // A missing seat pauses its required choice indefinitely; nothing is auto-chosen.
        const sample = views[t.seats[0]];
        if (paused || sample.publicBoard.game!.prompt?.kind !== "waiting") return;
        paused = true;
        const absent = sample.publicBoard.game!.prompt.seatId;
        const before = views[absent];
        t.clock.now += 61_000;
        for (const id of t.seats) if (id !== absent) await t.service.heartbeat(id, t.roomId);
        const observed = await t.service.view(t.seats.find((id) => id !== absent)!, t.roomId);
        expect(observed.roster.find(({ userId }) => userId === absent)?.connected).toBe(false);
        expect(observed.stepId).toBe(before.stepId);
        t.clock.now += 200_000;
        for (const id of t.seats) if (id !== absent) await t.service.heartbeat(id, t.roomId);
        const waiting = await t.service.view(absent, t.roomId);
        expect(waiting.stepId).toBe(before.stepId);
        expect(waiting.privateSelf).toEqual(before.privateSelf);
        await t.service.heartbeat(absent, t.roomId);
        const back = await t.service.view(absent, t.roomId);
        expect(back.roster.find(({ userId }) => userId === absent)?.connected).toBe(true);
        expect(back.privateSelf).toEqual(before.privateSelf);
      },
    });
    expect(paused).toBe(true);
    expect(result.status).toBe("results");
    console.log(`Gate 5 full match: ${result.coverage.round} rounds, ${result.steps} steps, coverage ${JSON.stringify(result.coverage)}`);
    for (const key of ["PICK", "DECLARE", "TARGET", "CONTINUE", "duplicateRejected", "replayed", "staleRejected"]) {
      expect(result.coverage[key]).toBeGreaterThan(0);
    }

    const finished = await readMatch(t.matchId);
    expect(finished).toMatchObject({ status: "completed", state: null, entropy_key: null });
    expect(finished.final_recap).toMatchObject({
      outcome: expect.any(Object),
      recipients: expect.any(Array),
      awards: expect.any(Object),
    });
    const rows = await readResults(t.matchId);
    expect(rows.map(({ user_id }) => user_id)).toEqual(t.seats.slice().sort());
    const max = Math.max(...rows.map(({ points }) => points));
    expect(max).toBeGreaterThanOrEqual(10);
    expect(rows.filter(({ won }) => won).map(({ user_id }) => user_id).sort())
      .toEqual(rows.filter(({ points }) => points === max).map(({ user_id }) => user_id).sort());

    const views = await readViews(t);
    for (const id of t.seats) {
      const view = views[id];
      expect(view).toMatchObject({ status: "results", matchId: t.matchId, privateSelf: null });
      expect(view.publicBoard.game).toBeNull();
      expect(view.publicBoard.finalRecap).toEqual(finished.final_recap);
      expect(view.publicBoard.statsDelta).toMatchObject({
        before: { games: 0, wins: 0, winRate: 0 },
        after: {
          games: 1,
          wins: rows.find(({ user_id }) => user_id === id)!.won ? 1 : 0,
          winRate: rows.find(({ user_id }) => user_id === id)!.won ? 1 : 0,
        },
        awardValues: finished.final_recap!.awards[id] ?? [],
      });
      expect(view.publicBoard.results!.map(({ userId, points, won }) => ({ userId, points, won })).sort((a, b) => a.userId.localeCompare(b.userId)))
        .toEqual(rows.map(({ user_id, points, won }) => ({ userId: user_id, points, won })));
      expect(view.legalActions.includes("REOPEN")).toBe(id === view.hostId);
    }

    // F9 second half: the acknowledgement of the final commit is lost and retried.
    const final = result.last!;
    const replayed = await t.service.command(final.actor, t.roomId, final.input);
    expect(replayed.appliedRevision).toBe(final.appliedRevision);
    expect(await readResults(t.matchId)).toEqual(rows);

    // REOPEN is host-only and keeps history; old match commands are rejected (F14).
    // Hosting may have moved during the deliberate absence above.
    t.host = views[t.seats[0]].hostId!;
    const host = views[t.host];
    const guest = t.seats.find((id) => id !== t.host)!;
    await expect(t.service.command(guest, t.roomId, roomInput(t.clock, views[guest], "REOPEN")))
      .rejects.toMatchObject({ status: 403, code: "HOST_REQUIRED" });
    const reopened = (await t.service.command(t.host, t.roomId, roomInput(t.clock, host, "REOPEN"))).view!;
    expect(reopened).toMatchObject({ status: "lobby", matchId: null, stepId: null, privateSelf: null });
    expect(reopened.publicBoard.results).toBeNull();
    expect(reopened.roster.every(({ ready }) => !ready)).toBe(true);
    expect(reopened.roster).toHaveLength(4);
    await expect(t.service.command(guest, t.roomId, gameInput(t, views[guest], "CONTINUE")))
      .rejects.toMatchObject({ status: 409, code: "ROOM_CHANGED" });

    for (const id of t.seats) await t.service.command(id, t.roomId, roomInput(t.clock, reopened, "READY", { ready: true }));
    const again = await t.service.view(t.host, t.roomId);
    const second = (await t.service.command(t.host, t.roomId, roomInput(t.clock, again, "START"))).view!;
    expect(second.status).toBe("playing");
    expect(second.matchId).not.toBe(t.matchId);
    const fresh = await t.service.view(guest, t.roomId);
    await expect(t.service.command(guest, t.roomId, { ...final.input, ...envelope(t.clock.now) }))
      .rejects.toMatchObject({ status: 409, code: "ROOM_CHANGED" });
    expect(await t.service.view(guest, t.roomId)).toEqual(fresh);
    expect(fresh.privateSelf!.points).toBe(0);
    expect(await readResults(t.matchId)).toEqual(rows);
    expect(await readResults(second.matchId!)).toEqual([]);
  }, 300_000);

  it("F9 rolls back an interrupted final scoring transaction and retries to exactly one result set", async () => {
    const t = await openTable(4);
    const admin = adminConnection();
    const name = `fail_results_${randomBytes(6).toString("hex")}`;
    try {
      await admin.unsafe(`
        create function private.${name}() returns trigger language plpgsql as $$
        begin
          if new.match_id = '${t.matchId}' then raise exception 'injected scoring failure'; end if;
          return new;
        end $$;
        create trigger ${name} before insert on private.results for each row execute function private.${name}();
      `);
      let failure: CommandFailure | undefined;
      try {
        await drive(t, { rng: new DecisionRng(`f9-${t.matchId}`), policy: "aggressive" });
      } catch (error) {
        if (!(error instanceof CommandFailure)) throw error;
        failure = error;
      }
      expect(failure).toBeDefined();
      const interrupted = await readMatch(t.matchId);
      expect(interrupted.status).toBe("live");
      expect(interrupted.state).not.toBeNull();
      expect(await readResults(t.matchId)).toEqual([]);
      const room = await t.service.view(failure!.actor, t.roomId);
      expect(room.status).toBe("playing");
      expect(room.stepId).toBe(failure!.input.stepId);

      await admin.unsafe(`drop trigger ${name} on private.results; drop function private.${name}();`);
      const retried = await t.service.command(failure!.actor, t.roomId, failure!.input);
      expect(retried.view?.status ?? (await t.service.view(failure!.actor, t.roomId)).status).toBe("results");
      const rows = await readResults(t.matchId);
      expect(rows).toHaveLength(4);
      expect(await t.service.command(failure!.actor, t.roomId, failure!.input)).toMatchObject({ appliedRevision: retried.appliedRevision });
      expect(await readResults(t.matchId)).toEqual(rows);
      expect(await readMatch(t.matchId)).toMatchObject({ status: "completed", state: null, entropy_key: null });
    } finally {
      await admin.unsafe(`drop trigger if exists ${name} on private.results; drop function if exists private.${name}();`);
      await admin.end();
    }
  }, 300_000);

  it("F8 releases eleven draft confirmations together with one transition and no lost picks", async () => {
    const t = await openTable(11);
    const views = await readViews(t);
    const incoming = Object.fromEntries(t.seats.map((id) => [id, views[id].privateSelf!.draft!.incoming]));
    const picks = Object.fromEntries(t.seats.map((id) => [id, incoming[id][1]]));
    const inputs = t.seats.map((id) => gameInput(t, views[id], { type: "PICK", cardId: picks[id] }));
    const dispatched: number[] = [];
    const settled: number[] = [];
    const started = performance.now();
    const outcomes = await Promise.allSettled(t.seats.map(async (id, index) => {
      dispatched.push(performance.now() - started);
      try {
        return await t.service.command(id, t.roomId, inputs[index]);
      } finally {
        settled.push(performance.now() - started);
      }
    }));
    console.log(`F8 eleven-seat release: dispatch spread ${Math.round(Math.max(...dispatched) - Math.min(...dispatched))} ms, ` +
      `all commits within ${Math.round(Math.max(...settled))} ms`);
    expect(Math.max(...dispatched) - Math.min(...dispatched)).toBeLessThan(100);
    expect(outcomes.every(({ status }) => status === "fulfilled")).toBe(true);
    const after = await readViews(t);
    const sample = after[t.seats[0]];
    expect(sample.revision).toBe(views[t.seats[0]].revision + 11);
    expect(sample.stepId).not.toBe(views[t.seats[0]].stepId);
    expect(sample.publicBoard.game!.phase).toEqual({ kind: "draft", pick: 2 });
    expect(sample.publicBoard.game!.events.filter(({ kind }) => kind === "draftPassed")).toHaveLength(1);
    t.seats.forEach((id, index) => {
      const self = after[id].privateSelf!;
      expect(self.hand.map(({ cardId }) => cardId)).toEqual([picks[id]]);
      const left = t.seats[(index + t.seats.length - 1) % t.seats.length];
      expect(self.draft!.incoming.slice().sort()).toEqual(incoming[left].filter((card) => card !== picks[left]).sort());
      expect(after[id].stepId).toBe(sample.stepId);
    });
    for (const [index, id] of t.seats.entries()) {
      const replay = await t.service.command(id, t.roomId, inputs[index]);
      expect(replay.appliedRevision).toBe((outcomes[index] as PromiseFulfilledResult<{ appliedRevision: number }>).value.appliedRevision);
    }
    expect((await t.service.view(t.seats[0], t.roomId)).revision).toBe(sample.revision);
  }, 120_000);

  it("F10 restores an unfinished round on 6→5, keeps awards on 5→4 at recap and voids on 4→3", async () => {
    const t = await openTable(6, secretSequence("5".repeat(64), "f10-fixed-stream"));
    const rng = new DecisionRng("f10-fixed-decisions");
    const moved = (view: RoomView) => view.publicBoard.game!.events.some((event) =>
      (event.kind === "tokenMoved" && event.cause !== "award") || event.kind === "tokensExchanged");
    const midRound = await drive(t, {
      rng, policy: "aggressive",
      stopWhen: (view) => {
        const game = view.publicBoard.game!;
        return game.round >= 2 && game.phase.kind === "resolve" && (moved(view) || game.round >= 3);
      },
    });
    expect(midRound.status).toBe("stopped");
    const before = (await readMatch(t.matchId)).state!;
    const beforeView = await t.service.view(t.seats[0], t.roomId);
    const departing = t.seats.find((id) => id !== t.host)!;
    const oldHandles = new Set(Object.values(before.tokens.owned).flat().map(({ handle }) => handle));
    const forfeit = await t.service.command(departing, t.roomId, roomInput(t.clock, await t.service.view(departing, t.roomId), "FORFEIT"));
    expect(forfeit).not.toHaveProperty("view");
    await expect(t.service.view(departing, t.roomId)).rejects.toMatchObject({ status: 403 });
    t.seats = t.seats.filter((id) => id !== departing);

    const restored = (await readMatch(t.matchId)).state!;
    expect(restored.round).toBe(before.checkpoint.round);
    expect(restored.zones.ring).toEqual(t.seats);
    expect(Object.values(restored.zones.houses)).toContain("house-ronin");
    expect(restored.stats).toEqual(before.checkpoint.stats);
    for (const id of t.seats) {
      expect(restored.tokens.owned[id].map(({ tokenId }) => tokenId).sort()).toEqual([...before.checkpoint.owned[id]].sort());
      for (const { handle } of restored.tokens.owned[id]) expect(oldHandles.has(handle)).toBe(false);
    }
    expect(restored.tokens.frozen[departing]).toEqual(before.checkpoint.owned[departing]);
    const after = await t.service.view(t.seats[0], t.roomId);
    expect(after.stepId).not.toBe(beforeView.stepId);
    expect(after.topic).not.toBe(beforeView.topic);
    expect(after.publicBoard.game!.phase).toEqual({ kind: "draft", pick: 1 });
    expect(after.publicBoard.game!.seats.find(({ seatId }) => seatId === departing)).toMatchObject({ active: false, tokenCount: 0 });
    expect(after.roster.map(({ userId }) => userId)).not.toContain(departing);

    const recap = await drive(t, { rng, policy: "aggressive", stopWhen: (view) => view.publicBoard.game!.phase.kind === "recap" });
    expect(recap.status).toBe("stopped");
    const awarded = (await readMatch(t.matchId)).state!;
    const second = t.seats.find((id) => id !== t.host)!;
    await t.service.command(second, t.roomId, roomInput(t.clock, await t.service.view(second, t.roomId), "FORFEIT"));
    t.seats = t.seats.filter((id) => id !== second);
    const kept = (await readMatch(t.matchId)).state!;
    expect(kept.phase.kind).toBe("recap");
    expect(kept.round).toBe(awarded.round);
    for (const id of t.seats) {
      expect(kept.tokens.owned[id].map(({ tokenId }) => tokenId).sort())
        .toEqual(awarded.tokens.owned[id].map(({ tokenId }) => tokenId).sort());
    }
    expect(kept.tokens.frozen[second]).toEqual(awarded.tokens.owned[second].map(({ tokenId }) => tokenId));
    const recapView = await t.service.view(t.seats[0], t.roomId);
    expect(recapView.publicBoard.game!.prompt).toEqual({ kind: "barrier", barrier: "recap", submitted: 0, required: 4 });

    await drive(t, { rng, policy: "aggressive", stopWhen: (view) => view.publicBoard.game!.phase.kind !== "recap" });
    const nextRound = (await readMatch(t.matchId)).state!;
    expect(nextRound.round).toBe(awarded.round + 1);
    expect(nextRound.zones.ring).toHaveLength(4);
    expect(Object.values(nextRound.zones.houses)).not.toContain("house-ronin");

    const third = t.seats.find((id) => id !== t.host)!;
    await t.service.command(third, t.roomId, roomInput(t.clock, await t.service.view(third, t.roomId), "FORFEIT"));
    t.seats = t.seats.filter((id) => id !== third);
    expect(await readMatch(t.matchId)).toMatchObject({ status: "void", state: null, entropy_key: null });
    expect(await readResults(t.matchId)).toEqual([]);
    for (const id of t.seats) {
      expect(await t.service.view(id, t.roomId)).toMatchObject({ status: "lobby", matchId: null, privateSelf: null });
    }
  }, 300_000);
});

// Paired fixtures differing in one concealed fact. Seats, opaque handles and
// the random stream are identical, so every unauthorized viewer must receive
// the same projection after replacing account identifiers with seat numbers.

const PASS: PlayChoice = { type: "DECLARE", cardIds: [] };

async function twins(key = randomBytes(32).toString("hex")) {
  const prefix = randomUUID();
  const a = await openTable(4, secretSequence(key, prefix));
  const b = await openTable(4, secretSequence(key, prefix));
  return [a, b] as const;
}

function normalize(t: Table, view: RoomView) {
  let text = JSON.stringify({
    ...view,
    topic: "topic",
    matchId: "match",
    roster: view.roster.map(({ seatNo, ready, connected }) => ({ seatNo, ready, connected })),
    publicBoard: { ...view.publicBoard, code: "CODE" },
  });
  t.seats.forEach((id, index) => { text = text.replaceAll(id, `seat-${index + 1}`); });
  return JSON.parse(text);
}

async function viewOf(t: Table, seat: number) {
  return t.service.view(t.seats[seat], t.roomId);
}

async function act(t: Table, seat: number, decision: Decision) {
  return t.service.command(t.seats[seat], t.roomId, gameInput(t, await viewOf(t, seat), decision));
}

async function sameFor(a: Table, b: Table, viewers: number[]) {
  for (const seat of viewers) expect(normalize(b, await viewOf(b, seat))).toEqual(normalize(a, await viewOf(a, seat)));
}

async function differsFor(a: Table, b: Table, seat: number) {
  expect(normalize(b, await viewOf(b, seat))).not.toEqual(normalize(a, await viewOf(a, seat)));
}

async function draftFirst(t: Table) {
  for (let pick = 0; pick < 2; pick++) {
    for (let seat = 0; seat < t.seats.length; seat++) {
      const view = await viewOf(t, seat);
      await act(t, seat, { type: "PICK", cardId: view.privateSelf!.draft!.incoming[0] });
    }
  }
}

async function declareAll(t: Table, plays: Record<number, string[]> = {}) {
  for (let seat = 0; seat < t.seats.length; seat++) {
    const view = await viewOf(t, seat);
    if (required(view)) await act(t, seat, plays[seat] ? { type: "DECLARE", cardIds: plays[seat] } : PASS);
  }
}

async function nightOf(t: Table) {
  const phase = (await viewOf(t, 0)).publicBoard.game!.phase;
  return phase.kind === "declare" || phase.kind === "resolve" ? phase.night : phase.kind;
}

type Location = { zone: "hand"; seat: string; index: number } | { zone: "unused" | "discard"; index: number };

function locate(s: LiveMatch, cardId: string): Location {
  for (const [seat, hand] of Object.entries(s.zones.hands)) {
    const index = hand.findIndex((card) => card.cardId === cardId);
    if (index >= 0) return { zone: "hand", seat, index };
  }
  for (const zone of ["unused", "discard"] as const) {
    const index = s.zones[zone].indexOf(cardId);
    if (index >= 0) return { zone, index };
  }
  throw new Error(`Card ${cardId} not located`);
}

// Swaps a physical card into a seat's hand slot, sending the displaced card to
// the original location so every ID keeps exactly one place.
function placeCard(s: LiveMatch, cardId: string, seat: string, slot: number) {
  const from = locate(s, cardId);
  const displaced = s.zones.hands[seat][slot].cardId;
  if (from.zone === "hand") {
    if (from.seat === seat && from.index === slot) return;
    s.zones.hands[from.seat][from.index].cardId = displaced;
  } else {
    s.zones[from.zone][from.index] = displaced;
  }
  s.zones.hands[seat][slot] = { cardId, status: "held", recovered: false };
}

// Moves a card to the unused pile, exchanging it with an unused card outside the excluded set.
function banish(s: LiveMatch, cardId: string, exclude: string[]) {
  const from = locate(s, cardId);
  if (from.zone === "unused") return;
  const swap = s.zones.unused.findIndex((id) => !exclude.includes(id));
  const replacement = s.zones.unused[swap];
  s.zones.unused[swap] = cardId;
  if (from.zone === "hand") s.zones.hands[from.seat][from.index].cardId = replacement;
  else s.zones.discard[from.index] = replacement;
}

async function expectRejected(t: Table, seat: number, input: RoomCommand, status: number, code: string) {
  const before = await readMatch(t.matchId);
  const room = await viewOf(t, 0);
  const error = await t.service.command(t.seats[seat], t.roomId, input).then(
    () => { throw new Error("Expected rejection"); },
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(AuthResponseError);
  expect(error).toMatchObject({ status, code, message: code });
  expect(JSON.stringify(error)).not.toMatch(/ninja-|house-|honor-/);
  const after = await readMatch(t.matchId);
  expect(after.state).toEqual(before.state);
  expect(after.step_id).toBe(before.step_id);
  expect((await viewOf(t, 0)).revision).toBe(room.revision);
}

describe("Gate 5 adversarial privacy pairs against the integrated room service", () => {
  // Subject S is seat 1 (never the host, who takes the last seat), T is seat 2,
  // D is seat 3 and the host is seat 4.
  const S = 0, T = 1, D = 2, H = 3;

  it("P1 changes only one hidden House, hand card or Honor value and leaves host and dead viewers unchanged", async () => {
    const [a, b] = await twins();
    expect(a.seats[H]).toBe(a.host);
    await draftFirst(a);
    await draftFirst(b);
    await sameFor(a, b, [S, T, D, H]);
    for (const world of [a, b]) await editState(world, (s) => { s.zones.alive[world.seats[D]] = false; });
    await sameFor(a, b, [S, T, D, H]);
    const baseline = (await readMatch(b.matchId)).state!;

    await editState(b, (s) => {
      const subject = b.seats[S];
      const replacement = s.zones.houseBox[0];
      s.zones.houseBox[0] = s.zones.houses[subject];
      s.zones.houses[subject] = replacement;
      const deal = s.observations.find((entry) => entry.observer === subject && entry.source === "deal");
      if (deal?.kind === "house") deal.houseId = replacement;
    });
    await differsFor(a, b, S);
    await sameFor(a, b, [T, D, H]);
    await writeState(b.matchId, baseline);

    await editState(b, (s) => {
      const held = s.zones.hands[b.seats[S]][1];
      const unused = s.zones.unused[0];
      s.zones.unused[0] = held.cardId;
      held.cardId = unused;
    });
    await differsFor(a, b, S);
    await sameFor(a, b, [T, D, H]);
    await writeState(b.matchId, baseline);

    const handle = `t${randomBytes(8).toString("hex")}`;
    for (const [world, value] of [[a, 2], [b, 4]] as const) {
      await editState(world, (s) => {
        const tokenId = s.tokens.stack.find((id) => s.tokens.values[id] === value)!;
        s.tokens.stack = s.tokens.stack.filter((id) => id !== tokenId);
        s.tokens.owned[world.seats[S]] = [{ tokenId, handle }];
      });
    }
    await differsFor(a, b, S);
    expect((await viewOf(a, S)).privateSelf!.tokens).toEqual([{ handle, value: 2 }]);
    expect((await viewOf(b, S)).privateSelf!.tokens).toEqual([{ handle, value: 4 }]);
    await sameFor(a, b, [T, D, H]);
    expect((await viewOf(b, H)).publicBoard.game!.seats.find(({ seatId }) => seatId === b.seats[S]))
      .toMatchObject({ tokenCount: 1, tokenHandles: [handle] });
  }, 120_000);

  it("P2 hides the Shapeshifter swap bit and locks both targets in swap and keep worlds", async () => {
    const [a, b] = await twins();
    for (const world of [a, b]) {
      await draftFirst(world);
      await editState(world, (s) => placeCard(s, "ninja-shapeshifter-1", world.seats[S], 0));
      await declareAll(world);
      await declareAll(world);
      expect(await nightOf(world)).toBe("trickster");
      await declareAll(world, { [S]: ["ninja-shapeshifter-1"] });
      await act(world, S, { type: "PAIR", seatIds: [world.seats[T], world.seats[D]] });
    }
    await sameFor(a, b, [T, D, H]);
    const dealt = await Promise.all([a, b].map(async (world) => (await viewOf(world, T)).privateSelf!.observations));
    await act(a, S, { type: "SWAP", yes: true });
    await act(b, S, { type: "SWAP", yes: false });
    await differsFor(a, b, S);
    await sameFor(a, b, [T, D, H]);
    for (const [index, world] of [a, b].entries()) {
      for (const seat of [T, D]) {
        const self = (await viewOf(world, seat)).privateSelf!;
        expect(self.house).toEqual({ covered: true });
        if (seat === T) expect(self.observations).toEqual(dealt[index]);
      }
    }
    for (const world of [a, b]) await declareAll(world);
    expect(await nightOf(a)).toBe("shinobi");
    await sameFor(a, b, [T, D, H]);
  }, 120_000);

  it("P3 hides which Grave Digger sample was kept and a Mystic's sampled card", async () => {
    const [a, b] = await twins();
    for (const world of [a, b]) {
      await draftFirst(world);
      await editState(world, (s) => placeCard(s, "ninja-grave-digger-2", world.seats[S], 0));
      await declareAll(world);
      await declareAll(world);
      await declareAll(world, { [S]: ["ninja-grave-digger-2"] });
    }
    const options = (await viewOf(a, S)).privateSelf!.choices[0];
    expect(options.type).toBe("RECOVER");
    if (options.type !== "RECOVER") return;
    expect(options.options).toHaveLength(2);
    await sameFor(a, b, [T, D, H]);
    await act(a, S, { type: "RECOVER", cardId: options.options[0].cardId, mode: "keep" });
    await act(b, S, { type: "RECOVER", cardId: options.options[1].cardId, mode: "keep" });
    await differsFor(a, b, S);
    await sameFor(a, b, [T, D, H]);
    for (const world of [a, b]) await declareAll(world);
    await sameFor(a, b, [T, D, H]);

    const [c, d] = await twins();
    for (const world of [c, d]) {
      await draftFirst(world);
      await editState(world, (s) => placeCard(s, "ninja-mystic-1", world.seats[S], 0));
    }
    await editState(d, (s) => {
      const target = d.seats[T];
      s.zones.hands[target].forEach((card, index) => {
        const unused = s.zones.unused[index];
        s.zones.unused[index] = card.cardId;
        card.cardId = unused;
      });
    });
    for (const world of [c, d]) {
      await declareAll(world);
      await declareAll(world, { [S]: ["ninja-mystic-1"] });
      await act(world, S, { type: "TARGET", seatId: world.seats[T] });
    }
    const [seenC, seenD] = await Promise.all([viewOf(c, S), viewOf(d, S)]);
    const mystic = (view: RoomView) => view.privateSelf!.observations.find(({ kind }) => kind === "mystic");
    expect(mystic(seenC)).toBeDefined();
    expect(mystic(seenC)).not.toEqual(mystic(seenD));
    await sameFor(c, d, [D, H]);
  }, 180_000);

  it("P4 shows the same reaction barrier whether or not the target holds a reaction and never auto-passes", async () => {
    const [a, b] = await twins();
    const reactions = ["ninja-mirror-monk", "ninja-martyr"];
    for (const world of [a, b]) {
      await draftFirst(world);
      await editState(world, (s) => {
        placeCard(s, "ninja-blind-assassin-1", world.seats[S], 0);
        for (const card of reactions) banish(s, card, [...reactions, "ninja-blind-assassin-1"]);
      });
    }
    await editState(a, (s) => placeCard(s, "ninja-mirror-monk", a.seats[T], 0));
    await sameFor(a, b, [S, D, H]);
    for (const world of [a, b]) {
      for (let night = 0; night < 3; night++) await declareAll(world);
      expect(await nightOf(world)).toBe("blindAssassin");
      await declareAll(world, { [S]: ["ninja-blind-assassin-1"] });
      await act(world, S, { type: "TARGET", seatId: world.seats[T] });
    }
    const [targetA, targetB] = await Promise.all([viewOf(a, T), viewOf(b, T)]);
    expect(targetA.privateSelf!.choices).toEqual([{ type: "REACT", cardIds: ["ninja-mirror-monk"] }]);
    expect(targetB.privateSelf!.choices).toEqual([{ type: "REACT", cardIds: [] }]);
    expect(targetB.legalActions).toContain("CHOOSE");
    expect((await viewOf(b, H)).publicBoard.game!.prompt)
      .toEqual({ kind: "reaction", attacker: b.seats[S], target: b.seats[T], cardId: "ninja-blind-assassin-1" });
    await sameFor(a, b, [S, D, H]);
    for (const world of [a, b]) await act(world, T, { type: "REACT", react: "pass" });
    await sameFor(a, b, [S, D, H]);
    expect((await viewOf(a, H)).publicBoard.game!.seats.find(({ seatId }) => seatId === a.seats[T])?.alive).toBe(false);
  }, 120_000);

  it("P8 rejects forged handles, wrong actors, impossible routes and stale steps without mutation or secret fields", async () => {
    const t = await openTable(4);
    await draftFirst(t);
    await editState(t, (s) => {
      placeCard(s, "ninja-thief-5", t.seats[S], 0);
      placeCard(s, "ninja-blind-assassin-1", t.seats[S], 1);
      for (let index = 0; index < 2; index++) {
        s.tokens.owned[t.seats[T]].push({ tokenId: s.tokens.stack.shift()!, handle: `t${randomBytes(8).toString("hex")}` });
      }
    });
    await declareAll(t);
    await declareAll(t);
    await declareAll(t, { [S]: ["ninja-thief-5"] });
    const thief = await viewOf(t, S);
    const steal = thief.privateSelf!.choices[0];
    expect(steal.type).toBe("STEAL");
    if (steal.type !== "STEAL") return;
    expect(steal.targets.map(({ seatId }) => seatId)).toEqual([t.seats[T]]);
    const handle = steal.targets[0].tokenHandles[0];
    const forged = `t${"0".repeat(16)}`;
    await expectRejected(t, S, gameInput(t, thief, { type: "STEAL", steal: "take", seatId: t.seats[T], tokenHandle: forged }), 422, "CHOICE_INVALID");
    await expectRejected(t, D, gameInput(t, await viewOf(t, D), { type: "STEAL", steal: "take", seatId: t.seats[T], tokenHandle: handle }), 409, "NOT_YOUR_TURN");
    await act(t, S, { type: "STEAL", steal: "take", seatId: t.seats[T], tokenHandle: handle });
    await expectRejected(t, S, { ...gameInput(t, thief, { type: "STEAL", steal: "none" }) }, 409, "ROOM_CHANGED");

    await declareAll(t, { [S]: ["ninja-blind-assassin-1"] });
    const attacker = await viewOf(t, S);
    expect(attacker.privateSelf!.choices[0].type).toBe("TARGET");
    await expectRejected(t, S, gameInput(t, attacker, { type: "TARGET", seatId: randomUUID() }), 422, "CHOICE_INVALID");
    await expectRejected(t, S, gameInput(t, attacker, { type: "PICK", cardId: "ninja-spy-1" }), 422, "CHOICE_INVALID");
    await expectRejected(t, S, gameInput(t, attacker, "CONTINUE"), 422, "CHOICE_INVALID");
    await expectRejected(t, D, gameInput(t, await viewOf(t, D), { type: "TARGET", seatId: t.seats[T] }), 409, "NOT_YOUR_TURN");
    const valid = gameInput(t, attacker, { type: "TARGET", seatId: t.seats[T] });
    expect(roomCommandSchema.safeParse({ ...valid, actor: t.seats[T] }).success).toBe(false);
    expect(roomCommandSchema.safeParse({ ...valid, payload: { choice: { type: "TARGET", seatId: t.seats[T], actor: t.seats[S] } } }).success).toBe(false);
    expect(roomCommandSchema.safeParse({ ...valid, payload: { choice: { type: "CONTINUE" } } }).success).toBe(false);
    await t.service.command(t.seats[S], t.roomId, valid);
    expect((await viewOf(t, H)).publicBoard.game!.prompt).toMatchObject({ kind: "reaction", target: t.seats[T] });

    const outsider = (await actors(1))[0];
    await expect(t.service.view(outsider, t.roomId)).rejects.toMatchObject({ status: 403, code: "SEAT_UNAVAILABLE" });
    await expect(t.service.command(outsider, t.roomId, valid)).rejects.toMatchObject({ status: 403 });
  }, 120_000);

  it("P7 keeps a public reveal through death, keeps a concealed death hidden and clears both at the redeal", async () => {
    const t = await openTable(4);
    await draftFirst(t);
    await editState(t, (s) => {
      placeCard(s, "ninja-thief-5", t.seats[S], 0);
      placeCard(s, "ninja-blind-assassin-1", t.seats[T], 0);
      placeCard(s, "ninja-blind-assassin-2", t.seats[H], 0);
    });
    const houses = (await readMatch(t.matchId)).state!.zones.houses;
    const [revealed, concealed] = [houses[t.seats[S]], houses[t.seats[D]]];
    const seatIn = (view: RoomView, seat: number) => view.publicBoard.game!.seats.find(({ seatId }) => seatId === t.seats[seat])!;

    await declareAll(t);
    await declareAll(t);
    expect(await nightOf(t)).toBe("trickster");
    await declareAll(t, { [S]: ["ninja-thief-5"] });
    if ((await viewOf(t, S)).privateSelf!.choices[0]?.type === "STEAL") await act(t, S, { type: "STEAL", steal: "none" });
    for (const seat of [T, D, H]) expect(seatIn(await viewOf(t, seat), S).house).toBe(revealed);

    expect(await nightOf(t)).toBe("blindAssassin");
    await declareAll(t, { [T]: ["ninja-blind-assassin-1"], [H]: ["ninja-blind-assassin-2"] });
    const victims: Record<string, number> = { [t.seats[T]]: S, [t.seats[H]]: D };
    for (let attack = 0; attack < 2; attack++) {
      const prompt = (await viewOf(t, D)).publicBoard.game!.prompt;
      if (prompt?.kind !== "waiting") throw new Error("Expected an attacker to choose a target");
      const victim = victims[prompt.seatId];
      await t.service.command(prompt.seatId, t.roomId,
        gameInput(t, await t.service.view(prompt.seatId, t.roomId), { type: "TARGET", seatId: t.seats[victim] }));
      await act(t, victim, { type: "REACT", react: "pass" });
    }
    for (const seat of [S, T, H]) {
      const view = await viewOf(t, seat);
      expect(seatIn(view, S)).toMatchObject({ alive: false, house: revealed });
      expect(seatIn(view, D)).toMatchObject({ alive: false, house: null });
      expect(JSON.stringify(view)).not.toContain(concealed);
    }
    expect((await viewOf(t, D)).privateSelf).toMatchObject({ alive: false, house: { covered: false, houseId: concealed } });

    await declareAll(t);
    const recap = await viewOf(t, T);
    expect(recap.publicBoard.game!.phase).toEqual({ kind: "recap" });
    expect(recap.publicBoard.game!.recap!.revealed[t.seats[D]]).toBeUndefined();
    expect(seatIn(recap, S).house).toBe(revealed);
    for (const seat of [S, T, H]) expect(JSON.stringify(await viewOf(t, seat))).not.toContain(concealed);

    for (let seat = 0; seat < 4; seat++) await act(t, seat, "CONTINUE");
    for (let seat = 0; seat < 4; seat++) {
      const view = await viewOf(t, seat);
      const game = view.publicBoard.game!;
      expect(game.round).toBe(2);
      expect(game.recap).toBeNull();
      expect(game.events.map(({ kind }) => kind)).toEqual(["roundStarted"]);
      expect(game.seats.every(({ alive, house }) => alive === true && house === null)).toBe(true);
      expect(view.privateSelf!.observations.map(({ source }) => source)).toEqual(["deal"]);
    }
  }, 120_000);
});

describe("Gate 5 recovery matrix and access with the real engine", () => {
  const tick = (t: Table, seconds: number) => { t.clock.now += seconds * 1000; };
  async function heartbeats(t: Table, ids: string[]) {
    for (const id of ids) await t.service.heartbeat(id, t.roomId);
  }
  async function joinOrder(roomId: string) {
    const rows = await sql<{ user_id: string }[]>`
      select user_id from private.members where room_id = ${roomId} and active order by joined_at, user_id
    `;
    return rows.map(({ user_id }) => user_id);
  }
  const retireVote = (t: Table, view: RoomView, targetId: string) => roomInput(t.clock, view, "RETIRE_VOTE", { targetId, yes: true });

  // Moves the clock until `absent` has been silent for 180 s while everyone else keeps contact.
  async function eligibleAbsence(t: Table, absent: string) {
    const present = t.seats.filter((id) => id !== absent);
    for (const seconds of [59, 59, 59, 2]) {
      tick(t, seconds);
      await heartbeats(t, present);
    }
    const early = await t.service.view(present[0], t.roomId);
    expect(early.publicBoard.departureVote).toBeNull();
    await expect(t.service.command(present[0], t.roomId, retireVote(t, early, absent)))
      .rejects.toMatchObject({ code: "VOTE_UNAVAILABLE" });
    tick(t, 1);
    const eligible = await t.service.view(present[0], t.roomId);
    expect(eligible.publicBoard.departureVote).toEqual({ kind: "RETIRE_VOTE", targets: [absent], votedFor: [] });
    return { present, eligible };
  }

  it("F3 replays a lost gameplay acknowledgement once and rejects a changed body under the same request ID", async () => {
    const t = await openTable(4);
    const seat = t.seats[0];
    const view = await t.service.view(seat, t.roomId);
    const [first, second] = view.privateSelf!.draft!.incoming;
    const input = gameInput(t, view, { type: "PICK", cardId: first });
    const applied = await t.service.command(seat, t.roomId, input);
    const committed = await readMatch(t.matchId);
    expect(await t.service.command(seat, t.roomId, input)).toMatchObject({ appliedRevision: applied.appliedRevision });
    const changed = roomCommandSchema.parse({ ...input, payload: { choice: { type: "PICK", cardId: second } } });
    await expect(t.service.command(seat, t.roomId, changed)).rejects.toMatchObject({ status: 409, code: "REQUEST_ID_REUSED" });
    expect(await readMatch(t.matchId)).toEqual(committed);
    expect((await t.service.view(seat, t.roomId)).privateSelf!.draft!.selection).toBe(first);
  });

  it("F4 keeps the host at 59 s, hands hosting to one successor at 60 s and leaves the live game untouched", async () => {
    const t = await openTable(4);
    const others = t.seats.filter((id) => id !== t.host);
    const before = await t.service.view(others[0], t.roomId);
    const hostBefore = await t.service.view(t.host, t.roomId);
    tick(t, 59);
    await heartbeats(t, others);
    expect((await t.service.view(others[0], t.roomId)).hostId).toBe(t.host);
    tick(t, 1);
    await heartbeats(t, others);
    const moved = await t.service.view(others[0], t.roomId);
    const successor = (await joinOrder(t.roomId)).find((id) => id !== t.host);
    expect(moved.hostId).toBe(successor);
    expect(moved.roster.find(({ userId }) => userId === t.host)).toMatchObject({ connected: false });
    expect(moved).toMatchObject({ stepId: before.stepId, matchId: before.matchId, topic: before.topic });
    expect(moved.publicBoard.game).toEqual(before.publicBoard.game);
    expect(moved.privateSelf).toEqual(before.privateSelf);
    await t.service.heartbeat(t.host, t.roomId);
    const returned = await t.service.view(t.host, t.roomId);
    expect(returned.hostId).toBe(successor);
    expect(returned.privateSelf).toEqual(hostBefore.privateSelf);
    await t.service.command(t.host, t.roomId,
      gameInput(t, returned, { type: "PICK", cardId: returned.privateSelf!.draft!.incoming[0] }));
  });

  it("F5 reconnect first invalidates the deciding vote and the seat resumes its exact pending choice", async () => {
    const t = await openTable(5);
    const absent = t.seats[0];
    const resume = await t.service.view(absent, t.roomId);
    const { present, eligible } = await eligibleAbsence(t, absent);
    const votes = present.map(() => retireVote(t, eligible, absent));
    await Promise.all(present.slice(0, -1).map((id, index) => t.service.command(id, t.roomId, votes[index])));
    const [first, second] = await queueUnderRoomLock(t.roomId, () => t.service.heartbeat(absent, t.roomId),
      () => t.service.command(present.at(-1)!, t.roomId, votes.at(-1)!));
    expect(first.status).toBe("fulfilled");
    expect(second).toMatchObject({ status: "rejected", reason: { code: "ROOM_CHANGED" } });
    const back = await t.service.view(absent, t.roomId);
    expect(back).toMatchObject({ matchId: t.matchId, stepId: resume.stepId, topic: resume.topic });
    expect(back.privateSelf).toEqual(resume.privateSelf);
    expect(back.publicBoard.departureVote).toBeNull();
    expect(back.publicBoard.game!.seats.every(({ active }) => active)).toBe(true);
    await t.service.command(absent, t.roomId, gameInput(t, back, { type: "PICK", cardId: back.privateSelf!.draft!.incoming[0] }));
  });

  it("F5 retirement first denies the old seat, rotates topic and step and redeals the round once", async () => {
    const t = await openTable(5);
    const absent = t.seats[0];
    const { present, eligible } = await eligibleAbsence(t, absent);
    const votes = present.map(() => retireVote(t, eligible, absent));
    await Promise.all(present.slice(0, -1).map((id, index) => t.service.command(id, t.roomId, votes[index])));
    const [winner, late] = await queueUnderRoomLock(t.roomId,
      () => t.service.command(present.at(-1)!, t.roomId, votes.at(-1)!), () => t.service.heartbeat(absent, t.roomId));
    expect(winner.status).toBe("fulfilled");
    expect(late).toMatchObject({ status: "rejected", reason: { code: "SEAT_UNAVAILABLE" } });
    await expect(t.service.view(absent, t.roomId)).rejects.toMatchObject({ status: 403 });
    await expect(t.service.topic(absent, t.roomId)).rejects.toMatchObject({ status: 403 });
    const after = await t.service.view(present[0], t.roomId);
    expect(after).toMatchObject({ status: "playing", matchId: t.matchId });
    expect(after.topic).not.toBe(eligible.topic);
    expect(after.stepId).not.toBe(eligible.stepId);
    const game = after.publicBoard.game!;
    expect(game.seats.find(({ seatId }) => seatId === absent)).toMatchObject({ active: false });
    expect(game.seats.filter(({ active }) => active)).toHaveLength(4);
    expect(game).toMatchObject({ round: 1, phase: { kind: "draft", pick: 1 } });
    expect(after.privateSelf!.draft!.incoming).toHaveLength(3);
    const replay = await t.service.command(present.at(-1)!, t.roomId, votes.at(-1)!);
    expect(replay.appliedRevision).toBe((winner as PromiseFulfilledResult<{ appliedRevision: number }>).value.appliedRevision);
    expect((await t.service.view(present[0], t.roomId)).stepId).toBe(after.stepId);
  });

  it("F11 waits for every missing seat, invalidates votes when a voter drops and retires two seats atomically", async () => {
    const t = await openTable(6);
    const [first, second] = t.seats;
    const voters = t.seats.slice(2);
    tick(t, 30);
    await heartbeats(t, [second, ...voters]);
    for (const seconds of [50, 50, 50]) {
      tick(t, seconds);
      await heartbeats(t, voters);
    }
    expect((await t.service.view(voters[0], t.roomId)).publicBoard.departureVote).toBeNull();
    tick(t, 30);
    await heartbeats(t, voters);
    const eligible = await t.service.view(voters[0], t.roomId);
    expect(eligible.publicBoard.departureVote?.targets.slice().sort()).toEqual([first, second].sort());
    await t.service.command(voters[0], t.roomId, retireVote(t, eligible, first));

    tick(t, 60);
    await heartbeats(t, voters.slice(0, -1));
    expect((await t.service.view(voters[0], t.roomId)).publicBoard.departureVote).toBeNull();
    await expect(t.service.command(voters[1], t.roomId, retireVote(t, eligible, first))).rejects.toMatchObject({ code: "ROOM_CHANGED" });
    await t.service.heartbeat(voters.at(-1)!, t.roomId);
    const restarted = await t.service.view(voters[0], t.roomId);
    expect(restarted.publicBoard.departureVote?.votedFor).toEqual([]);
    for (const id of voters) await t.service.command(id, t.roomId, retireVote(t, restarted, first));
    expect((await t.service.view(voters[0], t.roomId)).publicBoard.game!.seats.every(({ active }) => active)).toBe(true);
    const beforeSecond = await t.service.view(voters[0], t.roomId);
    for (const id of voters) await t.service.command(id, t.roomId, retireVote(t, beforeSecond, second));
    const after = await t.service.view(voters[0], t.roomId);
    expect(after.roster).toHaveLength(4);
    expect(after.rosterEpoch).toBe(beforeSecond.rosterEpoch + 1);
    expect(after.topic).not.toBe(beforeSecond.topic);
    const game = after.publicBoard.game!;
    expect(game.seats.filter(({ active }) => !active).map(({ seatId }) => seatId).sort()).toEqual([first, second].sort());
    expect(game).toMatchObject({ round: 1, phase: { kind: "draft", pick: 1 } });
    expect(await readMatch(t.matchId)).toMatchObject({ status: "live" });
  });

  it("F11 never abandons an all-offline match on its own and lets the sole returning player void it", async () => {
    const t = await openTable(4);
    tick(t, 180);
    const paused = await t.service.view(t.seats[0], t.roomId);
    expect(paused).toMatchObject({ status: "playing", hostId: null, matchId: t.matchId });
    expect(paused.publicBoard.departureVote).toBeNull();
    expect(paused.roster.every(({ connected }) => !connected)).toBe(true);
    tick(t, 3600);
    expect(await t.service.view(t.seats[0], t.roomId)).toMatchObject({ status: "playing", stepId: paused.stepId });
    const returning = t.seats[1];
    await t.service.heartbeat(returning, t.roomId);
    const returned = await t.service.view(returning, t.roomId);
    expect(returned.hostId).toBe(returning);
    expect(returned.publicBoard.departureVote).toMatchObject({ kind: "ABANDON_VOTE", votedFor: [] });
    expect(returned.publicBoard.departureVote!.targets.slice().sort()).toEqual(t.seats.filter((id) => id !== returning).sort());
    const abandoned = await t.service.command(returning, t.roomId, roomInput(t.clock, returned, "ABANDON_VOTE", { yes: true }));
    expect(abandoned.view).toMatchObject({ status: "lobby", matchId: null, stepId: null, privateSelf: null });
    expect(await readMatch(t.matchId)).toMatchObject({ status: "void", state: null, entropy_key: null });
    expect(await readResults(t.matchId)).toEqual([]);
  });

  it("P6 denies outsiders and forfeited seats any view, heartbeat, channel or command after a live forfeit", async () => {
    const t = await openTable(5);
    const outsider = (await actors(1))[0];
    const leaver = t.seats[0];
    const denied = (id: string) => [
      () => t.service.view(id, t.roomId), () => t.service.heartbeat(id, t.roomId), () => t.service.topic(id, t.roomId),
    ];
    for (const call of denied(outsider)) await expect(call()).rejects.toMatchObject({ status: 403, code: "SEAT_UNAVAILABLE" });
    const before = await t.service.view(leaver, t.roomId);
    await t.service.command(leaver, t.roomId, roomInput(t.clock, before, "FORFEIT"));
    for (const call of denied(leaver)) await expect(call()).rejects.toMatchObject({ status: 403, code: "SEAT_UNAVAILABLE" });
    await expect(t.service.command(leaver, t.roomId,
      gameInput(t, before, { type: "PICK", cardId: before.privateSelf!.draft!.incoming[0] }))).rejects.toMatchObject({ status: 403 });
    const after = await t.service.view(t.seats[1], t.roomId);
    expect(after.topic).not.toBe(before.topic);
    expect(after.publicBoard.game!.seats.find(({ seatId }) => seatId === leaver)).toMatchObject({ active: false });
    expect(after.roster.map(({ userId }) => userId)).not.toContain(leaver);
  });
});
