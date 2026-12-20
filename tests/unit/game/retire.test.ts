import { describe, expect, it } from "vitest";
import {
  GameRuleError,
  apply,
  invariantViolations,
  legalActions,
  retire,
  viewFor,
  type MatchState,
} from "@/game";
import { THIEF, crane, lotus } from "./cards";
import { A, B, C, D, E, F, build, declare, fixtureEntropy, live, points, submit, type Fixture } from "./fixtures";

function playPassively(fixture: Fixture): MatchState {
  let state = fixture.state;
  for (let guard = 0; guard < 2000 && state.status === "live"; guard++) {
    const seat = state.seats.map((s) => s.seatId).find((id) => legalActions(state, id).length);
    if (!seat) throw new Error("no actor");
    const [legal] = legalActions(state, seat);
    const choice =
      legal.type === "PICK"
        ? { type: "PICK" as const, cardId: legal.cardIds[0] }
        : legal.type === "DECLARE"
          ? { type: "DECLARE" as const, cardIds: [] }
          : legal.type === "CONTINUE"
            ? { type: "CONTINUE" as const }
            : null;
    if (!choice) throw new Error(`unexpected ${legal.type}`);
    state = apply(state, seat, { stepId: live(state).step.id, choice }, fixture.entropy);
    expect(invariantViolations(state)).toEqual([]);
  }
  return state;
}

describe("permanent departure before awards", () => {
  function midRound() {
    let fx = build({
      seats: 6,
      houses: { [A]: crane(1), [D]: lotus(1) },
      hands: { [A]: [THIEF] },
      tokens: { [A]: [2], [B]: [3], [D]: [4, 2], [F]: [3, 3] },
      phase: "trickster",
    });
    fx = declare(fx, { [A]: [THIEF] });
    fx = submit(fx, A, { type: "STEAL", steal: "take", seatId: D, tokenHandle: live(fx.state).tokens.owned[D][0].handle });
    return fx;
  }

  it("6→5 restores tokens moved this round, freezes the departing balance and redeals with a Ronin", () => {
    const fx = midRound();
    const before = live(fx.state);
    expect(before.tokens.owned[A]).toHaveLength(2);
    const oldHandles = new Set(Object.values(before.tokens.owned).flat().map((t) => t.handle));
    const fresh = fixtureEntropy("departure-1");
    const next = retire(fx.state, [F], fresh);
    expect(invariantViolations(next)).toEqual([]);
    const s = live(next);
    expect(s.round).toBe(1);
    expect(s.entropy).toEqual({ streamId: "departure-1", cursor: s.entropy.cursor });
    expect(s.retiredStreams).toEqual(["fixture-6"]);
    expect(s.seats.map((seat) => [seat.seatId, seat.active])).toEqual([[A, true], [B, true], [C, true], [D, true], [E, true], [F, false]]);
    expect(s.zones.ring).toEqual([A, B, C, D, E]);
    expect(Object.values(s.zones.houses)).toContain("house-ronin");
    expect(s.phase).toMatchObject({ kind: "draft", pick: 1 });
    expect(s.step.id).not.toBe(before.step.id);
    expect(points(next, A)).toBe(2);
    expect(points(next, D)).toBe(6);
    expect(points(next, B)).toBe(3);
    expect(s.tokens.frozen[F].map((id) => s.tokens.values[id])).toEqual([3, 3]);
    expect(s.tokens.owned[F]).toBeUndefined();
    expect(s.tokens.stack).toEqual(before.checkpoint.stack);
    for (const token of Object.values(s.tokens.owned).flat()) expect(oldHandles.has(token.handle)).toBe(false);
    expect(s.events.map((e) => e.kind)).toEqual(["roundStarted", "seatsDeparted"]);
    expect(s.observations.every((o) => o.source === "deal")).toBe(true);
    expect(legalActions(next, F)).toEqual([]);
    expect(() => viewFor(next, F)).toThrow(GameRuleError);
    expect(viewFor(next, A).seats.find((seat) => seat.seatId === F)).toMatchObject({ active: false, tokenCount: 0, tokenHandles: [] });
    expect(() =>
      apply(next, F, { stepId: s.step.id, choice: { type: "PICK", cardId: s.zones.packets[A][0] } }, fresh),
    ).toThrow(GameRuleError);
  });

  it("rejects reused entropy and unknown or inactive seats without mutation", () => {
    const fx = midRound();
    const snapshot = JSON.stringify(fx.state);
    expect(() => retire(fx.state, [F], fx.entropy)).toThrow(GameRuleError);
    expect(() => retire(fx.state, ["seat-q"], fixtureEntropy("x"))).toThrow(GameRuleError);
    expect(() => retire(fx.state, [F, F], fixtureEntropy("x"))).toThrow(GameRuleError);
    const once = retire(fx.state, [F], fixtureEntropy("departure-2"));
    expect(() => retire(once, [F], fixtureEntropy("departure-3"))).toThrow(GameRuleError);
    expect(() => retire(once, [E], fixtureEntropy("fixture-6"))).toThrow(GameRuleError);
    expect(JSON.stringify(fx.state)).toBe(snapshot);
  });

  it("4→3 voids the match", () => {
    const fx = build({ seats: 4 });
    const next = retire(fx.state, [B], fixtureEntropy("void-1"));
    expect(next.status).toBe("void");
    expect(viewFor(next, A)).toMatchObject({ status: "void", self: null, standings: null });
    expect(JSON.stringify(next).includes("house-")).toBe(false);
  });

  it("a forfeit keeps frozen points, cannot win and has a null place", () => {
    const fx = build({ seats: 5, tokens: { [E]: [4, 4, 4], [A]: [4, 4] } });
    const departed = retire(fx.state, [E], fixtureEntropy("forfeit-1"));
    const final = playPassively({ state: departed, entropy: fixtureEntropy("forfeit-1") });
    expect(final.status).toBe("completed");
    if (final.status !== "completed") return;
    const forfeit = final.standings.find((s) => s.seatId === E);
    expect(forfeit).toMatchObject({ points: 12, place: null, won: false, forfeited: true, rounds: 0 });
    expect(final.standings.filter((s) => s.won).every((s) => s.points >= 10 && s.points < 12)).toBe(true);
    expect(viewFor(final, E).standings).toEqual(final.standings);
  });
});

