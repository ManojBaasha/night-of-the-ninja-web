import { describe, expect, it } from "vitest";
import { apply, legalActions, viewFor, type TokenValue } from "@/game";
import { MONK, SHAPESHIFTER, GRAVE, TROUBLE, ba, crane, lotus, mystic, spy } from "./cards";
import {
  A,
  B,
  C,
  D,
  E,
  build,
  declare,
  expectOnlyAuthorizedDiffer,
  expectSecrets,
  fixtureEntropy,
  live,
  passUntil,
  submit,
  views,
  type Fixture,
} from "./fixtures";

// P1–P4 and P7 from docs/security-and-privacy-tests.md against the pure
// projection. Paired worlds differ in one hidden fact with the same public
// history, random stream and opaque handles.

describe("P1 hidden House, hand or Honor value", () => {
  function world(change: { swapHouses?: boolean; handA?: string[]; tokenA?: TokenValue }) {
    return build({
      seats: 5,
      houses: change.swapHouses
        ? { [A]: lotus(1), [B]: crane(1), [C]: crane(2), [D]: lotus(2) }
        : { [A]: crane(1), [B]: lotus(1), [C]: crane(2), [D]: lotus(2) },
      hands: { [A]: change.handA ?? [spy(3), mystic(2)], [B]: [spy(5)] },
      tokens: { [A]: [change.tokenA ?? 2], [B]: [3] },
      dead: [C],
    });
  }

  it("changes only the owner's view for a hidden House, including dead viewers", () => {
    const base = world({});
    const swapped = world({ swapHouses: true });
    expectOnlyAuthorizedDiffer(views(base.state), views(swapped.state), [A, B]);
    expectSecrets(base.state, { [crane(1)]: [A], [lotus(1)]: [B], [crane(2)]: [C], [lotus(2)]: [D] });
  });

  it("changes only the owner's view for a hidden hand card", () => {
    const base = world({});
    const changed = world({ handA: [spy(3), mystic(4)] });
    expectOnlyAuthorizedDiffer(views(base.state), views(changed.state), [A]);
    const later = (fx: Fixture) => declare(fx);
    expectOnlyAuthorizedDiffer(views(later(base).state), views(later(changed).state), [A]);
  });

  it("changes only the owner's view for an Honor value with the same count and handles", () => {
    const base = world({});
    const changed = world({ tokenA: 4 });
    expectOnlyAuthorizedDiffer(views(base.state), views(changed.state), [A]);
    expect(viewFor(base.state, B).seats.find((s) => s.seatId === A)).toEqual(
      viewFor(changed.state, B).seats.find((s) => s.seatId === A),
    );
    for (const seat of [B, C, D, E]) expect(JSON.stringify(viewFor(base.state, seat)).includes('"value":2')).toBe(false);
  });
});

describe("P2 Shapeshifter swap versus keep", () => {
  function pairing() {
    let fx = build({
      seats: 4,
      houses: { [A]: crane(2), [B]: crane(1), [C]: lotus(1), [D]: lotus(2) },
      hands: { [A]: [spy(1)], [D]: [SHAPESHIFTER] },
    });
    fx = declare(fx, { [A]: [spy(1)] });
    fx = submit(fx, A, { type: "TARGET", seatId: B });
    fx = passUntil(fx, "trickster");
    fx = declare(fx, { [D]: [SHAPESHIFTER] });
    return submit(fx, D, { type: "PAIR", seatIds: [B, C] });
  }

  it("locks both targets in both runs and shows the swap bit only to the actor", () => {
    const swapped = submit(pairing(), D, { type: "SWAP", yes: true });
    const kept = submit(pairing(), D, { type: "SWAP", yes: false });
    expectOnlyAuthorizedDiffer(views(swapped.state), views(kept.state), [D]);
    for (const fx of [swapped, kept]) {
      expect(viewFor(fx.state, B).self?.house).toEqual({ covered: true });
      expect(viewFor(fx.state, C).self?.house).toEqual({ covered: true });
      expect(viewFor(fx.state, A).self?.observations.at(-1)).toMatchObject({ subject: B, houseId: crane(1) });
      expect(viewFor(fx.state, B).self?.observations).toEqual([expect.objectContaining({ source: "deal", houseId: crane(1) })]);
    }
    // Continue identically: later public steps stay equal for non-actors.
    const after = (fx: Fixture) => declare(fx);
    expectOnlyAuthorizedDiffer(views(after(swapped).state), views(after(kept).state), [D]);
  });
});

describe("P3 Mystic sample and Grave Digger selection", () => {
  it("shows a different Mystic sample only to the actor", () => {
    let fx = build({ seats: 4, hands: { [A]: [mystic(1)], [B]: [spy(2), ba(3)] }, phase: "spy" });
    fx = declare(fx);
    fx = declare(fx, { [A]: [mystic(1)] });
    const cursor = live(fx.state).entropy.cursor;
    const run = (word: number) => {
      const entropy = fixtureEntropy("fixture-4", { [cursor]: word });
      return apply(fx.state, A, { stepId: live(fx.state).step.id, choice: { type: "TARGET", seatId: B } }, entropy);
    };
    expectOnlyAuthorizedDiffer(views(run(0)), views(run(1)), [A]);
  });

  function digger(word?: number) {
    let fx = build({ seats: 4, hands: { [A]: [GRAVE] }, discard: [spy(6), ba(6), mystic(5)], phase: "trickster" });
    for (const seat of [B, C, D]) fx = submit(fx, seat, { type: "DECLARE", cardIds: [] });
    const cursor = live(fx.state).entropy.cursor;
    const entropy = word === undefined ? fx.entropy : fixtureEntropy("fixture-4", { [cursor]: word });
    const state = apply(fx.state, A, { stepId: live(fx.state).step.id, choice: { type: "DECLARE", cardIds: [GRAVE] } }, entropy);
    return { state, entropy };
  }

  it("shows a different sampled discard pair only to the actor", () => {
    const left = digger(0);
    const right = digger(1);
    expect(viewFor(left.state, A).self?.recoverSample).not.toEqual(viewFor(right.state, A).self?.recoverSample);
    expectOnlyAuthorizedDiffer(views(left.state), views(right.state), [A]);
  });

  it("keeps the chosen card private when kept", () => {
    const base = digger(0);
    const sample = viewFor(base.state, A).self?.recoverSample ?? [];
    const pick = (cardId: string) => submit(base, A, { type: "RECOVER", cardId, mode: "keep" });
    expectOnlyAuthorizedDiffer(views(pick(sample[0]).state), views(pick(sample[1]).state), [A]);
  });
});

