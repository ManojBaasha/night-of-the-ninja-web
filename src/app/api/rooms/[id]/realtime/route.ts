import { z } from "zod";
import { providerConfig } from "@/server/auth/config";
import { AuthResponseError, json, readWrite, respond } from "@/server/auth/http";
import { roomParameter, roomSession, rooms } from "@/server/rooms/http";

export const runtime = "nodejs";

export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    await readWrite(request, z.strictObject({}));
    const { actor, sessionId, client } = await roomSession(request);
    const topic = await rooms().topic(actor, await roomParameter(params));
    const { data, error } = await client.auth.getSession();
    if (error?.status && error.status >= 500) throw new AuthResponseError(503, "UNAVAILABLE");
    if (error || !data.session) throw new AuthResponseError(401, "SIGN_IN_REQUIRED");

    // Verify the exact access token delivered to the socket. Refresh credentials
    // stay in the server-side SSR cookie namespace.
    const accessToken = data.session.access_token;
    const verified = await client.auth.getClaims(accessToken);
    const claims = verified.data?.claims;
    if (verified.error?.status && verified.error.status >= 500) throw new AuthResponseError(503, "UNAVAILABLE");
    if (verified.error || claims?.sub !== actor || claims.session_id !== sessionId ||
        claims.role !== "authenticated" || !claims.exp) {
      throw new AuthResponseError(401, "SIGN_IN_REQUIRED");
    }
    const validForMs = claims.exp * 1000 - Date.now();
    if (validForMs <= 0) throw new AuthResponseError(401, "SIGN_IN_REQUIRED");
    return json({ ...providerConfig(), selfId: actor, sessionId, topic, accessToken, validForMs });
  });
}
