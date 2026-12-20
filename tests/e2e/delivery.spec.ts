import { randomBytes, randomUUID } from "node:crypto";
import { createClient, type RealtimeChannel } from "@supabase/supabase-js";
import {
  expect, test, type APIRequestContext, type Browser, type Page, type WebSocketRoute,
} from "@playwright/test";
import { roomTopic, type RoomView } from "../../src/lib/rooms";

const origin = "http://127.0.0.1:3000";
const password = "synthetic-delivery-password";
const provider = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

function write(request: APIRequestContext, path: string, data: object = {}, headers = {}) {
  return request.post(path, { headers: { Origin: origin, ...headers }, data });
}

function envelope() {
  return { requestId: randomUUID(), issuedAt: new Date().toISOString() };
}

function actorCommand(view: RoomView, kind: "READY" | "LEAVE", ready = true) {
  return {
    ...envelope(), expectedRevision: view.revision, rosterEpoch: view.rosterEpoch,
    matchId: view.matchId, stepId: view.stepId, kind, payload: kind === "READY" ? { ready } : {},
  };
}

async function seat(browser: Browser, index: number) {
  const width = [320, 390, 430][index % 3];
  const context = await browser.newContext({
    baseURL: origin, viewport: { width, height: 844 }, isMobile: true, hasTouch: true,
  });
  const username = `Sync${index}_${randomBytes(6).toString("hex")}`;
  const result = await write(context.request, "/api/auth/register", {
    username, password, confirmation: password, avatarId: index % 12 + 1,
  });
  expect(result.status()).toBe(201);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.name));
  return { context, page, username, errors };
}

async function createTable(browser: Browser, count: number) {
  const players: Awaited<ReturnType<typeof seat>>[] = [];
  // Signups release the shared limiter bucket on completion. Keep account
  // creation separate from the burst of simultaneous in-room commands.
  for (let index = 0; index < count; index++) players.push(await seat(browser, index));
  const [host, ...guests] = players;
  const created = await write(host.context.request, "/api/rooms", envelope());
  expect(created.ok()).toBe(true);
  const { roomId, view } = await created.json();
  const code = view.publicBoard.code as string;
  for (const guest of guests) {
    const joined = await write(guest.context.request, "/api/rooms/join", { ...envelope(), code });
    expect(joined.ok()).toBe(true);
  }
  return {
    players, host, guests, api: `/api/rooms/${roomId}`, path: `/room/${roomId}`, code,
    close: () => Promise.all(players.map(({ context }) => context.close())),
  };
}

function playerRow(page: Page, username: string) {
  return page.getByRole("listitem").filter({ hasText: username });
}

function markReady(page: Page) {
  return page.getByRole("button", { name: "Mark ready", exact: true });
}

function readView(page: Page, api: string): Promise<RoomView> {
  return page.request.get(api).then((result) => {
    expect(result.ok()).toBe(true);
    return result.json();
  });
}

type Frame = { topic: string; event: string; ref: string; payload: Record<string, unknown> };

function frame(message: string | Buffer): Frame | undefined {
  if (typeof message !== "string" || !message.startsWith("[")) return;
  const [, ref, topic, event, payload] = JSON.parse(message);
  return { ref, topic, event, payload };
}

