import { z } from "zod";

export const usernameSchema = z.string().regex(/^[A-Za-z0-9_]{3,20}$/, "Use 3–20 letters, numbers, or underscores.");
export const avatarSchema = z.number().int().min(1).max(12);

const passwordInput = z.string().min(1, "Enter your password.").max(72)
  .refine((text) => new TextEncoder().encode(text).byteLength <= 72, "Use at most 72 UTF-8 bytes.")
  .refine((text) => text.isWellFormed() && !text.includes("\0"), "Use a valid password.");

export const signupPassword = passwordInput.refine(
  (text) => Array.from(text).length >= 12,
  "Use at least 12 characters.",
);

export function invitationPath(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const match = /^\/join\/([A-HJ-NP-Z2-9]{6})$/i.exec(value);
  return match ? `/join/${match[1].toUpperCase()}` : undefined;
}

export function authReturnPath(value: unknown) {
  return value === "/" ? "/" : invitationPath(value);
}

const returnTo = z.string().refine((path) => authReturnPath(path) !== undefined, "Invalid return path.").optional();

export const loginSchema = z.strictObject({
  username: usernameSchema,
  password: passwordInput,
  returnTo,
});

export const registerSchema = loginSchema.extend({
  password: signupPassword,
  confirmation: passwordInput,
  avatarId: avatarSchema,
}).refine(({ password, confirmation }) => password === confirmation, {
  path: ["confirmation"],
  message: "Passwords must match.",
});

export const avatarUpdateSchema = z.strictObject({ avatarId: avatarSchema, expectedUserId: z.uuid() });
export const logoutSchema = z.strictObject({});
export const profileSchema = z.strictObject({
  id: z.uuid(),
  username: usernameSchema,
  avatarId: avatarSchema,
});

export type Profile = z.infer<typeof profileSchema>;

export function authPath(path: "/login" | "/signup", returnPath?: string) {
  const invite = authReturnPath(returnPath);
  return invite ? `${path}?${new URLSearchParams({ returnTo: invite })}` : path;
}
