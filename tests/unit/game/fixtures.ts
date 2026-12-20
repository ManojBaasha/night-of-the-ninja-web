import { expect } from "vitest";
import {
  ALL_HOUSE_IDS,
  ALL_NINJA_IDS,
  advanceUntilInput,
  apply,
  createHmacEntropy,
  init,
  invariantViolations,
  legalActions,
  preparedHouses,
  viewFor,
  type CardId,
  type Choice,
  type Entropy,
  type HouseId,
  type LiveMatch,
  type MatchState,
  type NightPhase,
  type PlayerView,
  type SeatId,
  type TokenValue,
} from "@/game";
import { makeCtx, renewAllHandles } from "@/game/context";
import { takeCheckpoint } from "@/game/reduce";
import { expectViewerPayloads } from "./helpers";

// Test-only fixtures. Never imported by application code.

export const SEATS = Array.from({ length: 11 }, (_, i) => `seat-${String.fromCharCode(97 + i)}`);
export const [A, B, C, D, E, F, G, H] = SEATS;
export const DEPARTED = "seat-z";

export function seatList(count: number): SeatId[] {
  return SEATS.slice(0, count);
}

// Deterministic HMAC stream with optional overrides at absolute positions,
// for steering a single sample while holding everything else constant.
export function fixtureEntropy(id = "fixture", overrides: Record<number, number> = {}): Entropy {
  const base = createHmacEntropy(id, `key:${id}`);
  return {
    streamId: id,
    word(index: number) {
      return index in overrides ? overrides[index] >>> 0 : base.word(index);
    },
  };
}

export type HandSpec = CardId | { cardId: CardId; status?: "held" | "expired"; recovered?: boolean };

export type FixtureSpec = {
  seats: number;
  houses?: Partial<Record<SeatId, HouseId>>;
  hands?: Partial<Record<SeatId, HandSpec[]>>;
  discard?: CardId[];
  tokens?: Partial<Record<SeatId, TokenValue[]>>;
  // Leave only this many tokens in the active stack. The rest are frozen
  // with a synthetic departed seat so conservation still holds.
  stackSize?: number;
  // Reorder the active stack so the next draws have these values.
  stackTop?: TokenValue[];
  dead?: SeatId[];
  locked?: SeatId[];
  exposed?: SeatId[];
  phase?: NightPhase | "reveal";
  entropy?: Entropy;
  // Return the arranged state before advancing to the next input.
  raw?: boolean;
};

export type Fixture = { state: MatchState; entropy: Entropy };

export function build(spec: FixtureSpec): Fixture {
  const entropy = spec.entropy ?? fixtureEntropy(`fixture-${spec.seats}`);
  const seats = seatList(spec.seats);
  const initial = init(seats, entropy);
  if (initial.status !== "live") throw new Error("fixture init");
  const s: LiveMatch = JSON.parse(JSON.stringify(initial));
  const prepared = preparedHouses(spec.seats);
  const houses: Record<SeatId, HouseId> = {};
  const remaining = [...prepared];
  for (const seat of seats) {
    const wanted = spec.houses?.[seat];
    if (wanted) {
      houses[seat] = wanted;
      remaining.splice(remaining.indexOf(wanted), 1);
    }
  }
  for (const seat of seats) if (!houses[seat]) houses[seat] = remaining.shift() as HouseId;
  const zones = s.zones;
  zones.houses = houses;
  zones.houseBox = ALL_HOUSE_IDS.filter((id) => !Object.values(houses).includes(id));
  zones.packets = Object.fromEntries(seats.map((seat) => [seat, []]));
  zones.hands = Object.fromEntries(
    seats.map((seat) => [
      seat,
      (spec.hands?.[seat] ?? []).map((entry) =>
        typeof entry === "string"
          ? { cardId: entry, status: "held" as const, recovered: false }
          : { cardId: entry.cardId, status: entry.status ?? "held", recovered: entry.recovered ?? false },
      ),
    ]),
  );
  zones.discard = [...(spec.discard ?? [])];
  const placed = new Set([...Object.values(zones.hands).flat().map((card) => card.cardId), ...zones.discard]);
  zones.unused = ALL_NINJA_IDS.filter((id) => !placed.has(id));
  zones.table = [];
  zones.queue = [];
  zones.effects = [];
  zones.alive = Object.fromEntries(seats.map((seat) => [seat, !(spec.dead ?? []).includes(seat)]));
  zones.deaths = [...(spec.dead ?? [])];
  zones.locked = [...(spec.locked ?? [])];
  zones.publicHouse = Object.fromEntries(seats.map((seat) => [seat, (spec.exposed ?? []).includes(seat) ? houses[seat] : null]));
  s.observations = s.observations.filter((entry) => entry.source !== "deal");
  for (const seat of seats) {
    s.observationSeq += 1;
    s.observations.push({ seq: s.observationSeq, observer: seat, source: "deal", kind: "house", subject: seat, houseId: houses[seat] });
  }

  for (const [seat, values] of Object.entries(spec.tokens ?? {})) {
    for (const value of values ?? []) {
      const index = s.tokens.stack.findIndex((id) => s.tokens.values[id] === value);
      const [tokenId] = s.tokens.stack.splice(index, 1);
      s.tokens.owned[seat].push({ tokenId, handle: "" });
    }
  }
  if (spec.stackSize !== undefined) {
    s.seats.push({ seatId: DEPARTED, seatNo: s.seats.length + 1, active: false });
    s.stats[DEPARTED] = { rounds: 0, survived: 0, eliminations: 0 };
    s.tokens.frozen[DEPARTED] = s.tokens.stack.splice(0, s.tokens.stack.length - spec.stackSize);
  }
  for (const [i, value] of (spec.stackTop ?? []).entries()) {
    const index = s.tokens.stack.findIndex((id, at) => at >= i && s.tokens.values[id] === value);
    const [tokenId] = s.tokens.stack.splice(index, 1);
    s.tokens.stack.splice(i, 0, tokenId);
  }
  const ctx = makeCtx(s, entropy);
  renewAllHandles(ctx);
  takeCheckpoint(s);
  if (spec.phase === "reveal") s.phase = { kind: "reveal" };
  else {
    s.phase = {
      kind: "declare",
      night: spec.phase ?? "spy",
      submissions: Object.fromEntries(seats.filter((seat) => zones.alive[seat]).map((seat) => [seat, null])),
    };
  }
  s.step.open = false;
  if (spec.raw) return { state: s, entropy };
  const state = advanceUntilInput(s, entropy);
  expect(invariantViolations(state)).toEqual([]);
  expectViewerPayloads(state);
  return { state, entropy };
}