async function watchSocket(page: Page) {
  const events: { revision: number; fields: string[]; topic: string }[] = [];
  const connections = new Set<WebSocketRoute>();
  let current: WebSocketRoute | undefined;
  let joined = 0;
  let joinAttempts = 0;
  let drop = false;
  let dropped = 0;
  let activePeak = 0;
  let tokenChanges = 0;

  await page.routeWebSocket(/\/realtime\/v1\/websocket/, (client) => {
    const server = client.connectToServer();
    const pending = new Set<string>();
    current = server;
    connections.add(server);
    activePeak = Math.max(activePeak, connections.size);
    function closed(peer: WebSocketRoute, code?: number) {
      connections.delete(server);
      void peer.close({ code });
    }
    client.onClose((code) => closed(server, code));
    server.onClose((code) => closed(client, code));
    client.onMessage((message) => {
      const outgoing = frame(message);
      if (outgoing?.event === "phx_join") {
        joinAttempts++;
        pending.add(outgoing.ref);
      }
      if (outgoing?.event === "access_token") tokenChanges++;
      server.send(message);
    });
    server.onMessage((message) => {
      const incoming = frame(message);
      if (incoming?.event === "phx_reply" && pending.delete(incoming.ref) && incoming.payload.status === "ok") joined++;
      if (incoming?.event === "broadcast") {
        const payload = incoming.payload.payload as Record<string, unknown>;
        events.push({ revision: Number(payload.revision), fields: Object.keys(payload).sort(), topic: incoming.topic });
        if (drop) {
          dropped++;
          return;
        }
      }
      client.send(message);
    });
  });

  return {
    events,
    drop: () => { drop = true; },
    allow: () => { drop = false; },
    stats: () => ({ dropped, joined, joinAttempts, active: connections.size, activePeak, tokenChanges }),
    disconnect: async () => {
      if (!current) throw new Error("No actual room socket");
      const server = current;
      connections.delete(server);
      await server.close({ code: 4000, reason: "Test network interruption" });
    },
  };
}

async function waitForSignalSlot() {
  await new Promise((resolve) => setTimeout(resolve, 550));
}

for (const count of [4, 7, 11]) {
  test(`Gate 3 synchronizes ${count} connected Chrome phones and concurrent readiness`, async ({ browser }) => {
    const table = await createTable(browser, count);
    const { host, players, guests, path } = table;
    try {
      const sockets = await Promise.all(players.map(({ page }) => watchSocket(page)));
      await Promise.all(players.map(({ page }) => page.goto(path)));
      await Promise.all(players.map(({ page }) => expect(page.getByRole("listitem")).toHaveCount(count)));
      await expect.poll(() => sockets.map((socket) => socket.stats().joined)).toEqual(Array(count).fill(1));
      await waitForSignalSlot();
      await guests[0].page.getByRole("button", { name: "Leave room" }).click();
      await markReady(host.page).click();
      await expect(playerRow(guests[0].page, host.username).getByText("Ready", { exact: true })).toBeVisible({ timeout: 3500 });
      await expect(guests[0].page.getByRole("button", { name: "Confirm leave" })).toBeVisible();
      await guests[0].page.getByRole("button", { name: "Stay in room" }).click();
      expect(sockets[1].events).toHaveLength(1);
      expect(sockets[1].events[0].fields).toEqual(["id", "revision"]);

      await Promise.all(guests.map(({ page }) => markReady(page).click()));
      await Promise.all(players.map(({ page }) =>
        expect(page.getByText("Ready", { exact: true })).toHaveCount(count, { timeout: 21000 })));
      await expect(host.page.getByRole("button", { name: "Start match" })).toBeEnabled();
      for (const { page } of guests) await expect(page.getByRole("button", { name: "Start match" })).toHaveCount(0);
      expect(players.flatMap(({ errors }) => errors)).toEqual([]);
    } finally {
      await table.close();
    }
  });
}

