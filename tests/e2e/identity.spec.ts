import { randomBytes, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import postgres from "postgres";
import { createClient } from "@supabase/supabase-js";

const origin = "http://127.0.0.1:3000";
const password = "sample-private-passphrase";
const run = randomBytes(4).toString("hex");

function write(request: APIRequestContext, path: string, data: object, method = "POST", source = origin) {
  return request.fetch(path, { method, data, headers: { Origin: source } });
}

function credentials(username: string) {
  return { username, password, confirmation: password, avatarId: 1 };
}

async function fillAuth(page: Page, username: string, signup = false) {
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password", { exact: true }).fill(password);
  if (signup) await page.getByLabel("Confirm password").fill(password);
}

async function signIn(page: Page, username: string) {
  await page.goto("/login");
  await fillAuth(page, username);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText(username, { exact: true })).toBeVisible();
}

test("Gate 1 validates identity endpoints and rejects cross-origin writes", async ({ request }) => {
  const ada = `Ada_${run}`;
  const account = credentials(ada);
  const created = await write(request, "/api/auth/register", account);
  expect(created.status()).toBe(201);
  expect(created.headers()["cache-control"]).toBe("private, no-store");
  expect(await created.json()).toEqual({ redirectTo: "/avatar" });

  const duplicate = await write(request, "/api/auth/register", { ...account, username: ada.toLowerCase() });
  expect(duplicate.status()).toBe(409);
  expect(await duplicate.json()).toEqual({ code: "USERNAME_UNAVAILABLE" });

  for (const invalid of [
    { username: "ada!" }, { avatarId: 13 }, { password: "é".repeat(37) },
    { confirmation: "different-password" }, { returnTo: "//example.invalid" },
  ]) {
    expect((await write(request, "/api/auth/register", { ...account, ...invalid })).status()).toBe(422);
  }
  const denied = await write(request, "/api/auth/login", { username: ada, password: "wrong-password" });
  const absent = await write(request, "/api/auth/login", { username: `Absent_${run}`, password });
  expect(denied.status()).toBe(401);
  expect(absent.status()).toBe(401);
  expect(await denied.json()).toEqual({ code: "INVALID_CREDENTIALS" });
  expect(await absent.json()).toEqual(await denied.json());

  const initial = await request.get("/api/me");
  expect(initial.status()).toBe(200);
  expect(initial.headers()["cache-control"]).toBe("private, no-store");
  const profile = await initial.json();
  expect(profile).toEqual({
    id: expect.any(String),
    username: ada,
    avatarId: 1,
    stats: {
      games: 0,
      wins: 0,
      winRate: 0,
      rounds: 0,
      survived: 0,
      eliminations: 0,
      meanPoints: 0,
      currentWinStreak: 0,
      bestWinStreak: 0,
    },
  });

  for (const [path, method, body] of [
    ["/api/auth/register", "POST", account],
    ["/api/auth/login", "POST", { username: ada, password }],
    ["/api/auth/logout", "POST", {}],
    ["/api/me/avatar", "PATCH", { avatarId: 12, expectedUserId: profile.id }],
  ] as const) {
    expect((await write(request, path, body, method, "https://example.invalid")).status()).toBe(403);
    expect((await request.fetch(path, { method, data: body })).status()).toBe(403);
  }
  const incorrectActor = await write(request, "/api/me/avatar", {
    avatarId: 2, expectedUserId: "00000000-0000-4000-8000-000000000123",
  }, "PATCH");
  expect(incorrectActor.status()).toBe(409);
  expect((await (await request.get("/api/me")).json()).avatarId).toBe(1);

  const oversized = await write(request, "/api/auth/login", { username: ada, password: "x".repeat(5000) });
  expect(oversized.status()).toBe(413);
  const unsupported = await request.post("/api/auth/logout", { data: "{}", headers: { Origin: origin, "Content-Type": "text/plain" } });
  expect(unsupported.status()).toBe(415);
});

