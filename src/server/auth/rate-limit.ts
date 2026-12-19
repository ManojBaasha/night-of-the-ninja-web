import "server-only";
import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { z } from "zod";
import { database } from "@/server/db";
import { AuthResponseError } from "./http";

export async function reserveAttempt(request: Request, operation: "login" | "register" | "join", nameKey: string) {
  // Vercel overwrites this header. A standalone server uses a shared IP bucket.
  const forwarded = process.env.VERCEL === "1" ? request.headers.get("x-vercel-forwarded-for") : null;
  const address = forwarded && isIP(forwarded) ? forwarded : "unknown";
  const secret = z.string().min(32).parse(process.env.AUTH_RATE_LIMIT_KEY);
  const buckets = [`ip:${address}`, `name:${nameKey}`].map((value) =>
    createHmac("sha256", secret).update(`${operation}:${value}`).digest("hex"),
  );

  const sql = database();
  const [attempt] = await sql<{ reserved_window: string | null; retry_after: number }[]>`
    select reserved_window::text, retry_after from private.reserve_auth_attempt(${buckets}::text[])
  `;
  if (!attempt.reserved_window) throw new AuthResponseError(429, "THROTTLED", attempt.retry_after);
  const window = attempt.reserved_window;

  return async () => {
    try {
      await sql`select private.release_auth_attempt(${buckets}::text[], ${window}::timestamptz)`;
    } catch {
      console.error("Account rate limit reservation could not be released");
    }
  };
}
