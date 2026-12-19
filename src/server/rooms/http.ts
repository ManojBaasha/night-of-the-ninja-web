import "server-only";
import { roomIdSchema } from "@/lib/rooms";
import { requireIdentity } from "@/server/auth/accounts";
import { AuthResponseError } from "@/server/auth/http";
import { database } from "@/server/db";
import { roomService } from "./service";

export function rooms() {
  // Only the game integration wires a real match adapter.
  return roomService(database());
}

export async function roomActor(request: Request) {
  const actor = await requireIdentity();
  const expected = request.headers.get("x-expected-user-id");
  if (expected !== null && expected !== actor) throw new AuthResponseError(409, "SESSION_CHANGED");
  return actor;
}

export async function roomParameter(params: Promise<{ id: string }>) {
  const id = roomIdSchema.safeParse((await params).id);
  if (!id.success) throw new AuthResponseError(403, "SEAT_UNAVAILABLE");
  return id.data;
}
