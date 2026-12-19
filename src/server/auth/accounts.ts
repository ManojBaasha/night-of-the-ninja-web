import "server-only";
import { z } from "zod";
import { profileSchema } from "@/lib/identity";
import { database } from "@/server/db";
import { AuthResponseError } from "./http";
import { activeRoom, lockActor, lockRoom } from "@/server/rooms/store";
import { sessionClient } from "./provider";
import { publishRoomRevision } from "@/server/signals/publish";

export function internalAddress(username: string) {
  return `${username.toLowerCase()}@players.example.com`;
}

export async function requireSession() {
  const client = await sessionClient();
  if (!client) throw new AuthResponseError(401, "SIGN_IN_REQUIRED");
  const { data, error } = await client.auth.getClaims();
  if (error?.status && error.status >= 500) throw new AuthResponseError(503, "UNAVAILABLE");

  const actor = z.uuid().safeParse(data?.claims.sub);
  const session = z.uuid().safeParse(data?.claims.session_id);
  if (error || !actor.success || !session.success) throw new AuthResponseError(401, "SIGN_IN_REQUIRED");
  return { actor: actor.data, sessionId: session.data, client };
}

export async function requireIdentity() {
  return (await requireSession()).actor;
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
  const db = database();
  const result = await db.begin(async (sql) => {
    await lockActor(sql, userId);
    const membership = await activeRoom(sql, userId);
    const room = membership ? await lockRoom(sql, { id: membership }) : undefined;
    if (room?.status === "playing") throw new AuthResponseError(409, "MATCH_IN_PROGRESS");

    const [profile] = await sql`
      update private.profiles set avatar_id = ${avatarId}
      where user_id = ${userId} and avatar_id <> ${avatarId}
      returning user_id as id, username, avatar_id as "avatarId"
    `;
    if (!profile) {
      const [current] = await sql`
        select user_id as id, username, avatar_id as "avatarId" from private.profiles where user_id = ${userId}
      `;
      return { profile: profileSchema.parse(current) };
    }

    if (room) await sql`update private.rooms set revision = revision + 1 where id = ${room.id}`;
    return { profile: profileSchema.parse(profile), room };
  });
  if (result.room) await publishRoomRevision(db, result.room.id, result.room.revision + 1);
  return result.profile;
}
