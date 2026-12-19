import { logoutSchema } from "@/lib/identity";
import { AuthResponseError, json, readWrite, respond } from "@/server/auth/http";
import { clearSessionCookies, sessionClient } from "@/server/auth/provider";

export const runtime = "nodejs";

export function POST(request: Request) {
  return respond(async () => {
    await readWrite(request, logoutSchema);
    const client = await sessionClient();
    try {
      const result = await client?.auth.signOut({ scope: "local" });
      if (result?.error) throw new AuthResponseError(503, "SIGN_OUT_UNAVAILABLE");
    } finally {
      await clearSessionCookies();
    }
    return json({ redirectTo: "/login" });
  });
}
