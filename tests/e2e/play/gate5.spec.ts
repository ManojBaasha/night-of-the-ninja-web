import { randomBytes, randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type Browser, type Page, type WebSocketRoute } from "@playwright/test";
import { cardName } from "../../../src/lib/cards";
import type { RoomView } from "../../../src/lib/rooms";

// Gate 5 recovery on a real match: F1, F2, F6, F7 and P5 in Chrome. Other seats
// act through the API with their own sessions; the phone under test uses only its UI.

const origin = "http://127.0.0.1:3000";
const password = "gate5-recovery-passphrase";

function envelope() {
  return { requestId: randomUUID(), issuedAt: new Date().toISOString() };
}

function write(request: APIRequestContext, path: string, data: object = {}) {
  return request.post(path, { headers: { Origin: origin }, data });
}

function command(view: RoomView, kind: string, payload: object = {}) {
  return {
    ...envelope(), expectedRevision: view.revision, rosterEpoch: view.rosterEpoch,
    matchId: view.matchId, stepId: view.stepId, kind, payload,
  };
}

async function readView(request: APIRequestContext, api: string): Promise<RoomView> {
  const response = await request.get(api);
  expect(response.ok()).toBe(true);
  return response.json();
}

async function player(browser: Browser, index: number) {
  const viewport = [{ width: 390, height: 844 }, { width: 320, height: 568 }, { width: 430, height: 932 }][index % 3];
  const context = await browser.newContext({ baseURL: origin, viewport, isMobile: true, hasTouch: true });
  const username = `Gate5_${index}_${randomBytes(5).toString("hex")}`;
  const created = await write(context.request, "/api/auth/register", { username, password, confirmation: password, avatarId: index + 1 });
  expect(created.status()).toBe(201);
  const errors: string[] = [];
  context.on("page", (opened) => opened.on("pageerror", (error) => errors.push(error.name)));
  const page = await context.newPage();
  return { context, page, username, errors };
}

async function startMatch(browser: Browser) {
  const players: Awaited<ReturnType<typeof player>>[] = [];
  for (let index = 0; index < 4; index++) players.push(await player(browser, index));
  const [host, ...guests] = players;
  const created = await write(host.context.request, "/api/rooms", envelope());
  expect(created.ok()).toBe(true);
  const { roomId, view } = await created.json();
  for (const guest of guests) {
    expect((await write(guest.context.request, "/api/rooms/join", { ...envelope(), code: view.publicBoard.code })).ok()).toBe(true);
  }
  const api = `/api/rooms/${roomId}`;
  for (const { context } of players) {
    const current = await readView(context.request, api);
    expect((await write(context.request, `${api}/commands`, command(current, "READY", { ready: true }))).ok()).toBe(true);
  }
  const ready = await readView(host.context.request, api);
  expect((await write(host.context.request, `${api}/commands`, command(ready, "START"))).ok()).toBe(true);
  return {
    players, api, path: `/play/${roomId}`,
    close: () => Promise.all(players.map(({ context }) => context.close())),
  };
}

// The first incoming card is enough for players who are not under test.
async function pickByApi(request: APIRequestContext, api: string) {
  const view = await readView(request, api);
  const card = view.privateSelf!.draft!.incoming[0];
  const response = await write(request, `${api}/commands`, command(view, "CHOOSE", { choice: { type: "PICK", cardId: card } }));
  expect(response.ok()).toBe(true);
}

function frame(message: string | Buffer) {
  if (typeof message !== "string" || !message.startsWith("[")) return;
  const [, ref, topic, event, payload] = JSON.parse(message);
  return { ref, topic, event, payload } as { ref: string; topic: string; event: string; payload: Record<string, unknown> };
}

async function watchSocket(page: Page) {
  const connections = new Set<WebSocketRoute>();
  let current: WebSocketRoute | undefined;
  let joined = 0;
  let drop = false;
  let dropped = 0;
  await page.routeWebSocket(/\/realtime\/v1\/websocket/, (client) => {
    const server = client.connectToServer();
    const pending = new Set<string>();
    current = server;
    connections.add(server);
    const closed = (peer: WebSocketRoute, code?: number) => {
      connections.delete(server);
      void peer.close({ code });
    };
    client.onClose((code) => closed(server, code));
    server.onClose((code) => closed(client, code));
    client.onMessage((message) => {
      const outgoing = frame(message);
      if (outgoing?.event === "phx_join") pending.add(outgoing.ref);
      server.send(message);
    });
    server.onMessage((message) => {
      const incoming = frame(message);
      if (incoming?.event === "phx_reply" && pending.delete(incoming.ref) && incoming.payload.status === "ok") joined++;
      if (incoming?.event === "broadcast" && drop) {
        dropped++;
        return;
      }
      client.send(message);
    });
  });
  return {
    stats: () => ({ joined, dropped, active: connections.size }),
    drop: () => { drop = true; },
    allow: () => { drop = false; },
    disconnect: async () => {
      if (!current) throw new Error("No room socket");
      connections.delete(current);
      await current.close({ code: 4000, reason: "Test network interruption" });
    },
  };
}

