import { randomBytes } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { LegalAction } from "@/game";
import type { PlayChoice } from "@/lib/play";
import { roomCommandSchema, type RoomCommand, type RoomView } from "@/lib/rooms";
import { nightAdapter, type EntropySecret } from "@/server/game/adapter";
import { roomService } from "@/server/rooms/service";
import { DecisionRng, chooseFor, type Policy } from "../sim/driver";
import { actors, envelope, sql } from "./support";

vi.mock("server-only", () => ({}));

afterAll(() => sql.end());

type Clock = { now: number };
type Table = {
  label: string;
  service: ReturnType<typeof roomService>;
  roomId: string;
  matchId: string;
  seats: string[];
  host: string;
  clock: Clock;
  topic: string;
};
type Decision = PlayChoice | "CONTINUE";

function secretSequence(prefix: string) {
  const key = randomBytes(32).toString("hex");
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

async function openTable(label: string, count: number): Promise<Table> {
  const clock = { now: Date.now() };
  const service = roomService(sql, {
    adapter: nightAdapter({ secret: secretSequence(label) }),
    now: () => clock.now,
    indexBelow: () => 0,
  });
  const ids = await actors(count, label);
  const created = await service.create(ids[0], envelope(clock.now));
  for (const id of ids.slice(1)) {
    await service.join(id, { ...envelope(clock.now), code: created.view!.publicBoard.code });
  }
  const lobby = await service.view(ids[0], created.roomId);
  for (const id of ids) await service.command(id, created.roomId, roomInput(clock, lobby, "READY", { ready: true }));
  const ready = await service.view(ids[0], created.roomId);
  const started = (await service.command(ids[0], created.roomId, roomInput(clock, ready, "START"))).view!;
  const seats = started.publicBoard.game!.seats.slice().sort((a, b) => a.seatNo - b.seatNo).map(({ seatId }) => seatId);
  return {
    label,
    service,
    roomId: created.roomId,
    matchId: started.matchId!,
    seats,
    host: ids[0],
    clock,
    topic: started.topic,
  };
}

async function viewsOf(t: Table) {
  const entries = await Promise.all(t.seats.map(async (id) => [id, await t.service.view(id, t.roomId)] as const));
  return Object.fromEntries(entries) as Record<string, RoomView>;
}

function required(view: RoomView) {
  return view.legalActions.includes("CHOOSE") || view.legalActions.includes("CONTINUE");
}

function decide(view: RoomView, rng: DecisionRng, policy: Policy): Decision {
  if (view.legalActions.includes("CONTINUE")) return "CONTINUE";
  return chooseFor(view.privateSelf!.choices[0] as LegalAction, view.selfId, policy, rng) as PlayChoice;
}

async function driveQuiet(t: Table, rng: DecisionRng, policy: Policy, onStep?: (views: Record<string, RoomView>) => Promise<void>) {
  const metrics = { steps: 0, commands: 0, viewBytes: 0, signalLatenciesMs: [] as number[] };
  for (let steps = 0; steps < 8000; steps++) {
    const views = await viewsOf(t);
    const sample = views[t.seats[0]];
    metrics.viewBytes += JSON.stringify(sample).length;
    if (sample.status !== "playing") return { status: sample.status, metrics, views };
    await onStep?.(views);
    const actorsNow = t.seats.filter((id) => required(views[id]));
    expect(actorsNow.length, `${t.label} needs an actor`).toBeGreaterThan(0);
    const before = Date.now();
    const outcomes = await Promise.all(actorsNow.map(async (id) => {
      const decision = decide(views[id], rng, policy);
      const ack = await t.service.command(id, t.roomId, gameInput(t, views[id], decision));
      return ack;
    }));
    metrics.commands += outcomes.length;
    metrics.steps += 1;
    metrics.signalLatenciesMs.push(Date.now() - before);
  }
  throw new Error(`${t.label} did not finish within the step budget`);
}

describe("F12 dual 11-seat isolation", () => {
  it("keeps two concurrent 11-seat rooms isolated through completion with one host transfer", async () => {
    const [alpha, beta] = await Promise.all([openTable("F12A", 11), openTable("F12B", 11)]);
    expect(alpha.roomId).not.toBe(beta.roomId);
    expect(alpha.matchId).not.toBe(beta.matchId);
    expect(alpha.topic).not.toBe(beta.topic);
    expect(new Set([...alpha.seats, ...beta.seats]).size).toBe(22);

    let transferred = false;
    const alphaDrive = driveQuiet(alpha, new DecisionRng(`f12-a-${alpha.matchId}`), "aggressive", async (views) => {
      if (transferred) return;
      const sample = views[alpha.seats[0]];
      if (sample.publicBoard.game!.round < 2) return;
      // Age the host past the 60 s threshold, then let another seat reconcile.
      const host = sample.hostId!;
      const successor = alpha.seats.find((id) => id !== host)!;
      alpha.clock.now += 61_000;
      await sql`
        update private.members
        set last_seen = ${new Date(alpha.clock.now - 61_000)}
        where room_id = ${alpha.roomId} and user_id = ${host}
      `;
      await alpha.service.heartbeat(successor, alpha.roomId);
      const after = await alpha.service.view(successor, alpha.roomId);
      expect(after.hostId).toBe(successor);
      expect(after.hostId).not.toBe(host);
      // Former host reconnects so the match can keep taking their inputs.
      await alpha.service.heartbeat(host, alpha.roomId);
      transferred = true;
    });

    const betaDrive = driveQuiet(beta, new DecisionRng(`f12-b-${beta.matchId}`), "passive");
    const [alphaResult, betaResult] = await Promise.all([alphaDrive, betaDrive]);

    expect(transferred).toBe(true);
    expect(alphaResult.status).toBe("results");
    expect(betaResult.status).toBe("results");

    for (const seat of alpha.seats) {
      const view = await alpha.service.view(seat, alpha.roomId);
      expect(view.matchId).toBe(alpha.matchId);
      expect(view.publicBoard.results).toHaveLength(11);
      expect(view.topic).toBe(alpha.topic);
      await expect(alpha.service.view(seat, beta.roomId)).rejects.toMatchObject({ status: 403, code: "SEAT_UNAVAILABLE" });
    }
    for (const seat of beta.seats) {
      const view = await beta.service.view(seat, beta.roomId);
      expect(view.matchId).toBe(beta.matchId);
      expect(view.publicBoard.results).toHaveLength(11);
      expect(view.topic).toBe(beta.topic);
      await expect(beta.service.view(seat, alpha.roomId)).rejects.toMatchObject({ status: 403, code: "SEAT_UNAVAILABLE" });
    }

    const alphaRows = await sql`select user_id from private.results where match_id = ${alpha.matchId}`;
    const betaRows = await sql`select user_id from private.results where match_id = ${beta.matchId}`;
    expect(alphaRows).toHaveLength(11);
    expect(betaRows).toHaveLength(11);
    expect(alphaRows.map(({ user_id }) => user_id).sort()).toEqual(alpha.seats.slice().sort());
    expect(betaRows.map(({ user_id }) => user_id).sort()).toEqual(beta.seats.slice().sort());

    const latencies = [...alphaResult.metrics.signalLatenciesMs, ...betaResult.metrics.signalLatenciesMs].sort((a, b) => a - b);
    const p95 = latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))];
    console.log(JSON.stringify({
      case: "F12",
      rooms: [
        { label: alpha.label, matchId: alpha.matchId, ...alphaResult.metrics },
        { label: beta.label, matchId: beta.matchId, ...betaResult.metrics },
      ],
      p95CommitMs: p95,
      maxCommitMs: latencies.at(-1),
    }));
    // Healthy same-region room-service commits should stay well under the 1.5 s browser target.
    expect(p95).toBeLessThan(1500);
  }, 600_000);
});
