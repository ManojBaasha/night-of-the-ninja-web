import { joinRoomSchema } from "@/lib/rooms";
import { reserveAttempt } from "@/server/auth/rate-limit";
import { AuthResponseError, json, readWrite, respond } from "@/server/auth/http";
import { roomActor, rooms } from "@/server/rooms/http";

export const runtime = "nodejs";

export function POST(request: Request) {
  return respond(async () => {
    const input = await readWrite(request, joinRoomSchema);
    const actor = await roomActor(request);
    const release = await reserveAttempt(request, "join", input.code);
    try {
      const result = await rooms().join(actor, input);
      await release();
      return json(result);
    } catch (error) {
      if (error instanceof AuthResponseError && error.code === "INVITE_UNKNOWN") throw error;
      await release();
      throw error;
    }
  });
}