export function live(state: MatchState): LiveMatch {
  if (state.status !== "live") throw new Error(`expected live state, got ${state.status}`);
  return state;
}

export function submit(fixture: Fixture, seat: SeatId, choice: Choice): Fixture {
  const state = apply(fixture.state, seat, { stepId: live(fixture.state).step.id, choice }, fixture.entropy);
  expect(invariantViolations(state)).toEqual([]);
  expectViewerPayloads(state);
  return { state, entropy: fixture.entropy };
}

// Every pending declaration in ring order, with the given selections.
export function declare(fixture: Fixture, selections: Partial<Record<SeatId, CardId[]>> = {}): Fixture {
  let current = fixture;
  const s = live(current.state);
  if (s.phase.kind !== "declare") throw new Error(`not declaring: ${s.phase.kind}`);
  const pending = s.zones.ring.filter((seat) => s.zones.alive[seat]);
  for (const seat of pending) current = submit(current, seat, { type: "DECLARE", cardIds: selections[seat] ?? [] });
  return current;
}

export function views(state: MatchState): Record<SeatId, PlayerView> {
  return Object.fromEntries(
    state.seats.filter((seat) => seat.active || state.status !== "live").map((seat) => [seat.seatId, viewFor(state, seat.seatId)]),
  );
}

// Seats that would act now according to legalActions.
export function actors(state: MatchState): SeatId[] {
  return state.seats.map((seat) => seat.seatId).filter((seat) => legalActions(state, seat).length > 0);
}

export function hand(state: MatchState, seat: SeatId) {
  return live(state).zones.hands[seat].map((card) => `${card.cardId}:${card.status}`);
}

export function points(state: MatchState, seat: SeatId): number {
  const s = live(state);
  return s.tokens.owned[seat].reduce((sum, token) => sum + s.tokens.values[token.tokenId], 0);
}

export function tokenOf(state: MatchState, seat: SeatId, value: TokenValue): string {
  const s = live(state);
  const token = s.tokens.owned[seat].find((entry) => s.tokens.values[entry.tokenId] === value);
  if (!token) throw new Error(`no ${value} token for ${seat}`);
  return token.handle;
}

export function eventKinds(state: MatchState): string[] {
  return (state.status === "void" ? [] : state.events).map((event) => event.kind);
}

// Unauthorized viewers must see byte-identical payloads; authorized viewers
// must differ (positive control).
export function expectOnlyAuthorizedDiffer(
  left: Record<SeatId, PlayerView>,
  right: Record<SeatId, PlayerView>,
  authorized: SeatId[],
) {
  expect(Object.keys(left).sort()).toEqual(Object.keys(right).sort());
  for (const seat of Object.keys(left)) {
    if (authorized.includes(seat)) expect(JSON.stringify(left[seat]), `${seat} should differ`).not.toBe(JSON.stringify(right[seat]));
    else expect(left[seat], `${seat} must not differ`).toEqual(right[seat]);
  }
}

export function publicPart(view: PlayerView) {
  const { self, viewer, ...rest } = view;
  void self;
  void viewer;
  return rest;
}

// Declare empty for every living seat until the given night phase opens.
export function passUntil(fixture: Fixture, night: NightPhase): Fixture {
  let current = fixture;
  for (;;) {
    const s = live(current.state);
    if (s.phase.kind === "declare" && s.phase.night === night) return current;
    if (s.phase.kind !== "declare") throw new Error(`cannot pass from ${s.phase.kind}`);
    current = declare(current);
  }
}

// Each secret string must appear in exactly the authorized viewers' payloads.
export function expectSecrets(state: MatchState, secrets: Record<string, SeatId[]>) {
  const all = views(state);
  for (const [secret, authorized] of Object.entries(secrets)) {
    for (const [seat, view] of Object.entries(all)) {
      const visible = JSON.stringify(view).includes(`"${secret}"`);
      expect(visible, `${secret} visible to ${seat}`).toBe(authorized.includes(seat));
    }
  }
}
