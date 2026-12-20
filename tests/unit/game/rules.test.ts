import { describe, expect, it } from "vitest";
import {
  GameRuleError,
  advanceUntilInput,
  apply,
  compareRanks,
  init,
  legalActions,
  viewFor,
  type Choice,
} from "@/game";
import { GRAVE, JUDGE, MARTYR, MERCHANT, MONK, SHAPESHIFTER, THIEF, ba, crane, lotus, mystic, shinobi, spy } from "./cards";
import {
  A,
  B,
  C,
  D,
  actors,
  build,
  declare,
  eventKinds,
  fixtureEntropy,
  hand,
  live,
  points,
  seatList,
  submit,
  views,
  type Fixture,
} from "./fixtures";

function code(run: () => unknown): string | undefined {
  try {
    run();
  } catch (error) {
    if (error instanceof GameRuleError) return error.code;
    throw error;
  }
  return undefined;
}

function rejected(fx: Fixture, seat: string, choice: Choice, stepId = live(fx.state).step.id) {
  const before = JSON.stringify(fx.state);
  const result = code(() => apply(fx.state, seat, { stepId, choice }, fx.entropy));
  expect(JSON.stringify(fx.state)).toBe(before);
  return result;
}

describe("setup validation", () => {
  it.each([
    [["a", "b", "c"]],
    [seatList(11).concat("seat-l")],
    [["a", "b", "c", "a"]],
    [["a", "b", "c", ""]],
  ])("rejects seat list %j", (seats) => {
    expect(code(() => init(seats, fixtureEntropy()))).toBe("INVALID_SETUP");
  });

  it("is deterministic for one stream and differs across streams", () => {
    const one = init(seatList(6), fixtureEntropy("same"));
    const two = init(seatList(6), fixtureEntropy("same"));
    const other = init(seatList(6), fixtureEntropy("other"));
    expect(two).toEqual(one);
    expect(live(other).zones.packets).not.toEqual(live(one).zones.packets);
  });

  it("issues opaque 128-bit step IDs and value-free token handles", () => {
    const fx = build({ seats: 4, tokens: { [A]: [2, 4] } });
    expect(live(fx.state).step.id).toMatch(/^[0-9a-f]{32}$/);
    for (const token of live(fx.state).tokens.owned[A]) expect(token.handle).toMatch(/^t[0-9a-f]{16}$/);
  });

  it("returns the same state when already at input", () => {
    const fx = build({ seats: 4 });
    expect(advanceUntilInput(fx.state, fx.entropy)).toBe(fx.state);
  });
});

describe("submission validation leaves state and entropy untouched", () => {
  const fx = build({ seats: 4, hands: { [A]: [spy(1), mystic(2)], [B]: [{ cardId: spy(3), status: "expired" }], [C]: [MONK] }, dead: [D] });

  it("rejects a stale step", () => {
    expect(rejected(fx, A, { type: "DECLARE", cardIds: [] }, "old-step")).toBe("STALE_STEP");
  });

  it("rejects an unknown seat", () => {
    expect(rejected(fx, "seat-x", { type: "DECLARE", cardIds: [] })).toBe("UNKNOWN_SEAT");
  });

  it("rejects a dead seat at a declaration barrier and offers it nothing", () => {
    expect(rejected(fx, D, { type: "DECLARE", cardIds: [] })).toBe("NOT_REQUIRED");
    expect(legalActions(fx.state, D)).toEqual([]);
    expect(viewFor(fx.state, D).prompt).toEqual({ kind: "barrier", barrier: "declare", submitted: 0, required: 3 });
  });

  it("rejects a wrong choice type", () => {
    expect(rejected(fx, A, { type: "CONTINUE" })).toBe("WRONG_CHOICE");
  });

  it.each([
    [[spy(1), spy(1)]],
    [[mystic(2)]],
    [[spy(3)]],
    [[MONK]],
    [["ninja-unknown"]],
  ])("rejects declaration %j", (cardIds) => {
    expect(rejected(fx, A, { type: "DECLARE", cardIds })).toBe("ILLEGAL_CHOICE");
  });

  it("rejects an expired card from its holder and a Special anywhere", () => {
    expect(rejected(fx, B, { type: "DECLARE", cardIds: [spy(3)] })).toBe("ILLEGAL_CHOICE");
    expect(rejected(fx, C, { type: "DECLARE", cardIds: [MONK] })).toBe("ILLEGAL_CHOICE");
  });

  it("rejects mismatched entropy", () => {
    expect(code(() => apply(fx.state, A, { stepId: live(fx.state).step.id, choice: { type: "DECLARE", cardIds: [] } }, fixtureEntropy("x")))).toBe(
      "ENTROPY_MISMATCH",
    );
  });

  it("rejects malformed envelopes", () => {
    expect(code(() => apply(fx.state, A, null as never, fx.entropy))).toBe("WRONG_CHOICE");
    expect(code(() => apply(fx.state, A, { stepId: live(fx.state).step.id } as never, fx.entropy))).toBe("WRONG_CHOICE");
  });

  it("rejects a pick outside the packet", () => {
    const draft = { state: init(seatList(4), fixtureEntropy("draft")), entropy: fixtureEntropy("draft") };
    const foreign = live(draft.state).zones.packets[B][0];
    expect(rejected(draft, A, { type: "PICK", cardId: foreign })).toBe("ILLEGAL_CHOICE");
  });
});