test("Gate 3.1 delivers rapid successive readiness changes within 1.5 seconds", async ({ browser }) => {
  const table = await createTable(browser, 2);
  const { host, guests: [guest], path, api } = table;
  try {
    const hostSocket = await watchSocket(host.page);
    const guestSocket = await watchSocket(guest.page);
    await Promise.all([host.page.goto(path), guest.page.goto(path)]);
    await Promise.all([host, guest].map(({ page }) => expect(markReady(page)).toBeVisible()));
    await expect.poll(() => [hostSocket.stats().joined, guestSocket.stats().joined]).toEqual([1, 1]);
    await waitForSignalSlot();

    async function toggle(actor: typeof host, observer: typeof guest) {
      const startedAt = performance.now();
      const acknowledgement = actor.page.waitForResponse(origin + api + "/commands").then(async (response) => {
        const acknowledgedAt = performance.now();
        expect(response.ok()).toBe(true);
        return { acknowledgedAt, revision: (await response.json()).appliedRevision as number };
      });
      const convergence = playerRow(observer.page, actor.username).getByText("Ready", { exact: true })
        .waitFor({ state: "visible", timeout: 1500 }).then(() => performance.now());
      const [observedAt, { acknowledgedAt, revision }] = await Promise.all([
        convergence, acknowledgement, markReady(actor.page).click(),
      ]);
      const latency = Math.round(observedAt - startedAt);
      console.log(`Readiness revision: ${latency} ms to peer UI, ${Math.round(acknowledgedAt - startedAt)} ms to acknowledgement`);
      expect(latency).toBeLessThanOrEqual(1500);
      return { revision, startedAt, observedAt };
    }

    const first = await toggle(host, guest);
    const second = await toggle(guest, host);
    // The second action starts while the first signal's slot is still occupied.
    expect(second.startedAt - first.startedAt).toBeLessThan(500);
    expect(second.observedAt - first.observedAt).toBeLessThanOrEqual(1500);
    expect(guestSocket.events.map(({ revision }) => revision)).toEqual([first.revision, second.revision]);
    expect(hostSocket.events.map(({ revision }) => revision)).toEqual([first.revision, second.revision]);
  } finally {
    await table.close();
  }
});

test("Gate 3.1 retries a failed first snapshot with a healthy private socket", async ({ browser }) => {
  const table = await createTable(browser, 2);
  const { guests: [{ page }], path, api } = table;
  try {
    const socket = await watchSocket(page);
    const snapshots: number[] = [];
    page.on("response", (response) => {
      if (response.url() === origin + api && response.request().method() === "GET") snapshots.push(response.status());
    });
    await page.route(origin + api, (route) => route.fulfill({ status: 503 }), { times: 1 });
    await page.goto(path);
    await expect.poll(() => socket.stats().joined).toBe(1);
    await expect(markReady(page)).toBeVisible({ timeout: 3500 });
    expect(snapshots).toEqual([503, 200]);
    expect(socket.events).toHaveLength(0);
    expect(socket.stats()).toMatchObject({ joined: 1, joinAttempts: 1, active: 1, activePeak: 1 });
  } finally {
    await table.close();
  }
});

test("F1 repairs a dropped signal by heartbeat and repeated real socket loss by polling", async ({ browser }) => {
  test.setTimeout(75_000);
  const table = await createTable(browser, 4);
  const { host, guests, api, path } = table;
  try {
    const observer = guests[0].page;
    const socket = await watchSocket(observer);
    let reads = 0;
    let polls = 0;
    observer.on("request", (request) => {
      if (request.method() !== "GET") return;
      if (request.url() === origin + api) reads++;
      if (request.url() === origin + api + "/heartbeat") polls++;
    });
    await Promise.all([host.page.goto(path), observer.goto(path)]);
    await expect.poll(() => socket.stats().joined).toBe(1);
    await expect(markReady(observer)).toBeVisible();
    await expect(markReady(host.page)).toBeVisible();
    await waitForSignalSlot();
    const baseline = reads;
    socket.drop();
    await markReady(host.page).click();
    await expect.poll(() => socket.stats().dropped).toBe(1);
    expect(reads).toBe(baseline);
    expect(polls).toBe(0);
    await expect(playerRow(observer, host.username).getByText("Ready", { exact: true }))
      .toBeVisible({ timeout: 19_000 });
    expect(reads).toBe(baseline + 1);
    expect(polls).toBe(0);
    socket.allow();

    for (let index = 0; index < 3; index++) {
      const previous = polls;
      await socket.disconnect();
      await expect.poll(() => polls, { timeout: 8000 }).toBeGreaterThan(previous);
      await expect.poll(() => socket.stats().joined, { timeout: 8000 }).toBe(index + 2);
      expect(socket.stats()).toMatchObject({ active: 1, activePeak: 1, joinAttempts: index + 2 });
    }
    const healthyPolls = polls;
    const healthyReads = reads;
    const healthySignals = socket.events.length;
    await host.page.getByRole("button", { name: "Mark not ready" }).click();
    await expect(playerRow(observer, host.username).getByText("Not ready", { exact: true })).toBeVisible();
    expect(socket.events).toHaveLength(healthySignals + 1);
    expect(reads).toBe(healthyReads + 1);
    await new Promise((resolve) => setTimeout(resolve, 5100));
    expect(polls).toBe(healthyPolls);
    expect(socket.stats().active).toBe(1);
  } finally {
    await table.close();
  }
});

