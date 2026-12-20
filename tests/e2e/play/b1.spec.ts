import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test, expect, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import postgres from "postgres";

// B1: four isolated Chrome phones play one real match to visible results.
// Seats decide only from their own screen. The read-only database observer is
// used for point-in-time privacy checks and for comparing finalized results.

const origin = "http://127.0.0.1:3000";
const password = "playthrough-passphrase";
const run = randomBytes(4).toString("hex");
const stallLimit = 45_000;
const runLimit = 20 * 60_000;
const viewports = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 320, height: 568 },
];
const canonicalKeys = /"(houseBox|packets|checkpoint|entropy|diagnostics|unused|zones|retiredStreams|stack|houses)"\s*:/;

type Payload = { at: number; source: string; text: string };
type DraftRecord = { pick1?: string[]; kept1?: string; pick2?: string[]; kept2?: string; handAtPick2?: string[] };
type Phone = {
  label: string;
  username: string;
  viewport: { width: number; height: number };
  context: BrowserContext;
  page: Page;
  payloads: Payload[];
  errors: string[];
  failedWrites: string[];
  timeline: { at: number; round: string; instruction: string; action: string }[];
  coverage: Record<string, number>;
  drafts: Map<number, DraftRecord>;
  seatNo?: number;
  lastHonor?: number;
  random: () => number;
};
type Snapshot = { stepId: string; round: number; packets: Record<string, string[]>; houses: Record<string, string> };

function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function observerConnection() {
  const url = new URL(process.env.DATABASE_URL ?? "postgresql://night_app@127.0.0.1:54322/postgres");
  if (url.hostname !== "127.0.0.1" || url.port !== "54322") throw new Error("The observer only reads the local database.");
  return postgres({
    host: "127.0.0.1", port: 54322, database: url.pathname.slice(1) || "postgres",
    username: "postgres", password: process.env.LOCAL_DB_ADMIN_PASSWORD ?? "postgres", max: 2, onnotice: () => undefined,
  });
}

