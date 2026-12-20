// Gate 5 delivery cases repeated against real gameplay (docs/failure-recovery.md):
// F1 and F2 on the /play screen of a live Lanterns & Moths match, plus P6/P8 at
// the HTTP boundary. Other seats act through their own authenticated API
// contexts; the observed phone acts only through its visible controls.
import { randomBytes, randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type Browser, type Page, type WebSocketRoute } from "@playwright/test";
import type { RoomView } from "../../src/lib/rooms";

const origin = "http://127.0.0.1:3000";
const password = "synthetic-gate5-password";

function write(request: APIRequestContext, path: string, data: object = {}) {
  return request.post(path, { headers: { Origin: origin }, data });
}

const envelope = () => ({ requestId: randomUUID(), issuedAt: new Date().toISOString() });

function command(view: RoomView, kind: string, payload: object) {
  return {
    ...envelope(), expectedRevision: view.revision, rosterEpoch: view.rosterEpoch,
    matchId: view.matchId, stepId: view.stepId, kind, payload,
  };
}

async function seat(browser: Browser, index: number) {
  const context = await browser.newContext({
    baseURL: origin, viewport: { width: [320, 390, 430][index % 3], height: 844 }, isMobile: true, hasTouch: true,
  });
  const username = `Gate5${index}_${randomBytes(6).toString("hex")}`;
  const result = await write(context.request, "/api/auth/register", {
    username, password, confirmation: password, avatarId: index % 12 + 1,
  });
  expect(result.status()).toBe(201);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.name));
  return { context, page, username, errors };
}

/** Four API-created seats in a started match. */
async function liveMatch(browser: Browser) {
  const players: Awaited<ReturnType<typeof seat>>[] = [];
  for (let index = 0; index < 4; index++) players.push(await seat(browser, index));
  const [host, ...guests] = players;
  const created = await write(host.context.request, "/api/rooms", envelope());
  expect(created.ok()).toBe(true);
  const { roomId, view } = await created.json();
  for (const guest of guests) {
    expect((await write(guest.context.request, "/api/rooms/join", { ...envelope(), code: view.publicBoard.code })).ok()).toBe(true);
  }
  const api = `/api/rooms/${roomId}`;
  const read = async (player: (typeof players)[number]): Promise<RoomView> => (await player.context.request.get(api)).json();
  for (const player of players) {
    expect((await write(player.context.request, `${api}/commands`, command(await read(player), "READY", { ready: true }))).ok()).toBe(true);
  }
  expect((await write(host.context.request, `${api}/commands`, command(await read(host), "START", {}))).ok()).toBe(true);
  const pass = async (player: (typeof players)[number]) => {
    const response = await write(player.context.request, `${api}/commands`,
      command(await read(player), "GAME", { type: "COMMIT", card: null, target: null }));
    expect(response.ok()).toBe(true);
  };
  return {
    players, host, guests, api, path: `/play/${roomId}`, read, pass,
    close: () => Promise.all(players.map(({ context }) => context.close())),
  };
}

function instruction(page: Page) {
  return page.getByRole("main").locator(".game-center > p").first();
}

function frame(message: string | Buffer) {
  if (typeof message !== "string" || !message.startsWith("[")) return;
  const [, ref, topic, event, payload] = JSON.parse(message);
  return { ref, topic, event, payload } as { ref: string; topic: string; event: string; payload: Record<string, unknown> };
}