describe("target legality", () => {
  it("lets a Spy inspect a dead seat but never itself", () => {
    let fx = build({ seats: 4, hands: { [A]: [spy(1)] }, dead: [B] });
    fx = declare(fx, { [A]: [spy(1)] });
    expect(legalActions(fx.state, A)).toEqual([{ type: "TARGET", seatIds: [B, C, D] }]);
    expect(rejected(fx, A, { type: "TARGET", seatId: A })).toBe("ILLEGAL_CHOICE");
    fx = submit(fx, A, { type: "TARGET", seatId: B });
    expect(live(fx.state).observations.at(-1)).toMatchObject({ subject: B });
  });

  it("requires living targets for kills", () => {
    let fx = build({ seats: 4, hands: { [A]: [ba(1)] }, dead: [B], phase: "blindAssassin" });
    fx = declare(fx, { [A]: [ba(1)] });
    expect(legalActions(fx.state, A)).toEqual([{ type: "TARGET", seatIds: [A, C, D] }]);
    expect(rejected(fx, A, { type: "TARGET", seatId: B })).toBe("ILLEGAL_CHOICE");
  });

  it("lets Judge target self and lets Shapeshifter pair a dead seat", () => {
    let judge = build({ seats: 4, hands: { [A]: [JUDGE] }, phase: "trickster" });
    judge = declare(judge, { [A]: [JUDGE] });
    judge = submit(judge, A, { type: "TARGET", seatId: A });
    expect(live(judge.state).zones.alive[A]).toBe(false);
    expect(live(judge.state).stats[A].eliminations).toBe(0);

    let shift = build({ seats: 4, hands: { [A]: [SHAPESHIFTER] }, dead: [C], phase: "trickster" });
    shift = declare(shift, { [A]: [SHAPESHIFTER] });
    shift = submit(shift, A, { type: "PAIR", seatIds: [C, B] });
    shift = submit(shift, A, { type: "SWAP", yes: true });
    expect(live(shift.state).zones.locked.sort()).toEqual([B, C]);
  });

  it("lets Spirit Merchant inspect a dead seat's House and rejects forged handles", () => {
    let fx = build({ seats: 4, hands: { [A]: [MERCHANT] }, tokens: { [B]: [2] }, dead: [B], phase: "trickster" });
    fx = declare(fx, { [A]: [MERCHANT] });
    expect(rejected(fx, A, { type: "INSPECT", seatId: A, item: "house" })).toBe("ILLEGAL_CHOICE");
    expect(rejected(fx, A, { type: "INSPECT", seatId: B, item: "token", tokenHandle: "t-forged" })).toBe("ILLEGAL_CHOICE");
    expect(rejected(fx, A, { type: "INSPECT", seatId: C, item: "token", tokenHandle: live(fx.state).tokens.owned[B][0].handle })).toBe("ILLEGAL_CHOICE");
    fx = submit(fx, A, { type: "INSPECT", seatId: B, item: "house" });
    expect(live(fx.state).observations.at(-1)).toMatchObject({ kind: "house", subject: B });
  });

  it("offers Thief nothing when no pile is strictly larger and permits a dead seat's larger pile", () => {
    let none = build({ seats: 4, hands: { [A]: [THIEF] }, tokens: { [A]: [2], [B]: [3] }, phase: "trickster" });
    none = declare(none, { [A]: [THIEF] });
    expect(legalActions(none.state, A)).toEqual([{ type: "STEAL", targets: [] }]);
    expect(rejected(none, A, { type: "STEAL", steal: "take", seatId: B, tokenHandle: live(none.state).tokens.owned[B][0].handle })).toBe("ILLEGAL_CHOICE");

    let dead = build({ seats: 4, hands: { [A]: [THIEF] }, tokens: { [B]: [3] }, dead: [B], phase: "trickster" });
    dead = declare(dead, { [A]: [THIEF] });
    dead = submit(dead, A, { type: "STEAL", steal: "take", seatId: B, tokenHandle: live(dead.state).tokens.owned[B][0].handle });
    expect(points(dead.state, A)).toBe(3);
  });

  it("rejects a reaction card the target does not hold", () => {
    let fx = build({ seats: 4, hands: { [A]: [ba(1)], [C]: [MONK] }, phase: "blindAssassin" });
    fx = declare(fx, { [A]: [ba(1)] });
    fx = submit(fx, A, { type: "TARGET", seatId: B });
    expect(rejected(fx, B, { type: "REACT", react: "card", cardId: MONK })).toBe("ILLEGAL_CHOICE");
    expect(rejected(fx, C, { type: "REACT", react: "pass" })).toBe("NOT_REQUIRED");
    expect(rejected(fx, A, { type: "REACT", react: "pass" })).toBe("NOT_REQUIRED");
  });
});

