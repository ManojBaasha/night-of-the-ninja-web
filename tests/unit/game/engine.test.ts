import { describe, expect, it } from "vitest";
import {
  CHARM_RULES, CHARMS, ManifestError, MOTHS_BY_SEATS, applyAction, buildCharms, initMatch, legalActions, requiredSeats,
  retireSeats, validateManifest, viewFor, type MatchState,
} from "@/game";
import {
  act, build, card, confirmAll, type Build, council, expectConservation, ids, resolves, user, watch,
} from "./fixtures";

function passWatch(state: MatchState) {
  return watch(state, {});
}

describe("D1 manifest and deal", () => {
  it("validates the 40-charm manifest", () => {
    expect(CHARMS).toHaveLength(40);
    expect(() => validateManifest([...CHARMS, CHARMS[0]])).toThrow(ManifestError);
    expect(() => validateManifest(CHARMS.slice(1))).toThrow(/Expected 40/);
    expect(() => validateManifest([...CHARMS.slice(1), { id: "c99", kind: "comet" as never }])).toThrow(/Unsupported/);
    expect(buildCharms()).toEqual(CHARMS);
    expect(() => validateManifest(CHARMS, { ...CHARM_RULES, veil: { speed: 0, copies: 5, targeted: false } }))
      .toThrow(/Missing speed/);
    expect(() => validateManifest(CHARMS, undefined, { ...MOTHS_BY_SEATS, 6: 3 })).toThrow(/Moth count/);
  });

  it.each([4, 5, 6, 7, 8, 9, 10, 11])("deals %i seats per the table", (seats) => {
    const state = initMatch(ids(seats), `deal-${seats}`);
    const round = state.round;
    expect(state.phase).toBe("commit");
    expect(round.number).toBe(1);
    expect(round.leader).toBe(0);
    expect(round.hands.every((hand) => hand.length === 3)).toBe(true);
    expect(round.deck).toHaveLength(40 - 3 * seats);
    expectConservation(state);
    const moths = round.allegiance.flatMap((side, seat) => (side === "moth" ? [seat] : []));
    expect(moths).toHaveLength(MOTHS_BY_SEATS[seats]);
    for (let seat = 0; seat < seats; seat++) {
      const view = viewFor(state, user(seat))!;
      if (moths.length >= 2 && moths.includes(seat)) expect(view.allies).toEqual(moths.filter((m) => m !== seat));
      else expect(view.allies).toBeNull();
    }
    expect(requiredSeats(state)).toHaveLength(seats);
  });

  it("rejects unsupported seat counts and duplicate IDs", () => {
    expect(() => initMatch(ids(3), "x")).toThrow();
    expect(() => initMatch(ids(12), "x")).toThrow();
    expect(() => initMatch(["a", "a", "b", "c"], "x")).toThrow();
  });

  it("is reproducible per seed and differs across seeds", () => {
    expect(initMatch(ids(6), "same")).toEqual(initMatch(ids(6), "same"));
    expect(initMatch(ids(6), "one").round.hands).not.toEqual(initMatch(ids(6), "two").round.hands);
  });
});

describe("D2 simultaneous commitments", () => {
  it("hides commitments until every seat locks and accepts passes", () => {
    let state = build({ seats: 4, hands: [["lantern"], ["bell"], undefined, undefined] });
    state = act(state, 0, { type: "COMMIT", card: card(state, 0, "lantern"), target: user(1) });
    state = act(state, 1, { type: "COMMIT", card: null, target: null });
    expect(state.phase).toBe("commit");
    expect(state.round.events).toEqual([]);
    const observer = viewFor(state, user(2))!;
    expect(observer.progress).toEqual({ locked: 2, required: 4 });
    expect(JSON.stringify(observer)).not.toContain(card(state, 0, "lantern"));
    expect(viewFor(state, user(0))!.myCommit).toEqual({ card: card(state, 0, "lantern"), target: 1 });
    expect(applyAction(state, user(0), { type: "COMMIT", card: null, target: null })).toEqual({ ok: false, error: "NOT_REQUIRED" });
    state = act(state, 2, { type: "COMMIT", card: null, target: null });
    state = act(state, 3, { type: "COMMIT", card: null, target: null });
    expect(state.round.events[0]).toMatchObject({ type: "reveal", watch: 1 });
    expect(state.round.watch).toBe(2);
  });

  it("an all-pass watch still waits for every seat in the next watch", () => {
    let state = passWatch(build({ seats: 5 }));
    expect(state.phase).toBe("commit");
    expect(requiredSeats(state)).toHaveLength(5);
    state = passWatch(state);
    expect(state.phase).toBe("vote");
  });
});

