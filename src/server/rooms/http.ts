import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { createGameAdapter } from "@/game/adapter";
import { roomIdSchema } from "@/lib/rooms";
import { requireSession } from "@/server/auth/accounts";
import { AuthResponseError } from "@/server/auth/http";
import { database } from "@/server/db";
import { roomService } from "./service";
import { publishRoomRevision } from "@/server/signals/publish";

export function rooms() {
  const sql = database();
  return roomService(sql, { adapter: gameAdapter, signal: (id, revision) => publishRoomRevision(sql, id, revision) });
}

// Fresh server cryptographic entropy per match and per redeal. Step IDs use a separate source.
const gameAdapter = createGameAdapter({
  seed: () => randomBytes(32).toString("base64url"),
  stepId: () => randomUUID(),
});

export async function roomSession(request: Request) {
  const session = await requireSession();
  const expected = request.headers.get("x-expected-user-id");
  const expectedSession = request.headers.get("x-expected-session-id");
  if ((expected !== null && expected !== session.actor) ||
      (expectedSession !== null && expectedSession !== session.sessionId)) {
    throw new AuthResponseError(409, "SESSION_CHANGED");
  }
  return session;
}

export async function roomActor(request: Request) {
  return (await roomSession(request)).actor;
}

export async function roomParameter(params: Promise<{ id: string }>) {
  const id = roomIdSchema.safeParse((await params).id);
  if (!id.success) throw new AuthResponseError(403, "SEAT_UNAVAILABLE");
  return id.data;
}
