import { expect } from "vitest";
import {
  ALL_NINJA_IDS,
  apply,
  cardSpec,
  createHmacEntropy,
  init,
  legalActions,
  viewFor,
  type Action,
  type Choice,
  type Entropy,
  type LiveMatch,
  type MatchState,
  type PlayerView,
  type SeatId,
} from "@/game";

export const seats = (...ids: string[]): SeatId[] => ids;

export function entropy(label: string): Entropy {
  return createHmacEntropy(label, label);
}

export function live(state: MatchState): LiveMatch {
  if (state.status !== "live") throw new Error(`expected live, got ${state.status}`);
  return state;
}

export function step(state: MatchState): string {
  return live(state).step.id;
}

export function act(state: MatchState, actor: SeatId, choice: Choice, stream: Entropy): MatchState {
  const action: Action = { stepId: step(state), choice };
  return apply(state, actor, action, stream);
}

export function passDeclare(state: MatchState, actor: SeatId, stream: Entropy): MatchState {
  return act(state, actor, { type: "DECLARE", cardIds: [] }, stream);
}

export function declareAllPass(state: MatchState, stream: Entropy, actors?: SeatId[]): MatchState {
  let next = state;
  const pending = actors ?? live(next).zones.ring.filter((seat) => live(next).zones.alive[seat]);
  for (const actor of pending) {
    if (live(next).status !== "live") break;
    const legal = legalActions(next, actor);
    if (!legal.some((entry) => entry.type === "DECLARE")) continue;
    next = passDeclare(next, actor, stream);
  }
  return next;
}

export function continueAll(state: MatchState, stream: Entropy): MatchState {
  let next = state;
  while (next.status === "live" && next.phase.kind === "recap") {
    const phase = next.phase;
    const pending = next.zones.ring.filter((seat) => !phase.confirmed[seat]);
    if (!pending.length) break;
    next = act(next, pending[0], { type: "CONTINUE" }, stream);
  }
  return next;
}

export function dealFresh(count: number, label: string): { state: LiveMatch; stream: Entropy; ring: SeatId[] } {
  const ring = Array.from({ length: count }, (_, i) => `p${i + 1}`);
  const stream = entropy(label);
  const state = live(init(ring, stream));
  return { state, stream, ring };
}

export function ninjaId(kind: string, priority?: number): string {
  const kebab = kind.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  return priority == null ? `ninja-${kebab}` : `ninja-${kebab}-${priority}`;
}

export function allNinjaPresent(state: LiveMatch): string[] {
  const ids = new Set<string>();
  for (const seat of state.zones.ring) {
    for (const id of state.zones.packets[seat] ?? []) ids.add(id);
    for (const card of state.zones.hands[seat] ?? []) ids.add(card.cardId);
  }
  for (const id of state.zones.unused) ids.add(id);
  for (const id of state.zones.discard) ids.add(id);
  for (const card of state.zones.table) ids.add(card.cardId);
  for (const id of state.zones.queue) ids.add(id);
  return [...ids].sort();
}

export function expectAllPhysicalIds(): string[] {
  return [...ALL_NINJA_IDS].sort();
}

export function kind(cardId: string) {
  return cardSpec(cardId).kind;
}

// Keys of canonical state that must never reach any client payload.
const CANONICAL_KEYS = ["entropy", "cursor", "stack", "spares", "unused", "discard", "houseBox", "packets", "checkpoint", "zones"];

function publicJson(view: PlayerView): string {
  const { self, viewer, ...rest } = view;
  void self;
  void viewer;
  return JSON.stringify(rest);
}

// Audits every viewer's projection of one state against the visibility
// contract: identical public payloads, an owner-only private tray that matches
// canonical state, and no other seat's hidden cards, packets, discards or
// Honor values. Returns the views for case-specific assertions.
export function expectViewerPayloads(state: MatchState): Record<SeatId, PlayerView> {
  const viewers = state.seats.filter((seat) => seat.active || state.status !== "live").map((seat) => seat.seatId);
  const views = Object.fromEntries(viewers.map((seat) => [seat, viewFor(state, seat)]));
  const reference = publicJson(views[viewers[0]]);
  for (const key of CANONICAL_KEYS) expect(reference.includes(`"${key}"`), `public payload has ${key}`).toBe(false);
  expect(reference.includes('"value"'), "public payload has an Honor value").toBe(false);

  // Next input and actor list agree with the public prompt; a live state
  // returned to callers always awaits input.
  const prompt = views[viewers[0]].prompt;
  const acting = viewers.filter((seat) => legalActions(state, seat).length > 0);
  if (state.status !== "live") {
    expect(prompt).toBeNull();
    expect(acting).toEqual([]);
  } else if (!prompt) {
    throw new Error("live state returned without a pending input");
  } else if (prompt.kind === "barrier") {
    expect(acting).toHaveLength(prompt.required - prompt.submitted);
    expect(prompt.required).toBe(
      prompt.barrier === "declare" ? state.zones.ring.filter((seat) => state.zones.alive[seat]).length : state.zones.ring.length,
    );
  } else if (prompt.kind === "waiting") {
    expect(acting).toEqual([prompt.seatId]);
  } else {
    expect(acting).toEqual([prompt.target]);
  }

  for (const viewer of viewers) {
    const view = views[viewer];
    expect(view.viewer).toBe(viewer);
    expect(publicJson(view), `public payload differs for ${viewer}`).toBe(reference);
    if (state.status !== "live") {
      expect(view.self).toBeNull();
      continue;
    }
    const zones = state.zones;
    const self = view.self;
    if (!self) throw new Error(`missing private tray for ${viewer}`);
    expect(self.seatId).toBe(viewer);
    expect(self.alive).toBe(zones.alive[viewer]);
    expect(self.hand).toEqual(zones.hands[viewer].map((card) => ({ cardId: card.cardId, status: card.status })));
    expect(self.tokens).toEqual(
      state.tokens.owned[viewer].map((token) => ({ handle: token.handle, value: state.tokens.values[token.tokenId] })),
    );
    expect(self.points).toBe(self.tokens.reduce((sum, token) => sum + token.value, 0));
    expect(self.observations).toEqual(state.observations.filter((entry) => entry.observer === viewer));
    expect(self.legalActions).toEqual(legalActions(state, viewer));
    expect(self.reward).toEqual(
      state.phase.kind === "recap" ? (zones.awards[viewer] ?? []).map((tokenId) => state.tokens.values[tokenId]) : null,
    );
    const exposed = zones.publicHouse[viewer];
    expect(self.house).toEqual(
      exposed
        ? { covered: false, houseId: exposed }
        : zones.locked.includes(viewer)
          ? { covered: true }
          : { covered: false, houseId: zones.houses[viewer] },
    );

    const json = JSON.stringify(view);
    const allowed = new Set<string>([
      ...zones.table.map((card) => card.cardId),
      ...zones.hands[viewer].map((card) => card.cardId),
      ...(zones.packets[viewer] ?? []),
      ...(self.recoverSample ?? []),
      ...self.observations.flatMap((entry) => (entry.kind === "mystic" && entry.cardId ? [entry.cardId] : [])),
    ]);
    const concealed = [
      ...zones.ring.filter((seat) => seat !== viewer).flatMap((seat) => [
        ...zones.hands[seat].map((card) => card.cardId),
        ...(zones.packets[seat] ?? []),
      ]),
      ...zones.discard,
      ...zones.unused,
    ];
    for (const cardId of concealed) {
      if (!allowed.has(cardId)) expect(json.includes(`"${cardId}"`), `${viewer} sees concealed ${cardId}`).toBe(false);
    }
  }
  return views;
}
