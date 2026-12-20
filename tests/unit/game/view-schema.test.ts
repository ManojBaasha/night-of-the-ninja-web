import { describe, expect, it } from "vitest";
import { applyAction, initMatch, legalActions, requiredSeats, viewFor, type GameAction } from "@/game";
import { playerViewSchema } from "@/game/view-schema";
import { roomCommandSchema } from "@/lib/rooms";
import { ids } from "./fixtures";

describe("player view boundary schema", () => {
  it.each([4, 7, 11])("accepts every projection across a full %i-seat match", (seats) => {
    let state = initMatch(ids(seats), `schema-${seats}`);
    let steps = 0;
    while (state.phase !== "ended" && steps++ < 5000) {
      for (const player of state.players) expect(playerViewSchema.parse(viewFor(state, player.id))).toBeTruthy();
      const seat = requiredSeats(state)[0];
      const legal = legalActions(state, state.players[seat].id)!;
      const action: GameAction = legal.type === "COMMIT"
        ? (legal.options[steps % 3]
          ? { type: "COMMIT", card: legal.options[steps % 3].card, target: legal.options[steps % 3].targets?.[0] ?? null }
          : { type: "COMMIT", card: null, target: null })
        : legal.type === "TRADE" ? { type: "TRADE", give: legal.give[0], take: legal.take[0] }
          : legal.type === "VOTE" ? { type: "VOTE", target: legal.targets[0] } : { type: "CONTINUE" };
      const result = applyAction(state, state.players[seat].id, action);
      if (!result.ok) throw new Error(result.error);
      state = result.state;
    }
    expect(state.phase).toBe("ended");
    for (const player of state.players) expect(playerViewSchema.parse(viewFor(state, player.id)).standings).not.toBeNull();
  });

  it("rejects unexpected fields such as leaked hands or entropy", () => {
    const view = viewFor(initMatch(ids(4), "leak"), "user-0")!;
    expect(playerViewSchema.safeParse({ ...view, rng: [1, 2, 3, 4] }).success).toBe(false);
    expect(playerViewSchema.safeParse({ ...view, players: view.players.map((p) => ({ ...p, hand: [] })) }).success).toBe(false);
  });
});

describe("room GAME and REOPEN commands", () => {
  const envelope = {
    requestId: "607fbdab-6aef-4aa0-8b9d-e392d5895a7d",
    issuedAt: "2026-12-20T00:00:00.000Z",
    matchId: "507fbdab-6aef-4aa0-8b9d-e392d5895a7d",
    stepId: "407fbdab-6aef-4aa0-8b9d-e392d5895a7d",
    expectedRevision: 3,
    rosterEpoch: 1,
  };

  it("accepts game moves and validates their payloads", () => {
    expect(roomCommandSchema.safeParse({ ...envelope, kind: "GAME", payload: { type: "COMMIT", card: "c05", target: null } }).success).toBe(true);
    expect(roomCommandSchema.safeParse({ ...envelope, kind: "GAME", payload: { type: "CONTINUE" } }).success).toBe(true);
    expect(roomCommandSchema.safeParse({ ...envelope, kind: "REOPEN", payload: {} }).success).toBe(true);
    expect(roomCommandSchema.safeParse({ ...envelope, kind: "GAME", payload: { type: "CONTINUE", actor: "x" } }).success).toBe(false);
    expect(roomCommandSchema.safeParse({ ...envelope, kind: "GAME", payload: { type: "COMMIT", card: "../x", target: null } }).success).toBe(false);
    expect(roomCommandSchema.safeParse({ ...envelope, kind: "REOPEN", payload: { force: true } }).success).toBe(false);
  });
});
