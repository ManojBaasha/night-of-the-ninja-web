import { requireIdentity } from "@/server/auth/accounts";
import { json, respond } from "@/server/auth/http";
import { roomParameter, rooms } from "@/server/rooms/http";

export const runtime = "nodejs";

export function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => json(await rooms().view(await requireIdentity(), await roomParameter(params))));
}
