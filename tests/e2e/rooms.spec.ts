import { randomBytes, randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { test, expect, type APIRequestContext } from "@playwright/test";

const origin = "http://127.0.0.1:3000";
const suffix = randomBytes(4).toString("hex");
const password = "room-test-password";

async function write(request: APIRequestContext, path: string, data: object, source = origin) {
  return request.post(path, { headers: { Origin: source }, data });
}

async function register(request: APIRequestContext, username: string) {
  const response = await write(request, "/api/auth/register", {
    username, password, confirmation: password, avatarId: 2,
  });
  expect(response.status()).toBe(201);
}

test("Gate 2 creates a room after response loss, shares an invite and refreshes readiness in Chrome", async ({ browser, page, context }) => {
  const host = `LobbyHost_${suffix}`;
  const guest = `LobbyGuest_${suffix}`;
  const issues: string[] = [];
  page.on("pageerror", (error) => issues.push(error.name));
  await register(context.request, host);
  await page.setViewportSize({ width: 390, height: 844 });
  // Native sharing opens an OS chooser that headless Chrome cannot complete.
  // Exercise the unsupported-browser branch with the real Chrome clipboard.
  await page.addInitScript(() => Object.defineProperty(navigator, "share", { value: undefined }));
  await page.goto("/");
  let requestId: string | undefined;
  let firstRoomId: string | undefined;
  await page.route("**/api/rooms", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    const payload = route.request().postDataJSON();
    if (requestId === undefined) {
      requestId = payload.requestId;
      const committed = await route.fetch();
      expect(committed.ok()).toBe(true);
      firstRoomId = (await committed.json()).roomId;
      await route.abort();
    } else {
      expect(payload.requestId === requestId).toBe(true);
      await route.continue();
    }
  });

  await page.getByRole("button", { name: "Create room", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Retry the same action");
  await page.getByRole("button", { name: "Retry create room" }).click();
  await expect(page).toHaveURL(origin + `/room/${firstRoomId}`);
  await expect(page.getByText(host, { exact: true })).toBeVisible();
  const code = await page.locator(".invite-code").innerText();
  await expect(page.getByRole("button", { name: "Start match" })).toBeDisabled();
  await expect(page.getByText("At least four players are needed.")).toBeVisible();
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Share invite" }).click();
  await expect(page.getByRole("status")).toHaveText("Invitation link copied.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${origin}/join/${code}`);

  const guestContext = await browser.newContext({
    baseURL: origin, viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true,
  });
  try {
    await register(guestContext.request, guest);
    const phone = await guestContext.newPage();
    phone.on("pageerror", (error) => issues.push(error.name));
    await phone.goto("/");
    await phone.getByLabel("Room code or invitation link").fill(` ${code.toLowerCase()} `);
    await phone.getByRole("button", { name: "Join by code" }).click();
    await expect(phone).toHaveURL(`${origin}/join/${code}`);
    await expect(phone.getByRole("button", { name: "Join room" })).toBeVisible();
    await expect(phone.getByText(host, { exact: true })).toHaveCount(0);
    await expect(page.getByRole("listitem")).toHaveCount(1);
    expect((await (await page.request.get(`/api/rooms/${firstRoomId}`)).json()).roster).toHaveLength(1);
    await phone.getByRole("button", { name: "Join room" }).click();
    await expect(phone).toHaveURL(page.url());
    await expect(phone.getByRole("listitem")).toHaveCount(2);
    await expect(phone.getByRole("button", { name: "Start match" })).toHaveCount(0);
    expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

    await page.getByRole("button", { name: "Refresh lobby" }).click();
    await expect(page.getByText(guest, { exact: true })).toBeVisible();
    await phone.getByRole("button", { name: "Mark ready", exact: true }).click();
    await expect(phone.getByRole("button", { name: "Mark not ready" })).toBeVisible();
    await page.getByRole("button", { name: "Refresh lobby" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: guest }).getByText("Ready", { exact: true })).toBeVisible();

    await phone.reload();
    await expect(phone.getByRole("button", { name: "Mark not ready" })).toBeVisible();
    await phone.goto("/");
    await phone.getByRole("link", { name: "Resume room" }).click();
    await expect(phone).toHaveURL(page.url());

    const switchTab = await guestContext.newPage();
    await switchTab.goto("/avatar");
    await expect(switchTab.getByText(guest, { exact: true })).toBeVisible();
    await switchTab.getByRole("button", { name: "Sign out" }).click();
    await phone.bringToFront();
    await expect(phone.getByRole("link", { name: "Sign in to resume" })).toBeVisible();
    await expect(phone.getByText(host, { exact: true })).toHaveCount(0);
    await register(guestContext.request, `LobbyOther_${suffix}`);
    await phone.reload();
    await expect(phone.getByRole("main").getByRole("alert")).toHaveText("You don’t have a seat in this room.");
    await expect(phone.getByText(host, { exact: true })).toHaveCount(0);
    expect(issues).toEqual([]);
  } finally {
    await guestContext.close();
  }
});

test("P6 denies guessed and former seats in JSON, HTML and RSC while authorized members get the lobby", async ({ browser, request }) => {
  const member = `PrivateHost_${suffix}`;
  const outsider = `Outsider_${suffix}`;
  await register(request, member);
  const created = await write(request, "/api/rooms", { requestId: randomUUID(), issuedAt: new Date().toISOString() });
  expect(created.ok()).toBe(true);
  const { roomId, view } = await created.json();
  const code = view.publicBoard.code;
  const path = `/room/${roomId}`;
  const api = `/api/rooms/${roomId}`;
  const outsiderContext = await browser.newContext({ baseURL: origin, viewport: { width: 430, height: 932 } });
  try {
    const phone = await outsiderContext.newPage();
    expect((await phone.request.get(api)).status()).toBe(401);
    await register(outsiderContext.request, outsider);
    for (const target of [api, `/api/rooms/${randomUUID()}`]) {
      const denied = await phone.request.get(target);
      expect(denied.status()).toBe(403);
      expect(denied.headers()["cache-control"]).toBe("private, no-store");
      expect(await denied.json()).toEqual({ code: "SEAT_UNAVAILABLE" });
    }
    for (const rsc of [false, true]) {
      const shell = await phone.request.get(path, { headers: rsc ? { RSC: "1" } : {} });
      expect(shell.headers()["cache-control"]).toBe("private, no-store");
      if (rsc) expect(shell.headers()["content-type"]).toContain("text/x-component");
      const body = await shell.text();
      for (const sentinel of [member, view.topic, code]) expect(body.includes(sentinel)).toBe(false);
    }
    await phone.goto(path);
    await expect(phone.getByRole("main").getByRole("alert")).toHaveText("You don’t have a seat in this room.");
    await expect(phone.getByRole("list", { name: "Players" })).toHaveCount(0);
    expect((await (await request.get(api)).json()).roster[0].username).toBe(member);
    const forbidden = await write(phone.request, "/api/rooms/join", { requestId: randomUUID(), issuedAt: new Date().toISOString(), code }, "https://other.invalid");
    expect(forbidden.status()).toBe(403);

    await phone.goto(`/join/${code}`);
    await phone.getByRole("button", { name: "Join room" }).click();
    await expect(phone).toHaveURL(origin + path);
    await expect(phone.getByText(member, { exact: true })).toBeVisible();
    await phone.getByRole("button", { name: "Leave room" }).click();
    await expect(phone.getByRole("button", { name: "Confirm leave" })).toBeVisible();
    await phone.getByRole("button", { name: "Confirm leave" }).click();
    await expect(phone).toHaveURL(origin + "/");
    const removed = await phone.request.get(api);
    expect(removed.status()).toBe(403);
    expect(await removed.json()).toEqual({ code: "SEAT_UNAVAILABLE" });
    const after = await (await request.get(api)).json();
    expect(after.topic).not.toBe(view.topic);
    expect(after.roster).toHaveLength(1);
    await phone.goto(path);
    await expect(phone.getByRole("main").getByRole("alert")).toHaveText("You don’t have a seat in this room.");
    await expect(phone.getByText(member, { exact: true })).toHaveCount(0);
  } finally {
    await outsiderContext.close();
  }
});

test("Gate 2 keeps its match adapter and offline fixtures out of the built app", async () => {
  for (const root of [".next/server", ".next/static"]) {
    const files = (await readdir(root, { recursive: true })).filter((file) => /\.(js|map)$/.test(file));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = await readFile(join(root, file), "utf8");
      expect(source.includes("test-room-adapter") || source.includes("TEST_ADAPTER_PRIVATE_SENTINEL")).toBe(false);
    }
  }
});
