import { randomBytes } from "node:crypto";
import { test, expect, type Locator, type Page } from "@playwright/test";
import {
  caseSummary, closePhones, databaseNow, expectRecordedOnce, matchFields, observerConnection, openPhone, origin,
  playToResults, readyAndStart, receiptsSince, recordFailure, runLimit, seatRoom, startedMatch, userIdOf, verifyMatch,
  watchDraftSnapshots, watchPage, writeEvidence, type Phone, type SeatHooks,
} from "./helpers";

// B5: eight phones. One account opens a second tab of the table in the same
// browser context. At its first draft pick both tabs select the same card and
// confirm together. Exactly one confirmation is accepted, both tabs show the
// same kept card, the extra tab closes and the match finishes consistently.

const run = randomBytes(4).toString("hex");
const seed = Number.parseInt(run, 16);

function tray(page: Page) {
  return page.getByRole("region", { name: "Your seat" });
}

function commandResponse(page: Page) {
  return page.waitForResponse((response) => response.url().endsWith("/commands") && response.request().method() === "POST",
    { timeout: 30_000 });
}

// The kept card shows as this step's selection or, once the draft moved on, in hand.
async function expectKept(page: Page, label: string) {
  const cover = tray(page).getByRole("button", { name: /^Inspect/ });
  if (await cover.isVisible()) await cover.click();
  const kept = tray(page).getByText(`Kept this pick: ${label}`)
    .or(tray(page).getByRole("list", { name: "Your hand" }).getByText(label, { exact: true }));
  await expect(kept.first()).toBeVisible();
}

function optionNamed(page: Page, label: string): Locator {
  return tray(page).getByRole("group", { name: "Card to keep (choose one)" }).getByRole("button")
    .filter({ has: page.locator(".choice-label").getByText(label, { exact: true }) });
}

test("B5 eight phones race one account's identical decision from two tabs and finish consistently", async ({ browser }) => {
  test.setTimeout(30 * 60_000);
  const observer = observerConnection();
  const phones: Phone[] = [];
  let watcher: ReturnType<typeof watchDraftSnapshots> | undefined;
  let summary: Record<string, unknown> = {};
  const induced: string[] = [];
  try {
    for (let index = 0; index < 8; index++) phones.push(await openPhone(browser, index, seed, "B5", run));
    summary = caseSummary("B5", run, browser, phones);
    const room = await seatRoom(phones);
    const [host, , , doubled] = phones;
    await readyAndStart(phones, host, room.roomId);
    const matchStartedAt = Date.now();
    const deadline = matchStartedAt + runLimit;
    const { matchId, secrets } = await startedMatch(observer, room.roomId);
    watcher = watchDraftSnapshots(observer, matchId);
    const userId = await userIdOf(observer, doubled);
    let race: Record<string, unknown> | undefined;

    const hooks: SeatHooks = {
      async submit(phone, decision) {
        if (phone !== doubled || race || decision.kind !== "Card to keep" || decision.round !== 1 || decision.options.length !== 3) {
          return false;
        }
        const label = decision.chosen[0].slice(decision.chosen[0].indexOf(":") + 1);
        await expect(decision.confirm).toHaveText(`Confirm keep ${label}`);

        const extra = await phone.context.newPage();
        await watchPage(phone, extra);
        await extra.goto(`${origin}/play/${room.roomId}`);
        await tray(extra).getByRole("button", { name: /^Inspect/ }).click();
        await expect(tray(extra).locator(".self-heading strong")).toHaveText(`You · seat ${phone.seatNo}`);
        await optionNamed(extra, label).click();
        const extraConfirm = tray(extra).getByRole("button", { name: `Confirm keep ${label}` });
        await expect(extraConfirm).toBeEnabled();

        const since = await databaseNow(observer);
        const writesBefore = phone.failedWrites.length;
        const responses = [commandResponse(phone.page), commandResponse(extra)];
        await Promise.all([decision.confirm.click(), extraConfirm.click()]);
        const [main, second] = await Promise.all(responses);
        const statuses = [main.status(), second.status()];
        expect(statuses.slice().sort(), "one of two identical confirmations accepted").toEqual([200, 409]);
        const rejected = main.status() === 409 ? main : second;
        const code = (await rejected.json()).code;
        expect(["CHOICE_LOCKED", "STEP_CHANGED"]).toContain(code);
        expect(await receiptsSince(observer, userId, room.roomId, since)).toBe(1);
        // The deliberate rejection is recorded separately from unexpected failed writes.
        await expect.poll(() => phone.failedWrites.length).toBe(writesBefore + 1);
        induced.push(...phone.failedWrites.splice(writesBefore).map((entry) => `${phone.label} duplicate tab: ${entry}`));

        for (const tab of [phone.page, extra]) {
          const settled = tab.locator(".play-instruction", { hasText: /locked in$/ })
            .or(tab.locator(".play-phase", { hasText: "Draft · pick 2 of 2" }));
          await expect(settled.first()).toBeVisible({ timeout: 15_000 });
          await expectKept(tab, label);
        }
        await extra.close();
        phone.timeline.push({ at: Date.now(), round: "1", instruction: "two tabs", action: "Card to keep" });
        race = { seat: phone.label, round: 1, step: "draft pick 1", accepted: main.status() === 200 ? "first tab" : "second tab", rejectedCode: code };
        return true;
      },
    };

    await playToResults(phones, deadline, hooks);
    const duration = Date.now() - matchStartedAt;
    await watcher.stop();
    expect(race, "the two-tab race ran").toBeDefined();

    const report = await verifyMatch(phones, observer, matchId, secrets, watcher.snapshots);
    expect(doubled.context.pages()).toHaveLength(1);
    const recorded = await expectRecordedOnce(phones, report);
    Object.assign(summary, matchFields(report, duration, phones), recorded, {
      recovery: { race, extraTabClosed: true },
      inducedErrors: induced,
      pageErrors: 0,
      failedWrites: 0,
    });
  } catch (error) {
    if (induced.length) summary.inducedErrors = induced;
    recordFailure(summary, phones, error);
    throw error;
  } finally {
    await watcher?.stop().catch(() => undefined);
    summary.finishedAt = new Date().toISOString();
    await writeEvidence("B5", run, summary);
    await closePhones(phones);
    await observer.end({ timeout: 5 });
  }
});
