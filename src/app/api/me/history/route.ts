import { z } from "zod";
import { historyMatchSchema } from "@/lib/stats";
import { requireIdentity } from "@/server/auth/accounts";
import { json, respond } from "@/server/auth/http";
import { historyFor } from "@/server/stats";

export const runtime = "nodejs";

const responseSchema = z.strictObject({
  matches: z.array(historyMatchSchema),
});

export function GET() {
  return respond(async () => {
    const userId = await requireIdentity();
    const matches = await historyFor(userId, 10);
    return json(responseSchema.parse({ matches }));
  });
}
