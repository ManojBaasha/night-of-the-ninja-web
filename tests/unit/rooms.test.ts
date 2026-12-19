import { describe, expect, it } from "vitest";
import { inviteCodeSchema, parseInvitation, roomCommandSchema } from "@/lib/rooms";

const origin = "http://127.0.0.1:3000";

describe("invite entry", () => {
  it("normalizes a code or same-origin link", () => {
    expect(parseInvitation(" ab9xyz ", origin)).toBe("/join/AB9XYZ");
    expect(parseInvitation(` ${origin}/join/ab9xyz `, origin)).toBe("/join/AB9XYZ");
  });

  it.each(["AB0XYZ", "ABOXYZ", "ABI XYZ", "https://other.invalid/join/AB9XYZ",
    "http://localhost:3000/join/AB9XYZ", `${origin}/join/AB9XYZ#other`, `${origin}/join/AB9XYZ?room=other`,
    "http://user@127.0.0.1:3000/join/AB9XYZ", `${origin}/join/%41B9XYZ`, "/join/AB9XYZ",
  ])("rejects invalid code or link %s", (input) => {
    expect(parseInvitation(input, origin)).toBeUndefined();
  });

  it("excludes ambiguous symbols and digits from code boundaries", () => {
    for (const char of ["I", "O", "0", "1", "é", "４"]) {
      expect(inviteCodeSchema.safeParse(`ABCDE${char}`).success).toBe(false);
    }
  });
});

describe("room command boundary", () => {
  it("validates each payload without allowing an actor in the command", () => {
    const input = {
      requestId: "607fbdab-6aef-4aa0-8b9d-e392d5895a7d",
      issuedAt: "2026-12-19T00:00:00.000Z",
      matchId: null,
      stepId: null,
      expectedRevision: 0,
      rosterEpoch: 0,
      kind: "READY",
      payload: { ready: true },
    };
    expect(roomCommandSchema.safeParse(input).success).toBe(true);
    expect(roomCommandSchema.safeParse({ ...input, actor: input.requestId }).success).toBe(false);
    expect(roomCommandSchema.safeParse({ ...input, payload: { ready: "true" } }).success).toBe(false);
    expect(roomCommandSchema.safeParse({ ...input, kind: "LEAVE" }).success).toBe(false);
    expect(roomCommandSchema.safeParse({ ...input, expectedRevision: -1 }).success).toBe(false);
  });
});
