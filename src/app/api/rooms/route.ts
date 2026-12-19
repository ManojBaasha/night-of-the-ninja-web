import { createRoomSchema } from "@/lib/rooms";
import { requireIdentity } from "@/server/auth/accounts";
import { json, readWrite, respond } from "@/server/auth/http";
import { roomActor, rooms } from "@/server/rooms/http";

export const runtime = "nodejs";

export function GET() {
  return respond(async () => {
    const selfId = await requireIdentity();
    return json({ selfId, roomId: await rooms().activeRoom(selfId) });
  });
}

export function POST(request: Request) {
  return respond(async () => {
    const input = await readWrite(request, createRoomSchema);
    return json(await rooms().create(await roomActor(request), input));
  });
}