function tray(page: Page) {
  return page.getByRole("region", { name: "Your seat" });
}

async function confirmFirstPick(page: Page) {
  await tray(page).getByRole("button", { name: /^Inspect/ }).click();
  const options = tray(page).getByRole("group", { name: "Card to keep (choose one)" }).getByRole("button");
  const label = await options.first().locator(".choice-label").innerText();
  await options.first().click();
  await tray(page).getByRole("button", { name: `Confirm keep ${label}` }).click();
  await expect(page.locator(".play-instruction")).toHaveText(/locked in/);
  return label;
}

test("F1 on a live match repairs a dropped table signal by heartbeat and rejoins after repeated socket loss", async ({ browser }) => {
  test.setTimeout(90_000);
  const table = await startMatch(browser);
  const { players: [host, observer, ...others], api, path } = table;
  try {
    const socket = await watchSocket(observer.page);
    await observer.page.goto(path);
    await expect.poll(() => socket.stats().joined).toBe(1);
    await confirmFirstPick(observer.page);
    socket.drop();
    for (const seat of [host, ...others]) await pickByApi(seat.context.request, api);
    await expect.poll(() => socket.stats().dropped).toBeGreaterThan(0);
    await expect(observer.page.locator(".play-phase")).toHaveText("Draft · pick 2 of 2", { timeout: 19_000 });
    await expect(observer.page.locator(".play-instruction")).toHaveText("Choose a card to keep");
    socket.allow();

    for (let index = 0; index < 2; index++) {
      await socket.disconnect();
      await expect.poll(() => socket.stats().joined, { timeout: 10_000 }).toBe(index + 2);
      expect(socket.stats().active).toBe(1);
    }
    await confirmFirstPick(observer.page);
    for (const seat of [host, ...others]) await pickByApi(seat.context.request, api);
    await expect(observer.page.locator(".play-phase")).toHaveText("Spy night · play cards", { timeout: 5000 });
    expect(observer.errors).toEqual([]);
  } finally {
    await table.close();
  }
});

test("F2 keeps the newer acknowledged table when an older snapshot arrives late", async ({ browser }) => {
  const table = await startMatch(browser);
  const { players: [host, phone], api, path } = table;
  try {
    const socket = await watchSocket(phone.page);
    await phone.page.goto(path);
    await expect.poll(() => socket.stats().joined).toBe(1);
    await expect(phone.page.locator(".play-instruction")).toHaveText("Choose a card to keep");
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    let captured!: () => void;
    const intercepted = new Promise<void>((resolve) => { captured = resolve; });
    try {
      await phone.page.route(origin + api, async (route) => {
        const old = await route.fetch();
        captured();
        await held;
        await route.fulfill({ response: old });
      }, { times: 1 });
      // Another seat's pick signals this phone, whose snapshot request is held.
      await pickByApi(host.context.request, api);
      await intercepted;
      await confirmFirstPick(phone.page);
      await expect(phone.page.locator(".play-instruction")).toHaveText("2 of 4 locked in");
      const late = phone.page.waitForResponse(origin + api);
      release();
      await (await late).finished();
      await phone.page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      await expect(phone.page.locator(".play-instruction")).toHaveText("2 of 4 locked in");
      await expect(tray(phone.page).getByRole("group")).toHaveCount(0);
    } finally {
      release();
    }
    expect(phone.errors).toEqual([]);
  } finally {
    await table.close();
  }
});

