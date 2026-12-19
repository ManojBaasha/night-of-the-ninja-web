import { authReturnPath, loginSchema } from "@/lib/identity";
import { internalAddress } from "@/server/auth/accounts";
import { AuthResponseError, json, readWrite, respond } from "@/server/auth/http";
import { signIn } from "@/server/auth/provider";
import { reserveAttempt } from "@/server/auth/rate-limit";

export const runtime = "nodejs";

export function POST(request: Request) {
  return respond(async () => {
    const input = await readWrite(request, loginSchema);
    const release = await reserveAttempt(request, "login", input.username.toLowerCase());
    const error = await signIn(internalAddress(input.username), input.password);
    if (error) {
      if (error.status === 429) throw new AuthResponseError(429, "THROTTLED");
      if (!error.status || error.status >= 500) throw new AuthResponseError(503, "UNAVAILABLE");
      throw new AuthResponseError(401, "INVALID_CREDENTIALS");
    }

    await release();
    return json({ redirectTo: authReturnPath(input.returnTo) ?? "/avatar" });
  });
}
