import { avatarUpdateSchema } from "@/lib/identity";
import { changeAvatar, requireIdentity } from "@/server/auth/accounts";
import { AuthResponseError, json, readWrite, respond } from "@/server/auth/http";

export const runtime = "nodejs";

export function PATCH(request: Request) {
  return respond(async () => {
    const { avatarId, expectedUserId } = await readWrite(request, avatarUpdateSchema);
    const actor = await requireIdentity();
    if (actor !== expectedUserId) throw new AuthResponseError(409, "SESSION_CHANGED");
    return json(await changeAvatar(actor, avatarId));
  });
}