test("F2 keeps a newer acknowledged view when an older real HTTP snapshot arrives late", async ({ browser }) => {
  const table = await createTable(browser, 4);
  const { host, path, api } = table;
  try {
    const socket = await watchSocket(host.page);
    await host.page.goto(path);
    await expect.poll(() => socket.stats().joined).toBe(1);
    await expect(markReady(host.page)).toBeVisible();
    let release!: () => void;
    const wait = new Promise<void>((resolve) => { release = resolve; });
    let captured!: () => void;
    const intercepted = new Promise<void>((resolve) => { captured = resolve; });
    try {
      await host.page.route(origin + api, async (route) => {
        const old = await route.fetch();
        captured();
        await wait;
        await route.fulfill({ response: old });
      }, { times: 1 });
      await host.page.getByRole("button", { name: "Refresh lobby" }).click();
      await intercepted;
      await markReady(host.page).click();
      await expect(host.page.getByRole("button", { name: "Mark not ready" })).toBeVisible();
      const response = host.page.waitForResponse(origin + api);
      release();
      await (await response).finished();
      await host.page.evaluate(() => new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      await expect(host.page.getByRole("button", { name: "Mark not ready" })).toBeVisible();
      expect((await readView(host.page, api)).roster[0].ready).toBe(true);
    } finally {
      release();
    }
  } finally {
    await table.close();
  }
});

function subscribe(channel: RealtimeChannel) {
  return new Promise<string>((resolve) => channel.subscribe((status) => resolve(status), 5000));
}

function wireClient() {
  return createClient(provider, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    realtime: { timeout: 5000 },
  });
}

async function signWireClient(client: ReturnType<typeof wireClient>, username: string) {
  const { data, error } = await client.auth.signInWithPassword({
    email: `${username.toLowerCase()}@players.example.com`, password,
  });
  expect(error?.code ?? null).toBeNull();
  await client.realtime.setAuth(data.session!.access_token);
}

