import "server-only";
import { randomUUID } from "node:crypto";
import { createServerClient, DEFAULT_COOKIE_OPTIONS } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { z } from "zod";
import { appOrigin, providerConfig } from "./config";

const activeSession = "night-session-id";
const credentialPrefix = "night-session-";
const sessionId = z.uuid({ version: "v4" });

type CookieJar = Awaited<ReturnType<typeof cookies>>;

function cookieOptions() {
  return {
    path: "/",
    httpOnly: true,
    sameSite: "lax" as const,
    secure: appOrigin().startsWith("https:"),
  };
}

function noStoreFetch(input: RequestInfo | URL, init?: RequestInit) {
  return fetch(input, { ...init, cache: "no-store" });
}

const global = { fetch: noStoreFetch };

function belongsTo(name: string, key: string) {
  return name === key || name.startsWith(`${key}.`) || name === `${key}-code-verifier`;
}

function clientFor(jar: CookieJar, name: string) {
  const { url, publishableKey } = providerConfig();
  return createServerClient(url, publishableKey, {
    global,
    cookieOptions: { ...cookieOptions(), name },
    cookies: {
      getAll: () => jar.getAll().filter((cookie) => belongsTo(cookie.name, name)),
      setAll: (updates) => {
        for (const { name, value, options } of updates) jar.set(name, value, options);
      },
    },
  });
}

export async function sessionClient() {
  const jar = await cookies();
  const current = sessionId.safeParse(jar.get(activeSession)?.value);
  return current.success ? clientFor(jar, credentialPrefix + current.data) : undefined;
}

function clearCookies(jar: CookieJar, keep?: string) {
  for (const { name } of jar.getAll()) {
    if (!name.startsWith(credentialPrefix)) continue;
    if (keep && (name === activeSession || belongsTo(name, keep))) continue;
    jar.set(name, "", { ...cookieOptions(), maxAge: 0 });
  }
}

export async function signIn(email: string, password: string) {
  const jar = await cookies();
  const id = randomUUID();
  const key = credentialPrefix + id;
  const { error } = await clientFor(jar, key).auth.signInWithPassword({ email, password });
  if (!error) {
    // A late refresh from another tab only writes to its old credential namespace.
    clearCookies(jar, key);
    jar.set(activeSession, id, { ...cookieOptions(), maxAge: DEFAULT_COOKIE_OPTIONS.maxAge });
  }
  return error;
}

export function adminClient() {
  return createClient(providerConfig().url, z.string().min(1).parse(process.env.SUPABASE_SECRET_KEY), {
    global,
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export async function clearSessionCookies() {
  clearCookies(await cookies());
}