describe("D3 invalid commitments", () => {
  const base = build({ seats: 4, hands: [["lantern", "veil", "ember"], undefined, undefined, undefined] });
  const snapshot = JSON.stringify(base);
  it.each([
    [{ type: "COMMIT", card: "c99", target: null }, "CARD_NOT_HELD"],
    [{ type: "COMMIT", card: base.round.hands[1][0], target: null }, "CARD_NOT_HELD"],
    [{ type: "COMMIT", card: card(base, 0, "lantern"), target: null }, "INVALID_TARGET"],
    [{ type: "COMMIT", card: card(base, 0, "lantern"), target: user(0) }, "INVALID_TARGET"],
    [{ type: "COMMIT", card: card(base, 0, "lantern"), target: "stranger" }, "INVALID_TARGET"],
    [{ type: "COMMIT", card: card(base, 0, "veil"), target: user(1) }, "INVALID_TARGET"],
    [{ type: "COMMIT", card: null, target: user(1) }, "INVALID_TARGET"],
    [{ type: "VOTE", target: null }, "WRONG_PHASE"],
  ] as const)("rejects %j with %s and no state change", (action, error) => {
    expect(applyAction(base, user(0), action)).toEqual({ ok: false, error });
    expect(JSON.stringify(base)).toBe(snapshot);
  });

  it("rejects outsiders and retired targets", () => {
    expect(applyAction(base, "stranger", { type: "COMMIT", card: null, target: null }).ok).toBe(false);
    const state = build({ seats: 5, hands: [["lantern"], undefined, undefined, undefined, undefined] });
    const retired = retireSeats(state, [user(4)], ids(4), "fresh");
    const lantern = card(retired, 0, "lantern");
    expect(applyAction(retired, user(0), { type: "COMMIT", card: lantern, target: user(4) }))
      .toEqual({ ok: false, error: "INVALID_TARGET" });
    expect(applyAction(retired, user(4), { type: "COMMIT", card: null, target: null }))
      .toEqual({ ok: false, error: "NOT_PARTICIPANT" });
  });
});