test("P6 and Gate 3 authorize actual members only, block public joins and sends, and isolate rotated and separate rooms", async ({ browser }) => {
  test.setTimeout(65_000);
  const first = await createTable(browser, 4);
  const second = await createTable(browser, 4);
  const member = wireClient();
  const outsider = wireClient();
  const anon = wireClient();
  try {
    const [departing] = first.guests;
    const firstWire = await watchSocket(first.host.page);
    const secondWire = await watchSocket(second.host.page);
    await Promise.all([
      first.host.page.goto(first.path), second.host.page.goto(second.path), departing.page.goto(first.path),
    ]);
    const old = await readView(first.host.page, first.api);
    const unrelated = await readView(second.host.page, second.api);
    const oldTopic = roomTopic(old.topic);
    await Promise.all([signWireClient(member, departing.username), signWireClient(outsider, second.host.username)]);

    const staleEvents: number[] = [];
    const oldChannel = member.channel(oldTopic, { config: { private: true, broadcast: { ack: true } } })
      .on("broadcast", { event: "revision" }, ({ payload }) => staleEvents.push(payload.revision));
    expect(await subscribe(oldChannel)).toBe("SUBSCRIBED");

    const foreign = outsider.channel(oldTopic, { config: { private: true } });
    expect(await subscribe(foreign)).toBe("CHANNEL_ERROR");
    await outsider.removeChannel(foreign);
    const publicChannel = outsider.channel(oldTopic, { config: { private: false } });
    expect(await subscribe(publicChannel)).toBe("CHANNEL_ERROR");
    await outsider.removeChannel(publicChannel);
    expect(await subscribe(anon.channel(oldTopic, { config: { private: true } }))).toBe("CHANNEL_ERROR");
    expect(await subscribe(outsider.channel(roomTopic(unrelated.topic), { config: { private: true } }))).toBe("SUBSCRIBED");

    const denied = await write(second.host.context.request, first.api + "/realtime");
    expect(denied.status()).toBe(403);
    expect(await denied.json()).toEqual({ code: "SEAT_UNAVAILABLE" });
    const tokenResponse = await write(first.host.context.request, first.api + "/realtime");
    expect(tokenResponse.headers()["cache-control"]).toBe("private, no-store");
    const values = await tokenResponse.json();
    expect(Object.keys(values).sort()).toEqual(["accessToken", "publishableKey", "selfId", "sessionId", "topic", "url", "validForMs"]);
    expect(values.publishableKey === publishableKey).toBe(true);
    const claims = JSON.parse(Buffer.from(values.accessToken.split(".")[1], "base64url").toString());
    expect(claims.role === "authenticated" && claims.sub === old.selfId).toBe(true);
    const browserStorage = await first.host.page.evaluate(() =>
      JSON.stringify([document.cookie, Object.values(localStorage), Object.values(sessionStorage)]));
    expect(browserStorage.includes(values.accessToken) || browserStorage.includes("night-session-")).toBe(false);

    await expect.poll(() => [firstWire.stats().joined, secondWire.stats().joined]).toEqual([1, 1]);
    const blocked = await oldChannel.send({ type: "broadcast", event: "revision", payload: { revision: 12345 } });
    expect(blocked).not.toBe("ok");
    await waitForSignalSlot();
    await markReady(first.host.page).click();
    await expect.poll(() => staleEvents.length).toBe(1);
    expect(staleEvents[0]).not.toBe(12345);
    expect(firstWire.events.every((event) => event.revision !== 12345)).toBe(true);
    expect(secondWire.events).toHaveLength(0);
    expect((await readView(second.host.page, second.api)).revision).toBe(unrelated.revision);

    // Leave by an authenticated command while deliberately retaining the old socket.
    const beforeLeave = await readView(departing.page, first.api);
    const left = await write(departing.context.request, first.api + "/commands", actorCommand(beforeLeave, "LEAVE"));
    expect(left.ok()).toBe(true);
    expect(await left.json()).not.toHaveProperty("view");
    expect((await departing.context.request.get(first.api)).status()).toBe(403);
    expect((await write(departing.context.request, first.api + "/heartbeat")).status()).toBe(403);
    expect((await write(departing.context.request, first.api + "/realtime")).status()).toBe(403);

    const rotated = await readView(first.host.page, first.api);
    expect(rotated.topic === old.topic).toBe(false);
    const newChannel = member.channel(roomTopic(rotated.topic), { config: { private: true } });
    expect(await subscribe(newChannel)).toBe("CHANNEL_ERROR");
    await expect(first.host.page.getByRole("listitem")).toHaveCount(3, { timeout: 19_000 });
    await expect.poll(() => firstWire.stats().joined).toBe(2);
    await waitForSignalSlot();
    await markReady(first.host.page).click();
    await expect.poll(() => firstWire.events.at(-1)?.topic === "realtime:" + roomTopic(rotated.topic)).toBe(true);
    expect(staleEvents).toHaveLength(1);
    expect(secondWire.events).toHaveLength(0);
    expect((await readView(second.host.page, second.api)).revision).toBe(unrelated.revision);
    await expect(departing.page.getByRole("main").getByRole("alert")).toHaveText("You don’t have a seat in this room.", { timeout: 19_000 });
  } finally {
    await Promise.all([member.realtime.disconnect(), outsider.realtime.disconnect(), anon.realtime.disconnect()]);
    await Promise.all([first.close(), second.close()]);
  }
});