describe("nesting and resumption", () => {
  it("finishes Grave Digger without effect on an empty discard", () => {
    let fx = build({ seats: 4, hands: { [A]: [GRAVE] }, phase: "trickster" });
    fx = declare(fx, { [A]: [GRAVE] });
    expect(live(fx.state).phase).toMatchObject({ kind: "declare", night: "blindAssassin" });
    expect(live(fx.state).zones.table).toEqual([expect.objectContaining({ cardId: GRAVE, status: "resolved" })]);
  });

  it("samples the single discard when only one exists", () => {
    let fx = build({ seats: 4, hands: { [A]: [GRAVE] }, discard: [spy(6)], phase: "trickster" });
    fx = declare(fx, { [A]: [GRAVE] });
    expect(viewFor(fx.state, A).self?.recoverSample).toEqual([spy(6)]);
  });

  it("resolves an immediate Judge with its reveal under the Grave Digger", () => {
    let fx = build({ seats: 4, houses: { [A]: lotus(1) }, hands: { [A]: [GRAVE] }, discard: [JUDGE, spy(6)], phase: "trickster" });
    fx = declare(fx, { [A]: [GRAVE] });
    fx = submit(fx, A, { type: "RECOVER", cardId: JUDGE, mode: "immediate" });
    expect(viewFor(fx.state, B).seats.find((s) => s.seatId === A)?.house).toBe(lotus(1));
    fx = submit(fx, A, { type: "TARGET", seatId: C });
    expect(live(fx.state).zones.alive[C]).toBe(false);
    expect(live(fx.state).zones.effects).toEqual([]);
  });

  it("unwinds every parent when an immediate attack is reflected onto the Grave Digger", () => {
    let fx = build({ seats: 4, hands: { [A]: [GRAVE, MERCHANT], [B]: [THIEF], [C]: [MONK] }, discard: [ba(6), spy(6)], phase: "trickster" });
    fx = declare(fx, { [A]: [GRAVE, MERCHANT], [B]: [THIEF] });
    fx = submit(fx, A, { type: "RECOVER", cardId: ba(6), mode: "immediate" });
    fx = submit(fx, A, { type: "TARGET", seatId: C });
    expect(live(fx.state).zones.effects.map((f) => f.step)).toEqual(["awaitChild", "awaitChild", "lethal.react"]);
    fx = submit(fx, C, { type: "REACT", react: "card", cardId: MONK });
    const s = live(fx.state);
    expect(s.zones.alive[A]).toBe(false);
    expect(s.zones.table.find((c) => c.cardId === MERCHANT)?.status).toBe("cancelled");
    expect(actors(fx.state)).toEqual([B]);
    expect(s.zones.effects.map((f) => f.step)).toEqual(["thief.steal"]);
    expect(s.zones.table.filter((c) => c.status === "resolved").map((c) => c.cardId).sort()).toEqual([GRAVE, MONK, ba(6)].sort());
  });

  it("covers an exposed House selected by Shapeshifter and keeps the earlier event", () => {
    let fx = build({ seats: 4, houses: { [B]: crane(1) }, hands: { [A]: [SHAPESHIFTER] }, exposed: [B], phase: "trickster" });
    expect(viewFor(fx.state, C).seats.find((s) => s.seatId === B)?.house).toBe(crane(1));
    fx = declare(fx, { [A]: [SHAPESHIFTER] });
    fx = submit(fx, A, { type: "PAIR", seatIds: [B, C] });
    fx = submit(fx, A, { type: "SWAP", yes: false });
    expect(eventKinds(fx.state)).toContain("houseCovered");
    expect(viewFor(fx.state, D).seats.find((s) => s.seatId === B)?.house).toBeNull();
    expect(viewFor(fx.state, B).self?.house).toEqual({ covered: true });
  });

  it("uses fresh step IDs for consecutive inputs by one seat", () => {
    let fx = build({ seats: 4, hands: { [A]: [shinobi(1), shinobi(2)] }, phase: "shinobi" });
    fx = declare(fx, { [A]: [shinobi(1), shinobi(2)] });
    const seen = new Set<string>();
    for (const choice of [
      { type: "TARGET", seatId: B },
      { type: "STRIKE", yes: false },
      { type: "TARGET", seatId: C },
    ] as Choice[]) {
      seen.add(live(fx.state).step.id);
      fx = submit(fx, A, choice);
    }
    seen.add(live(fx.state).step.id);
    expect(seen.size).toBe(4);
  });

  it("draws a Martyr token from the spares when the stack is empty", () => {
    let fx = build({ seats: 4, hands: { [A]: [ba(1)], [B]: [MARTYR] }, stackSize: 0, phase: "blindAssassin" });
    fx = declare(fx, { [A]: [ba(1)] });
    fx = submit(fx, A, { type: "TARGET", seatId: B });
    fx = submit(fx, B, { type: "REACT", react: "card", cardId: MARTYR });
    const s = live(fx.state);
    expect(s.tokens.owned[B][0].tokenId).toMatch(/^honor-spare-/);
    expect(s.diagnostics.reserve).toEqual([{ round: 1, kind: "spares", id: "spares" }]);
    expect(hand(fx.state, B)).toEqual([]);
  });

  it("replays identical inputs to an identical state", () => {
    const run = () => {
      let fx = build({ seats: 4, hands: { [A]: [mystic(1)], [B]: [{ cardId: spy(2), status: "expired" }, ba(3)] }, phase: "mystic" });
      fx = declare(fx, { [A]: [mystic(1)] });
      return submit(fx, A, { type: "TARGET", seatId: B }).state;
    };
    expect(run()).toEqual(run());
  });
});

