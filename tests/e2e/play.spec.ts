// Browser playthroughs (docs/browser-playthroughs.md). Milestone 5: B1, with a
// per-seat audit of every room payload and realtime frame each phone received.
//   pnpm test:play                 headless Chrome
//   pnpm test:play:headed          visible browser
//   pnpm test:play --grep B1       single case
// Every seat has its own context, cookie jar and synthetic account, and decides
// only from what its own screen shows. A read-only database observer checks
// persisted results after the match.
import { randomBytes } from "node:crypto";
import postgres from "postgres";
import { expect, test, type Browser, type Page } from "@playwright/test";

const password = "synthetic-play-password";
const avatars = ["Ember", "Fern", "Dusk", "Marigold", "Rain", "Moth", "Reed", "Tide", "Comet", "Plum", "Frost", "Flint"];
const viewports = [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 430, height: 932 }];
const STALL_MS = 45_000;
const MATCH_MS = 20 * 60_000;

type Seat = {
  page: Page; username: string; errors: string[]; actions: number; branches: Set<string>; timeline: string[];
  payloads: unknown[]; frames: string[];
};

const forbiddenKeys = ["rng", "deck", "spent", "commits", "checkpoint", "masked", "cursor", "barrier", "seed", "stats"];

type AuditedView = {
  selfId: string;
  privateSelf: null | {
    you: number; phase: string; players: { id: string }[]; hand: { id: string }[];
    myCommit: { card: string | null } | null; recap: unknown;
    observations: ({ kind: string; cards?: { id: string }[]; gave?: { id: string }; got?: { id: string } })[];
  };
};

/** P1–P3 on the wire: a seat may only ever receive charm IDs it holds, committed or legitimately observed. */
function auditPayloads(seat: Seat) {
  const selves = new Set<string>();
  let views = 0;
  for (const body of seat.payloads) {
    const text = JSON.stringify(body);
    for (const key of forbiddenKeys) expect(text, `${seat.username}: forbidden key ${key}`).not.toContain(`"${key}":`);
    const view = ((body as { view?: unknown }).view ?? body) as AuditedView;
    if (!view || typeof view !== "object" || !("selfId" in view)) {
      expect(text.match(/"c\d{2}"/g) ?? [], `${seat.username}: charm id outside a view`).toEqual([]);
      continue;
    }
    views++;
    selves.add(view.selfId);
    const self = view.privateSelf;
    if (!self) {
      expect(text.match(/"c\d{2}"/g) ?? []).toEqual([]);
      continue;
    }
    expect(self.players[self.you].id).toBe(view.selfId);
    const allowed = new Set(self.hand.map(({ id }) => id));
    if (self.myCommit?.card) allowed.add(self.myCommit.card);
    for (const note of self.observations) {
      for (const card of note.cards ?? []) allowed.add(card.id);
      if (note.gave) allowed.add(note.gave.id);
      if (note.got) allowed.add(note.got.id);
    }
    for (const match of text.matchAll(/"(c\d{2})"/g)) {
      expect(allowed.has(match[1]), `${seat.username}: unauthorized charm id during ${self.phase}`).toBe(true);
    }
    if (self.phase !== "recap" && self.phase !== "ended") expect(self.recap).toBeNull();
  }
  expect(selves.size, `${seat.username}: one identity per seat`).toBe(1);
  for (const frame of seat.frames) {
    expect(frame).not.toMatch(/"c\d{2}"|privateSelf|"hand"|allegiance/);
  }
  return { views, frames: seat.frames.length };
}