test("F4 automatically transfers a Chrome host after an offline interval and retains the successor on return", async ({ browser }) => {
  test.setTimeout(115_000);
  const table = await createTable(browser, 4);
  const { players, host, guests, path, api } = table;
  try {
    await Promise.all(players.map(({ page }) => page.goto(path)));
    await Promise.all(players.map(({ page }) => expect(markReady(page)).toBeVisible()));
    await markReady(host.page).click();
    await expect(host.page.getByRole("button", { name: "Mark not ready" })).toBeVisible();
    await host.context.setOffline(true);
    await expect(host.page.getByRole("status")).toHaveText("Reconnecting…");
    await expect(host.page.getByRole("button", { name: "Mark not ready" })).toBeDisabled();

    const successor = guests[0].page;
    await expect(playerRow(successor, host.username).getByText("Offline", { exact: true })).toBeVisible({ timeout: 87_000 });
    await expect(playerRow(successor, guests[0].username).getByText("Host", { exact: true })).toBeVisible();
    expect((await readView(successor, api)).roster.find(({ username }) => username === host.username))
      .toMatchObject({ ready: false, connected: false });

    await host.context.setOffline(false);
    await expect(markReady(host.page)).toBeEnabled();
    await expect(playerRow(host.page, guests[0].username).getByText("Host", { exact: true })).toBeVisible();
    await expect(playerRow(successor, host.username).getByText("Connected", { exact: true })).toBeVisible({ timeout: 19_000 });
    await host.page.reload();
    await expect(playerRow(host.page, guests[0].username).getByText("Host", { exact: true })).toBeVisible();
  } finally {
    await table.close();
  }
});