async function watchSocket(page: Page) {
  let current: WebSocketRoute | undefined;
  let joined = 0;
  let drop = false;
  let dropped = 0;
  await page.routeWebSocket(/\/realtime\/v1\/websocket/, (client) => {
    const server = client.connectToServer();
    const pending = new Set<string>();
    current = server;
    client.onClose((code) => void server.close({ code }));
    server.onClose((code) => void client.close({ code }));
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
    joined: () => joined,
    dropped: () => dropped,
    drop: () => { drop = true; },
    allow: () => { drop = false; },
    disconnect: async () => {
      if (!current) throw new Error("No actual room socket");
      await current.close({ code: 4000, reason: "Test network interruption" });
    },
  };
}

test("F1 in a live match repairs a dropped signal by heartbeat and a lost socket by polling", async ({ browser }) => {
  test.setTimeout(120_000);
  const table = await liveMatch(browser);
  const [host, observer, third, fourth] = table.players;
  try {
    const socket = await watchSocket(observer.page);
    let polls = 0;
    observer.page.on("request", (request) => {
      if (request.method() === "GET" && request.url() === origin + table.api + "/heartbeat") polls++;
    });
    await observer.page.goto(table.path);
    await expect.poll(socket.joined).toBe(1);
    await expect(instruction(observer.page)).toHaveText(/0 of 4 locked in\.$/);
    await new Promise((resolve) => setTimeout(resolve, 550));

    socket.drop();
    await table.pass(host);
    await expect.poll(socket.dropped).toBe(1);
    // The heartbeat notices the newer revision without the dropped signal.
    await expect(instruction(observer.page)).toHaveText(/1 of 4 locked in\.$/, { timeout: 19_000 });
    socket.allow();

    const before = polls;
    await socket.disconnect();
    await expect.poll(() => polls, { timeout: 10_000 }).toBeGreaterThan(before);
    await expect.poll(socket.joined, { timeout: 10_000 }).toBe(2);
    await table.pass(third);
    await expect(instruction(observer.page)).toHaveText(/2 of 4 locked in\.$/, { timeout: 10_000 });

    // The observed phone acts through its own screen; the barrier then resolves for everyone.
    await observer.page.getByRole("button", { name: "Pass this watch" }).click();
    await expect(instruction(observer.page)).toHaveText(/^Your choice is locked in\. Waiting for the others\. 3 of 4 locked in\.$/);
    await table.pass(fourth);
    await expect(instruction(observer.page)).toHaveText(/^Watch 2: choose a charm/, { timeout: 10_000 });
    expect(observer.errors).toEqual([]);
  } finally {
    await table.close();
  }
});

test("F2 in a live match keeps the newer locked-in view when an older snapshot arrives late", async ({ browser }) => {
  test.setTimeout(90_000);
  const table = await liveMatch(browser);
  const [host, observer] = table.players;
  try {
    const socket = await watchSocket(observer.page);
    await observer.page.goto(table.path);
    await expect.poll(socket.joined).toBe(1);
    await expect(instruction(observer.page)).toHaveText(/0 of 4 locked in\.$/);
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    let captured!: () => void;
    const intercepted = new Promise<void>((resolve) => { captured = resolve; });
    try {
      await observer.page.route(origin + table.api, async (route) => {
        const old = await route.fetch();
        captured();
        await held;
        await route.fulfill({ response: old });
      }, { times: 1 });
      // Another seat's move signals the observer, whose snapshot read is held back.
      await table.pass(host);
      await intercepted;
      await observer.page.getByRole("button", { name: "Pass this watch" }).click();
      await expect(instruction(observer.page)).toHaveText(/^Your choice is locked in\. Waiting for the others\. 2 of 4 locked in\.$/);
      release();
      await observer.page.evaluate(() => new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      await observer.page.waitForTimeout(500);
      await expect(instruction(observer.page)).toHaveText(/^Your choice is locked in\. Waiting for the others\. 2 of 4 locked in\.$/);
      await expect(observer.page.getByRole("button", { name: "Pass this watch" })).toHaveCount(0);
    } finally {
      release();
    }
    expect(observer.errors).toEqual([]);
  } finally {
    await table.close();
  }
});

test("P6/P8 at the HTTP boundary: outsiders get 403 and invalid moves return only an error code", async ({ browser }) => {
  const table = await liveMatch(browser);
  const outsider = await seat(browser, 5);
  try {
    const denied = await outsider.context.request.get(table.api);
    expect(denied.status()).toBe(403);
    expect(await denied.json()).toEqual({ code: "SEAT_UNAVAILABLE" });

    const [player] = table.players;
    const view = await table.read(player);
    const held = new Set(view.privateSelf!.hand.map(({ id }) => id));
    const notHeld = Array.from({ length: 40 }, (_, index) => `c${String(index + 1).padStart(2, "0")}`).find((id) => !held.has(id))!;
    const invalid = await write(player.context.request, `${table.api}/commands`,
      command(view, "GAME", { type: "COMMIT", card: notHeld, target: null }));
    expect(invalid.status()).toBe(409);
    expect(await invalid.json()).toEqual({ code: "GAME_CARD_NOT_HELD" });

    const malformed = await write(player.context.request, `${table.api}/commands`,
      command(view, "GAME", { type: "COMMIT", card: null, target: null, peek: "hands" }));
    expect(malformed.status()).toBeGreaterThanOrEqual(400);
    expect(Object.keys(await malformed.json())).toEqual(["code"]);

    const after = await table.read(player);
    expect(after.revision).toBe(view.revision);
    expect(after.privateSelf).toEqual(view.privateSelf);
  } finally {
    await outsider.context.close();
    await table.close();
  }
});
