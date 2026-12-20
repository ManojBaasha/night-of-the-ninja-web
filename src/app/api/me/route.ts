import { meResponseSchema } from "@/lib/stats";
import { readProfile, requireIdentity } from "@/server/auth/accounts";
import { json, respond } from "@/server/auth/http";
import { statsFor } from "@/server/stats";

export const runtime = "nodejs";

export function GET() {
  return respond(async () => {
    const userId = await requireIdentity();
    const profile = await readProfile(userId);
    const stats = await statsFor(userId);
    return json(meResponseSchema.parse({ ...profile, stats }));
  });
}