async function openSeat(browser: Browser, index: number): Promise<Seat> {
  const context = await browser.newContext({ viewport: viewports[index % 3], isMobile: true, hasTouch: true });
  const page = await context.newPage();
  // Fail fast on a blocked control during play; page loads get their own budget.
  page.setDefaultTimeout(5_000);
  page.setDefaultNavigationTimeout(30_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`${error.name}: ${error.message}`));
  const payloads: unknown[] = [];
  const frames: string[] = [];
  // Capture exactly what this phone receives: room reads, command acknowledgements and socket frames.
  page.on("response", (response) => {
    if (!/\/api\/rooms\/[0-9a-f-]{36}(\/commands)?$/.test(new URL(response.url()).pathname)) return;
    if (!(response.headers()["content-type"] ?? "").includes("application/json")) return;
    response.json().then((body) => payloads.push(body), () => {});
  });
  page.on("websocket", (socket) => socket.on("framereceived", ({ payload }) => {
    if (typeof payload === "string") frames.push(payload);
  }));
  return {
    page, username: `Play${index}_${randomBytes(5).toString("hex")}`, errors, actions: 0, branches: new Set(), timeline: [],
    payloads, frames,
  };
}

async function signUp(seat: Seat, index: number) {
  const { page } = seat;
  await expect(page).toHaveURL(/\/signup/);
  await page.getByLabel("Username").fill(seat.username);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page.getByText(avatars[index % 12], { exact: true }).click();
  await page.getByRole("button", { name: "Create account" }).click();
}

function main(page: Page) {
  return page.getByRole("main");
}

/** Sanitized per-seat screen summary for stall diagnostics (no hands or sides). */
async function screen(seat: Seat) {
  const m = main(seat.page);
  const alerts = await m.getByRole("alert").allInnerTexts().catch(() => []);
  const buttons = await m.getByRole("button").evaluateAll((nodes) =>
    nodes.map((node) => `${(node as HTMLButtonElement).innerText.trim()}${(node as HTMLButtonElement).disabled ? " [disabled]" : ""}`));
  return {
    seat: seat.username, url: new URL(seat.page.url()).pathname.split("/")[1],
    instruction: await instruction(seat.page),
    reconnecting: await m.getByText("Reconnecting…").isVisible().catch(() => false),
    alerts, buttons, actions: seat.actions,
  };
}

async function instruction(page: Page) {
  const text = await main(page).locator(".game-center > p").first().textContent({ timeout: 1000 }).catch(() => null);
  return text ?? "";
}

/** One decision from this seat's own visible screen. */
async function decide(seat: Seat, turn: number): Promise<"done" | "acted" | "waiting"> {
  const m = main(seat.page);
  if (await m.getByRole("heading", { name: /^(Victory|Shared victory)$/ }).isVisible()) return "done";
  if (await m.getByRole("button", { name: "Retry last action" }).isVisible()) {
    await m.getByRole("button", { name: "Retry last action" }).click();
    seat.branches.add("retry");
    return "acted";
  }
  const show = m.getByRole("button", { name: "Show my cards" });
  const before = await instruction(seat.page);

  const act = async (branch: string, click: () => Promise<void>) => {
    await click();
    seat.timeline.push(`${new Date().toISOString().slice(11, 19)} ${branch} @ ${before}`);
    seat.branches.add(branch);
    seat.actions += 1;
    await expect.poll(() => instruction(seat.page), { timeout: 15_000 }).not.toBe(before);
    const hide = m.getByRole("button", { name: "Hide", exact: true });
    if (await hide.isVisible()) {
      await hide.click();
      seat.branches.add("hide");
    }
    return "acted" as const;
  };

  const proceed = m.getByRole("button", { name: "Continue to next round" });
  if (await proceed.isVisible()) return act("continue", () => proceed.click());

  const exile = m.getByRole("group", { name: "Exile" });
  if (await exile.isVisible()) {
    const options = exile.getByRole("radio");
    if (turn % 5 === 0) return act("abstain", () => m.getByRole("button", { name: "Abstain" }).click());
    const voteCount = await options.count();
    if (voteCount === 0) return "waiting";
    await options.nth(turn % voteCount).check();
    return act("vote", () => m.getByRole("button", { name: /^Vote to exile / }).click());
  }

  const pass = m.getByRole("button", { name: "Pass this watch" });
  if (await pass.isVisible()) {
    if (await show.isVisible()) await show.click();
    const charms = m.getByRole("group", { name: "Charm" }).getByRole("radio");
    const count = await charms.count();
    if (count === 0 || turn % 4 === 0) return act("pass", () => m.getByRole("button", { name: "Pass this watch" }).click());
    await charms.nth(turn % count).check();
    const targets = m.getByRole("group", { name: "Target" });
    if (await targets.isVisible()) {
      const radios = targets.getByRole("radio");
      const targetCount = await radios.count();
      if (targetCount === 0) return "waiting";
      await radios.nth(turn % targetCount).check();
    }
    const play = m.getByRole("button", { name: /^Play / });
    const label = (await play.textContent()) ?? "";
    return act(`play:${label.split(" ")[1]?.toLowerCase()}`, () => play.click());
  }

  if (await m.getByText("Your Mirror shows their charms").isVisible()) {
    if (await show.isVisible()) await show.click();
    if (turn % 2 === 0) return act("keep", () => m.getByRole("button", { name: "Keep my charms" }).click());
    await m.getByRole("group", { name: "Give one of yours" }).getByRole("radio").first().check();
    await m.getByRole("group", { name: "Take one of theirs" }).getByRole("radio").first().check();
    return act("trade", () => m.getByRole("button", { name: "Trade", exact: true }).click());
  }
  return "waiting";
}

