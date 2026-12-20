import { describe, expect, it } from "vitest";
import type { MatchAdapter } from "@/server/rooms/departure";
import { createGameAdapter, type Json, type MatchState } from "@/game";
import { ids, user } from "./fixtures";

function adapter() {
  let step = 0;
  let seed = 0;
  return createGameAdapter({ seed: () => `seed-${seed++}`, stepId: () => `step-${step++}` });
}

describe("game adapter", () => {
  it("satisfies the room service MatchAdapter contract", () => {
    const value: MatchAdapter = adapter();
    expect(value.rulesVersion).toBe("moonlit-lanterns-1");
  });

  it("keeps the step ID within a barrier and rotates it on a new barrier", () => {
    const game = adapter();
    const start = game.initialize(ids(4));
    const stored = JSON.parse(JSON.stringify(start.state)) as Json;
    let snapshot = { state: stored, stepId: start.stepId };
    for (let seat = 0; seat < 3; seat++) {
      const result = game.apply({ ...snapshot, userId: user(seat), action: { type: "COMMIT", card: null, target: null } });
      if (!result.ok) throw new Error(result.error);
      expect(result.snapshot.stepId).toBe(start.stepId);
      snapshot = result.snapshot;
    }
    const last = game.apply({ ...snapshot, userId: user(3), action: { type: "COMMIT", card: null, target: null } });
    expect(last.ok && last.snapshot.stepId).not.toBe(start.stepId);
  });

  it("rejects malformed actions and forged actor fields at the boundary", () => {
    const game = adapter();
    const { state, stepId } = game.initialize(ids(4));
    expect(game.apply({ state, stepId, userId: user(0), action: { type: "COMMIT", card: null } }))
      .toEqual({ ok: false, error: "INVALID_ACTION" });
    expect(game.apply({ state, stepId, userId: user(0), action: { type: "CONTINUE", actor: user(1) } }))
      .toEqual({ ok: false, error: "INVALID_ACTION" });
    expect(() => game.view({ version: "other" }, user(0))).toThrow(/rules version/);
  });

  it("retires with fresh entropy and a fresh step ID", () => {
    const game = adapter();
    const start = game.initialize(ids(5));
    const next = game.retire({ state: start.state, departingUserIds: [user(4)], remainingUserIds: ids(4) });
    expect(next.stepId).not.toBe(start.stepId);
    expect((next.state as unknown as MatchState).players[4].retired).toBe(true);
    expect(game.view(next.state, user(0))!.players).toHaveLength(5);
  });
});