describe("C1–C7 charm resolution", () => {
  const lanterns = ["lantern", "lantern", "lantern", "moth"] as const;

  it("C1 resolves by speed, ties clockwise from the leader", () => {
    const hands: Build["hands"] = [["lantern"], ["lantern"], ["veil"], undefined];
    const fromZero = watch(build({ seats: 4, hands, leader: 0 }), { 0: ["lantern", 3], 1: ["lantern", 3], 2: ["veil"] });
    expect(resolves(fromZero).map(({ actor, kind }) => [actor, kind])).toEqual([[2, "veil"], [0, "lantern"], [1, "lantern"]]);
    const fromOne = watch(build({ seats: 4, hands, leader: 1 }), { 0: ["lantern", 3], 1: ["lantern", 3], 2: ["veil"] });
    expect(resolves(fromOne).map(({ actor }) => actor)).toEqual([2, 1, 0]);
  });

  it("C2 Veil fizzles every charm targeting its actor", () => {
    const state = watch(build({ seats: 4, hands: [["lantern"], ["ink"], ["veil"], undefined] }), {
      0: ["lantern", 2], 1: ["ink", 2], 2: ["veil"],
    });
    const result = resolves(state);
    expect(result.filter(({ outcome }) => outcome === "fizzled").map(({ actor, fizzledBy }) => [actor, fizzledBy]))
      .toEqual([[1, "veil"], [0, "veil"]]);
    expect(state.round.observations[0]).toEqual([]);
  });

  it("C3 Ink fizzles only a later charm of its target", () => {
    const later = watch(build({ seats: 4, hands: [["ink"], ["lantern"], undefined, undefined] }), {
      0: ["ink", 1], 1: ["lantern", 2],
    });
    expect(resolves(later).find(({ actor }) => actor === 1)).toMatchObject({ outcome: "fizzled", fizzledBy: "ink" });
    expect(later.round.observations[1]).toEqual([]);

    const earlier = watch(build({ seats: 4, allegiance: [...lanterns], hands: [["ink"], ["mask"], undefined, undefined] }), {
      0: ["ink", 1], 1: ["mask"],
    });
    expect(resolves(earlier).every(({ outcome }) => outcome === "ok")).toBe(true);
    expect(earlier.round.masked[1]).toBe(true);

    const onPass = watch(build({ seats: 4, hands: [["ink"], undefined, undefined, undefined] }), { 0: ["ink", 1] });
    expect(resolves(onPass)).toEqual([expect.objectContaining({ actor: 0, outcome: "ok" })]);
  });

  it("C4 Mask flips later readings only", () => {
    let state = build({
      seats: 4, allegiance: [...lanterns], hands: [["lantern"], ["mask"], ["lantern"], ["lantern"]],
    });
    state = watch(state, { 0: ["lantern", 1] });
    state = watch(state, { 1: ["mask"], 2: ["lantern", 1], 3: ["lantern", 1] });
    expect(state.round.observations[0]).toEqual([expect.objectContaining({ kind: "lantern", subject: 1, appears: "lantern" })]);
    expect(state.round.observations[2]).toEqual([expect.objectContaining({ subject: 1, appears: "moth" })]);
    expect(state.round.observations[3]).toEqual([expect.objectContaining({ subject: 1, appears: "moth" })]);
  });

  it("C5 Bell publishes same or different by apparent allegiance", () => {
    const bells = (masked: boolean) => {
      const state = build({ seats: 4, allegiance: [...lanterns], hands: [["bell"], ["bell"], undefined, masked ? ["mask"] : undefined] });
      return resolves(watch(state, { 0: ["bell", 1], 1: ["bell", 3], 3: masked ? ["mask"] : null }))
        .filter(({ kind }) => kind === "bell").map(({ actor, bellSame }) => [actor, bellSame]);
    };
    expect(bells(false)).toEqual([[0, true], [1, false]]);
    expect(bells(true)).toEqual([[0, true], [1, true]]);
  });

  it("C6 Mirror pauses for a private trade and resumes the queue", () => {
    let state = build({ seats: 4, hands: [["mirror", "veil", "ink"], ["bell", "lantern", "mask"], ["ember"], undefined] });
    const give = card(state, 0, "veil");
    const take = card(state, 1, "lantern");
    state = watch(state, { 0: ["mirror", 1], 2: ["ember"] });
    expect(state.phase).toBe("mirror");
    expect(state.players[2].embers).toBe(0);
    expect(requiredSeats(state)).toEqual([0]);
    expect(legalActions(state, user(2))).toBeNull();
    expect(viewFor(state, user(2))!.waitingFor).toBe(0);
    expect(viewFor(state, user(2))!.observations).toEqual([]);
    expect(viewFor(state, user(0))!.observations.at(-1)).toMatchObject({ kind: "mirror", subject: 1 });
    expect(applyAction(state, user(0), { type: "TRADE", give, take: card(state, 0, "ink") }).ok).toBe(false);
    expect(applyAction(state, user(0), { type: "TRADE", give, take: null }).ok).toBe(false);

    const traded = act(state, 0, { type: "TRADE", give, take });
    expect(traded.round.hands[0]).toContain(take);
    expect(traded.round.hands[1]).toContain(give);
    expect(traded.round.observations[1].at(-1)).toMatchObject({ kind: "trade", with: 0, gave: { id: take }, got: { id: give } });
    expect(resolves(traded).find(({ kind }) => kind === "mirror")).toMatchObject({ traded: true });
    expect(traded.players[2].embers).toBe(1);
    expectConservation(traded);

    const declined = act(state, 0, { type: "TRADE", give: null, take: null });
    expect(declined.round.hands[1]).toContain(take);
    expect(resolves(declined).find(({ kind }) => kind === "mirror")).toMatchObject({ traded: false });
    expect(declined.round.observations[1]).toEqual([]);
  });

  it("C7 Ember adds one public ember immediately", () => {
    const state = watch(build({ seats: 4, hands: [["ember"], undefined, undefined, undefined] }), { 0: ["ember"] });
    expect(state.players[0].embers).toBe(1);
    expect(viewFor(state, user(3))!.players[0].embers).toBe(1);
  });
});

