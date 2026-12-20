import { z } from "zod";
import { leaderboardEntrySchema } from "@/lib/stats";
import { requireIdentity } from "@/server/auth/accounts";
import { json, respond } from "@/server/auth/http";
import { leaderboard } from "@/server/stats";

export const runtime = "nodejs";

const responseSchema = z.strictObject({
  entries: z.array(leaderboardEntrySchema),
});

export function GET() {
  return respond(async () => {
    await requireIdentity();
    const entries = await leaderboard(50);
    return json(responseSchema.parse({ entries }));
  });
}
