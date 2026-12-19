import { z } from "zod";
import { json, readWrite, respond } from "@/server/auth/http";
import { roomParameter, roomSession, rooms } from "@/server/rooms/http";

export const runtime = "nodejs";

export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    await readWrite(request, z.strictObject({}));
    const { actor, sessionId } = await roomSession(request);
    const heartbeat = await rooms().heartbeat(actor, await roomParameter(params));
    return json({ ...heartbeat, selfId: actor, sessionId });
  });
}

export function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const { actor, sessionId } = await roomSession(request);
    const status = await rooms().heartbeat(actor, await roomParameter(params), false);
    return json({ ...status, selfId: actor, sessionId });
  });
}