describe("V1–V2 council and S1–S4 scoring", () => {
  const sides = ["lantern", "lantern", "moth", "lantern", "moth"] as const;
  const toCouncil = (embers?: number[]) => passWatch(passWatch(build({ seats: 5, allegiance: [...sides], embers })));

  it("V1/S1 exiles a unique leader with at least two votes and rewards accuracy", () => {
    const state = council(toCouncil(), { 0: 2, 1: 2, 3: 1, 4: 2, 2: 0 });
    expect(state.round.exiled).toBe(2);
    expect(state.round.events.find((e) => e.type === "council")).toMatchObject({ exiled: 2, exiledAllegiance: "moth" });
    expect(state.players.map(({ embers }) => embers)).toEqual([3, 3, 0, 2, 1]);
    expect(state.players[4].stats.accurateVotes).toBe(1);
    expect(state.phase).toBe("recap");
  });

  it("V2 ties and single votes exile nobody; S2 Moths score", () => {
    expect(council(toCouncil(), { 0: 1, 1: 0 }).round.exiled).toBeNull();
    const nobody = council(toCouncil(), { 0: 3 });
    expect(nobody.players.map(({ embers }) => embers)).toEqual([0, 0, 2, 0, 2]);
    const lantern = council(toCouncil(), { 0: 3, 2: 3, 4: 3 });
    expect(lantern.round.exiled).toBe(3);
    expect(lantern.players.map(({ embers }) => embers)).toEqual([0, 0, 3, 0, 3]);
  });

  it("S3 checks victory only after awards and shares ties", () => {
    let early = build({ seats: 5, allegiance: [...sides], embers: [9, 0, 8, 0, 0], hands: [["ember"], undefined, undefined, undefined, undefined] });
    early = watch(early, { 0: ["ember"] });
    expect(early.players[0].embers).toBe(10);
    expect(early.phase).toBe("commit");
    const ended = council(passWatch(early), { 0: 3, 2: 3 });
    expect(ended.phase).toBe("ended");
    expect(ended.standings!.filter(({ winner }) => winner).map(({ seat }) => seat)).toEqual([2]);
    expect(ended.standings![0]).toMatchObject({ seat: 2, embers: 11, place: 1 });

    const shared = council(toCouncil([0, 0, 8, 0, 8]), { 0: 3, 2: 3 });
    expect(shared.standings!.filter(({ place }) => place === 1).map(({ seat }) => seat)).toEqual([2, 4]);
    expect(shared.standings!.find(({ seat }) => seat === 0)!.place).toBe(3);

    const nine = council(toCouncil([0, 0, 7, 0, 0]), { 0: 3 });
    expect(nine.players[2].embers).toBe(9);
    expect(nine.phase).toBe("recap");
    expect(viewFor(nine, user(0))!.recap!.allegiances).toHaveLength(5);
  });

  it("S4 starts a fresh round keeping embers", () => {
    const recap = council(toCouncil(), { 0: 2, 1: 2 });
    expect(applyAction(recap, user(0), { type: "VOTE", target: null }).ok).toBe(false);
    const next = confirmAll(recap);
    expect(next.round.number).toBe(2);
    expect(next.round.leader).toBe(1);
    expect(next.round.events).toEqual([]);
    expect(next.round.masked.every((m) => !m)).toBe(true);
    expect(next.round.observations.flat().every(({ kind }) => kind === "allies")).toBe(true);
    expect(next.players.map(({ embers }) => embers)).toEqual(recap.players.map(({ embers }) => embers));
    expectConservation(next);
  });
});

describe("R1–R2 permanent departure", () => {
  it("R1 voids the round, restores checkpoints and redeals", () => {
    let state = build({ seats: 6, embers: [2, 2, 2, 2, 2, 2], hands: [["ember"], undefined, undefined, undefined, undefined, undefined] });
    state = watch(state, { 0: ["ember"] });
    expect(state.players[0].embers).toBe(3);
    const next = retireSeats(state, [user(5)], ids(5), "fresh");
    expect(next.barrier).toBeGreaterThan(state.barrier);
    expect(next.players[0].embers).toBe(2);
    expect(next.players[5]).toMatchObject({ retired: true, embers: 2 });
    expect(next.round).toMatchObject({ number: 1, watch: 1 });
    expect(next.round.allegiance[5]).toBeNull();
    expect(next.round.allegiance.filter((side) => side === "moth")).toHaveLength(2);
    expect(next.round.hands[5]).toEqual([]);
    expect(requiredSeats(next)).toEqual([0, 1, 2, 3, 4]);
    expect(viewFor(next, user(5))).toBeNull();
    expectConservation(next);
    expect(retireSeats(state, [user(5)], ids(5), "other").round.hands).not.toEqual(next.round.hands);
  });

  it("R2 keeps recap awards and advances when the rest confirmed", () => {
    let state = council(passWatch(passWatch(build({ seats: 5, allegiance: ["moth", "lantern", "lantern", "lantern", "moth"] }))), { 1: 0, 2: 0 });
    for (const seat of [0, 1, 2, 3]) state = act(state, seat, { type: "CONTINUE" });
    const embers = state.players.map(({ embers: e }) => e);
    const waiting = retireSeats(state, [user(3)], [0, 1, 2, 4].map(user), "fresh");
    expect(waiting.phase).toBe("recap");
    expect(waiting.round.hands[3]).toEqual([]);
    expect(requiredSeats(waiting)).toEqual([4]);
    expectConservation(waiting);
    const next = retireSeats(state, [user(4)], ids(4), "fresh");
    expect(next.round.number).toBe(2);
    expect(next.players.slice(0, 4).map(({ embers: e }) => e)).toEqual(embers.slice(0, 4));
  });

  it("refuses to drop below four or disagree with the roster", () => {
    const state = build({ seats: 4 });
    expect(() => retireSeats(state, [user(3)], ids(3), "x")).toThrow();
    const five = build({ seats: 5 });
    expect(() => retireSeats(five, [user(4)], ids(3), "x")).toThrow(/roster/);
    expect(() => retireSeats(five, [user(9)], ids(5), "x")).toThrow();
  });
});
