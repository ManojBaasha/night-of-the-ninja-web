import { randomBytes } from "node:crypto";
import { test, expect } from "@playwright/test";
import {
  caseSummary, chipLabelOf, chipLabels, closePhones, expectRecordedOnce, goOffline, goOnline, hide, inspect,
  matchFields, observerConnection, openPhone, plannedOutage, playControl, playToResults, readInstruction, readRound,
  readScreens, readyAndStart, recordFailure, roomHost, runLimit, seatAssignments, seatRoom, startedMatch, standingTextFor,
  textOf, userIdOf, verifyMatch, watchDraftSnapshots, writeEvidence, type Observer, type Phone, type SeatHooks,
} from "./helpers";

// B3: five phones, so the deal includes the Ronin. One seat reloads after a
// confirmed draft pick. The host goes offline before its own pick until the
// room hands hosting to the earliest joined connected member, then returns to
// its original seat and the match finishes with the successor still hosting.

const run = randomBytes(4).toString("hex");
const seed = Number.parseInt(run, 16);

async function presence(observer: Observer, roomId: string, userId: string) {
  const [row] = await observer.begin("read only", (tx) => tx<{ idle: number; connected: boolean }[]>`
    select extract(epoch from now() - last_seen)::float as idle, connected
    from private.members where room_id = ${roomId} and user_id = ${userId} and active
  `);
  return row;
}

