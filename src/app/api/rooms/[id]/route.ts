import { json, respond } from "@/server/auth/http";
import { roomParameter, roomSession, rooms } from "@/server/rooms/http";

export const runtime = "nodejs";

export function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const { actor, sessionId } = await roomSession(request);
    const response = json(await rooms().view(actor, await roomParameter(params)));
    response.headers.set("X-Room-Session-Id", sessionId);
    return response;
  });
}
