import { describe, expect, it } from "vitest";
import { legalActions, viewFor, type MatchState } from "@/game";
import { act, build, card, user, watch } from "./fixtures";

const view = (state: MatchState, seat: number) => viewFor(state, user(seat));

describe("P1 hidden allegiance and hand", () => {
  it("changes only the owner's projection", () => {
    const hands = [["bell", "ink", "veil"], ["lantern", "mask", "ember"], ["mirror", "bell", "ink"], ["veil", "veil", "mask"]] as const;
    const a = build({ seats: 4, allegiance: ["lantern", "lantern", "lantern", "moth"], hands: hands.map((h) => [...h]) });
    const b = build({ seats: 4, allegiance: ["lantern", "lantern", "moth", "lantern"], hands: hands.map((h) => [...h]) });
    for (const seat of [0, 1]) expect(view(a, seat)).toEqual(view(b, seat));
    expect(view(a, 2)!.allegiance).not.toBe(view(b, 2)!.allegiance);

    const c = build({ seats: 4, hands: [[...hands[0]], [...hands[1]], ["mirror", "bell", "lantern"], [...hands[3]]] });
    const d = build({ seats: 4, hands: hands.map((h) => [...h]) });
    for (const seat of [0, 1, 3]) expect(view(c, seat)).toEqual(view(d, seat));
    expect(view(c, 2)!.hand).not.toEqual(view(d, 2)!.hand);
  });
});

describe("P2 private readings and trade choices", () => {
  it("shows a Lantern reading only to its actor", () => {
    const world = (moth: number) => watch(build({
      seats: 4, allegiance: [0, 1, 2, 3].map((s) => (s === moth ? "moth" : "lantern")),
      hands: [["lantern"], undefined, undefined, undefined],
    }), { 0: ["lantern", 1] });
    const a = world(1);
    const b = world(3);
    expect(view(a, 2)).toEqual(view(b, 2));
    expect(view(a, 0)!.observations).not.toEqual(view(b, 0)!.observations);
  });

  it("keeps which charms moved private to the trading pair", () => {
    const base = watch(build({ seats: 4, hands: [["mirror", "veil", "ink"], ["bell", "lantern", "mask"], undefined, undefined] }),
      { 0: ["mirror", 1] });
    const a = act(base, 0, { type: "TRADE", give: card(base, 0, "veil"), take: card(base, 1, "bell") });
    const b = act(base, 0, { type: "TRADE", give: card(base, 0, "ink"), take: card(base, 1, "mask") });
    for (const seat of [2, 3]) expect(view(a, seat)).toEqual(view(b, seat));
    for (const seat of [0, 1]) expect(view(a, seat)).not.toEqual(view(b, seat));
  });
});

describe("P3 barrier projections", () => {
  it("exposes only allow-listed fields and no foreign cards or entropy", () => {
    let state = build({ seats: 5 });
    const before = view(state, 0)!;
    expect(Object.keys(before).sort()).toEqual([
      "allegiance", "allies", "confirmed", "events", "hand", "leader", "legal", "myCommit", "myVote", "observations",
      "phase", "players", "progress", "queue", "recap", "round", "rulesVersion", "standings", "waitingFor", "watch", "you",
    ]);
    const text = JSON.stringify(before);
    const foreign = [...state.round.deck, ...state.round.hands.slice(1).flat()];
    for (const id of foreign) expect(text).not.toContain(`"${id}"`);
    expect(text).not.toMatch(/rng|checkpoint|deck|barrier/);

    const option = legalActions(state, user(1));
    if (option?.type !== "COMMIT") throw new Error("Seat 1 should be committing");
    const { card: chosen, targets } = option.options[0];
    state = act(state, 1, { type: "COMMIT", card: chosen, target: targets ? targets[0] : null });
    state = act(state, 2, { type: "COMMIT", card: null, target: null });
    const after = view(state, 0)!;
    expect({ ...after, progress: null, legal: null }).toEqual({ ...before, progress: null, legal: null });
    expect(after.progress).toEqual({ locked: 2, required: 5 });
  });

  it("hides recap allegiances until the round ends", () => {
    const state = build({ seats: 4 });
    for (let seat = 0; seat < 4; seat++) expect(view(state, seat)!.recap).toBeNull();
  });
});
