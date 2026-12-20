import { describe, expect, it } from "vitest";
import {
  ALL_NINJA_IDS,
  GameRuleError,
  NINJA_TOTAL,
  SEAT_SETUP,
  apply,
  init,
  invariantViolations,
  legalActions,
  preparedHouses,
  viewFor,
  type Choice,
  type MatchState,
  type TokenValue,
} from "@/game";
import {
  GRAVE,
  JUDGE,
  MARTYR,
  MASTERMIND,
  MERCHANT,
  MONK,
  RONIN,
  SHAPESHIFTER,
  THIEF,
  TROUBLE,
  ba,
  crane,
  lotus,
  mystic,
  shinobi,
  spy,
} from "./cards";
import {
  A,
  B,
  C,
  D,
  E,
  F,
  G,
  H,
  actors,
  build,
  declare,
  eventKinds,
  expectSecrets,
  fixtureEntropy,
  hand,
  live,
  passUntil,
  points,
  seatList,
  submit,
  tokenOf,
  views,
  type Fixture,
} from "./fixtures";

function rejects(fixture: Fixture, seat: string, choice: Choice, code: string) {
  const before = JSON.stringify(fixture.state);
  let error: unknown;
  try {
    apply(fixture.state, seat, { stepId: live(fixture.state).step.id, choice }, fixture.entropy);
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(GameRuleError);
  expect((error as GameRuleError).code).toBe(code);
  expect(JSON.stringify(fixture.state)).toBe(before);
}

function prompt(state: MatchState) {
  return viewFor(state, live(state).zones.ring[0]).prompt;
}

function recap(state: MatchState) {
  if (state.status === "completed") return state.finalRecap;
  const s = live(state);
  if (s.phase.kind !== "recap") throw new Error(`no recap in ${s.phase.kind}`);
  return s.phase.recap;
}

describe("D1 seeded deal and draft at every seat count", () => {
  it.each([4, 5, 6, 7, 8, 9, 10, 11])("deals and drafts %i seats", (count) => {
    const entropy = fixtureEntropy(`d1-${count}`);
    const seats = seatList(count);
    let state = init(seats, entropy);
    const s0 = live(state);
    const setup = SEAT_SETUP[count];
    expect(s0.rulesVersion).toBe("notn-core-v1-provisional");
    expect(s0.zones.ring).toEqual(seats);
    expect(Object.values(s0.zones.houses).sort()).toEqual(preparedHouses(count).sort());
    expect(Object.values(s0.zones.houses).includes(RONIN)).toBe(setup.ronin);
    expect(s0.zones.unused).toHaveLength(setup.unused);
    for (const seat of seats) expect(s0.zones.packets[seat]).toHaveLength(3);
    expect(Object.values(s0.zones.packets).flat()).toHaveLength(setup.dealt);
    expect(s0.tokens.stack).toHaveLength(35);
    expect(s0.tokens.spares).toHaveLength(5);
    expect(actors(state)).toEqual(seats);
    for (const seat of seats) {
      const view = viewFor(state, seat);
      expect(view.prompt).toEqual({ kind: "barrier", barrier: "draft", submitted: 0, required: count });
      expect(view.self?.draft?.incoming).toEqual(s0.zones.packets[seat]);
      expect(view.self?.house).toEqual({ covered: false, houseId: s0.zones.houses[seat] });
      const json = JSON.stringify(view);
      for (const other of seats.filter((x) => x !== seat)) {
        for (const card of s0.zones.packets[other]) expect(json.includes(card)).toBe(false);
        expect(json.includes(`"${s0.zones.houses[other]}"`)).toBe(false);
      }
      for (const card of s0.zones.unused) expect(json.includes(card)).toBe(false);
    }

    const firstPicks: Record<string, string> = {};
    const leftovers: Record<string, string[]> = {};
    const stepOne = s0.step.id;
    seats.forEach((seat, i) => {
      const packet = live(state).zones.packets[seat];
      firstPicks[seat] = packet[i % 3];
      leftovers[seat] = packet.filter((card) => card !== firstPicks[seat]);
      state = apply(state, seat, { stepId: stepOne, choice: { type: "PICK", cardId: firstPicks[seat] } }, entropy);
      if (i < count - 1) {
        expect(live(state).step.id).toBe(stepOne);
        expect(viewFor(state, seats[count - 1]).prompt).toMatchObject({ submitted: i + 1, required: count });
        expect(viewFor(state, seat).self?.draft?.selection).toBe(firstPicks[seat]);
        expect(JSON.stringify(viewFor(state, seats[(i + 1) % count])).includes(firstPicks[seat])).toBe(false);
      }
    });
    const s1 = live(state);
    expect(s1.phase).toMatchObject({ kind: "draft", pick: 2 });
    expect(s1.step.id).not.toBe(stepOne);
    seats.forEach((seat, i) => {
      expect(hand(state, seat)).toEqual([`${firstPicks[seat]}:held`]);
      expect(s1.zones.packets[seat]).toEqual(leftovers[seats[(i - 1 + count) % count]]);
      expect(Object.values(s1.zones.packets).flat()).not.toContain(firstPicks[seat]);
    });
    expect(s1.zones.packets[seats[0]]).toEqual(leftovers[seats[count - 1]]);
    for (const seat of seats) expect(legalActions(state, seat)).toEqual([{ type: "PICK", cardIds: s1.zones.packets[seat] }]);

    const stepTwo = s1.step.id;
    for (const seat of seats) {
      state = apply(state, seat, { stepId: stepTwo, choice: { type: "PICK", cardId: live(state).zones.packets[seat][1] } }, entropy);
    }
    const s2 = live(state);
    expect(s2.phase).toMatchObject({ kind: "declare", night: "spy" });
    for (const seat of seats) {
      expect(s2.zones.hands[seat]).toHaveLength(2);
      expect(s2.zones.hands[seat][0].cardId).toBe(firstPicks[seat]);
      expect(s2.zones.packets[seat]).toEqual([]);
    }
    expect(s2.zones.discard).toHaveLength(setup.draftDiscards);
    expect(s2.zones.unused).toEqual(s0.zones.unused);
    const located = [...s2.zones.unused, ...s2.zones.discard, ...Object.values(s2.zones.hands).flat().map((c) => c.cardId)];
    expect(located).toHaveLength(NINJA_TOTAL);
    expect([...located].sort()).toEqual([...ALL_NINJA_IDS].sort());
    expect(invariantViolations(state)).toEqual([]);
    expect(actors(state)).toEqual(seats);
    for (const seat of seats) {
      const view = viewFor(state, seat);
      expect(view.prompt).toEqual({ kind: "barrier", barrier: "declare", submitted: 0, required: count });
      expect(view.self?.hand.map((card) => card.cardId)).toEqual(s2.zones.hands[seat].map((card) => card.cardId));
      for (const card of s2.zones.discard) expect(JSON.stringify(view).includes(card)).toBe(false);
    }
  });
});

describe("D2 simultaneous declaration and priority order", () => {
  it("hides choices until all lock, resolves A2, B4, A5 and expires C1", () => {
    let fx = build({ seats: 4, hands: { [A]: [spy(5), spy(2)], [B]: [spy(4)], [C]: [spy(1)], [D]: [mystic(3)] } });
    const step = live(fx.state).step.id;
    expect(legalActions(fx.state, D)).toEqual([{ type: "DECLARE", cardIds: [] }]);
    expect(legalActions(fx.state, C)).toEqual([{ type: "DECLARE", cardIds: [spy(1)] }]);
    fx = submit(fx, A, { type: "DECLARE", cardIds: [spy(5), spy(2)] });
    fx = submit(fx, B, { type: "DECLARE", cardIds: [spy(4)] });
    fx = submit(fx, C, { type: "DECLARE", cardIds: [] });
    expect(live(fx.state).step.id).toBe(step);
    expect(live(fx.state).zones.table).toEqual([]);
    expect(viewFor(fx.state, D).prompt).toEqual({ kind: "barrier", barrier: "declare", submitted: 3, required: 4 });
    expect(viewFor(fx.state, A).self?.declaration).toEqual([spy(2), spy(5)]);
    expectSecrets(fx.state, { [spy(5)]: [A], [spy(2)]: [A], [spy(4)]: [B], [spy(1)]: [C] });
    rejects(fx, A, { type: "DECLARE", cardIds: [] }, "ALREADY_SUBMITTED");

    fx = submit(fx, D, { type: "DECLARE", cardIds: [] });
    const s = live(fx.state);
    expect(s.zones.queue).toEqual([spy(4), spy(5)]);
    expect(s.zones.table.map((card) => [card.cardId, card.seatId, card.status])).toEqual([
      [spy(2), A, "resolving"],
      [spy(4), B, "queued"],
      [spy(5), A, "queued"],
    ]);
    expect(hand(fx.state, C)).toEqual([`${spy(1)}:expired`]);
    expect(actors(fx.state)).toEqual([A]);
    expect(prompt(fx.state)).toEqual({ kind: "waiting", seatId: A, cardId: spy(2) });
    expectSecrets(fx.state, { [spy(1)]: [C] });
    expect(viewFor(fx.state, C).self?.hand).toEqual([{ cardId: spy(1), status: "expired" }]);

    fx = submit(fx, A, { type: "TARGET", seatId: B });
    expect(prompt(fx.state)).toEqual({ kind: "waiting", seatId: B, cardId: spy(4) });
    fx = submit(fx, B, { type: "TARGET", seatId: C });
    expect(prompt(fx.state)).toEqual({ kind: "waiting", seatId: A, cardId: spy(5) });
    fx = submit(fx, A, { type: "TARGET", seatId: D });
    const resolved = live(fx.state).events.filter((e) => e.kind === "resolving").map((e) => (e as { cardId: string }).cardId);
    expect(resolved).toEqual([spy(2), spy(4), spy(5)]);

    // Empty Mystic phase still needs every living pass.
    expect(live(fx.state).phase).toMatchObject({ kind: "declare", night: "mystic" });
    expect(actors(fx.state)).toEqual([A, B, C, D]);
    for (const seat of [A, B, C]) fx = submit(fx, seat, { type: "DECLARE", cardIds: [] });
    expect(live(fx.state).phase).toMatchObject({ kind: "declare", night: "mystic" });
    expect(actors(fx.state)).toEqual([D]);
    fx = submit(fx, D, { type: "DECLARE", cardIds: [] });
    expect(live(fx.state).phase).toMatchObject({ kind: "declare", night: "trickster" });
  });
});

describe("D3 Mystic sampling", () => {
  function mysticOn(handB: string[], night: "spy" | "mystic" = "mystic") {
    return build({ seats: 4, houses: { [B]: lotus(2) }, hands: { [A]: [mystic(1)], [B]: handB }, phase: night });
  }

  it("samples exactly one of two unplayed cards with both branches reachable", () => {
    let fx = mysticOn([shinobi(2), ba(3)]);
    fx = declare(fx, { [A]: [mystic(1)] });
    const cursor = live(fx.state).entropy.cursor;
    const seen = [0, 1].map((word) => {
      const entropy = fixtureEntropy("fixture-4", { [cursor]: word });
      const next = apply(fx.state, A, { stepId: live(fx.state).step.id, choice: { type: "TARGET", seatId: B } }, entropy);
      const observation = live(next).observations.find((o) => o.kind === "mystic");
      expect(observation).toMatchObject({ observer: A, subject: B, houseId: lotus(2) });
      expectSecrets(next, { [lotus(2)]: [A, B] });
      return observation && observation.kind === "mystic" ? observation.cardId : null;
    });
    expect(seen).toEqual([shinobi(2), ba(3)]);
  });

  it("samples the one remaining card, never a played one, and includes expired cards", () => {
    let fx = mysticOn([spy(3), shinobi(2)], "spy");
    fx = declare(fx, { [B]: [spy(3)] });
    fx = submit(fx, B, { type: "TARGET", seatId: C });
    fx = declare(fx, { [A]: [mystic(1)] });
    for (const word of [0, 1, 2]) {
      const cursor = live(fx.state).entropy.cursor;
      const entropy = fixtureEntropy("fixture-4", { [cursor]: word });
      const next = apply(fx.state, A, { stepId: live(fx.state).step.id, choice: { type: "TARGET", seatId: B } }, entropy);
      expect(live(next).observations.find((o) => o.kind === "mystic")).toMatchObject({ cardId: shinobi(2), houseId: lotus(2) });
    }

    let expired = build({ seats: 4, hands: { [A]: [mystic(1)], [C]: [spy(4)] }, phase: "spy" });
    expired = declare(expired);
    expect(hand(expired.state, C)).toEqual([`${spy(4)}:expired`]);
    expired = declare(expired, { [A]: [mystic(1)] });
    expired = submit(expired, A, { type: "TARGET", seatId: C });
    expect(live(expired.state).observations.find((o) => o.kind === "mystic")).toMatchObject({ cardId: spy(4) });
  });

  it("returns House only when no card remains", () => {
    let fx = mysticOn([]);
    fx = declare(fx, { [A]: [mystic(1)] });
    fx = submit(fx, A, { type: "TARGET", seatId: B });
    expect(live(fx.state).observations.find((o) => o.kind === "mystic")).toMatchObject({ houseId: lotus(2), cardId: null });
    expect(live(fx.state).phase).toMatchObject({ kind: "declare", night: "trickster" });
  });

  it("targets another seat only", () => {
    let fx = mysticOn([]);
    fx = declare(fx, { [A]: [mystic(1)] });
    expect(legalActions(fx.state, A)).toEqual([{ type: "TARGET", seatIds: [B, C, D] }]);
    rejects(fx, A, { type: "TARGET", seatId: A }, "ILLEGAL_CHOICE");
  });
});

describe("T1 Shapeshifter locks and historical observations", () => {
  function setup() {
    let fx = build({
      seats: 4,
      houses: { [A]: crane(2), [B]: crane(1), [C]: lotus(1), [D]: lotus(2) },
      hands: { [A]: [spy(1)], [B]: [shinobi(3)], [D]: [SHAPESHIFTER] },
    });
    fx = declare(fx, { [A]: [spy(1)] });
    fx = submit(fx, A, { type: "TARGET", seatId: B });
    fx = passUntil(fx, "trickster");
    fx = declare(fx, { [D]: [SHAPESHIFTER] });
    expect(legalActions(fx.state, D)).toEqual([{ type: "PAIR", seatIds: [A, B, C, D] }]);
    fx = submit(fx, D, { type: "PAIR", seatIds: [B, C] });
    expect(actors(fx.state)).toEqual([D]);
    expect(legalActions(fx.state, D)).toEqual([{ type: "SWAP" }]);
    expect(live(fx.state).observations.find((o) => o.observer === D && o.kind === "pair")).toMatchObject({
      subjects: [B, C],
      houseIds: [crane(1), lotus(1)],
    });
    return fx;
  }

  it.each([true, false])("locks both selected seats when swap=%s", (yes) => {
    const pairStep = live(setup().state).step.id;
    const fx = submit(setup(), D, { type: "SWAP", yes });
    const s = live(fx.state);
    expect(s.step.id).not.toBe(pairStep);
    expect(s.zones.houses[B]).toBe(yes ? lotus(1) : crane(1));
    expect(s.zones.houses[C]).toBe(yes ? crane(1) : lotus(1));
    expect(s.zones.locked.sort()).toEqual([B, C]);
    expect(viewFor(fx.state, B).self?.house).toEqual({ covered: true });
    expect(viewFor(fx.state, C).self?.house).toEqual({ covered: true });
    expect(viewFor(fx.state, A).self?.observations).toEqual([
      expect.objectContaining({ source: "deal", subject: A }),
      expect.objectContaining({ source: spy(1), kind: "house", subject: B, houseId: crane(1) }),
    ]);
    expect(viewFor(fx.state, B).self?.observations).toEqual([expect.objectContaining({ source: "deal", houseId: crane(1) })]);
    expect(viewFor(fx.state, D).self?.observations.at(-1)).toMatchObject({ kind: "swap", swapped: yes });
    expect(JSON.stringify(views(fx.state)[A]).includes('"swap"')).toBe(false);
    expect(s.phase).toMatchObject({ kind: "declare", night: "blindAssassin" });
  });

  it("permits selecting self and covers the actor's own House", () => {
    let fx = build({ seats: 4, hands: { [D]: [SHAPESHIFTER] }, phase: "trickster" });
    fx = declare(fx, { [D]: [SHAPESHIFTER] });
    fx = submit(fx, D, { type: "PAIR", seatIds: [D, A] });
    fx = submit(fx, D, { type: "SWAP", yes: false });
    expect(viewFor(fx.state, D).self?.house).toEqual({ covered: true });
    expect(viewFor(fx.state, A).self?.house).toEqual({ covered: true });
    const pairing = declare(build({ seats: 4, hands: { [D]: [SHAPESHIFTER] }, phase: "trickster" }), { [D]: [SHAPESHIFTER] });
    rejects(pairing, D, { type: "PAIR", seatIds: [D, D] }, "ILLEGAL_CHOICE");
    rejects(pairing, D, { type: "SWAP", yes: true }, "WRONG_CHOICE");
    rejects(pairing, A, { type: "PAIR", seatIds: [A, B] }, "NOT_REQUIRED");
  });

  it("allows a later Shinobi self-inspection of a locked House", () => {
    let fx = submit(setup(), D, { type: "SWAP", yes: true });
    fx = passUntil(fx, "shinobi");
    fx = declare(fx, { [B]: [shinobi(3)] });
    expect(legalActions(fx.state, B)).toEqual([{ type: "TARGET", seatIds: [A, B, C, D] }]);
    fx = submit(fx, B, { type: "TARGET", seatId: B });
    expect(viewFor(fx.state, B).self?.observations.at(-1)).toMatchObject({ source: shinobi(3), subject: B, houseId: lotus(1) });
    expect(viewFor(fx.state, B).self?.house).toEqual({ covered: true });
    fx = submit(fx, B, { type: "STRIKE", yes: false });
    expect(live(fx.state).zones.alive[B]).toBe(true);
  });
});

describe("T2 Grave Digger immediate and delayed recovery", () => {
  function graveDigger(discard: string[], extra: Record<string, string[]> = {}) {
    let fx = build({
      seats: 4,
      hands: { [A]: [GRAVE], [B]: [TROUBLE], ...extra },
      discard,
      phase: "trickster",
    });
    fx = declare(fx, { [A]: [GRAVE], [B]: [TROUBLE] });
    return fx;
  }

  it("samples only discards and resolves an immediate Spy before resuming the queue", () => {
    let fx = graveDigger([spy(6), ba(6)]);
    const s = live(fx.state);
    expect(actors(fx.state)).toEqual([A]);
    const [legal] = legalActions(fx.state, A);
    expect(legal.type).toBe("RECOVER");
    expect(legal.type === "RECOVER" && legal.options.map((o) => o.cardId).sort()).toEqual([ba(6), spy(6)]);
    expect(legal.type === "RECOVER" && legal.options.every((o) => o.modes.join() === "immediate,keep")).toBe(true);
    expect(viewFor(fx.state, A).self?.recoverSample?.sort()).toEqual([ba(6), spy(6)]);
    expectSecrets(fx.state, { [spy(6)]: [A], [ba(6)]: [A] });
    for (const card of s.zones.unused) expect(viewFor(fx.state, A).self?.recoverSample).not.toContain(card);

    fx = submit(fx, A, { type: "RECOVER", cardId: spy(6), mode: "immediate" });
    expect(actors(fx.state)).toEqual([A]);
    expect(prompt(fx.state)).toEqual({ kind: "waiting", seatId: A, cardId: spy(6) });
    expect(live(fx.state).zones.discard).toEqual([ba(6)]);
    expect(live(fx.state).events.find((e) => e.kind === "recovered")).toMatchObject({ played: spy(6) });
    expectSecrets(fx.state, { [ba(6)]: [] });
    fx = submit(fx, A, { type: "TARGET", seatId: C });
    expect(live(fx.state).observations.at(-1)).toMatchObject({ observer: A, source: spy(6), subject: C });
    expect(prompt(fx.state)).toEqual({ kind: "waiting", seatId: B, cardId: TROUBLE });
    expect(live(fx.state).zones.table.map((c) => [c.cardId, c.status])).toEqual([
      [GRAVE, "resolved"],
      [TROUBLE, "resolving"],
      [spy(6), "resolved"],
    ]);
  });

  it("expires a saved Spy and keeps it hidden", () => {
    let fx = graveDigger([spy(6), ba(6)]);
    fx = submit(fx, A, { type: "RECOVER", cardId: spy(6), mode: "keep" });
    expect(hand(fx.state, A)).toEqual([`${spy(6)}:expired`]);
    expect(prompt(fx.state)).toEqual({ kind: "waiting", seatId: B, cardId: TROUBLE });
    expect(live(fx.state).events.find((e) => e.kind === "recovered")).toMatchObject({ played: null });
    expectSecrets(fx.state, { [spy(6)]: [A], [ba(6)]: [] });
  });

  it("resolves an immediate Shinobi's reaction before the queue resumes", () => {
    let fx = graveDigger([shinobi(6), mystic(5)]);
    fx = submit(fx, A, { type: "RECOVER", cardId: shinobi(6), mode: "immediate" });
    expect(legalActions(fx.state, A)).toEqual([{ type: "TARGET", seatIds: [A, B, C, D] }]);
    fx = submit(fx, A, { type: "TARGET", seatId: C });
    fx = submit(fx, A, { type: "STRIKE", yes: true });
    expect(actors(fx.state)).toEqual([C]);
    expect(prompt(fx.state)).toEqual({ kind: "reaction", attacker: A, target: C, cardId: shinobi(6) });
    expect(legalActions(fx.state, C)).toEqual([{ type: "REACT", cardIds: [] }]);
    fx = submit(fx, C, { type: "REACT", react: "pass" });
    expect(live(fx.state).zones.alive[C]).toBe(false);
    expect(prompt(fx.state)).toEqual({ kind: "waiting", seatId: B, cardId: TROUBLE });
    expect(live(fx.state).zones.effects.map((frame) => frame.step)).toEqual(["troublemaker.target"]);
  });

  it("holds a saved Shinobi for the future Shinobi phase", () => {
    let fx = graveDigger([shinobi(6), mystic(5)]);
    fx = submit(fx, A, { type: "RECOVER", cardId: shinobi(6), mode: "keep" });
    expect(hand(fx.state, A)).toEqual([`${shinobi(6)}:held`]);
    fx = submit(fx, B, { type: "TARGET", seatId: C });
    fx = submit(fx, B, { type: "EXPOSE", yes: false });
    expect(legalActions(fx.state, A)).toEqual([{ type: "DECLARE", cardIds: [] }]);
    fx = passUntil(fx, "shinobi");
    expect(legalActions(fx.state, A)).toEqual([{ type: "DECLARE", cardIds: [shinobi(6)] }]);
  });

  it("samples two of three discards and never an unused card", () => {
    const fx = graveDigger([spy(6), ba(6), mystic(5)]);
    const sample = viewFor(fx.state, A).self?.recoverSample ?? [];
    expect(sample).toHaveLength(2);
    expect(new Set(sample).size).toBe(2);
    for (const card of sample) expect([spy(6), ba(6), mystic(5)]).toContain(card);
    expect(live(fx.state).zones.discard).toHaveLength(3);
  });
});

describe("T3 recovered Specials wait for their trigger", () => {
  it("keeps Mastermind face down and applies it at reveal", () => {
    let fx = build({
      seats: 4,
      houses: { [A]: lotus(2), [B]: crane(1), [C]: crane(2), [D]: lotus(1) },
      hands: { [A]: [GRAVE] },
      discard: [MASTERMIND, MONK],
      phase: "trickster",
    });
    fx = declare(fx, { [A]: [GRAVE] });
    const [legal] = legalActions(fx.state, A);
    expect(legal).toEqual({
      type: "RECOVER",
      options: expect.arrayContaining([
        { cardId: MASTERMIND, modes: ["keep"] },
        { cardId: MONK, modes: ["keep"] },
      ]),
    });
    rejects(fx, A, { type: "RECOVER", cardId: MASTERMIND, mode: "immediate" }, "ILLEGAL_CHOICE");
    fx = submit(fx, A, { type: "RECOVER", cardId: MASTERMIND, mode: "keep" });
    expect(hand(fx.state, A)).toEqual([`${MASTERMIND}:held`]);
    expect(live(fx.state).zones.discard).toEqual([MONK]);
    expectSecrets(fx.state, { [MASTERMIND]: [A], [MONK]: [] });
    fx = passUntil(fx, "shinobi");
    fx = declare(fx);
    const summary = recap(fx.state);
    expect(summary.outcome).toEqual({ kind: "override", house: "lotus", holder: A });
    expect(summary.recipients).toEqual([A, D]);
    expect(live(fx.state).events.find((e) => e.kind === "mastermindRevealed")).toMatchObject({ seatId: A, cardId: MASTERMIND });
  });

  it.each([MONK, MARTYR])("keeps %s and offers it at the next lethal attempt", (reaction) => {
    let fx = build({ seats: 4, hands: { [A]: [GRAVE], [B]: [ba(1)] }, discard: [reaction, spy(6)], phase: "trickster" });
    fx = declare(fx, { [A]: [GRAVE] });
    fx = submit(fx, A, { type: "RECOVER", cardId: reaction, mode: "keep" });
    expect(live(fx.state).zones.discard).toEqual([spy(6)]);
    expectSecrets(fx.state, { [reaction]: [A] });
    fx = declare(fx, { [B]: [ba(1)] });
    fx = submit(fx, B, { type: "TARGET", seatId: A });
    expect(legalActions(fx.state, A)).toEqual([{ type: "REACT", cardIds: [reaction] }]);
    fx = submit(fx, A, { type: "REACT", react: "card", cardId: reaction });
    const s = live(fx.state);
    expect(s.zones.alive[reaction === MONK ? B : A]).toBe(false);
    expect(s.zones.alive[reaction === MONK ? A : B]).toBe(true);
  });
});

describe("T4 Troublemaker", () => {
  function troublemaker() {
    const fx = build({ seats: 4, houses: { [B]: lotus(1) }, hands: { [A]: [TROUBLE], [C]: [ba(2)] }, phase: "trickster" });
    const next = submit(declare(fx, { [A]: [TROUBLE] }), A, { type: "TARGET", seatId: B });
    expect(legalActions(next.state, A)).toEqual([{ type: "EXPOSE" }]);
    expect(live(next.state).observations.at(-1)).toMatchObject({ observer: A, subject: B, houseId: lotus(1) });
    return next;
  }

  it("keeps a declined inspection private", () => {
    const fx = submit(troublemaker(), A, { type: "EXPOSE", yes: false });
    expect(eventKinds(fx.state)).not.toContain("houseRevealed");
    for (const view of Object.values(views(fx.state))) expect(view.seats.find((seat) => seat.seatId === B)?.house).toBeNull();
    expectSecrets(fx.state, { [lotus(1)]: [A, B] });
  });

  it("publishes an accepted exposure through death", () => {
    let fx = submit(troublemaker(), A, { type: "EXPOSE", yes: true });
    for (const view of Object.values(views(fx.state))) expect(view.seats.find((seat) => seat.seatId === B)?.house).toBe(lotus(1));
    fx = declare(fx, { [C]: [ba(2)] });
    fx = submit(fx, C, { type: "TARGET", seatId: B });
    fx = submit(fx, B, { type: "REACT", react: "pass" });
    expect(live(fx.state).zones.alive[B]).toBe(false);
    for (const view of Object.values(views(fx.state))) {
      const seat = view.seats.find((entry) => entry.seatId === B);
      expect(seat).toMatchObject({ alive: false, house: lotus(1) });
    }
  });
});

describe("T5 Spirit Merchant", () => {
  it("inspects a 2, swaps an owned 3 for a different 4 without publishing values", () => {
    let fx = build({ seats: 4, hands: { [A]: [MERCHANT] }, tokens: { [A]: [3], [B]: [2, 4] }, phase: "trickster" });
    fx = declare(fx, { [A]: [MERCHANT] });
    const two = tokenOf(fx.state, B, 2);
    const four = tokenOf(fx.state, B, 4);
    const three = tokenOf(fx.state, A, 3);
    const [legal] = legalActions(fx.state, A);
    expect(legal).toEqual({
      type: "INSPECT",
      houseSeatIds: [B, C, D],
      tokens: [{ seatId: B, tokenHandles: live(fx.state).tokens.owned[B].map((t) => t.handle) }],
    });
    fx = submit(fx, A, { type: "INSPECT", seatId: B, item: "token", tokenHandle: two });
    expect(live(fx.state).observations.at(-1)).toMatchObject({ observer: A, kind: "token", subject: B, handle: two, value: 2 });
    expect(legalActions(fx.state, A)).toEqual([{ type: "TRADE", giveHandles: [three], takeHandles: live(fx.state).tokens.owned[B].map((t) => t.handle) }]);
    fx = submit(fx, A, { type: "TRADE", exchange: "swap", giveHandle: three, takeHandle: four });
    expect(points(fx.state, A)).toBe(4);
    expect(points(fx.state, B)).toBe(5);
    expect(live(fx.state).tokens.owned[A]).toHaveLength(1);
    expect(live(fx.state).tokens.owned[B]).toHaveLength(2);
    expect(live(fx.state).tokens.owned[A][0].handle).not.toBe(four);
    expect(live(fx.state).events.find((e) => e.kind === "tokensExchanged")).toEqual(
      expect.objectContaining({ seatIds: [A, B] }),
    );
    for (const [seat, view] of Object.entries(views(fx.state))) {
      expect(view.seats.find((s) => s.seatId === A)?.tokenCount).toBe(1);
      if (seat !== A) expect(JSON.stringify(view).includes('"value"')).toBe(seat === B);
    }
    expect(viewFor(fx.state, A).self?.points).toBe(4);
    expect(viewFor(fx.state, B).self?.points).toBe(5);
  });

  it("rejects a swap when either pile is empty but still allows House inspection", () => {
    const cases: Partial<Record<string, TokenValue[]>>[] = [{ [B]: [2] }, { [A]: [3] }];
    for (const tokens of cases) {
      let fx = build({ seats: 4, hands: { [A]: [MERCHANT] }, tokens, phase: "trickster" });
      fx = declare(fx, { [A]: [MERCHANT] });
      fx = submit(fx, A, { type: "INSPECT", seatId: B, item: "house" });
      expect(legalActions(fx.state, A)).toEqual([{ type: "TRADE", giveHandles: [], takeHandles: [] }]);
      const give = live(fx.state).tokens.owned[A][0]?.handle ?? "t-none";
      const take = live(fx.state).tokens.owned[B][0]?.handle ?? "t-none";
      rejects(fx, A, { type: "TRADE", exchange: "swap", giveHandle: give, takeHandle: take }, "ILLEGAL_CHOICE");
      fx = submit(fx, A, { type: "TRADE", exchange: "none" });
      expect(live(fx.state).phase).toMatchObject({ kind: "declare", night: "blindAssassin" });
    }
  });
});

describe("T6 Thief", () => {
  function thief(locked: string[] = []) {
    let fx = build({
      seats: 4,
      houses: { [A]: crane(1) },
      hands: { [A]: [THIEF] },
      tokens: { [A]: [2, 2], [B]: [4], [C]: [4, 4], [D]: [2, 2, 2] },
      locked,
      phase: "trickster",
    });
    fx = declare(fx, { [A]: [THIEF] });
    return fx;
  }

  it("reveals even when declining and offers only strictly larger piles", () => {
    let fx = thief([A]);
    expect(legalActions(fx.state, A)).toEqual([
      { type: "STEAL", targets: [{ seatId: D, tokenHandles: live(fx.state).tokens.owned[D].map((t) => t.handle) }] },
    ]);
    for (const view of Object.values(views(fx.state))) expect(view.seats.find((s) => s.seatId === A)?.house).toBe(crane(1));
    expect(viewFor(fx.state, A).self?.house).toEqual({ covered: false, houseId: crane(1) });
    rejects(fx, A, { type: "STEAL", steal: "take", seatId: C, tokenHandle: live(fx.state).tokens.owned[C][0].handle }, "ILLEGAL_CHOICE");
    fx = submit(fx, A, { type: "STEAL", steal: "none" });
    expect(points(fx.state, A)).toBe(4);
    expect(eventKinds(fx.state)).toContain("houseRevealed");
  });

  it("moves one face-down token and updates both private totals", () => {
    let fx = thief();
    fx = submit(fx, A, { type: "STEAL", steal: "take", seatId: D, tokenHandle: live(fx.state).tokens.owned[D][1].handle });
    expect(points(fx.state, A)).toBe(6);
    expect(points(fx.state, D)).toBe(4);
    expect(viewFor(fx.state, A).self?.tokens).toHaveLength(3);
    expect(viewFor(fx.state, D).self?.points).toBe(4);
    expect(live(fx.state).events.find((e) => e.kind === "tokenMoved")).toMatchObject({ from: D, to: A, cause: "steal" });
  });
});

describe("K1 Judge kills directly", () => {
  it("kills a target holding both reactions with no prompt or Martyr award", () => {
    let fx = build({ seats: 4, hands: { [A]: [JUDGE], [B]: [MONK, MARTYR] }, phase: "trickster" });
    fx = declare(fx, { [A]: [JUDGE] });
    expect(eventKinds(fx.state)).toContain("houseRevealed");
    expect(legalActions(fx.state, A)).toEqual([{ type: "TARGET", seatIds: [A, B, C, D] }]);
    fx = submit(fx, A, { type: "TARGET", seatId: B });
    const s = live(fx.state);
    expect(s.zones.alive[B]).toBe(false);
    expect(s.tokens.owned[B]).toEqual([]);
    expect(hand(fx.state, B)).toEqual([`${MONK}:held`, `${MARTYR}:held`]);
    expect(eventKinds(fx.state)).not.toContain("reaction");
    expect(s.stats[A].eliminations).toBe(1);
    expect(s.phase).toMatchObject({ kind: "declare", night: "blindAssassin" });
    expect(actors(fx.state)).toEqual([A, C, D]);
  });
});

describe("K2 Shinobi declines", () => {
  it("inspects privately and kills nobody", () => {
    let fx = build({ seats: 4, houses: { [B]: lotus(2) }, hands: { [A]: [shinobi(1)], [B]: [MONK] }, phase: "shinobi" });
    fx = declare(fx, { [A]: [shinobi(1)] });
    fx = submit(fx, A, { type: "TARGET", seatId: B });
    expect(legalActions(fx.state, A)).toEqual([{ type: "STRIKE" }]);
    expectSecrets(fx.state, { [lotus(2)]: [A, B] });
    fx = submit(fx, A, { type: "STRIKE", yes: false });
    expect(eventKinds(fx.state)).not.toContain("attempt");
    expect(eventKinds(fx.state)).not.toContain("died");
    expect(live(fx.state).phase.kind).toBe("recap");
  });
});

describe("K3 Blind Assassin against Mirror Monk", () => {
  function attack() {
    let fx = build({ seats: 4, hands: { [A]: [ba(2), ba(5)], [B]: [MONK] }, phase: "blindAssassin" });
    fx = declare(fx, { [A]: [ba(2), ba(5)] });
    fx = submit(fx, A, { type: "TARGET", seatId: B });
    expect(actors(fx.state)).toEqual([B]);
    expect(legalActions(fx.state, B)).toEqual([{ type: "REACT", cardIds: [MONK] }]);
    for (const seat of [A, C, D]) expect(viewFor(fx.state, seat).prompt).toEqual({ kind: "reaction", attacker: A, target: B, cardId: ba(2) });
    return fx;
  }

  it("reflects: only the attacker dies, the later attack is cancelled and the reflector is credited once", () => {
    const fx = submit(attack(), B, { type: "REACT", react: "card", cardId: MONK });
    const s = live(fx.state);
    expect(s.zones.alive).toEqual({ [A]: false, [B]: true, [C]: true, [D]: true });
    expect(s.zones.table.find((c) => c.cardId === ba(5))?.status).toBe("cancelled");
    expect(s.stats[B].eliminations).toBe(1);
    expect(s.stats[A].eliminations).toBe(0);
    expect(s.events.filter((e) => e.kind === "died")).toEqual([expect.objectContaining({ seatId: A, by: B })]);
    expect(s.phase).toMatchObject({ kind: "declare", night: "shinobi" });
    expect(actors(fx.state)).toEqual([B, C, D]);
  });

  it("on pass only the target dies and the later attack proceeds", () => {
    const fx = submit(attack(), B, { type: "REACT", react: "pass" });
    const s = live(fx.state);
    expect(s.zones.alive).toEqual({ [A]: true, [B]: false, [C]: true, [D]: true });
    expect(hand(fx.state, B)).toEqual([`${MONK}:held`]);
    expect(prompt(fx.state)).toEqual({ kind: "waiting", seatId: A, cardId: ba(5) });
    expect(legalActions(fx.state, A)).toEqual([{ type: "TARGET", seatIds: [A, C, D] }]);
  });
});

describe("K4 Martyr", () => {
  it("draws immediately, dies, and still receives the winning House award", () => {
    let fx = build({
      seats: 4,
      houses: { [A]: crane(2), [B]: lotus(2), [C]: lotus(1), [D]: crane(1) },
      hands: { [A]: [ba(1)], [B]: [MARTYR, MONK], [C]: [ba(2)] },
      phase: "blindAssassin",
    });
    fx = declare(fx, { [A]: [ba(1)], [C]: [ba(2)] });
    fx = submit(fx, A, { type: "TARGET", seatId: B });
    expect(legalActions(fx.state, B)).toEqual([{ type: "REACT", cardIds: [MARTYR, MONK] }]);
    const reactStep = live(fx.state).step.id;
    fx = submit(fx, B, { type: "REACT", react: "card", cardId: MARTYR });
    expect(live(fx.state).tokens.owned[B]).toHaveLength(1);
    expect(live(fx.state).zones.alive[A]).toBe(true);
    expect(live(fx.state).zones.alive[B]).toBe(false);
    expect(hand(fx.state, B)).toEqual([`${MONK}:held`]);
    expect(() =>
      apply(fx.state, B, { stepId: reactStep, choice: { type: "REACT", react: "card", cardId: MONK } }, fx.entropy),
    ).toThrow(GameRuleError);
    expect(live(fx.state).stats[A].eliminations).toBe(1);
    fx = submit(fx, C, { type: "TARGET", seatId: D });
    fx = submit(fx, D, { type: "REACT", react: "pass" });
    fx = declare(fx);
    const summary = recap(fx.state);
    expect(summary.outcome).toEqual({ kind: "house", house: "lotus" });
    expect(summary.recipients).toEqual([B, C]);
    expect(live(fx.state).tokens.owned[B]).toHaveLength(2);
    expect(viewFor(fx.state, B).self?.reward).toHaveLength(1);
  });

  it("gives no elimination credit for a self-strike Martyr", () => {
    let fx = build({ seats: 4, hands: { [C]: [shinobi(2), MARTYR] }, phase: "shinobi" });
    fx = declare(fx, { [C]: [shinobi(2)] });
    fx = submit(fx, C, { type: "TARGET", seatId: C });
    fx = submit(fx, C, { type: "STRIKE", yes: true });
    expect(actors(fx.state)).toEqual([C]);
    fx = submit(fx, C, { type: "REACT", react: "card", cardId: MARTYR });
    const s = live(fx.state);
    expect(s.zones.alive[C]).toBe(false);
    expect(s.stats[C].eliminations).toBe(0);
    expect(s.events.filter((e) => e.kind === "died")).toEqual([expect.objectContaining({ seatId: C, by: C })]);
  });

  it("kills a self-reflecting seat exactly once", () => {
    let fx = build({ seats: 4, hands: { [C]: [shinobi(2), MONK] }, phase: "shinobi" });
    fx = declare(fx, { [C]: [shinobi(2)] });
    fx = submit(fx, C, { type: "TARGET", seatId: C });
    fx = submit(fx, C, { type: "STRIKE", yes: true });
    fx = submit(fx, C, { type: "REACT", react: "card", cardId: MONK });
    const s = live(fx.state);
    expect(s.zones.deaths).toEqual([C]);
    expect(s.stats[C].eliminations).toBe(0);
  });
});

describe("K5 dead actors are skipped and an empty table reaches recap", () => {
  function massacre(tokens: Record<string, (2 | 3 | 4)[]> = {}) {
    let fx = build({
      seats: 4,
      hands: { [A]: [ba(1)], [B]: [ba(4)], [C]: [ba(2)], [D]: [ba(3), ba(6), shinobi(1)] },
      tokens,
      phase: "blindAssassin",
    });
    fx = declare(fx, { [A]: [ba(1)], [B]: [ba(4)], [C]: [ba(2)], [D]: [ba(3), ba(6)] });
    fx = submit(fx, A, { type: "TARGET", seatId: B });
    fx = submit(fx, B, { type: "REACT", react: "pass" });
    expect(live(fx.state).zones.queue).toEqual([ba(3), ba(6)]);
    expect(live(fx.state).zones.table.find((c) => c.cardId === ba(4))?.status).toBe("cancelled");
    fx = submit(fx, C, { type: "TARGET", seatId: A });
    fx = submit(fx, A, { type: "REACT", react: "pass" });
    fx = submit(fx, D, { type: "TARGET", seatId: C });
    fx = submit(fx, C, { type: "REACT", react: "pass" });
    fx = submit(fx, D, { type: "TARGET", seatId: D });
    return submit(fx, D, { type: "REACT", react: "pass" });
  }

  it("ends the night early with no survivor awards and asks every participant to continue", () => {
    const fx = massacre();
    const s = live(fx.state);
    expect(s.zones.deaths).toEqual([B, A, C, D]);
    expect(eventKinds(fx.state)).toContain("nightEnded");
    expect(s.events.find((e) => e.kind === "nightEnded")).toMatchObject({ early: true });
    expect(s.events.some((e) => e.kind === "declarationsRevealed" && e.night === "shinobi")).toBe(false);
    expect(hand(fx.state, D)).toEqual([`${shinobi(1)}:held`]);
    expect(recap(fx.state)).toMatchObject({ outcome: { kind: "tie" }, recipients: [], revealed: {} });
    expect(s.phase.kind).toBe("recap");
    expect(actors(fx.state)).toEqual([A, B, C, D]);
    for (const view of Object.values(views(fx.state))) {
      expect(view.prompt).toEqual({ kind: "barrier", barrier: "recap", submitted: 0, required: 4 });
      for (const seat of view.seats) expect(seat.house).toBeNull();
    }
    expect(s.stats[D]).toEqual({ rounds: 1, survived: 0, eliminations: 1 });
  });

  it("finishes instead of recapping when someone already qualifies", () => {
    const fx = massacre({ [C]: [4, 4, 2] });
    expect(fx.state.status).toBe("completed");
    if (fx.state.status !== "completed") return;
    expect(fx.state.standings.filter((s) => s.won).map((s) => s.seatId)).toEqual([C]);
    expect(legalActions(fx.state, C)).toEqual([]);
  });
});

describe("S1 rank comparison", () => {
  it("Lotus [1,3] beats Crane [1,4] and dead Lotus members draw", () => {
    const houses = {
      [A]: crane(1), [B]: crane(2), [C]: crane(3), [D]: crane(4),
      [E]: lotus(1), [F]: lotus(2), [G]: lotus(3), [H]: lotus(4),
    };
    const fx = build({ seats: 8, houses, dead: [B, C, F, H], phase: "reveal" });
    const summary = recap(fx.state);
    expect(summary.outcome).toEqual({ kind: "house", house: "lotus" });
    expect(summary.recipients).toEqual([E, F, G, H]);
    for (const seat of [E, F, G, H]) expect(live(fx.state).tokens.owned[seat]).toHaveLength(1);
    for (const seat of [A, B, C, D]) expect(live(fx.state).tokens.owned[seat]).toHaveLength(0);
    expect(summary.revealed).toEqual({ [A]: crane(1), [D]: crane(4), [E]: lotus(1), [G]: lotus(3) });
  });

  it("[1] loses to [1,5]", () => {
    const seats = seatList(10);
    const houses = Object.fromEntries(seats.map((seat, i) => [seat, i < 5 ? crane(i + 1) : lotus(i - 4)]));
    const fx = build({ seats: 10, houses, dead: [seats[1], seats[2], seats[3], seats[4], seats[6], seats[7], seats[8]], phase: "reveal" });
    expect(recap(fx.state)).toMatchObject({ outcome: { kind: "house", house: "lotus" }, recipients: seats.slice(5) });
  });
});

describe("S2 total ties", () => {
  const houses = { [A]: crane(1), [B]: crane(2), [C]: lotus(1), [D]: lotus(2), [E]: RONIN };

  it("[2] vs [2] with Ronin alive awards each survivor once", () => {
    const fx = build({ seats: 5, houses, dead: [A, C], phase: "reveal" });
    expect(recap(fx.state)).toMatchObject({ outcome: { kind: "tie" }, recipients: [B, D, E] });
    for (const seat of [A, C]) expect(live(fx.state).tokens.owned[seat]).toHaveLength(0);
  });

  it("empty arrays with Ronin alive award only the Ronin", () => {
    const fx = build({ seats: 5, houses, dead: [A, B, C, D], phase: "reveal" });
    expect(recap(fx.state)).toMatchObject({ outcome: { kind: "tie" }, recipients: [E] });
  });
});

describe("S3 Mastermind override", () => {
  const houses = { [A]: crane(1), [B]: crane(2), [C]: lotus(1), [D]: lotus(2), [E]: RONIN };

  it.each([
    ["lotus", D, [C], [C, D, E]],
    ["crane", B, [A], [A, B, E]],
  ] as const)("a living %s Mastermind with a losing House wins with the Ronin", (house, holder, dead, recipients) => {
    const fx = build({ seats: 5, houses, hands: { [holder]: [MASTERMIND] }, dead: [...dead], phase: "reveal" });
    const summary = recap(fx.state);
    expect(summary).toMatchObject({ outcome: { kind: "override", house, holder }, recipients, mastermind: holder });
    for (const view of Object.values(views(fx.state))) {
      expect(view.table).toContainEqual({ cardId: MASTERMIND, seatId: holder, status: "flipped" });
    }
  });

  it("a Ronin Mastermind gives only the Ronin a token", () => {
    const fx = build({ seats: 5, houses, hands: { [E]: [MASTERMIND] }, phase: "reveal" });
    expect(recap(fx.state)).toMatchObject({ outcome: { kind: "override", house: "ronin", holder: E }, recipients: [E] });
  });

  it.each([
    [D, [C, D], "crane", [A, B, E]],
    [B, [A, B], "lotus", [C, D, E]],
  ] as const)("a dead Mastermind (%s) has no effect", (holder, dead, house, recipients) => {
    const fx = build({ seats: 5, houses, hands: { [holder]: [MASTERMIND] }, dead: [...dead], phase: "reveal" });
    expect(recap(fx.state)).toMatchObject({ outcome: { kind: "house", house }, recipients, mastermind: null });
    expect(hand(fx.state, holder)).toEqual([`${MASTERMIND}:held`]);
    expectSecrets(fx.state, { [MASTERMIND]: [holder] });
  });
});

describe("S4 victory only after all awards", () => {
  it("does not finish when a Thief reaches 10 mid-round; 11 after awards wins alone", () => {
    let fx = build({
      seats: 4,
      houses: { [A]: lotus(2), [B]: crane(1), [C]: lotus(1), [D]: crane(2) },
      hands: { [A]: [THIEF] },
      tokens: { [A]: [4, 4], [B]: [4, 4], [D]: [2, 2, 2] },
      dead: [C],
      stackTop: [3, 2],
      phase: "trickster",
    });
    fx = declare(fx, { [A]: [THIEF] });
    fx = submit(fx, A, { type: "STEAL", steal: "take", seatId: D, tokenHandle: live(fx.state).tokens.owned[D][0].handle });
    expect(points(fx.state, A)).toBe(10);
    expect(fx.state.status).toBe("live");
    expect(live(fx.state).phase).toMatchObject({ kind: "declare", night: "blindAssassin" });
    fx = passUntil(fx, "shinobi");
    fx = declare(fx);
    expect(fx.state.status).toBe("completed");
    if (fx.state.status !== "completed") return;
    const byId = Object.fromEntries(fx.state.standings.map((s) => [s.seatId, s]));
    expect(byId[B]).toMatchObject({ points: 11, won: true, place: 1 });
    expect(byId[A]).toMatchObject({ points: 10, won: false, place: 2 });
    expect(byId[D]).toMatchObject({ points: 6, won: false, place: 3 });
    expect(byId[C]).toMatchObject({ points: 0, won: false, place: 4, survived: 0, rounds: 1 });
    expect("zones" in fx.state).toBe(false);
    expect(JSON.stringify(fx.state).includes("observations")).toBe(false);
    expect(JSON.stringify(fx.state).includes("entropy")).toBe(false);
  });

  it("shares a win at 11 with shared places", () => {
    const fx = build({
      seats: 4,
      houses: { [A]: crane(1), [B]: lotus(1), [C]: crane(2), [D]: lotus(2) },
      tokens: { [A]: [4, 4], [B]: [3, 3], [C]: [4, 4] },
      dead: [B, D],
      stackTop: [3, 3],
      phase: "reveal",
    });
    expect(fx.state.status).toBe("completed");
    if (fx.state.status !== "completed") return;
    expect(fx.state.standings.map((s) => [s.seatId, s.points, s.place, s.won])).toEqual([
      [A, 11, 1, true],
      [B, 6, 3, false],
      [C, 11, 1, true],
      [D, 0, 4, false],
    ]);
  });

  it("continues at a maximum of 9", () => {
    const fx = build({
      seats: 4,
      houses: { [A]: crane(1), [B]: lotus(1), [C]: crane(2), [D]: lotus(2) },
      tokens: { [A]: [3, 3] },
      dead: [B, D],
      stackTop: [3, 2],
      phase: "reveal",
    });
    expect(points(fx.state, A)).toBe(9);
    expect(live(fx.state).phase.kind).toBe("recap");
  });
});

describe("S5 reserve policy", () => {
  it("draws the last active token, then shuffled spares, then a uniquely identified batch", () => {
    const fx = build({ seats: 8, stackSize: 1, phase: "reveal" });
    const s = live(fx.state);
    const summary = recap(fx.state);
    expect(summary.outcome).toEqual({ kind: "tie" });
    expect(summary.recipients).toEqual(seatList(8));
    expect(s.diagnostics.reserve).toEqual([
      { round: 1, kind: "spares", id: "spares" },
      { round: 1, kind: "batch", id: "reserve-1" },
    ]);
    const drawn = seatList(8).flatMap((seat) => s.tokens.owned[seat].map((t) => t.tokenId));
    expect(new Set(drawn).size).toBe(8);
    expect(drawn.filter((id) => id.startsWith("honor-spare-"))).toHaveLength(5);
    expect(drawn.filter((id) => id.startsWith("honor-reserve-1-"))).toHaveLength(2);
    expect(drawn.filter((id) => /^honor-\d+$/.test(id))).toHaveLength(1);
    expect(s.tokens.stack).toHaveLength(3);
    expect(s.tokens.batches).toEqual(["reserve-1"]);
    expect(invariantViolations(fx.state)).toEqual([]);
  });
});

describe("S6 next round", () => {
  it("resets cards, life, locks and observations and preserves balances", () => {
    let fx = build({
      seats: 4,
      hands: { [A]: [spy(1)], [B]: [SHAPESHIFTER], [C]: [ba(1)] },
      tokens: { [A]: [2], [D]: [3] },
    });
    fx = declare(fx, { [A]: [spy(1)] });
    fx = submit(fx, A, { type: "TARGET", seatId: B });
    fx = passUntil(fx, "trickster");
    fx = declare(fx, { [B]: [SHAPESHIFTER] });
    fx = submit(fx, B, { type: "PAIR", seatIds: [C, D] });
    fx = submit(fx, B, { type: "SWAP", yes: true });
    fx = declare(fx, { [C]: [ba(1)] });
    fx = submit(fx, C, { type: "TARGET", seatId: A });
    fx = submit(fx, A, { type: "REACT", react: "pass" });
    fx = declare(fx);
    const atRecap = live(fx.state);
    expect(atRecap.phase.kind).toBe("recap");
    const balances = Object.fromEntries(atRecap.zones.ring.map((seat) => [seat, atRecap.tokens.owned[seat].map((t) => t.tokenId).sort()]));
    expect(actors(fx.state)).toEqual([A, B, C, D]);
    for (const seat of [A, B, C]) fx = submit(fx, seat, { type: "CONTINUE" });
    expect(live(fx.state).phase.kind).toBe("recap");
    fx = submit(fx, D, { type: "CONTINUE" });
    const s = live(fx.state);
    expect(s.round).toBe(2);
    expect(s.phase).toMatchObject({ kind: "draft", pick: 1 });
    expect([...s.zones.unused, ...Object.values(s.zones.packets).flat()].sort()).toEqual([...ALL_NINJA_IDS].sort());
    expect(Object.values(s.zones.alive).every(Boolean)).toBe(true);
    expect(s.zones.locked).toEqual([]);
    expect(Object.values(s.zones.publicHouse).every((house) => house === null)).toBe(true);
    expect(s.observations.map((o) => [o.observer, o.source])).toEqual([[A, "deal"], [B, "deal"], [C, "deal"], [D, "deal"]]);
    for (const seat of s.zones.ring) expect(s.tokens.owned[seat].map((t) => t.tokenId).sort()).toEqual(balances[seat]);
    expect(s.checkpoint.owned).toEqual(Object.fromEntries(s.zones.ring.map((seat) => [seat, s.tokens.owned[seat].map((t) => t.tokenId)])));
    expect(s.events.map((e) => e.kind)).toEqual(["roundStarted"]);
    expect(s.stats[A]).toEqual({ rounds: 1, survived: 0, eliminations: 0 });
    expect(s.stats[C]).toEqual({ rounds: 1, survived: 1, eliminations: 1 });
    for (const view of Object.values(views(fx.state))) {
      expect(view.self?.observations).toHaveLength(1);
      expect(view.self?.house.covered).toBe(false);
      expect(view.seats.every((seat) => seat.alive && seat.house === null)).toBe(true);
    }
  });
});