describe("declaration reveal publishes who played and who passed", () => {
  it("lists passers when some seats play and others pass", () => {
    let fx = build({ seats: 4, hands: { [A]: [spy(1)], [C]: [spy(2)] } });
    fx = declare(fx, { [A]: [spy(1)], [C]: [spy(2)] });
    const revealed = live(fx.state).events.find((event) => event.kind === "declarationsRevealed");
    expect(revealed).toMatchObject({
      kind: "declarationsRevealed",
      night: "spy",
      cards: [
        { cardId: spy(1), seatId: A },
        { cardId: spy(2), seatId: C },
      ],
      passed: [B, D],
    });
    for (const view of Object.values(views(fx.state))) {
      const publicReveal = view.events.find((event) => event.kind === "declarationsRevealed");
      expect(publicReveal).toMatchObject({ passed: [B, D] });
    }
  });

  it("lists every living seat as passed when nobody plays", () => {
    const fx = declare(build({ seats: 4, hands: { [A]: [spy(1)] } }));
    const revealed = live(fx.state).events.find((event) => event.kind === "declarationsRevealed");
    expect(revealed).toMatchObject({
      kind: "declarationsRevealed",
      night: "spy",
      cards: [],
      passed: [A, B, C, D],
    });
  });
});

describe("rank comparison helper", () => {
  it.each([
    [[1, 4], [1, 3], 1],
    [[1], [1, 5], 1],
    [[], [3], 1],
    [[2], [2], 0],
    [[], [], 0],
    [[3, 1], [1, 4], -1],
  ])("compares %j with %j", (a, b, expected) => {
    expect(Math.sign(compareRanks(a, b))).toBe(expected);
  });
});

describe("completed matches", () => {
  it("accept no input and expose only standings", () => {
    const fx = build({ seats: 4, houses: { [A]: crane(1) }, tokens: { [A]: [4, 4, 4] }, phase: "reveal" });
    expect(fx.state.status).toBe("completed");
    expect(legalActions(fx.state, A)).toEqual([]);
    expect(code(() => apply(fx.state, A, { stepId: "x", choice: { type: "CONTINUE" } }, fx.entropy))).toBe("MATCH_NOT_LIVE");
    const view = viewFor(fx.state, B);
    expect(view.self).toBeNull();
    expect(view.standings?.find((s) => s.seatId === A)?.won).toBe(true);
    expect(code(() => viewFor(fx.state, "seat-x"))).toBe("UNKNOWN_SEAT");
  });
});