test("B3 five phones with the Ronin reload after a pick and finish after host succession and reconnect", async ({ browser }) => {
  test.setTimeout(30 * 60_000);
  const observer = observerConnection();
  const phones: Phone[] = [];
  let watcher: ReturnType<typeof watchDraftSnapshots> | undefined;
  let summary: Record<string, unknown> = {};
  try {
    for (let index = 0; index < 5; index++) phones.push(await openPhone(browser, index, seed, "B3", run));
    summary = caseSummary("B3", run, browser, phones);
    // Seats 2–5 join in order, so seat 2 is the earliest joined after the host.
    const [host, successor, reloaded, ...bystanders] = phones;
    const room = await seatRoom(phones);
    await readyAndStart(phones, host, room.roomId);
    const matchStartedAt = Date.now();
    const deadline = matchStartedAt + runLimit;
    const { matchId, secrets } = await startedMatch(observer, room.roomId);
    watcher = watchDraftSnapshots(observer, matchId);
    const hostId = await userIdOf(observer, host);
    const control = playControl();
    const recovery: Record<string, unknown> = {};
    let reloadDone = false;
    let outageDone = false;

    const hooks: SeatHooks = {
      async afterAct(phone) {
        const record = phone.drafts.get(1);
        if (phone !== reloaded || reloadDone || !record?.kept1 || record.pick2) return;
        reloadDone = true;
        await phone.page.reload();
        await expect(phone.page.locator(".play-round")).toBeVisible({ timeout: 15_000 });
        const phase = await textOf(phone.page.locator(".play-phase"));
        let keptShown = false;
        if (phase === "Draft · pick 1 of 2") {
          // The confirmed pick is kept and not offered again.
          await expect(phone.page.locator(".play-instruction")).toHaveText(/locked in$/);
          const tray = await inspect(phone);
          if (tray) {
            await expect(tray.getByRole("group")).toHaveCount(0);
            await expect(tray.getByText(`Kept this pick: ${record.kept1}`)).toBeVisible();
            keptShown = true;
          }
          await hide(phone);
        }
        recovery.reload = { seat: phone.label, round: 1, phaseAfterReload: phase, keptShown };
      },

      async beforeAct(phone) {
        if (phone !== host || outageDone) return;
        if (await readRound(phone.page) !== 1) return;
        if (await textOf(phone.page.locator(".play-phase")) !== "Draft · pick 2 of 2") return;
        if (await readInstruction(phone.page) !== "Choose a card to keep") return;
        outageDone = true;
        recovery.hostOutage = await plannedOutage(control, async () => {
          const seatBefore = phone.seatNo;
          const tray = await inspect(phone);
          expect(tray, "host pick 2 pending before the outage").not.toBeNull();
          const confirm = tray!.getByRole("button", { name: /^Confirm/ });
          const offlineAt = Date.now();
          await goOffline(phone);
          await expect(tray!.getByText("Reconnecting… your choices are paused.")).toBeVisible();
          await expect(confirm).toBeDisabled();

          // Others finish their picks and wait for the host.
          for (const other of [successor, reloaded, ...bystanders]) {
            await expect(other.page.locator(".play-instruction")).toHaveText("4 of 5 locked in", { timeout: 40_000 });
          }

          // Succession lands with the disconnect, never before 60 s without contact.
          const watching = bystanders[0].page;
          await expect.poll(async () => chipLabelOf(await chipLabels(watching), host.username),
            { timeout: 110_000, intervals: [1000] }).toContain("offline");
          const detectedAfter = Date.now() - offlineAt;
          const absent = await presence(observer, room.roomId, hostId);
          expect(absent.connected).toBe(false);
          expect(absent.idle, "host marked offline before 60 s").toBeGreaterThanOrEqual(60);
          expect(await roomHost(observer, room.roomId)).toBe(successor.username);
          for (const other of [reloaded, ...bystanders]) {
            await expect.poll(async () => chipLabelOf(await chipLabels(other.page), successor.username),
              { timeout: 20_000 }).toMatch(/host$/);
            expect(chipLabelOf(await chipLabels(other.page), host.username)).not.toMatch(/host$/);
          }
          await expect(successor.page.locator(".play-instruction")).toHaveText("4 of 5 locked in");

          await goOnline(phone);
          const offlineSeconds = Math.round((Date.now() - offlineAt) / 1000);
          expect(offlineSeconds, "reconnect before retirement votes open").toBeLessThan(180);
          await expect.poll(async () => chipLabelOf(await chipLabels(watching), host.username),
            { timeout: 30_000 }).not.toContain("offline");
          // The returning host keeps its seat and pending choice but not hosting.
          await expect(phone.page.getByRole("region", { name: "Your seat" }).locator(".self-heading strong"))
            .toHaveText(`You · seat ${seatBefore}`);
          await expect.poll(async () => chipLabelOf(await chipLabels(phone.page), successor.username),
            { timeout: 20_000 }).toMatch(/host$/);
          await expect(phone.page.locator(".play-instruction")).toHaveText("Choose a card to keep");
          expect(await roomHost(observer, room.roomId)).toBe(successor.username);
          return {
            seat: phone.label, round: 1, step: "draft pick 2", offlineSeconds,
            offlineDetectedSeconds: Math.round(detectedAfter / 1000), idleAtDetection: Math.round(absent.idle),
            successor: successor.label, seatRetained: seatBefore,
          };
        });
      },
    };

    await playToResults(phones, deadline, hooks, control);
    const duration = Date.now() - matchStartedAt;
    await watcher.stop();
    expect(reloadDone, "reload after a confirmed pick ran").toBe(true);
    expect(outageDone, "host outage ran").toBe(true);

    const report = await verifyMatch(phones, observer, matchId, secrets, watcher.snapshots);

    // The Ronin is dealt every round: one stored House per round, and one phone
    // saw it for itself in round 1.
    for (const snapshot of watcher.snapshots.values()) {
      expect(Object.values(snapshot.houses).filter((house) => house === "house-ronin"), `round ${snapshot.round} Ronin`)
        .toHaveLength(1);
    }
    const roninSeats = phones.filter((phone) => phone.houses.get(1) === "Ronin").map((phone) => phone.label);
    expect(roninSeats, "round 1 Ronin holder").toHaveLength(1);

    // Original seats are restored and the successor is still host at results.
    const seats = await seatAssignments(observer, matchId);
    expect(seats.every(({ retired }) => !retired)).toBe(true);
    const screens = await readScreens(phones);
    for (const phone of phones) {
      const assigned = seats.find(({ username }) => username === phone.username)!;
      expect(assigned.seat_no, `${phone.label} seat`).toBe(phone.seatNo);
      expect(standingTextFor(screens[0].rows, phone.username)).toContain(`Seat ${phone.seatNo}`);
      await expect(phone.page.getByRole("button", { name: "Open rematch lobby" })).toHaveCount(phone === successor ? 1 : 0);
    }
    await expect(host.page.getByText("Waiting for the host to open the rematch lobby.", { exact: true })).toBeVisible();
    expect(await roomHost(observer, room.roomId)).toBe(successor.username);

    const recorded = await expectRecordedOnce(phones, report);
    Object.assign(summary, matchFields(report, duration, phones), recorded, {
      ronin: { storedPerRound: watcher.snapshots.size, round1Holder: roninSeats[0] },
      recovery,
      seatsRestored: seats.map(({ seat_no }) => seat_no),
      hostAtResults: successor.label,
      pageErrors: 0,
      failedWrites: 0,
    });
  } catch (error) {
    recordFailure(summary, phones, error);
    throw error;
  } finally {
    await watcher?.stop().catch(() => undefined);
    summary.finishedAt = new Date().toISOString();
    await writeEvidence("B3", run, summary);
    await closePhones(phones);
    await observer.end({ timeout: 5 });
  }
});