test("F6, F7 and P5 cover private cards, resume one seat after reload and expiry, and commit one of two tabs", async ({ browser }) => {
  test.setTimeout(90_000);
  const table = await startMatch(browser);
  const { players: [host, first, ...others], api, path } = table;
  try {
    let page = first.page;
    await page.goto(path);
    await tray(page).getByRole("button", { name: /^Inspect/ }).click();
    const hand = await tray(page).getByRole("group", { name: "Card to keep (choose one)" }).locator(".choice-label").allInnerTexts();
    expect(hand).toHaveLength(3);
    const seat = await tray(page).locator(".self-heading strong").innerText();

    // P5: backgrounding covers immediately and the covered tray names no card.
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(page.locator(".private-details")).toHaveCount(0);
    await page.evaluate(() => {
      Reflect.deleteProperty(document, "visibilityState");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(tray(page).getByRole("button", { name: /^Inspect/ })).toBeVisible();
    const covered = await page.locator("main").ariaSnapshot();
    for (const card of hand) expect(covered).not.toContain(card);

    // F6: a confirmed pick survives a reload without being offered again.
    const kept = await confirmFirstPick(page);
    await page.reload();
    await expect(page.locator(".play-instruction")).toHaveText("1 of 4 locked in");
    await tray(page).getByRole("button", { name: /^Inspect/ }).click();
    await expect(page.getByText(`Kept this pick: ${kept}`)).toBeVisible();
    await tray(page).getByRole("button", { name: "Hide" }).click();

    // F7: an expired session shows no table; signing back in resumes the same seat.
    await page.close();
    const cookies = await first.context.cookies();
    const pointer = cookies.find(({ name }) => name === "night-session-id")!;
    const cookieName = `night-session-${pointer.value}`;
    const parts = cookies.filter(({ name }) => name === cookieName || name.startsWith(cookieName + "."))
      .sort((left, right) => left.name.localeCompare(right.name));
    const session = JSON.parse(Buffer.from(parts.map(({ value }) => value).join("").slice("base64-".length), "base64url").toString());
    expect((await write(first.context.request, "/api/auth/logout")).ok()).toBe(true);
    const aged = "base64-" + Buffer.from(JSON.stringify({ ...session, expires_at: 1 })).toString("base64url");
    await first.context.addCookies([pointer, { name: cookieName, value: aged, url: origin, httpOnly: true, sameSite: "Lax" }]);
    page = await first.context.newPage();
    await page.goto(path);
    await expect(page.getByRole("link", { name: "Sign in to resume" })).toBeVisible();
    await expect(page.locator(".self-tray")).toHaveCount(0);
    await page.goto("/login");
    await page.getByLabel("Username").fill(first.username);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText(first.username, { exact: true })).toBeVisible();
    await page.goto("/");
    await page.getByRole("link", { name: "Resume room" }).click();
    await expect(page).toHaveURL(origin + path);
    await expect(tray(page).locator(".self-heading strong")).toHaveText(seat);

    // F7: two tabs choose differently for one step; exactly one commitment lands.
    for (const seatPlayer of [host, ...others]) await pickByApi(seatPlayer.context.request, api);
    await expect(page.locator(".play-phase")).toHaveText("Draft · pick 2 of 2", { timeout: 19_000 });
    const second = await first.context.newPage();
    await second.goto(path);
    const tabs = [page, second];
    const choices: string[] = [];
    for (const [index, tab] of tabs.entries()) {
      await tray(tab).getByRole("button", { name: /^Inspect/ }).click();
      const option = tray(tab).getByRole("group", { name: "Card to keep (choose one)" }).getByRole("button").nth(index);
      choices.push(await option.locator(".choice-label").innerText());
      await option.click();
    }
    expect(choices[0]).not.toBe(choices[1]);
    const responses = tabs.map((tab) => tab.waitForResponse((response) => response.url().endsWith("/commands")));
    await Promise.all(tabs.map((tab, index) => tray(tab).getByRole("button", { name: `Confirm keep ${choices[index]}` }).click()));
    const statuses = (await Promise.all(responses)).map((response) => response.status());
    expect(statuses.slice().sort()).toEqual([200, 409]);
    const final = await readView(first.context.request, api);
    expect(cardName(final.privateSelf!.draft!.selection!)).toBe(choices[statuses.indexOf(200)]);
    for (const tab of tabs) {
      await expect(tab.locator(".play-instruction")).toHaveText(/locked in/, { timeout: 19_000 });
    }

    // P5: switching the account in a third tab replaces the identity on every tab.
    const other = await first.context.newPage();
    await other.goto("/login");
    await other.getByLabel("Username").fill(host.username);
    await other.getByLabel("Password", { exact: true }).fill(password);
    await other.getByRole("button", { name: "Sign in" }).click();
    await expect(other.getByText(host.username, { exact: true })).toBeVisible();
    for (const tab of tabs) {
      await expect(tray(tab).locator(".self-heading strong")).not.toHaveText(seat, { timeout: 10_000 });
      await expect(tab.locator(".private-details")).toHaveCount(0);
    }

    // P5: after signing out, Back and Forward restore no private table.
    await other.goto("/avatar");
    await other.getByRole("button", { name: "Sign out" }).click();
    await page.goBack();
    await page.goForward();
    await expect(page.getByRole("link", { name: "Sign in to resume" })).toBeVisible();
    await expect(page.locator(".self-tray")).toHaveCount(0);
    expect(first.errors).toEqual([]);
  } finally {
    await table.close();
  }
});
