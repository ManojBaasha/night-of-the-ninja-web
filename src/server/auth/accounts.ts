import "server-only";
import { z } from "zod";
import { profileSchema } from "@/lib/identity";
import { database } from "@/server/db";
import { AuthResponseError } from "./http";
import { activeRoom, lockActor, lockRoom } from "@/server/rooms/store";
import { sessionClient } from "./provider";

export function internalAddress(username: string) {
  return `${username.toLowerCase()}@players.example.com`;
}

export async function requireIdentity() {
  const client = await sessionClient();
  if (!client) throw new AuthResponseError(401, "SIGN_IN_REQUIRED");
  const { data, error } = await client.auth.getClaims();
  if (error?.status && error.status >= 500) throw new AuthResponseError(503, "UNAVAILABLE");

  const actor = z.uuid().safeParse(data?.claims.sub);
  if (error || !actor.success) throw new AuthResponseError(401, "SIGN_IN_REQUIRED");
  return actor.data;
}

export async function readProfile(userId: string) {
  const sql = database();
  const [profile] = await sql`
    select user_id as id, username, avatar_id as "avatarId"
    from private.profiles where user_id = ${userId}
  `;
  if (!profile) throw new AuthResponseError(401, "SIGN_IN_REQUIRED");
  return profileSchema.parse(profile);
}

export async function changeAvatar(userId: string, avatarId: number) {
  return database().begin(async (sql) => {
    await lockActor(sql, userId);
    const membership = await activeRoom(sql, userId);
    if (membership) {
      const room = await lockRoom(sql, { id: membership });
      if (room?.status === "playing") throw new AuthResponseError(409, "MATCH_IN_PROGRESS");
    }
    const [profile] = await sql`
      update private.profiles set avatar_id = ${avatarId} where user_id = ${userId}
      returning user_id as id, username, avatar_id as "avatarId"
    `;
    return profileSchema.parse(profile);
  });
}
