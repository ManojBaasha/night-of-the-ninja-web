import { randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";

if (existsSync(".env.local")) loadEnvFile(".env.local");
const apiUrl = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321");
const dbUrl = new URL(process.env.DATABASE_URL ?? "postgresql://night_app@127.0.0.1:54322/postgres");
if (apiUrl.origin !== "http://127.0.0.1:54321" ||
    dbUrl.hostname !== "127.0.0.1" || dbUrl.port !== "54322" || dbUrl.username !== "night_app") {
  throw new Error("Integration tests require disposable local Supabase and the app role.");
}

const auth = createClient(apiUrl.origin, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

export const sql = postgres(dbUrl.href, { max: 12, prepare: false });

// Fault injection only. The local CLI stack uses its documented default
// superuser password unless LOCAL_DB_ADMIN_PASSWORD overrides it.
export function adminConnection() {
  const admin = new URL(dbUrl.href);
  admin.username = "postgres";
  admin.password = process.env.LOCAL_DB_ADMIN_PASSWORD ?? "postgres";
  return postgres(admin.href, { max: 1, prepare: false });
}

export async function actor(prefix = "Play") {
  const username = `${prefix}_${randomBytes(5).toString("hex")}`;
  const { data, error } = await auth.auth.admin.createUser({
    email: `${username.toLowerCase()}@players.example.com`,
    password: randomBytes(20).toString("hex"),
    email_confirm: true,
    app_metadata: { username, avatar_id: 1 },
  });
  if (error || !data.user) throw new Error("Could not create local fixture identity");
  return data.user.id;
}

export async function actors(count: number, prefix?: string) {
  const ids: string[] = [];
  for (let index = 0; index < count; index++) ids.push(await actor(prefix));
  return ids;
}

export function envelope(issuedAt: number) {
  return { requestId: randomUUID(), issuedAt: new Date(issuedAt).toISOString() };
}
