import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import postgres from "postgres";

// Shared drivers for the browser playthroughs. Seats decide only from their
// own screen. The read-only database observer is used for point-in-time
// privacy checks and for comparing finalized results.

export const origin = "http://127.0.0.1:3000";
export const password = "playthrough-passphrase";
export const stallLimit = 45_000;
export const runLimit = 20 * 60_000;
export const viewports = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 320, height: 568 },
];
export const canonicalKeys = /"(houseBox|packets|checkpoint|entropy|diagnostics|unused|zones|retiredStreams|stack|houses)"\s*:/;

export type Payload = { at: number; source: string; text: string };
export type DraftRecord = { pick1?: string[]; kept1?: string; pick2?: string[]; kept2?: string; handAtPick2?: string[] };
export type Phone = {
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
  // The House this seat first saw for itself in each round.
  houses: Map<number, string>;
  seatNo?: number;
  lastHonor?: number;
  random: () => number;
};
// Per-seat hooks for planned disruptions. Hooks run inside that seat's own
// loop, so the seat takes no other action while one is running.
export type Decision = { kind: string; round: number; options: string[]; chosen: string[]; confirm: Locator; tray: Locator };
export type SeatHooks = {
  beforeAct?: (phone: Phone) => Promise<void>;
  afterAct?: (phone: Phone) => Promise<void>;
  // Returns true when the hook sent the confirmation itself.
  submit?: (phone: Phone, decision: Decision) => Promise<boolean>;
};
// Shared by every seat loop. While an outage is planned, waiting seats do not
// count toward the 45 s stall limit, which restarts when the outage ends.
export type PlayControl = { failed: boolean; outages: number; resumedAt: number };
export type Snapshot = { stepId: string; round: number; packets: Record<string, string[]>; houses: Record<string, string> };
export type Observer = ReturnType<typeof observerConnection>;
export type MatchSecrets = { entropy_key: string; stream_id: string | null };
export type ResultRow = { username: string; points: number; won: boolean; forfeited: boolean };
export type Screen = { winners: string; rows: string[] };
type View = {
  stepId?: string | null;
  selfId?: string;
  matchId?: string | null;
  revision?: number;
  rosterEpoch?: number;
};
export type StaleView = { matchId: string; stepId: string; revision: number; rosterEpoch: number };

export function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function observerConnection() {
  const url = new URL(process.env.DATABASE_URL ?? "postgresql://night_app@127.0.0.1:54322/postgres");
  if (url.hostname !== "127.0.0.1" || url.port !== "54322") throw new Error("The observer only reads the local database.");
  return postgres({
    host: "127.0.0.1", port: 54322, database: url.pathname.slice(1) || "postgres",
    username: "postgres", password: process.env.LOCAL_DB_ADMIN_PASSWORD ?? "postgres", max: 2, onnotice: () => undefined,
  });
}

