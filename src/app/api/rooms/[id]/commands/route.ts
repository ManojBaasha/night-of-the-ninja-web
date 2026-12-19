import { roomCommandSchema } from "@/lib/rooms";
import { json, readWrite, respond } from "@/server/auth/http";
import { roomActor, roomParameter, rooms } from "@/server/rooms/http";

export const runtime = "nodejs";

export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const input = await readWrite(request, roomCommandSchema);
    return json(await rooms().command(await roomActor(request), await roomParameter(params), input));
  });
}