describe("P4 eligible versus ineligible", () => {
  it("shows the same declaration barrier with no auto-pass", () => {
    const eligible = build({ seats: 4, hands: { [B]: [spy(4)] } });
    const ineligible = build({ seats: 4, hands: { [B]: [mystic(4)] } });
    expectOnlyAuthorizedDiffer(views(eligible.state), views(ineligible.state), [B]);
    expect(legalActions(ineligible.state, B)).toEqual([{ type: "DECLARE", cardIds: [] }]);
    const othersPass = (fx: Fixture) => {
      let next = fx;
      for (const seat of [A, C, D]) next = submit(next, seat, { type: "DECLARE", cardIds: [] });
      return next;
    };
    const waitingE = othersPass(eligible);
    const waitingI = othersPass(ineligible);
    expect(viewFor(waitingI.state, A).prompt).toEqual({ kind: "barrier", barrier: "declare", submitted: 3, required: 4 });
    expect(legalActions(waitingI.state, B)).toHaveLength(1);
    expectOnlyAuthorizedDiffer(views(waitingE.state), views(waitingI.state), [B]);
    const passed = (fx: Fixture) => submit(fx, B, { type: "DECLARE", cardIds: [] });
    expectOnlyAuthorizedDiffer(views(passed(waitingE).state), views(passed(waitingI).state), [B]);
  });

  it("names the reaction target and waits for an explicit response either way", () => {
    const attack = (handB: (string | { cardId: string; status: "expired" })[]) => {
      let fx = build({ seats: 4, hands: { [A]: [ba(1)], [B]: handB }, phase: "blindAssassin" });
      fx = declare(fx, { [A]: [ba(1)] });
      return submit(fx, A, { type: "TARGET", seatId: B });
    };
    const withMonk = attack([MONK]);
    const without = attack([{ cardId: mystic(6), status: "expired" }]);
    expectOnlyAuthorizedDiffer(views(withMonk.state), views(without.state), [B]);
    for (const seat of [A, C, D]) {
      expect(viewFor(without.state, seat).prompt).toEqual({ kind: "reaction", attacker: A, target: B, cardId: ba(1) });
      expect(legalActions(without.state, seat)).toEqual([]);
    }
    expect(legalActions(without.state, B)).toEqual([{ type: "REACT", cardIds: [] }]);
    expect(legalActions(withMonk.state, B)).toEqual([{ type: "REACT", cardIds: [MONK] }]);
  });
});

describe("P7 public reveal, concealed death and redeal", () => {
  it("retains a public fact through death, keeps a concealed House hidden and clears at the new deal", () => {
    let fx = build({
      seats: 4,
      houses: { [A]: crane(1), [B]: lotus(1), [C]: crane(2), [D]: lotus(2) },
      hands: { [A]: [TROUBLE], [C]: [ba(1), ba(3)] },
      phase: "trickster",
    });
    fx = declare(fx, { [A]: [TROUBLE] });
    fx = submit(fx, A, { type: "TARGET", seatId: B });
    fx = submit(fx, A, { type: "EXPOSE", yes: true });
    fx = declare(fx, { [C]: [ba(1), ba(3)] });
    fx = submit(fx, C, { type: "TARGET", seatId: B });
    fx = submit(fx, B, { type: "REACT", react: "pass" });
    fx = submit(fx, C, { type: "TARGET", seatId: D });
    fx = submit(fx, D, { type: "REACT", react: "pass" });
    for (const view of Object.values(views(fx.state))) {
      expect(view.seats.find((s) => s.seatId === B)).toMatchObject({ alive: false, house: lotus(1) });
      expect(view.seats.find((s) => s.seatId === D)).toMatchObject({ alive: false, house: null });
    }
    expectSecrets(fx.state, { [lotus(2)]: [D], [crane(2)]: [C] });
    fx = declare(fx);
    expect(live(fx.state).phase.kind).toBe("recap");
    expectSecrets(fx.state, { [lotus(2)]: [D], [lotus(1)]: [A, B, C, D] });
    for (const view of Object.values(views(fx.state))) {
      expect(view.recap?.revealed).toEqual({ [A]: crane(1), [C]: crane(2) });
    }
    for (const seat of [A, B, C, D]) fx = submit(fx, seat, { type: "CONTINUE" });
    expect(live(fx.state).round).toBe(2);
    for (const view of Object.values(views(fx.state))) {
      expect(view.seats.every((s) => s.house === null && s.alive)).toBe(true);
      expect(view.self?.observations).toHaveLength(1);
      expect(view.events.map((e) => e.kind)).toEqual(["roundStarted"]);
      expect(view.table).toEqual([]);
    }
  });
});