export async function openPhone(browser: Browser, index: number, seed: number, caseId: string, run: string): Promise<Phone> {
  const viewport = viewports[index % viewports.length];
  const context = await browser.newContext({ baseURL: origin, viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const phone: Phone = {
    label: `seat-${index + 1}`, username: `${caseId}_${run}_${index + 1}`, viewport, context, page,
    payloads: [], errors: [], failedWrites: [], timeline: [], coverage: {}, drafts: new Map(), houses: new Map(),
    random: seeded(seed + index),
  };
  await watchPage(phone, page);
  return phone;
}

// Records page errors, failed writes and every payload a tab of this account receives.
export async function watchPage(phone: Phone, page: Page) {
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
}

// Per-match records start empty; page errors and failed writes stay cumulative.
export function resetMatchRecords(phone: Phone) {
  phone.payloads = [];
  phone.timeline = [];
  phone.coverage = {};
  phone.drafts = new Map();
  phone.houses = new Map();
  phone.seatNo = undefined;
  phone.lastHonor = undefined;
}

export async function closePhones(phones: Phone[]) {
  await Promise.race([
    Promise.allSettled(phones.map((phone) => phone.context.close())),
    new Promise((resolve) => setTimeout(resolve, 15_000)),
  ]);
}

export async function signUp(page: Page, username: string, avatar: string) {
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page.getByText(avatar, { exact: true }).click();
  await page.getByRole("button", { name: "Create account" }).click();
}

export async function signIn(page: Page, username: string) {
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

export function bump(phone: Phone, key: string) {
  phone.coverage[key] = (phone.coverage[key] ?? 0) + 1;
}

export async function screenSignature(page: Page) {
  return page.locator("main").innerText().catch(() => "");
}

export async function textOf(locator: Locator) {
  return await locator.count() ? locator.first().innerText().catch(() => "") : "";
}

export async function readRound(page: Page) {
  return Number(/Round (\d+)/.exec(await textOf(page.locator(".play-round")))?.[1] ?? 0);
}

export async function readInstruction(page: Page) {
  return textOf(page.locator(".play-instruction"));
}

// Keeps the failing expectation and locator, never the call log or element markup.
export function brief(error: unknown) {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/\u001b\[\d+m/g, "").split("\n").filter((line) => line.trim() && !/^\s*(-|Call log)|<[a-z]/.test(line))
    .slice(0, 4).join(" | ").slice(0, 400);
}

export async function readHonor(page: Page) {
  const text = await page.locator(".private-details p", { hasText: /^Your Honor:/ }).innerText();
  const total = /= (\d+)$/.exec(text.trim());
  return total ? Number(total[1]) : 0;
}

export async function think(phone: Phone) {
  await new Promise((resolve) => setTimeout(resolve, 150 + Math.floor(phone.random() * 450)));
}

export async function optionStates(group: Locator) {
  return group.getByRole("button").evaluateAll((buttons) => buttons.map((button) => ({
    pressed: button.getAttribute("aria-pressed") === "true",
    disabled: (button as HTMLButtonElement).disabled,
    label: button.querySelector(".choice-label")?.textContent ?? "",
  })));
}

// A step change re-covers the tray, so a control seen a moment ago may be gone.
// Only a control that is still present and still not clickable is a failure.
export async function tap(control: Locator) {
  try {
    await control.click({ timeout: 4000 });
    return true;
  } catch (error) {
    if (await control.isVisible()) throw error;
    return false;
  }
}

// Returns the revealed tray, or null when the prompt moved on first.
export async function inspect(phone: Phone) {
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
  try {
    const heading = await tray.locator(".self-heading strong").evaluate((node) => (node.textContent ?? "").trim());
    phone.seatNo = Number(/seat (\d+)/.exec(heading)?.[1]);
    phone.lastHonor = await readHonor(page);
    const round = await readRound(page);
    if (!phone.houses.has(round)) {
      const house = await tray.locator(".private-details p", { hasText: /^Your House:/ })
        .evaluate((node) => (node.textContent ?? "").trim());
      phone.houses.set(round, house.replace(/^Your House:\s*/, "").trim());
    }
  } catch {
    return null;
  }
  return tray;
}

export async function hide(phone: Phone) {
  const hideButton = phone.page.getByRole("region", { name: "Your seat" }).getByRole("button", { name: "Hide" });
  if (await hideButton.isVisible() && await tap(hideButton)) bump(phone, "hide");
}

// Synchronized confirmations pass pause = false so every seat taps together.
export async function send(phone: Phone, button: Locator, action: string, pause = true) {
  const page = phone.page;
  // Rematch tables can be slower to acknowledge while sockets resubscribe.
  const acknowledged = page.waitForResponse(
    (response) => response.url().endsWith("/commands") && response.request().method() === "POST",
    { timeout: 30_000 },
  );
  if (pause) await think(phone);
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

// Choice headings can detach when eleven phones advance the shared step.
// Prefer textContent over visibility-gated innerText, and bail to retry.
async function choiceHeading(group: Locator) {
  try {
    return await group.locator("h3").evaluate((node) => (node.textContent ?? "").trim(), undefined, { timeout: 3_000 });
  } catch {
    return null;
  }
}

function isTransientUiError(error: unknown) {
  const text = brief(error);
  return /Timeout|not attached|detached|Target closed|Execution context was destroyed/i.test(text);
}

// Returns true when the seat submitted something.
export async function act(phone: Phone, hooks: SeatHooks = {}): Promise<boolean> {
  const page = phone.page;
  try {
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
    const groupLabel = await choiceHeading(groups.first());
    if (!groupLabel) {
      await hide(phone);
      return false;
    }
    const confirm = tray.getByRole("button", { name: /^Confirm/ });
    for (let pass = 0; pass < 6; pass++) {
      if (pass > 0 && await confirm.isEnabled().catch(() => false)) break;
      const total = await groups.count();
      for (let index = 0; index < total; index++) {
        const group = groups.nth(index);
        const label = await choiceHeading(group);
        if (!label) {
          await hide(phone);
          return false;
        }
        const states = await optionStates(group);
        const buttons = group.getByRole("button");
        const open = states.map((state, i) => ({ ...state, i })).filter((state) => !state.disabled && !state.pressed);
        if (label.endsWith("(choose one)") && !states.some((state) => state.pressed) && open.length) {
          const pick = open[Math.floor(phone.random() * open.length)];
          if (!(await tap(buttons.nth(pick.i)))) {
            await hide(phone);
            return false;
          }
          chosen.push(`${label}:${pick.label}`);
        } else if (label.endsWith("(choose two)")) {
          let pressed = states.filter((state) => state.pressed).length;
          const pool = [...open];
          while (pressed < 2 && pool.length) {
            const [pick] = pool.splice(Math.floor(phone.random() * pool.length), 1);
            if (!(await tap(buttons.nth(pick.i)))) {
              await hide(phone);
              return false;
            }
            chosen.push(`${label}:${pick.label}`);
            pressed++;
          }
        } else if (label.endsWith("(choose any)") && pass === 0) {
          for (const option of open) {
            if (phone.random() < 0.6) {
              if (!(await tap(buttons.nth(option.i)))) {
                await hide(phone);
                return false;
              }
              chosen.push(`${label}:${option.label}`);
            }
          }
        }
      }
    }
    try {
      await expect(confirm).toBeEnabled({ timeout: 5_000 });
    } catch {
      await hide(phone);
      return false;
    }

    const options = (await optionStates(groups.first())).map((state) => state.label);
    if (groupLabel.startsWith("Card to keep")) {
      const kept = chosen[0]?.slice(chosen[0].indexOf(":") + 1);
      if (!kept) {
        await hide(phone);
        return false;
      }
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
    const handled = await hooks.submit?.(phone, { kind, round, options, chosen, confirm, tray });
    if (!handled) await send(phone, confirm, kind);
    await hide(phone);
    return true;
  } catch (error) {
    if (isTransientUiError(error)) {
      await hide(phone).catch(() => undefined);
      return false;
    }
    throw error;
  }
}

export function playControl(): PlayControl {
  return { failed: false, outages: 0, resumedAt: 0 };
}

// Runs a deliberate interruption that other seats are expected to wait on.
export async function plannedOutage<T>(control: PlayControl, interruption: () => Promise<T>) {
  control.outages++;
  try {
    return await interruption();
  } finally {
    control.outages--;
    control.resumedAt = Date.now();
  }
}

export async function playSeat(phone: Phone, deadline: number, stop: PlayControl, hooks: SeatHooks = {}) {
  const page = phone.page;
  let lastChange = Date.now();
  let before = await screenSignature(page);
  for (;;) {
    if (stop.failed) return;
    if (await page.getByRole("heading", { name: "Match complete" }).isVisible()) return;
    if (Date.now() > deadline) throw new Error(`${phone.label} exceeded the 20 minute run limit`);
    let acted: boolean;
    try {
      await hooks.beforeAct?.(phone);
      acted = await act(phone, hooks);
      if (acted) await hooks.afterAct?.(phone);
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
    if (stop.outages > 0) lastChange = Date.now();
    lastChange = Math.max(lastChange, stop.resumedAt);
    if (Date.now() - lastChange > stallLimit) {
      throw new Error(`${phone.label} saw no progress for 45 s at "${await readInstruction(page)}"`);
    }
  }
}

// Every seat runs its own loop; the first failure stops the others.
export async function playToResults(phones: Phone[], deadline: number, hooks: SeatHooks = {}, stop = playControl()) {
  const seats = phones.map((phone) => playSeat(phone, deadline, stop, hooks).catch((error) => {
    stop.failed = true;
    throw error;
  }));
  try {
    await Promise.all(seats);
  } finally {
    await Promise.allSettled(seats);
  }
}

export function idsIn(text: string, prefix: "ninja" | "house") {
  return new Set(text.match(prefix === "ninja" ? /ninja-[a-z]+(?:-[a-z]+)*(?:-[1-6])?/g : /house-(?:(?:crane|lotus)-[1-5]|ronin)/g) ?? []);
}

export function viewIn(payload: Payload): View | undefined {
  if (!payload.source.startsWith("/api/rooms/")) return;
  try {
    const body = JSON.parse(payload.text);
    return body.view ?? body;
  } catch {
    return undefined;
  }
}

// The newest room view this phone itself received for the match, as a stale
// client would still hold it.
export function lastViewOf(phone: Phone, matchId: string): StaleView | undefined {
  for (let index = phone.payloads.length - 1; index >= 0; index--) {
    const view = viewIn(phone.payloads[index]);
    if (view?.matchId === matchId && view.stepId && typeof view.revision === "number" && typeof view.rosterEpoch === "number") {
      return { matchId, stepId: view.stepId, revision: view.revision, rosterEpoch: view.rosterEpoch };
    }
  }
}

// Sent outside the page so the deliberate rejection is not counted as an
// unexpected failed write; uses the phone's own session cookies.
export async function sendStale(phone: Phone, roomId: string, stale: StaleView, kind: "CONTINUE" | "CHOOSE") {
  const response = await phone.context.request.post(`${origin}/api/rooms/${roomId}/commands`, {
    headers: { Origin: origin, "Content-Type": "application/json" },
    data: {
      requestId: randomUUID(),
      issuedAt: new Date().toISOString(),
      matchId: stale.matchId,
      stepId: stale.stepId,
      expectedRevision: stale.revision,
      rosterEpoch: stale.rosterEpoch,
      kind,
      payload: kind === "CONTINUE" ? {} : { choice: { type: "REACT", react: "pass" } },
    },
    failOnStatusCode: false,
  });
  const body = await response.json().catch(() => ({}));
  return { status: response.status(), code: typeof body.code === "string" ? body.code : undefined };
}

export async function expectLobby(phones: Phone[], host: Phone) {
  for (const phone of phones) {
    const roster = phone.page.getByRole("list", { name: "Players" });
    await expect(roster.getByRole("listitem")).toHaveCount(phones.length);
    for (const other of phones) await expect(roster.getByText(other.username, { exact: true })).toBeVisible();
    await expect(roster.getByText("Not ready", { exact: true })).toHaveCount(phones.length);
    await expect(phone.page.getByRole("button", { name: "Start match" })).toHaveCount(phone === host ? 1 : 0);
  }
  await expect(host.page.getByRole("button", { name: "Start match" })).toBeDisabled();
}

// Guests ready first so the host's Start stays disabled until the last badge.
export async function readyAndStart(phones: Phone[], host: Phone, roomId: string) {
  const guests = phones.filter((phone) => phone !== host);
  for (const phone of guests) {
    await phone.page.getByRole("button", { name: "Mark ready", exact: true }).click();
    await expect(phone.page.getByRole("button", { name: "Mark not ready" })).toBeVisible();
  }
  await expect(host.page.getByRole("list", { name: "Players" }).getByText("Ready", { exact: true })).toHaveCount(guests.length);
  await expect(host.page.getByRole("button", { name: "Start match" })).toBeDisabled();
  await host.page.getByRole("button", { name: "Mark ready", exact: true }).click();
  for (const phone of phones) {
    await expect(phone.page.getByRole("list", { name: "Players" }).getByText("Ready", { exact: true }))
      .toHaveCount(phones.length, { timeout: 10_000 });
  }
  await expect(host.page.getByRole("button", { name: "Start match" })).toBeEnabled();
  await host.page.getByRole("button", { name: "Start match" }).click();
  for (const phone of phones) {
    await expect(phone.page).toHaveURL(`${origin}/play/${roomId}`, { timeout: 15_000 });
    await expect(phone.page.locator(".play-round")).toBeVisible({ timeout: 15_000 });
  }
}

export async function startedMatch(observer: Observer, roomId: string) {
  const [room] = await observer`select match_id from private.rooms where id = ${roomId}`;
  const matchId: string = room.match_id;
  expect(matchId).toBeTruthy();
  const [secrets] = await observer.begin("read only", (tx) => tx<MatchSecrets[]>`
    select entropy_key, state->'entropy'->>'streamId' as stream_id from private.matches where id = ${matchId}
  `);
  expect(secrets.entropy_key).toMatch(/^[0-9a-f]{64}$/);
  return { matchId, secrets };
}

// Records each round's first draft deal for the point-in-time privacy check.
export function watchDraftSnapshots(observer: Observer, matchId: string) {
  const snapshots = new Map<string, Snapshot>();
  let polling = true;
  const poller = (async () => {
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
  return {
    snapshots,
    async stop() {
      polling = false;
      await poller;
    },
  };
}

// The HTML and RSC shells of the table carry no room or match data.
export async function expectPrivateShells(page: Page, roomId: string, sentinels: string[]) {
  for (const rsc of [false, true]) {
    const shell = await page.request.get(`/play/${roomId}`, { headers: rsc ? { RSC: "1" } : {} });
    expect(shell.headers()["cache-control"]).toBe("private, no-store");
    const body = await shell.text();
    for (const sentinel of sentinels) expect(body.includes(sentinel)).toBe(false);
  }
}

// Round 1 of a new match: nobody holds Honor, everyone is alive, no House is
// revealed, the hand is empty before the first keep and only the deal is known.
export async function expectFreshTable(phone: Phone, seats: number) {
  const page = phone.page;
  await expect(page.locator(".play-round")).toHaveText("Round 1");
  const tray = page.getByRole("region", { name: "Your seat" });
  const status = tray.locator(".self-heading .field-hint");
  await expect(status).toContainText("In the round");
  await expect(status).toContainText("◆0");
  await expect(status).not.toContainText("revealed");
  const chips = page.getByRole("list", { name: "Other players, clockwise from your left" }).getByRole("button");
  await expect(chips).toHaveCount(seats - 1);
  for (const label of await chips.evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label") ?? ""))) {
    expect(label, `${phone.label} sees ${label}`).toContain("0 Honor tokens");
    expect(label).not.toContain("out this round");
    expect(label).not.toContain("revealed");
  }
  await tray.getByRole("button", { name: /^Inspect/ }).click();
  const details = tray.locator(".private-details");
  await expect(details.locator("p", { hasText: /^Your Honor:/ })).toHaveText("Your Honor: no tokens yet");
  await expect(details.getByText("No cards in hand.", { exact: true })).toBeVisible();
  const known = await details.locator(".observations li").allInnerTexts();
  expect(known.length, `${phone.label} observations at round 1`).toBeLessThanOrEqual(1);
  for (const entry of known) expect(entry).toMatch(/^Dealt: /);
  await tray.getByRole("button", { name: "Hide" }).click();
}

async function statPairs(region: Locator) {
  const pairs = await region.locator("dl > div").evaluateAll((items) => items.map((item) => [
    item.querySelector("dt")?.textContent?.trim() ?? "",
    item.querySelector("dd")?.textContent?.trim() ?? "",
  ]));
  return Object.fromEntries(pairs) as Record<string, string>;
}

function percent(wins: number, games: number) {
  return `${Math.round(games ? (wins / games) * 100 : 0)}%`;
}

// The results screen counts this match exactly once in the viewer's stats, and
// the final-round Honor in the delta matches the viewer's standings row.
export async function expectResultsDelta(phone: Phone, before: { games: number; wins: number }, won: boolean) {
  const page = phone.page;
  await expect(page.getByRole("heading", { name: "Match complete" })).toBeVisible();
  const standings = page.getByRole("list", { name: "Final standings" });
  await expect(standings).toBeVisible();
  const region = page.getByRole("region", { name: "Your stats this match", exact: true });
  await expect(region.getByRole("heading", { name: "Your stats", exact: true })).toBeVisible();
  const after = { games: before.games + 1, wins: before.wins + (won ? 1 : 0) };
  expect(await statPairs(region), `${phone.label} stats delta`).toEqual({
    Games: `${before.games} → ${after.games}`,
    Wins: `${before.wins} → ${after.wins}`,
    "Win rate": `${percent(before.wins, before.games)} → ${percent(after.wins, after.games)}`,
  });
  // Prefer allInnerTexts: 11 dense standings often sit off-screen on 320 px phones,
  // and visibility-gated innerText would time out. Boundary match avoids `_1` ⊂ `_10`.
  const rows = (await standings.getByRole("listitem").allInnerTexts())
    .map((row) => row.replace(/\s+/g, " ").replace(" (you)", "").trim());
  const own = standingTextFor(rows, phone.username);
  expect(own, `${phone.label} standing row`).toBeTruthy();
  // Do not let `[\d +]+` eat the trailing points total (`+3 9 points` → `3 9`).
  const award = /Final Honor \+(\d+(?: \+ \d+)*)/.exec(own!)?.[1];
  if (award) await expect(region.getByText(`Final-round Honor: +${award}`, { exact: true })).toBeVisible();
  else await expect(region.getByText("No Honor from the final round.", { exact: true })).toBeVisible();
  return { awarded: Boolean(award) };
}

export async function readScreens(phones: Phone[]): Promise<Screen[]> {
  return Promise.all(phones.map(async (phone) => {
    const page = phone.page;
    await expect(page.getByRole("heading", { name: "Match complete" })).toBeVisible();
    const winners = await page.locator(".results-winners").innerText();
    const rows = await page.getByRole("list", { name: "Final standings" }).getByRole("listitem").allInnerTexts();
    return { winners, rows: rows.map((row) => row.replace(/\s+/g, " ").replace(" (you)", "").trim()) };
  }));
}

// Usernames are `CASE_run_N`. Prefer a trailing boundary so `_1` does not match `_10`.
export function standingTextFor(rows: string[], username: string) {
  return rows.find((text) => {
    const at = text.indexOf(username);
    if (at < 0) return false;
    const after = text[at + username.length];
    return after === undefined || /\s/.test(after);
  });
}

// A plain array, so results from separate reads compare by rows alone.
export async function readResults(observer: Observer, matchId: string): Promise<ResultRow[]> {
  return [...await observer.begin("read only", (tx) => tx<ResultRow[]>`
    select p.username, r.points, r.won, r.forfeited from private.results r join private.profiles p using (user_id)
    where r.match_id = ${matchId} order by p.username
  `)];
}

export async function verifyMatch(
  phones: Phone[], observer: Observer, matchId: string, secrets: MatchSecrets, snapshots: Map<string, Snapshot>,
) {
  // Every phone shows the same terminal standings.
  const screens = await readScreens(phones);
  for (const screen of screens) expect(screen).toEqual(screens[0]);

  const results = await readResults(observer, matchId);
  const [finished] = await observer`select status, state, entropy_key from private.matches where id = ${matchId}`;
  expect(finished).toMatchObject({ status: "completed", state: null, entropy_key: null });
  expect(results).toHaveLength(phones.length);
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
    const own = standingTextFor(screens[0].rows, phone.username);
    expect(own, `${phone.label} standing row`).toBeTruthy();
    expect(own).toContain(`${row.points} point`);
  }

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

  expectNoUnexpectedErrors(phones);
  const coverage: Record<string, number> = {};
  for (const phone of phones) for (const [key, value] of Object.entries(phone.coverage)) coverage[key] = (coverage[key] ?? 0) + value;
  return { screens, results, displayedWinners, max, totals, rounds, transfers, scanned, pointInTime, coverage };
}

export function expectNoUnexpectedErrors(phones: Phone[]) {
  const errors = phones.flatMap((phone) => phone.errors.map((error) => `${phone.label}: ${error}`));
  const failedWrites = phones.flatMap((phone) => phone.failedWrites.map((error) => `${phone.label}: ${error}`));
  expect(errors).toEqual([]);
  expect(failedWrites).toEqual([]);
}

// History cards are newest first; each must list exactly that match's finalized points.
export async function expectProfile(phone: Phone, matches: ResultRow[][]) {
  const page = phone.page;
  await page.goto("/avatar");
  await expect(page.getByText(`Signed in as ${phone.username}`, { exact: true })).toBeVisible();
  const own = matches.map((rows) => rows.find(({ username }) => username === phone.username)!);
  const wins = own.filter(({ won }) => won).length;
  const stats = page.getByRole("region", { name: "Your stats", exact: true });
  await expect(stats).toBeVisible();
  expect(await statPairs(stats), `${phone.label} profile stats`).toMatchObject({
    Games: String(matches.length),
    Wins: String(wins),
    "Win rate": percent(wins, matches.length),
  });
  const cards = page.getByRole("region", { name: "Recent matches" }).locator(".history-card");
  await expect(cards).toHaveCount(matches.length);
  for (const [index, rows] of [...matches].reverse().entries()) {
    const card = cards.nth(index);
    const self = rows.find(({ username }) => username === phone.username)!;
    const outcome = self.won ? "Won" : self.forfeited ? "Forfeited" : "Finished";
    await expect(card.locator(".history-head")).toContainText(`${outcome} · ${self.points} pts`);
    const listed = await card.locator(".history-standings > li").evaluateAll((items) => items.map((item) => {
      const spans = item.querySelectorAll(":scope > span");
      return `${item.querySelector("strong")?.textContent ?? ""}:${spans[spans.length - 1]?.textContent ?? ""}`;
    }));
    expect(listed.sort(), `${phone.label} history card ${index + 1}`)
      .toEqual(rows.map(({ username, points }) => `${username}:${points}`).sort());
  }
}

// The board keeps the top 50, so seats can fall off a busy local database.
export async function expectLeaderboard(phone: Phone, phones: Phone[], matches: ResultRow[][]) {
  const page = phone.page;
  await page.goto("/leaderboard");
  const board = page.getByRole("list", { name: "Leaderboard" });
  await expect(board).toBeVisible();
  const entries = await board.getByRole("listitem").evaluateAll((items) => items.map((item) => ({
    username: item.querySelector(".leaderboard-name strong")?.textContent ?? "",
    line: item.querySelector(".leaderboard-name .field-hint")?.textContent ?? "",
  })));
  let listed = 0;
  for (const seat of phones) {
    const wins = matches.filter((rows) => rows.find(({ username }) => username === seat.username)!.won).length;
    const entry = entries.find(({ username }) => username === seat.username);
    if (!entry) {
      expect(entries.length, `${seat.username} missing from a board with room`).toBe(50);
      continue;
    }
    expect(entry.line).toBe(`${wins} wins · ${percent(wins, matches.length)} · ${matches.length} games`);
    listed++;
  }
  return { listed, boardSize: entries.length };
}

export const avatars = ["Fern", "Rain", "Comet", "Moth", "Ember", "Dusk", "Marigold", "Reed", "Tide", "Plum", "Frost", "Flint"];
export type Room = { host: Phone; roomId: string; roomPath: string; code: string };

export async function register(phone: Phone, index: number) {
  await phone.page.goto("/signup");
  await signUp(phone.page, phone.username, avatars[index % avatars.length]);
  await expect(phone.page).toHaveURL(`${origin}/avatar`);
}

export async function createRoom(host: Phone): Promise<Room> {
  await host.page.goto("/");
  await host.page.getByRole("button", { name: "Create room", exact: true }).click();
  await expect(host.page).toHaveURL(/\/room\/[0-9a-f-]{36}$/);
  const roomPath = new URL(host.page.url()).pathname;
  const code = await host.page.locator(".invite-code").innerText();
  return { host, roomId: roomPath.split("/").pop()!, roomPath, code };
}

// Opens the invitation by typed code or by link and presses Join; the caller
// checks the outcome.
export async function requestSeat(phone: Phone, room: Room, method: "code" | "link") {
  const page = phone.page;
  if (method === "code") {
    await page.goto("/");
    await page.getByLabel("Room code or invitation link").fill(room.code);
    await page.getByRole("button", { name: "Join by code" }).click();
  } else {
    await page.goto(`${origin}/join/${room.code}`);
  }
  await page.getByRole("button", { name: "Join room" }).click();
}

// Registers every seat through the UI, creates the room on the first phone and
// seats the rest, alternating code and link invitations.
export async function seatRoom(phones: Phone[]): Promise<Room> {
  const [host, ...guests] = phones;
  await register(host, 0);
  const room = await createRoom(host);
  for (const [index, guest] of guests.entries()) {
    await register(guest, index + 1);
    await requestSeat(guest, room, index % 2 === 0 ? "code" : "link");
    await expect(guest.page).toHaveURL(origin + room.roomPath);
  }
  await expectLobby(phones, host);
  return room;
}

export function barrier(count: number, label: string, timeout = 60_000) {
  let arrived = 0;
  let open!: () => void;
  const opened = new Promise<void>((resolve) => { open = resolve; });
  return async () => {
    if (++arrived === count) open();
    let timer: NodeJS.Timeout | undefined;
    const expired = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label}: ${arrived} of ${count} seats arrived within ${timeout / 1000} s`)), timeout);
    });
    try {
      await Promise.race([opened, expired]);
    } finally {
      clearTimeout(timer);
    }
  };
}

export function seatChips(page: Page) {
  return page.getByRole("list", { name: "Other players, clockwise from your left" }).getByRole("button");
}

export async function chipLabels(page: Page) {
  return seatChips(page).evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label") ?? ""));
}

export function chipLabelOf(labels: string[], username: string) {
  return labels.find((label) => label.startsWith(`${username}, seat `)) ?? "";
}

// Nine or more seats use the two-row grid. Every chip keeps a 44 px target,
// stays inside the viewport, overlaps no other chip and is the topmost element
// at its center; the cover over this seat's own cards stays reachable.
export async function expectDenseTable(phone: Phone, seats: number) {
  const page = phone.page;
  const ring = page.getByRole("list", { name: "Other players, clockwise from your left" });
  await expect(ring).toHaveClass(/is-dense/);
  await expect(seatChips(page)).toHaveCount(seats - 1);
  await page.evaluate(() => window.scrollTo(0, 0));
  const layout = await ring.evaluate((list) => {
    const items = [...list.querySelectorAll<HTMLElement>(":scope > li")];
    return items.map((item) => {
      const button = item.querySelector("button")!;
      const box = button.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      const hit = document.elementFromPoint(x, y);
      return {
        row: getComputedStyle(item).gridRowStart,
        left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height,
        topmost: hit !== null && button.contains(hit),
      };
    });
  });
  const rows = new Map<string, number>();
  for (const chip of layout) rows.set(chip.row, (rows.get(chip.row) ?? 0) + 1);
  expect([...rows.keys()].sort(), `${phone.label} dense rows`).toEqual(["1", "2"]);
  for (const count of rows.values()) expect(count).toBeLessThanOrEqual(5);
  let touching = 0;
  for (const [index, chip] of layout.entries()) {
    expect(chip.width, `${phone.label} chip ${index + 1} width`).toBeGreaterThanOrEqual(44);
    expect(chip.height, `${phone.label} chip ${index + 1} height`).toBeGreaterThanOrEqual(44);
    expect(chip.left).toBeGreaterThanOrEqual(0);
    expect(chip.right).toBeLessThanOrEqual(phone.viewport.width + 0.5);
    expect(chip.topmost, `${phone.label} chip ${index + 1} obstructed`).toBe(true);
    for (const other of layout.slice(index + 1)) {
      const across = Math.min(chip.right, other.right) - Math.max(chip.left, other.left);
      const down = Math.min(chip.bottom, other.bottom) - Math.max(chip.top, other.top);
      if (across <= 0.5 || down <= 0.5) continue;
      // Staggered rows may meet at an edge; both targets must keep 44 px clear.
      touching++;
      const clear = down < across
        ? Math.min(chip.height, other.height) - down
        : Math.min(chip.width, other.width) - across;
      expect(clear, `${phone.label} chips ${index + 1} overlap`).toBeGreaterThanOrEqual(44);
    }
  }
  const cover = page.getByRole("region", { name: "Your seat" }).getByRole("button", { name: /^Inspect/ });
  await cover.scrollIntoViewIfNeeded();
  await expect(cover).toBeInViewport();
  const box = (await cover.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.x + box.width).toBeLessThanOrEqual(phone.viewport.width + 0.5);
  return { rows: Object.fromEntries(rows), chips: layout.length, touching };
}

export async function goOffline(phone: Phone) {
  await phone.context.setOffline(true);
  await expect(phone.page.locator(".play-connection")).toHaveText("Reconnecting…");
}

export async function goOnline(phone: Phone) {
  await phone.context.setOffline(false);
  await expect(phone.page.locator(".play-connection")).toHaveText("Connected", { timeout: 30_000 });
}

export async function userIdOf(observer: Observer, phone: Phone): Promise<string> {
  const [row] = await observer`select user_id from private.profiles where name_key = ${phone.username.toLowerCase()}`;
  return row.user_id;
}

export async function matchStep(observer: Observer, matchId: string) {
  const [row] = await observer.begin("read only", (tx) => tx<{ step_id: string | null; status: string }[]>`
    select step_id, status from private.matches where id = ${matchId}
  `);
  return row;
}

export async function databaseNow(observer: Observer): Promise<Date> {
  const [row] = await observer`select now() as at`;
  return row.at;
}

// Accepted commands leave one receipt each; rejected ones roll back.
export async function receiptsSince(observer: Observer, userId: string, roomId: string, since: Date) {
  const [row] = await observer.begin("read only", (tx) => tx<{ count: number }[]>`
    select count(*)::int as count from private.receipts where user_id = ${userId} and room_id = ${roomId} and created_at >= ${since}
  `);
  return row.count;
}

export async function seatAssignments(observer: Observer, matchId: string) {
  return [...await observer.begin("read only", (tx) => tx<{ username: string; seat_no: number; retired: boolean }[]>`
    select p.username, s.seat_no, s.retired from private.seats s join private.profiles p using (user_id)
    where s.match_id = ${matchId} order by s.seat_no
  `)];
}

export async function roomHost(observer: Observer, roomId: string) {
  const [row] = await observer.begin("read only", (tx) => tx<{ username: string | null }[]>`
    select p.username from private.rooms r left join private.profiles p on p.user_id = r.host_id where r.id = ${roomId}
  `);
  return row.username;
}

export function caseSummary(caseId: string, run: string, browser: Browser, phones: Phone[]): Record<string, unknown> {
  return {
    case: caseId, commit: execSync("git rev-parse --short HEAD").toString().trim(),
    browser: `chrome channel ${browser.version()}`, seats: phones.length,
    viewports: phones.map(({ viewport }) => `${viewport.width}x${viewport.height}`), seed: run,
  };
}

export function recordFailure(summary: Record<string, unknown>, phones: Phone[], error: unknown) {
  summary.failure = error instanceof Error ? error.message.split("\n")[0].slice(0, 300) : "unknown";
  summary.timeline = phones.map((phone) => ({ seat: phone.label, steps: phone.timeline.slice(-15) }));
}

export function matchFields(report: Awaited<ReturnType<typeof verifyMatch>>, duration: number, phones: Phone[]) {
  return {
    totals: report.totals,
    terminal: `results visible on ${report.screens.length}/${phones.length} phones`,
    rounds: report.rounds,
    durationSeconds: Math.round(duration / 1000),
    winnerAgreement: true,
    winners: report.displayedWinners.length,
    maxPoints: report.max,
    resultRows: report.results.length,
    draftTransfersChecked: report.transfers,
    payloadsScanned: report.scanned,
    pointInTimeViewsChecked: report.pointInTime,
    coverage: report.coverage,
  };
}

// For fresh accounts: results count the match once, a reload shows the same
// standings, and history and the leaderboard list it once after signing back in.
export async function expectRecordedOnce(phones: Phone[], report: { screens: Screen[]; results: ResultRow[] }) {
  const ownRow = (phone: Phone) => report.results.find(({ username }) => username === phone.username)!;
  let awarded = 0;
  for (const phone of phones) {
    if ((await expectResultsDelta(phone, { games: 0, wins: 0 }, ownRow(phone).won)).awarded) awarded++;
  }
  const returning = phones[phones.length - 1];
  await returning.page.reload();
  expect((await readScreens([returning]))[0]).toEqual(report.screens[0]);
  await expectResultsDelta(returning, { games: 0, wins: 0 }, ownRow(returning).won);
  for (const phone of phones) await expectProfile(phone, [report.results]);
  await returning.page.getByRole("button", { name: "Sign out" }).click();
  await expect(returning.page).toHaveURL(`${origin}/login`);
  await signIn(returning.page, returning.username);
  await expect(returning.page).toHaveURL(`${origin}/avatar`);
  await expectProfile(returning, [report.results]);
  const leaderboard = await expectLeaderboard(returning, phones, [report.results]);
  expectNoUnexpectedErrors(phones);
  return { statsDeltaChecked: phones.length + 1, finalHonorAwardedSeats: awarded, historyChecked: phones.length + 1, leaderboard };
}

export async function writeEvidence(caseId: string, run: string, summary: Record<string, unknown>) {
  await mkdir("tmp/play-evidence", { recursive: true });
  await writeFile(join("tmp/play-evidence", `${caseId.toLowerCase()}-${run}.json`), JSON.stringify(summary, null, 2));
  console.log(`${caseId} summary: ${JSON.stringify(summary)}`);
}