async function openPhone(browser: Browser, index: number, seed: number): Promise<Phone> {
  const viewport = viewports[index % viewports.length];
  const context = await browser.newContext({ baseURL: origin, viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const phone: Phone = {
    label: `seat-${index + 1}`, username: `B1_${run}_${index + 1}`, viewport, context, page,
    payloads: [], errors: [], failedWrites: [], timeline: [], coverage: {}, drafts: new Map(), random: seeded(seed + index),
  };
  page.on("pageerror", (error) => phone.errors.push(`${error.name}: ${error.message.slice(0, 120)}`));
  page.on("response", async (response) => {
    const url = new URL(response.url());
    if (url.origin !== origin || url.pathname.startsWith("/_next/static")) return;
    const type = response.headers()["content-type"] ?? "";
    if (url.pathname.endsWith("/commands") && response.status() >= 400) {
      phone.failedWrites.push(`${response.status()} ${await response.text().catch(() => "")}`.slice(0, 120));
    }
    if (!/json|html|x-component/.test(type)) return;
    try {
      phone.payloads.push({ at: Date.now(), source: url.pathname, text: await response.text() });
    } catch {
      // Navigations can discard bodies; those responses are re-fetched as documents.
    }
  });
  page.on("websocket", (socket) => {
    socket.on("framereceived", ({ payload }) => {
      phone.payloads.push({ at: Date.now(), source: "websocket", text: typeof payload === "string" ? payload : payload.toString("utf8") });
    });
  });
  // Native sharing opens an OS chooser; exercise the clipboard fallback instead.
  await page.addInitScript(() => Object.defineProperty(navigator, "share", { value: undefined }));
  return phone;
}

async function signUp(page: Page, username: string, avatar: string) {
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page.getByText(avatar, { exact: true }).click();
  await page.getByRole("button", { name: "Create account" }).click();
}

function bump(phone: Phone, key: string) {
  phone.coverage[key] = (phone.coverage[key] ?? 0) + 1;
}

async function screenSignature(page: Page) {
  return page.locator("main").innerText().catch(() => "");
}

async function textOf(locator: Locator) {
  return await locator.count() ? locator.first().innerText().catch(() => "") : "";
}

async function readRound(page: Page) {
  return Number(/Round (\d+)/.exec(await textOf(page.locator(".play-round")))?.[1] ?? 0);
}

async function readInstruction(page: Page) {
  return textOf(page.locator(".play-instruction"));
}

// Keeps the failing expectation and locator, never the call log or element markup.
function brief(error: unknown) {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/\u001b\[\d+m/g, "").split("\n").filter((line) => line.trim() && !/^\s*(-|Call log)|<[a-z]/.test(line))
    .slice(0, 4).join(" | ").slice(0, 400);
}

async function readHonor(page: Page) {
  const text = await page.locator(".private-details p", { hasText: /^Your Honor:/ }).innerText();
  const total = /= (\d+)$/.exec(text.trim());
  return total ? Number(total[1]) : 0;
}

async function think(phone: Phone) {
  await new Promise((resolve) => setTimeout(resolve, 150 + Math.floor(phone.random() * 450)));
}

async function optionStates(group: Locator) {
  return group.getByRole("button").evaluateAll((buttons) => buttons.map((button) => ({
    pressed: button.getAttribute("aria-pressed") === "true",
    disabled: (button as HTMLButtonElement).disabled,
    label: button.querySelector(".choice-label")?.textContent ?? "",
  })));
}

// A step change re-covers the tray, so a control seen a moment ago may be gone.
// Only a control that is still present and still not clickable is a failure.
async function tap(control: Locator) {
  try {
    await control.click({ timeout: 4000 });
    return true;
  } catch (error) {
    if (await control.isVisible()) throw error;
    return false;
  }
}

// Returns the revealed tray, or null when the prompt moved on first.
async function inspect(phone: Phone) {
  const page = phone.page;
  const tray = page.getByRole("region", { name: "Your seat" });
  const cover = tray.getByRole("button", { name: /^Inspect/ });
  if (await cover.isVisible() && await tap(cover)) bump(phone, "inspect");
  const hideButton = tray.getByRole("button", { name: "Hide" });
  try {
    await expect(hideButton).toBeVisible({ timeout: 3000 });
  } catch {
    return null;
  }
  const heading = await tray.locator(".self-heading strong").innerText();
  phone.seatNo = Number(/seat (\d+)/.exec(heading)?.[1]);
  phone.lastHonor = await readHonor(page);
  return tray;
}

async function hide(phone: Phone) {
  const hideButton = phone.page.getByRole("region", { name: "Your seat" }).getByRole("button", { name: "Hide" });
  if (await hideButton.isVisible() && await tap(hideButton)) bump(phone, "hide");
}

async function send(phone: Phone, button: Locator, action: string) {
  const page = phone.page;
  const acknowledged = page.waitForResponse((response) => response.url().endsWith("/commands") && response.request().method() === "POST");
  await think(phone);
  await button.click();
  const response = await acknowledged;
  phone.timeline.push({ at: Date.now(), round: String(await readRound(page)), instruction: await readInstruction(page), action });
  expect(response.ok(), `${phone.label} write for ${action} failed with ${response.status()}`).toBe(true);
  try {
    await expect(button).toBeHidden({ timeout: 10_000 });
  } catch (error) {
    throw new Error(`${action} control still shown 10 s after acknowledgement: ${brief(error)}`);
  }
}

// Returns true when the seat submitted something.
async function act(phone: Phone): Promise<boolean> {
  const page = phone.page;
  const proceed = page.getByRole("button", { name: "Continue", exact: true });
  if (await proceed.isVisible() && await proceed.isEnabled()) {
    await inspect(phone);
    await hide(phone);
    await send(phone, proceed, "CONTINUE");
    bump(phone, "CONTINUE");
    return true;
  }
  if (!(await page.locator(".self-tray").isVisible())) return false;
  const tray = await inspect(phone);
  if (!tray) return false;
  const groups = tray.getByRole("group");
  if (await groups.count() === 0) {
    await hide(phone);
    return false;
  }

  const round = await readRound(page);
  const record = phone.drafts.get(round) ?? {};
  phone.drafts.set(round, record);
  const chosen: string[] = [];
  const groupLabel = await groups.first().locator("h3").innerText();
  const confirm = tray.getByRole("button", { name: /^Confirm/ });
  for (let pass = 0; pass < 6; pass++) {
    if (pass > 0 && await confirm.isEnabled()) break;
    const total = await groups.count();
    for (let index = 0; index < total; index++) {
      const group = groups.nth(index);
      const label = await group.locator("h3").innerText();
      const states = await optionStates(group);
      const buttons = group.getByRole("button");
      const open = states.map((state, i) => ({ ...state, i })).filter((state) => !state.disabled && !state.pressed);
      if (label.endsWith("(choose one)") && !states.some((state) => state.pressed) && open.length) {
        const pick = open[Math.floor(phone.random() * open.length)];
        await buttons.nth(pick.i).click();
        chosen.push(`${label}:${pick.label}`);
      } else if (label.endsWith("(choose two)")) {
        let pressed = states.filter((state) => state.pressed).length;
        const pool = [...open];
        while (pressed < 2 && pool.length) {
          const [pick] = pool.splice(Math.floor(phone.random() * pool.length), 1);
          await buttons.nth(pick.i).click();
          chosen.push(`${label}:${pick.label}`);
          pressed++;
        }
      } else if (label.endsWith("(choose any)") && pass === 0) {
        for (const option of open) {
          if (phone.random() < 0.6) {
            await buttons.nth(option.i).click();
            chosen.push(`${label}:${option.label}`);
          }
        }
      }
    }
  }
  await expect(confirm).toBeEnabled();

  if (groupLabel.startsWith("Card to keep")) {
    const options = (await optionStates(groups.first())).map((state) => state.label);
    const kept = chosen[0].slice(chosen[0].indexOf(":") + 1);
    if (options.length === 3) {
      record.pick1 = options;
      record.kept1 = kept;
    } else {
      expect(options).toHaveLength(2);
      record.pick2 = options;
      record.kept2 = kept;
      record.handAtPick2 = await tray.getByRole("list", { name: "Your hand" }).locator("strong").allInnerTexts();
    }
  }
  const kind = groupLabel.replace(/ \(choose \w+\)$/, "");
  bump(phone, kind);
  if (kind === "Cards to play") bump(phone, chosen.length ? "declare:play" : "declare:pass");
  if (kind === "Reaction") bump(phone, chosen.some((entry) => entry.endsWith(":Pass")) ? "react:pass" : "react:card");
  if (kind === "Exchange") bump(phone, chosen.some((entry) => entry.endsWith("No exchange")) ? "trade:none" : "trade:swap");
  await send(phone, confirm, kind);
  await hide(phone);
  return true;
}

async function playSeat(phone: Phone, deadline: number, stop: { failed: boolean }) {
  const page = phone.page;
  let lastChange = Date.now();
  let before = await screenSignature(page);
  for (;;) {
    if (stop.failed) return;
    if (await page.getByRole("heading", { name: "Match complete" }).isVisible()) return;
    if (Date.now() > deadline) throw new Error(`${phone.label} exceeded the 20 minute run limit`);
    let acted: boolean;
    try {
      acted = await act(phone);
    } catch (error) {
      if (stop.failed) return;
      if (process.env.PLAY_DEBUG) console.error(error);
      throw new Error(`${phone.label} at "${await readInstruction(page)}" (round ${await readRound(page)}): ${brief(error)}`);
    }
    const signature = await screenSignature(page);
    if (acted || signature !== before) lastChange = Date.now();
    before = signature;
    try {
      await page.waitForFunction((previous) => document.querySelector("main")?.textContent !== previous, await page.locator("main").textContent(), { timeout: 3000, polling: 100 });
    } catch {
      // Re-read the screen; a change may have landed between reads.
    }
    const after = await screenSignature(page);
    if (after !== before) {
      lastChange = Date.now();
      before = after;
    }
    if (Date.now() - lastChange > stallLimit) {
      throw new Error(`${phone.label} saw no progress for 45 s at "${await readInstruction(page)}"`);
    }
  }
}

function idsIn(text: string, prefix: "ninja" | "house") {
  return new Set(text.match(prefix === "ninja" ? /ninja-[a-z]+(?:-[a-z]+)*(?:-[1-6])?/g : /house-(?:(?:crane|lotus)-[1-5]|ronin)/g) ?? []);
}

function viewIn(payload: Payload): { stepId?: string; selfId?: string } | undefined {
  if (!payload.source.startsWith("/api/rooms/")) return;
  try {
    const body = JSON.parse(payload.text);
    return body.view ?? body;
  } catch {
    return undefined;
  }
}

test("B1 four Chrome phones play a clean match to visible results with mixed invites on small screens", async ({ browser }) => {
  const startedAt = Date.now();
  const deadline = startedAt + runLimit;
  const seed = Number.parseInt(run, 16);
  const observer = observerConnection();
  const phones: Phone[] = [];
  const snapshots = new Map<string, Snapshot>();
  let polling = true;
  let poller: Promise<void> | undefined;
  const summary: Record<string, unknown> = {
    case: "B1", commit: execSync("git rev-parse --short HEAD").toString().trim(),
    browser: `chrome channel ${browser.version()}`, seats: 4, viewports: viewports.map(({ width, height }) => `${width}x${height}`),
    seed: run,
  };
  try {
    for (let index = 0; index < 4; index++) phones.push(await openPhone(browser, index, seed));
    const [host, byCode, byLink, roundTrip] = phones;

    // Host registers through the UI and creates the room.
    await host.page.goto("/signup");
    await signUp(host.page, host.username, "Fern");
    await expect(host.page).toHaveURL(`${origin}/avatar`);
    await host.page.goto("/");
    await host.page.getByRole("button", { name: "Create room", exact: true }).click();
    await expect(host.page).toHaveURL(/\/room\/[0-9a-f-]{36}$/);
    const roomPath = new URL(host.page.url()).pathname;
    const roomId = roomPath.split("/").pop()!;
    const code = await host.page.locator(".invite-code").innerText();
    await expect(host.page.getByRole("button", { name: "Start match" })).toBeDisabled();

    // Seat 2 joins by typing the code.
    await byCode.page.goto("/signup");
    await signUp(byCode.page, byCode.username, "Rain");
    await expect(byCode.page).toHaveURL(`${origin}/avatar`);
    await byCode.page.goto("/");
    await byCode.page.getByLabel("Room code or invitation link").fill(` ${code.toLowerCase()} `);
    await byCode.page.getByRole("button", { name: "Join by code" }).click();
    await byCode.page.getByRole("button", { name: "Join room" }).click();
    await expect(byCode.page).toHaveURL(origin + roomPath);

    // Seat 3 opens the link the host copied with Share invite.
    await host.context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await host.page.getByRole("button", { name: "Share invite" }).click();
    await expect(host.page.getByRole("status")).toHaveText("Invitation link copied.");
    const copied = await host.page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toBe(`${origin}/join/${code}`);
    await byLink.page.goto("/signup");
    await signUp(byLink.page, byLink.username, "Comet");
    await expect(byLink.page).toHaveURL(`${origin}/avatar`);
    await byLink.page.goto(copied);
    await byLink.page.getByRole("button", { name: "Join room" }).click();
    await expect(byLink.page).toHaveURL(origin + roomPath);

    // Seat 4 opens the invite signed out, creates an account and returns to it.
    await roundTrip.page.goto(copied);
    await expect(roundTrip.page).toHaveURL(/\/login\?returnTo=/);
    await roundTrip.page.getByRole("link", { name: "Create an account" }).click();
    await expect(roundTrip.page).toHaveURL(/\/signup\?returnTo=/);
    await signUp(roundTrip.page, roundTrip.username, "Moth");
    await expect(roundTrip.page).toHaveURL(copied);
    await roundTrip.page.getByRole("button", { name: "Join room" }).click();
    await expect(roundTrip.page).toHaveURL(origin + roomPath);

    for (const phone of phones) {
      const roster = phone.page.getByRole("list", { name: "Players" });
      await expect(roster.getByRole("listitem")).toHaveCount(4);
      for (const other of phones) await expect(roster.getByText(other.username, { exact: true })).toBeVisible();
      await expect(roster.getByText("Not ready", { exact: true })).toHaveCount(4);
      await expect(phone.page.getByRole("button", { name: "Start match" })).toHaveCount(phone === host ? 1 : 0);
    }
    for (const phone of [byCode, byLink, roundTrip]) {
      await phone.page.getByRole("button", { name: "Mark ready", exact: true }).click();
      await expect(phone.page.getByRole("button", { name: "Mark not ready" })).toBeVisible();
    }
    await expect(host.page.getByRole("list", { name: "Players" }).getByText("Ready", { exact: true })).toHaveCount(3);
    await expect(host.page.getByRole("button", { name: "Start match" })).toBeDisabled();
    await host.page.getByRole("button", { name: "Mark ready", exact: true }).click();
    for (const phone of phones) {
      await expect(phone.page.getByRole("list", { name: "Players" }).getByText("Ready", { exact: true })).toHaveCount(4, { timeout: 10_000 });
    }
    await expect(host.page.getByRole("button", { name: "Start match" })).toBeEnabled();
    await host.page.getByRole("button", { name: "Start match" }).click();
    for (const phone of phones) await expect(phone.page).toHaveURL(`${origin}/play/${roomId}`, { timeout: 15_000 });
    const matchStartedAt = Date.now();

    const [room] = await observer`select match_id from private.rooms where id = ${roomId}`;
    const matchId: string = room.match_id;
    expect(matchId).toBeTruthy();
    const [secrets] = await observer.begin("read only", (tx) => tx`
      select entropy_key, state->'entropy'->>'streamId' as stream_id from private.matches where id = ${matchId}
    `);
    expect(secrets.entropy_key).toMatch(/^[0-9a-f]{64}$/);

    poller = (async () => {
      while (polling) {
        const [row] = await observer.begin("read only", (tx) => tx`
          select step_id, status, (state->>'round')::int as round, state->'phase'->>'kind' as phase,
                 state->'phase'->>'pick' as pick, state->'zones'->'packets' as packets, state->'zones'->'houses' as houses
          from private.matches where id = ${matchId}
        `);
        if (!row || row.status !== "live") break;
        if (row.phase === "draft" && row.pick === "1" && !snapshots.has(row.step_id)) {
          snapshots.set(row.step_id, { stepId: row.step_id, round: row.round, packets: row.packets, houses: row.houses });
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    })();

    // The HTML and RSC shells of the table carry no room or match data.
    for (const rsc of [false, true]) {
      const shell = await host.page.request.get(`/play/${roomId}`, { headers: rsc ? { RSC: "1" } : {} });
      expect(shell.headers()["cache-control"]).toBe("private, no-store");
      const body = await shell.text();
      for (const sentinel of [code, host.username, matchId, "ninja-", "house-", "honor-"]) expect(body.includes(sentinel)).toBe(false);
    }

    const stop = { failed: false };
    const seats = phones.map((phone) => playSeat(phone, deadline, stop).catch((error) => {
      stop.failed = true;
      throw error;
    }));
    try {
      await Promise.all(seats);
    } finally {
      await Promise.allSettled(seats);
    }
    const duration = Date.now() - matchStartedAt;
    polling = false;
    await poller;

    // Every phone shows the same terminal standings.
    const screens = await Promise.all(phones.map(async (phone) => {
      const page = phone.page;
      await expect(page.getByRole("heading", { name: "Match complete" })).toBeVisible();
      const winners = await page.locator(".results-winners").innerText();
      const rows = await page.getByRole("list", { name: "Final standings" }).getByRole("listitem").allInnerTexts();
      return { winners, rows: rows.map((row) => row.replace(/\s+/g, " ").replace(" (you)", "").trim()) };
    }));
    for (const screen of screens) expect(screen).toEqual(screens[0]);

    const results = await observer.begin("read only", (tx) => tx<{ username: string; points: number; won: boolean; forfeited: boolean }[]>`
      select p.username, r.points, r.won, r.forfeited from private.results r join private.profiles p using (user_id)
      where r.match_id = ${matchId} order by p.username
    `);
    const [finished] = await observer`select status, state, entropy_key from private.matches where id = ${matchId}`;
    expect(finished).toMatchObject({ status: "completed", state: null, entropy_key: null });
    expect(results).toHaveLength(4);
    expect(results.map(({ username }) => username)).toEqual(phones.map(({ username }) => username).sort());
    const max = Math.max(...results.map(({ points }) => points));
    expect(max).toBeGreaterThanOrEqual(10);
    expect(results.filter(({ won }) => won).map(({ username }) => username))
      .toEqual(results.filter(({ points }) => points === max).map(({ username }) => username));
    const displayedWinners = screens[0].winners.replace(/^Winners?: /, "").split(", ").sort();
    expect(displayedWinners).toEqual(results.filter(({ won }) => won).map(({ username }) => username));
    // The deciding round completes without a recap, so its awards are absent
    // from the last private view; that total can only grow into the result.
    const totals: { seat: string; lastPrivate: number; final: number }[] = [];
    for (const phone of phones) {
      const row = results.find(({ username }) => username === phone.username)!;
      expect(phone.lastHonor, `${phone.label} private total`).toBeLessThanOrEqual(row.points);
      totals.push({ seat: phone.label, lastPrivate: phone.lastHonor!, final: row.points });
      const own = screens[0].rows.find((text) => text.includes(phone.username))!;
      expect(own).toContain(`${row.points} point`);
    }
    summary.totals = totals;

    // Draft: three then two, the first keep stays in hand, and packets pass to the next seat.
    const rounds = Math.max(...phones.flatMap((phone) => [...phone.drafts.keys()]));
    let transfers = 0;
    const ordered = [...phones].sort((a, b) => a.seatNo! - b.seatNo!);
    for (let round = 1; round <= rounds; round++) {
      ordered.forEach((phone, index) => {
        const record = phone.drafts.get(round);
        expect(record?.pick1, `${phone.label} round ${round} first pick`).toHaveLength(3);
        expect(record?.pick2, `${phone.label} round ${round} second pick`).toHaveLength(2);
        expect(record!.handAtPick2).toContain(record!.kept1);
        const next = ordered[(index + 1) % ordered.length].drafts.get(round)!;
        expect(next.pick2!.slice().sort()).toEqual(record!.pick1!.filter((card) => card !== record!.kept1).sort());
        transfers++;
      });
    }

    // Privacy: no secrets or canonical fields anywhere, and each round's first
    // draft view names only the viewer's own packet and House.
    let scanned = 0;
    for (const phone of phones) {
      for (const payload of phone.payloads) {
        scanned++;
        expect(payload.text.includes(secrets.entropy_key), `${phone.label} ${payload.source} entropy`).toBe(false);
        if (secrets.stream_id) expect(payload.text.includes(secrets.stream_id), `${phone.label} ${payload.source} stream`).toBe(false);
        expect(payload.text.includes("honor-"), `${phone.label} ${payload.source} token id`).toBe(false);
        expect(canonicalKeys.test(payload.text), `${phone.label} ${payload.source} canonical key`).toBe(false);
      }
    }
    let pointInTime = 0;
    expect(snapshots.size).toBe(rounds);
    for (const snapshot of snapshots.values()) {
      for (const phone of phones) {
        const views = phone.payloads.filter((payload) => viewIn(payload)?.stepId === snapshot.stepId);
        expect(views.length, `${phone.label} saw round ${snapshot.round}`).toBeGreaterThan(0);
        const selfId = viewIn(views[0])!.selfId!;
        for (const view of views) {
          expect([...idsIn(view.text, "ninja")].sort()).toEqual([...snapshot.packets[selfId]].sort());
          expect([...idsIn(view.text, "house")]).toEqual([snapshot.houses[selfId]]);
          pointInTime++;
        }
      }
    }

    const errors = phones.flatMap((phone) => phone.errors.map((error) => `${phone.label}: ${error}`));
    const failedWrites = phones.flatMap((phone) => phone.failedWrites.map((error) => `${phone.label}: ${error}`));
    expect(errors).toEqual([]);
    expect(failedWrites).toEqual([]);
    const coverage: Record<string, number> = {};
    for (const phone of phones) for (const [key, value] of Object.entries(phone.coverage)) coverage[key] = (coverage[key] ?? 0) + value;
    Object.assign(summary, {
      terminal: "results visible on 4/4 phones",
      rounds,
      durationSeconds: Math.round(duration / 1000),
      winnerAgreement: true,
      winners: displayedWinners.length,
      maxPoints: max,
      resultRows: results.length,
      draftTransfersChecked: transfers,
      payloadsScanned: scanned,
      pointInTimeViewsChecked: pointInTime,
      coverage,
      pageErrors: 0,
      failedWrites: 0,
    });
  } catch (error) {
    summary.failure = error instanceof Error ? error.message.split("\n")[0].slice(0, 300) : "unknown";
    summary.timeline = phones.map((phone) => ({ seat: phone.label, steps: phone.timeline.slice(-15) }));
    throw error;
  } finally {
    polling = false;
    await poller?.catch(() => undefined);
    summary.finishedAt = new Date().toISOString();
    await mkdir("tmp/play-evidence", { recursive: true });
    await writeFile(join("tmp/play-evidence", `b1-${run}.json`), JSON.stringify(summary, null, 2));
    console.log(`B1 summary: ${JSON.stringify(summary)}`);
    await Promise.race([
      Promise.allSettled(phones.map((phone) => phone.context.close())),
      new Promise((resolve) => setTimeout(resolve, 15_000)),
    ]);
    await observer.end({ timeout: 5 });
  }
});
