import { randomBytes } from "node:crypto";
import { test, expect } from "@playwright/test";
import {
  caseSummary, closePhones, databaseNow, expectRecordedOnce, goOffline, goOnline, inspect, matchFields, matchStep,
  observerConnection, openPhone, plannedOutage, playControl, playToResults, readInstruction, readRound, readyAndStart,
  receiptsSince, recordFailure, runLimit, seatRoom, startedMatch, userIdOf, verifyMatch, watchDraftSnapshots,
  writeEvidence, type Phone, type SeatHooks,
} from "./helpers";

// B4: seven phones. The first seat that alone must resolve a card or react
// goes offline before confirming. Every other phone waits on that seat and the
// match does not advance. After reconnecting the seat rediscovers the same
// prompt and commits exactly once. If no single-seat prompt occurs in round 1,
// the first seat to reach a round-2 draft pick is used instead.

const run = randomBytes(4).toString("hex");
const seed = Number.parseInt(run, 16);
const holdFor = 20_000;

type Pending = { phone: Phone; userId: string; stepId: string | null; since: Date; prompt: string };

test("B4 seven phones wait on an acting seat taken offline before its input, then finish after reconnect", async ({ browser }) => {
  test.setTimeout(30 * 60_000);
  const observer = observerConnection();
  const phones: Phone[] = [];
  let watcher: ReturnType<typeof watchDraftSnapshots> | undefined;
  let summary: Record<string, unknown> = {};
  try {
    for (let index = 0; index < 7; index++) phones.push(await openPhone(browser, index, seed, "B4", run));
    summary = caseSummary("B4", run, browser, phones);
    const room = await seatRoom(phones);
    const [host] = phones;
    await readyAndStart(phones, host, room.roomId);
    const matchStartedAt = Date.now();
    const deadline = matchStartedAt + runLimit;
    const { matchId, secrets } = await startedMatch(observer, room.roomId);
    watcher = watchDraftSnapshots(observer, matchId);
    const control = playControl();
    const recovery: Record<string, unknown> = {};
    let triggered = false;
    let pending: Pending | undefined;

    const hooks: SeatHooks = {
      async beforeAct(phone) {
        if (triggered) return;
        const prompt = await readInstruction(phone.page);
        const single = prompt.startsWith("Your move: resolve ") || prompt.endsWith("Choose a reaction.");
        const fallback = !single && prompt === "Choose a card to keep" && await readRound(phone.page) >= 2;
        if (!single && !fallback) return;
        triggered = true;
        const userId = await userIdOf(observer, phone);
        const before = await matchStep(observer, matchId);
        const since = await databaseNow(observer);
        const others = phones.filter((other) => other !== phone);
        recovery.outage = await plannedOutage(control, async () => {
          const tray = await inspect(phone);
          expect(tray, `${phone.label} prompt still pending`).not.toBeNull();
          const confirm = tray!.getByRole("button", { name: /^Confirm/ });
          await expect(confirm).toBeVisible();
          const offlineAt = Date.now();
          await goOffline(phone);
          await expect(tray!.getByText("Reconnecting… your choices are paused.")).toBeVisible();
          await expect(confirm).toBeDisabled();

          // Every other phone names this seat as the one being waited on.
          const waiting = single ? new RegExp(`^Waiting for ${phone.username}\\b`) : new RegExp(`^${phones.length - 1} of ${phones.length} locked in$`);
          for (const other of others) {
            await expect(other.page.locator(".play-instruction")).toHaveText(waiting, { timeout: 30_000 });
          }
          const remaining = holdFor - (Date.now() - offlineAt);
          if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
          // Nothing advanced or skipped the seat while it was away.
          expect(await matchStep(observer, matchId)).toEqual(before);
          for (const other of others) await expect(other.page.locator(".play-instruction")).toHaveText(waiting);
          expect(await receiptsSince(observer, userId, room.roomId, since)).toBe(0);

          await goOnline(phone);
          await expect(phone.page.locator(".play-instruction")).toHaveText(prompt);
          return {
            seat: phone.label, trigger: single ? (prompt.startsWith("Your move") ? "resolve" : "reaction") : "draft-fallback",
            round: await readRound(phone.page), offlineSeconds: Math.round((Date.now() - offlineAt) / 1000),
            othersWaiting: others.length,
          };
        });
        pending = { phone, userId, stepId: before.step_id, since, prompt };
      },

      async afterAct(phone) {
        if (!pending || pending.phone !== phone) return;
        const { userId, stepId, since } = pending;
        pending = undefined;
        // One accepted command for the prompt, and the table moved past it.
        expect(await receiptsSince(observer, userId, room.roomId, since), `${phone.label} commands after reconnect`).toBe(1);
        expect((await matchStep(observer, matchId)).step_id).not.toBe(stepId);
        recovery.afterReconnect = { acceptedCommands: 1, stepAdvanced: true };
      },
    };

    await playToResults(phones, deadline, hooks, control);
    const duration = Date.now() - matchStartedAt;
    await watcher.stop();
    expect(triggered, "an acting seat went offline").toBe(true);
    expect(recovery.afterReconnect, "the offline seat acted after reconnecting").toBeDefined();

    const report = await verifyMatch(phones, observer, matchId, secrets, watcher.snapshots);
    const recorded = await expectRecordedOnce(phones, report);
    Object.assign(summary, matchFields(report, duration, phones), recorded, {
      recovery,
      pageErrors: 0,
      failedWrites: 0,
    });
  } catch (error) {
    recordFailure(summary, phones, error);
    throw error;
  } finally {
    await watcher?.stop().catch(() => undefined);
    summary.finishedAt = new Date().toISOString();
    await writeEvidence("B4", run, summary);
    await closePhones(phones);
    await observer.end({ timeout: 5 });
  }
});