describe("permanent departure during recap", () => {
  it("5→4 keeps committed awards, resets confirmations and removes the Ronin next deal", () => {
    let fx = build({ seats: 5, houses: { [A]: crane(1), [B]: lotus(1), [C]: crane(2), [D]: lotus(2), [E]: "house-ronin" }, phase: "reveal" });
    const atRecap = live(fx.state);
    expect(atRecap.phase.kind).toBe("recap");
    const balances = Object.fromEntries([A, B, C, D, E].map((seat) => [seat, points(fx.state, seat)]));
    expect(Object.values(balances).filter((p) => p > 0)).toHaveLength(5);
    fx = submit(fx, A, { type: "CONTINUE" });
    fx = submit(fx, B, { type: "CONTINUE" });
    const fresh = fixtureEntropy("recap-exit");
    const next = retire(fx.state, [C], fresh);
    expect(invariantViolations(next)).toEqual([]);
    const s = live(next);
    expect(s.phase.kind).toBe("recap");
    expect(s.step.id).not.toBe(live(fx.state).step.id);
    for (const seat of [A, B, D, E]) expect(points(next, seat)).toBe(balances[seat]);
    expect(s.tokens.frozen[C].reduce((sum, id) => sum + s.tokens.values[id], 0)).toBe(balances[C]);
    expect(s.stats[C].rounds).toBe(1);
    expect(viewFor(next, A).prompt).toEqual({ kind: "barrier", barrier: "recap", submitted: 0, required: 4 });
    expect(legalActions(next, A)).toEqual([{ type: "CONTINUE" }]);
    expect(legalActions(next, C)).toEqual([]);
    let after: Fixture = { state: next, entropy: fresh };
    for (const seat of [A, B, D, E]) after = submit(after, seat, { type: "CONTINUE" });
    const redealt = live(after.state);
    expect(redealt.round).toBe(2);
    expect(redealt.zones.ring).toEqual([A, B, D, E]);
    expect(Object.values(redealt.zones.houses)).not.toContain("house-ronin");
    expect(redealt.checkpoint.owned[C]).toBeUndefined();
  });

  it("an exit after terminal scoring only leaves results", () => {
    const fx = build({ seats: 4, houses: { [A]: crane(1) }, tokens: { [A]: [4, 4, 4] }, phase: "reveal" });
    expect(fx.state.status).toBe("completed");
    expect(retire(fx.state, [A], fixtureEntropy("late"))).toBe(fx.state);
  });
});