test("B1 four players finish a match from signup to results", async ({ browser }) => {
  test.setTimeout(MATCH_MS + 5 * 60_000);
  const started = Date.now();
  const seats: Seat[] = [];
  for (let index = 0; index < 4; index++) seats.push(await openSeat(browser, index));
  const [host, byCode, byLink, roundTrip] = seats;

  try {
    // Accounts are created one at a time so the shared signup limiter is not tripped.
    for (const [index, seat] of [host, byCode, byLink].entries()) {
      await seat.page.goto("/signup");
      await signUp(seat, index);
      await expect(seat.page).toHaveURL(/\/avatar/);
    }

    await host.page.goto("/");
    await host.page.getByRole("button", { name: "Create room", exact: true }).click();
    await expect(host.page).toHaveURL(/\/room\//);
    const roomPath = new URL(host.page.url()).pathname;
    const roomId = roomPath.split("/").pop()!;
    const code = (await host.page.locator(".invite-code").innerText()).trim();

    // Join by code from Home.
    await byCode.page.goto("/");
    await byCode.page.getByLabel("Room code or invitation link").fill(code);
    await byCode.page.getByRole("button", { name: "Join by code" }).click();
    await byCode.page.getByRole("button", { name: "Join room" }).click();
    await expect(byCode.page).toHaveURL(new RegExp(`${roomPath}$`));

    // Join by pasted link.
    await byLink.page.goto("/");
    await byLink.page.getByLabel("Room code or invitation link").fill(new URL(`/join/${code}`, host.page.url()).href);
    await byLink.page.getByRole("button", { name: "Join by code" }).click();
    await byLink.page.getByRole("button", { name: "Join room" }).click();
    await expect(byLink.page).toHaveURL(new RegExp(`${roomPath}$`));

    // Unauthenticated invite round trip: link → login → signup → back to the invite.
    await roundTrip.page.goto(`/join/${code}`);
    await expect(roundTrip.page).toHaveURL(/\/login\?returnTo=/);
    await roundTrip.page.getByRole("link", { name: "Create an account" }).click();
    await signUp(roundTrip, 3);
    await expect(roundTrip.page).toHaveURL(new RegExp(`/join/${code}$`));
    await roundTrip.page.getByRole("button", { name: "Join room" }).click();
    await expect(roundTrip.page).toHaveURL(new RegExp(`${roomPath}$`));

    for (const seat of seats) {
      await expect(seat.page.getByRole("list", { name: "Players" }).getByRole("listitem")).toHaveCount(4);
      for (const other of seats) await expect(seat.page.getByText(other.username, { exact: true })).toBeVisible();
    }
    for (const guest of [byCode, byLink, roundTrip]) {
      await expect(guest.page.getByRole("button", { name: "Start match" })).toHaveCount(0);
    }
    await expect(host.page.getByRole("button", { name: "Start match" })).toBeDisabled();
    for (const seat of seats) await seat.page.getByRole("button", { name: "Mark ready", exact: true }).click();
    for (const seat of seats) {
      await expect(seat.page.getByText("Ready", { exact: true })).toHaveCount(4, { timeout: 20_000 });
    }
    await host.page.getByRole("button", { name: "Start match" }).click();
    for (const seat of seats) await expect(seat.page).toHaveURL(new RegExp(`/play/${roomId}$`), { timeout: 20_000 });
    for (const seat of seats) {
      const m = main(seat.page);
      await expect(m.getByText("Your side and charms are covered.")).toBeVisible({ timeout: 20_000 });
      await expect(m.getByRole("list", { name: "Your charms" })).toHaveCount(0);
      await expect(m.getByText(/^You are a/)).toHaveCount(0);
    }

    // Independent decision loops, one per phone. Any progress anywhere resets the stall clock.
    let lastProgress = Date.now();
    const loop = async (seat: Seat) => {
      for (let turn = 1; ; turn++) {
        if (Date.now() - started > MATCH_MS) throw new Error(`${seat.username}: match exceeded 20 minutes`);
        if (Date.now() - lastProgress > STALL_MS) {
          const screens = await Promise.all(seats.map(screen));
          const recent = seats.map((s) => ({ seat: s.username, last: s.timeline.slice(-4) }));
          throw new Error(`no progress for 45 s\n${JSON.stringify({ screens, recent }, null, 1)}`);
        }
        const outcome = await decide(seat, turn).catch((error: Error) => {
          if (error.name !== "TimeoutError") throw error;
          seat.branches.add("interrupted");
          seat.timeline.push(`${new Date().toISOString().slice(11, 19)} interrupted: ${error.message.split("\n")[0]}`);
          return "waiting" as const;
        });
        if (outcome === "done") return;
        if (outcome === "acted") lastProgress = Date.now();
        else await seat.page.waitForTimeout(250);
      }
    };
    await Promise.all(seats.map(loop));

    // Terminal state on every phone, with matching standings.
    const standings = await Promise.all(seats.map((seat) => main(seat.page).locator(".standings").innerText()));
    const normalized = standings.map((text) => text.replace(/ \(you\)/g, ""));
    expect(new Set(normalized).size).toBe(1);
    const embers = [...normalized[0].matchAll(/(\d+) embers/g)].map((match) => Number(match[1]));
    expect(Math.max(...embers)).toBeGreaterThanOrEqual(10);

    // Read-only observer: one persisted result per participant.
    const sql = postgres(process.env.DATABASE_URL!, { max: 1 });
    try {
      const rows = await sql<{ winner: boolean; embers: number }[]>`
        select r.winner, r.embers from private.results r
        join private.rooms room on room.match_id = r.match_id where room.id = ${roomId}
      `;
      expect(rows).toHaveLength(4);
      expect(rows.filter((row) => row.winner).every((row) => row.embers === Math.max(...embers))).toBe(true);
    } finally {
      await sql.end();
    }

    const audited = seats.map((seat) => auditPayloads(seat));
    expect(audited.every(({ views }) => views > 0)).toBe(true);
    const branches = new Set(seats.flatMap((seat) => [...seat.branches]));
    console.log(JSON.stringify({
      case: "B1", seats: 4, durationSec: Math.round((Date.now() - started) / 1000),
      actions: seats.reduce((sum, seat) => sum + seat.actions, 0), branches: [...branches].sort(),
      auditedViews: audited.map(({ views }) => views), auditedFrames: audited.map(({ frames }) => frames),
    }));
    expect(seats.flatMap((seat) => seat.errors)).toEqual([]);
  } finally {
    await Promise.all(seats.map((seat) => seat.page.context().close()));
  }
});