test("F7 and P5 cover on background, reject an expired session, resume the same seat, and isolate an account switch", async ({ browser }) => {
  const table = await createTable(browser, 4);
  const { host, guests, api, path } = table;
  try {
    const first = guests[0];
    let page = first.page;
    const socket = await watchSocket(page);
    await page.goto(path);
    await expect.poll(() => socket.stats().joined).toBe(1);
    await expect(markReady(page)).toBeVisible();
    const original = await readView(page, api);
    await markReady(page).click();
    await expect(page.getByRole("button", { name: "Mark not ready" })).toBeVisible();

    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(page.getByRole("list", { name: "Players" })).toHaveCount(0);
    await expect.poll(() => socket.stats().active).toBe(0);
    await page.evaluate(() => {
      Reflect.deleteProperty(document, "visibilityState");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect.poll(() => socket.stats().joined).toBe(2);
    await expect(page.getByRole("button", { name: "Mark not ready" })).toBeVisible();

    await page.close();
    const oldCookies = await first.context.cookies();
    const pointer = oldCookies.find(({ name }) => name === "night-session-id")!;
    const cookieName = `night-session-${pointer.value}`;
    const parts = oldCookies.filter(({ name }) => name === cookieName || name.startsWith(cookieName + "."))
      .sort((left, right) => left.name.localeCompare(right.name));
    const cookie = parts.map(({ value }) => value).join("");
    const session = JSON.parse(Buffer.from(cookie.slice("base64-".length), "base64url").toString());
    expect((await write(first.context.request, "/api/auth/logout")).ok()).toBe(true);
    const aged = "base64-" + Buffer.from(JSON.stringify({ ...session, expires_at: 1 })).toString("base64url");
    await first.context.addCookies([pointer, { name: cookieName, value: aged, url: origin, httpOnly: true, sameSite: "Lax" }]);
    page = await first.context.newPage();
    await page.goto(path);
    await expect(page.getByRole("link", { name: "Sign in to resume" })).toBeVisible();
    await expect(page.getByRole("list", { name: "Players" })).toHaveCount(0);

    await page.goto("/login");
    await page.getByLabel("Username").fill(first.username);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText(first.username, { exact: true })).toBeVisible();
    await page.goto("/");
    await page.getByRole("link", { name: "Resume room" }).click();
    await expect(page).toHaveURL(origin + path);
    await expect(page.getByRole("button", { name: "Mark not ready" })).toBeVisible();
    expect((await readView(page, api)).selfId === original.selfId).toBe(true);

    const duplicate = await first.context.newPage();
    await duplicate.goto(path);
    await expect(duplicate.getByRole("button", { name: "Mark not ready" })).toBeVisible();
    await duplicate.getByRole("button", { name: "Mark not ready" }).click();
    await expect(markReady(page)).toBeVisible({ timeout: 19_000 });

    const changedIdentity = await first.context.newPage();
    await changedIdentity.goto("/login");
    await changedIdentity.getByLabel("Username").fill(host.username);
    await changedIdentity.getByLabel("Password", { exact: true }).fill(password);
    await changedIdentity.getByRole("button", { name: "Sign in" }).click();
    await expect(changedIdentity.getByText(host.username, { exact: true })).toBeVisible();
    await expect(playerRow(page, host.username)).toContainText("(you)");
    await expect(playerRow(page, first.username)).not.toContainText("(you)");
    await expect(playerRow(duplicate, host.username)).toContainText("(you)");
  } finally {
    await table.close();
  }
});

test("Gate 3 refreshes a live Realtime token from an HttpOnly session without rejoining", async ({ browser }) => {
  const table = await createTable(browser, 4);
  const { host, guests, path, api } = table;
  const observer = guests[0];
  try {
    const socket = await watchSocket(observer.page);
    let bootstrapToken: string | undefined;
    await observer.page.route(origin + api + "/realtime", async (route) => {
      const response = await route.fetch();
      const credentials = await response.json();
      bootstrapToken = credentials.accessToken;
      // Exercise the token-renewal path without waiting out the real provider TTL.
      await route.fulfill({ response, json: { ...credentials, validForMs: 80_000 } });
    }, { times: 1 });

    await Promise.all([host.page.goto(path), observer.page.goto(path)]);
    await expect.poll(() => socket.stats().joined).toBe(1);
    await expect(markReady(observer.page)).toBeVisible();

    const cookies = await observer.context.cookies();
    const pointer = cookies.find(({ name }) => name === "night-session-id")!;
    const cookieName = `night-session-${pointer.value}`;
    const parts = cookies.filter(({ name }) => name === cookieName || name.startsWith(cookieName + "."))
      .sort((left, right) => left.name.localeCompare(right.name));
    const encoded = parts.map(({ value }) => value).join("");
    const session = JSON.parse(Buffer.from(encoded.slice("base64-".length), "base64url").toString());
    const aged = "base64-" + Buffer.from(JSON.stringify({ ...session, expires_at: 1 })).toString("base64url");
    await observer.context.clearCookies({ name: new RegExp(`^${cookieName}(?:\\.|$)`) });
    await observer.context.addCookies([{ name: cookieName, value: aged, url: origin, httpOnly: true, sameSite: "Lax" }]);

    const renewed = await observer.page.waitForResponse(origin + api + "/realtime", { timeout: 19_000 });
    const credentials = await renewed.json();
    expect(renewed.ok()).toBe(true);
    expect(credentials.accessToken !== bootstrapToken).toBe(true);
    expect(credentials.sessionId === JSON.parse(Buffer.from(session.access_token.split(".")[1], "base64url").toString()).session_id)
      .toBe(true);
    const refreshed = (await observer.context.cookies()).filter(({ name }) => name === cookieName || name.startsWith(cookieName + "."));
    expect(refreshed.length).toBeGreaterThan(0);
    expect(refreshed.every(({ httpOnly }) => httpOnly)).toBe(true);
    await expect.poll(() => socket.stats().tokenChanges).toBe(1);
    expect(socket.stats()).toMatchObject({ joined: 1, joinAttempts: 1, active: 1, activePeak: 1 });
    await markReady(host.page).click();
    await expect(playerRow(observer.page, host.username).getByText("Ready", { exact: true })).toBeVisible({ timeout: 3500 });
  } finally {
    await table.close();
  }
});
