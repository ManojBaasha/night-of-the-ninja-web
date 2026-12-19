import { readProfile, requireIdentity } from "@/server/auth/accounts";
import { json, respond } from "@/server/auth/http";

export const runtime = "nodejs";

export function GET() {
  return respond(async () => json(await readProfile(await requireIdentity())));
}