test("Gate 1 rejects direct signup and browser reads from private tables", async ({ request }) => {
  const username = `Db_${run}`;
  const provider = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
  const publicAuth = createClient(provider, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const direct = await publicAuth.auth.signUp({
    email: `direct_${run}@players.example.com`, password, options: { data: { username, avatar_id: 1 } },
  });
  expect(direct.error?.code).toBe("signup_disabled");
  expect((await write(request, "/api/auth/register", credentials(username))).status()).toBe(201);

  const { data, error } = await publicAuth.auth.signInWithPassword({
    email: `${username.toLowerCase()}@players.example.com`, password,
  });
  expect(error).toBeNull();
  const accessToken = data.session?.access_token;
  expect(Boolean(accessToken)).toBe(true);

  for (const table of ["profiles", "rate_limits", "rooms", "members", "matches", "seats", "receipts", "votes"]) {
    for (const key of [undefined, accessToken]) {
      const result = await request.get(`${provider}/rest/v1/${table}?select=*`, {
        headers: { apikey: publishableKey, "Accept-Profile": "private", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      });
      expect(result.status()).toBe(406);
      expect((await result.json()).code).toBe("PGRST106");
    }
  }

  // Ask PostgreSQL itself whether the Data API roles have schema, table or function privileges.
  const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
  try {
    const grants = await sql`
      select
        has_schema_privilege(role, 'private', 'USAGE') as schema_access,
        has_any_column_privilege(role, 'private.profiles', 'SELECT') as profiles_access,
        has_table_privilege(role, 'private.rate_limits', 'SELECT') as limits_access,
        has_function_privilege(role, 'private.reserve_auth_attempt(text[])', 'EXECUTE') as limits_write
      from unnest(array['anon', 'authenticated']::text[]) as roles(role)
    `;
    expect(grants).toEqual(Array.from({ length: 2 }, () => ({
      schema_access: false, profiles_access: false, limits_access: false, limits_write: false,
    })));
    const [role] = await sql`select current_user as name, rolsuper from pg_roles where rolname = current_user`;
    expect(role).toEqual({ name: "night_app", rolsuper: false });
  } finally {
    await sql.end();
  }
});

test("Gate 1 persists and serializes rate-limit reservations", async () => {
  const sql = postgres(process.env.DATABASE_URL!, { max: 6 });
  const buckets = [randomBytes(32).toString("hex"), randomBytes(32).toString("hex")];
  const reserve = async () => {
    const [attempt] = await sql`select reserved_window::text, retry_after from private.reserve_auth_attempt(${buckets}::text[])`;
    return attempt;
  };
  try {
    const attempts = await Promise.all(Array.from({ length: 11 }, reserve));
    const granted = attempts.filter(({ reserved_window }) => reserved_window);
    expect(granted).toHaveLength(10);
    const [blocked] = attempts.filter(({ reserved_window }) => !reserved_window);
    expect(blocked.retry_after).toBeGreaterThan(0);
    await sql`select private.release_auth_attempt(${buckets}::text[], ${granted[0].reserved_window}::timestamptz)`;
    expect((await reserve()).reserved_window).toBeTruthy();
    expect((await reserve()).reserved_window).toBeNull();
  } finally {
    await sql.end();
  }
});

test("Gates 1–2 complete invite signup and persist avatar edits at 320 px", async ({ page, request }) => {
  const username = `Small_${run}`;
  const host = `InviteHost_${run}`;
  expect((await write(request, "/api/auth/register", credentials(host))).status()).toBe(201);
  const create = await write(request, "/api/rooms", { requestId: randomUUID(), issuedAt: new Date().toISOString() });
  expect(create.status()).toBe(200);
  const { roomId, view } = await create.json();
  const invite = `/join/${view.publicBoard.code}`;
  await page.setViewportSize({ width: 320, height: 568 });

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Game night under the moon." })).toBeVisible();
  await expect(page.locator(".roof-frame img")).toBeVisible();
  await page.goto(invite);
  await expect(page).toHaveURL(/\/login\?returnTo=/);
  await page.getByRole("link", { name: "Create an account" }).click();
  await expect(page).toHaveURL(/\/signup\?returnTo=/);
  await fillAuth(page, username, true);
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("type", "password");
  await expect(page.getByRole("radio")).toHaveCount(12);
  await page.getByText("Moth", { exact: true }).click();
  await expect(page.getByRole("radio", { name: "Moth" })).toBeChecked();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(origin + invite);
  await expect(page.getByRole("button", { name: "Join room" })).toBeVisible();
  await expect(page.getByText(host, { exact: true })).toHaveCount(0);
  expect((await (await request.get(`/api/rooms/${roomId}`)).json()).roster).toHaveLength(1);
  await page.getByRole("button", { name: "Join room" }).click();
  await expect(page).toHaveURL(origin + `/room/${roomId}`);
  await expect(page.getByText(username, { exact: true })).toBeVisible();
  await expect(page.getByText(host, { exact: true })).toBeVisible();
  await page.goto("/avatar");
  await expect(page.getByRole("radio", { name: "Moth" })).toBeChecked();

  await page.getByText("Flint", { exact: true }).click();
  await page.getByRole("button", { name: "Save avatar" }).click();
  await expect(page.getByRole("status")).toHaveText("Avatar saved.");
  await page.reload();
  await expect(page.getByRole("radio", { name: "Flint" })).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(origin + "/login");
  expect((await page.request.get("/api/me")).status()).toBe(401);
  await page.goto(invite);
  await expect(page).toHaveURL(/\/login\?returnTo=/);
  await fillAuth(page, username);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(origin + invite);
  await page.getByRole("button", { name: "Join room" }).click();
  await expect(page).toHaveURL(origin + `/room/${roomId}`);
  await expect(page.getByRole("list", { name: "Players" }).getByRole("listitem")).toHaveCount(2);
  await page.goto("/avatar");
  await expect(page.getByRole("radio", { name: "Flint" })).toBeChecked();
});

test("P5 keeps independent sessions and clears a prior profile across tabs and history", async ({ browser, page, context, request }) => {
  const first = `First_${run}`;
  const second = `Second_${run}`;
  for (const username of [first, second]) {
    expect((await write(request, "/api/auth/register", credentials(username))).status()).toBe(201);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, first);
  const initialMarkup = await page.request.get("/avatar");
  expect(initialMarkup.headers()["cache-control"]).toBe("private, no-store");
  expect(await initialMarkup.text()).not.toContain(first);
  const rsc = await page.request.get("/avatar?_rsc=identity", { headers: { RSC: "1" } });
  expect(rsc.headers()["content-type"]).toContain("text/x-component");
  expect(rsc.headers()["cache-control"]).toBe("private, no-store");
  expect(await rsc.text()).not.toContain(first);

  const secondTab = await context.newPage();
  await secondTab.goto("/avatar");
  await expect(secondTab.getByText(first, { exact: true })).toBeVisible();
  const isolated = await browser.newContext({ baseURL: origin, viewport: { width: 430, height: 932 }, hasTouch: true, isMobile: true });
  try {
    const independent = await isolated.newPage();
    await signIn(independent, second);
    await expect(independent.getByText(first, { exact: true })).toHaveCount(0);

    await page.goto("/");
    await secondTab.getByRole("button", { name: "Sign out" }).click();
    await expect(secondTab).toHaveURL(origin + "/login");
    expect((await context.cookies()).filter(({ name }) => name.startsWith("night-session"))).toHaveLength(0);
    await page.goBack();
    await expect(page).toHaveURL(origin + "/login");
    await expect(page.getByText(first, { exact: true })).toHaveCount(0);
    expect((await page.request.get("/api/me")).status()).toBe(401);

    await signIn(secondTab, second);
    await page.goto("/avatar");
    await expect(page.getByText(second, { exact: true })).toBeVisible();
    await expect(page.getByText(first, { exact: true })).toHaveCount(0);

    // Exercise focus revalidation with the transport paused. The old DOM must be gone before any reply.
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    await page.route("**/api/me", async (route) => {
      await gate;
      await route.continue();
    });
    try {
      const refresh = page.waitForRequest("**/api/me");
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await refresh;
      await expect(page.getByText(second, { exact: true })).toHaveCount(0);
      await signIn(secondTab, first);
      await expect(page.getByText(second, { exact: true })).toHaveCount(0);
    } finally {
      release();
    }
    await expect(page.getByText(first, { exact: true })).toBeVisible();
    await expect(page.getByText(second, { exact: true })).toHaveCount(0);
    await page.reload();
    await expect(page.getByText(first, { exact: true })).toBeVisible();

    const storage = await page.evaluate(() => [...Object.values(localStorage), ...Object.values(sessionStorage), document.cookie]);
    for (const value of storage) {
      expect(value).not.toMatch(/night-session|access_token|refresh_token/);
      expect(value).not.toContain(first);
      expect(value).not.toContain(second);
    }
    expect((await (await independent.request.get("/api/me")).json()).username).toBe(second);
  } finally {
    await isolated.close();
  }
});

test("Gate 1 refreshes provider credentials and persists updated HttpOnly cookies", async ({ page, context, request }) => {
  const username = `Refresh_${run}`;
  expect((await write(request, "/api/auth/register", credentials(username))).status()).toBe(201);
  await signIn(page, username);
  const { data, error } = await createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  ).auth.signInWithPassword({ email: `${username.toLowerCase()}@players.example.com`, password });
  expect(error).toBeNull();
  const session = data.session!;

  // Age the local envelope. The refresh token and replacement access token both come from real Auth.
  const aged = "base64-" + Buffer.from(JSON.stringify({ ...session, expires_at: 1 })).toString("base64url");
  const pointer = (await context.cookies()).find(({ name }) => name === "night-session-id");
  expect(Boolean(pointer)).toBe(true);
  const cookieName = `night-session-${pointer!.value}`;
  await context.clearCookies({ name: new RegExp(`^${cookieName}(?:\\.|$)`) });
  await context.addCookies([{ name: cookieName, value: aged, url: origin, httpOnly: true, sameSite: "Lax" }]);
  const response = await page.request.get("/api/me");
  expect(response.status()).toBe(200);
  expect((await response.json()).username).toBe(username);
  expect(response.headers()["cache-control"]).toContain("no-store");

  const cookies = (await context.cookies()).filter(({ name }) => name === cookieName || name.startsWith(`${cookieName}.`));
  expect(cookies.length).toBeGreaterThan(0);
  expect(cookies.every(({ httpOnly, sameSite }) => httpOnly && sameSite === "Lax")).toBe(true);
  const merged = cookies.sort((a, b) => a.name.localeCompare(b.name)).map(({ value }) => value).join("");
  const refreshed = JSON.parse(Buffer.from(merged.slice("base64-".length), "base64url").toString());
  expect(refreshed.access_token !== session.access_token).toBe(true);
  expect(refreshed.refresh_token !== session.refresh_token).toBe(true);
  await page.reload();
  await expect(page.getByText(username, { exact: true })).toBeVisible();

  const switched = `Rotated_${run}`;
  expect((await write(request, "/api/auth/register", credentials(switched))).status()).toBe(201);
  await signIn(page, switched);

  // Model a late Set-Cookie from the previously active refresh request.
  await context.addCookies(cookies);
  expect((await (await page.request.get("/api/me")).json()).username).toBe(switched);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(origin + "/login");
  await context.addCookies(cookies);
  expect((await page.request.get("/api/me")).status()).toBe(401);
});

test("Gate 1 scans browser output for server-only credentials", async () => {
  const forbidden = ["SUPABASE_SECRET_KEY", "DATABASE_URL", "AUTH_RATE_LIMIT_KEY", "night_app",
    process.env.SUPABASE_SECRET_KEY!, process.env.DATABASE_URL!, process.env.AUTH_RATE_LIMIT_KEY!];
  expect(forbidden.every((value) => typeof value === "string" && value.length > 0)).toBe(true);
  const root = ".next/static";
  const files = (await readdir(root, { recursive: true })).filter((file) => /\.(js|map|css)$/.test(file));
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    const content = await readFile(join(root, file), "utf8");
    expect(forbidden.some((value) => content.includes(value)), `Client output contains server-only material in ${file}`).toBe(false);
  }
});
