import { describe, expect, it } from "vitest";
import { authPath, invitationPath, loginSchema, registerSchema } from "@/lib/identity";

const password = "twelve-char-pass";
const valid = { username: "Ada", password, confirmation: password, avatarId: 1 };

describe("registration boundary", () => {
  it("preserves case and permits the complete avatar range", () => {
    for (let avatarId = 1; avatarId <= 12; avatarId++) {
      expect(registerSchema.parse({ ...valid, avatarId }).username).toBe("Ada");
    }
  });

  it.each(["Ad", "Ada@", "Āda", "Ada Lane", "A".repeat(21)])("rejects invalid username %s", (username) => {
    expect(registerSchema.safeParse({ ...valid, username }).success).toBe(false);
  });

  it("counts minimum characters and maximum UTF-8 bytes", () => {
    for (const accepted of ["🦊".repeat(18), "x".repeat(72), "x".repeat(12)]) {
      expect(registerSchema.safeParse({ ...valid, password: accepted, confirmation: accepted }).success).toBe(true);
    }
    for (const rejected of ["🦊".repeat(11), "🦊".repeat(19), "x".repeat(73), "x".repeat(11), password + "\0"]) {
      expect(registerSchema.safeParse({ ...valid, password: rejected, confirmation: rejected }).success).toBe(false);
    }
  });

  it("rejects mismatched confirmation, extra properties, and invalid avatar IDs", () => {
    for (const change of [{ confirmation: "other-password" }, { avatarId: 13 }, { avatarId: 0 }, { avatarId: "2" }, { email: "unused@example.com" }]) {
      expect(registerSchema.safeParse({ ...valid, ...change }).success).toBe(false);
    }
  });
});

describe("invitation return paths", () => {
  it("normalizes valid invite codes across auth links", () => {
    expect(invitationPath("/join/ab2xyz")).toBe("/join/AB2XYZ");
    expect(authPath("/signup", "/join/ab2xyz")).toBe("/signup?returnTo=%2Fjoin%2FAB2XYZ");
  });

  it.each([
    "https://other.invalid/join/AB2XYZ", "//other.invalid", "/avatar", "/join/ABIXYZ",
    "/join/AB2XYZ?extra=1", "/join/AB2XYZ#next", "/join/AB2XYZ/", "/join/AB2XYZ\n",
    "/join/%41B2XYZ", "/join/../AB2XYZ", "/join/AB2XY0", "\\join\\AB2XYZ",
  ])("rejects %j", (returnTo) => {
    expect(invitationPath(returnTo)).toBeUndefined();
    expect(loginSchema.safeParse({ username: "Ada", password, returnTo }).success).toBe(false);
  });
});
