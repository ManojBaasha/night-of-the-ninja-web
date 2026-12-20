import { randomBytes } from "node:crypto";
import { test, expect } from "@playwright/test";
import {
  barrier, caseSummary, closePhones, expectDenseTable, expectLobby, expectRecordedOnce, matchFields, observerConnection,
  openPhone, origin, playToResults, readyAndStart, recordFailure, register, requestSeat, runLimit, seatRoom, send,
  startedMatch, verifyMatch, watchDraftSnapshots, writeEvidence, type Phone, type SeatHooks,
} from "./helpers";

// B6: eleven phones fill the room and a twelfth account is turned away. Every
// phone checks the dense two-row table. In round 1 all eleven seats select
// their draft card, wait for each other and confirm together, for both picks.
// All eleven reach the same results.

const run = randomBytes(4).toString("hex");
const seed = Number.parseInt(run, 16);

test("B6 eleven phones fill the room, reject a twelfth, synchronize draft confirmations and all reach matching results", async ({ browser }) => {
  test.setTimeout(40 * 60_000);
  const observer = observerConnection();
  const phones: Phone[] = [];
  const opened: Phone[] = [];
  let watcher: ReturnType<typeof watchDraftSnapshots> | undefined;
  let summary: Record<string, unknown> = {};
  try {
    for (let index = 0; index < 12; index++) opened.push(await openPhone(browser, index, seed, "B6", run));
    phones.push(...opened.slice(0, 11));
    const twelfth = opened[11];
    summary = caseSummary("B6", run, browser, phones);
    const room = await seatRoom(phones);
    const [host] = phones;
    await expect(host.page.locator(".player-count")).toHaveText("11 / 11");

    // A twelfth account is refused with a visible reason and seats nobody.
    await register(twelfth, 11);
    const refusal = twelfth.page.waitForResponse((response) => response.url().endsWith("/api/rooms/join") &&
      response.request().method() === "POST");
    await requestSeat(twelfth, room, "code");
    const refused = await refusal;
    expect(refused.status()).toBe(409);
    expect((await refused.json()).code).toBe("ROOM_FULL");
    await expect(twelfth.page.getByRole("main").getByRole("alert")).toHaveText("All 11 seats are taken.");
    await expect(twelfth.page).toHaveURL(`${origin}/join/${room.code}`);
    await twelfth.context.close();
    await expectLobby(phones, host);
    await expect(host.page.locator(".player-count")).toHaveText("11 / 11");

    await readyAndStart(phones, host, room.roomId);
    const matchStartedAt = Date.now();
    const deadline = matchStartedAt + runLimit;
    const { matchId, secrets } = await startedMatch(observer, room.roomId);
    watcher = watchDraftSnapshots(observer, matchId);

    const layouts: Record<string, unknown>[] = [];
    for (const phone of phones) {
      layouts.push({ seat: phone.label, viewport: `${phone.viewport.width}x${phone.viewport.height}`, ...await expectDenseTable(phone, 11) });
    }

    const picks = new Map([[3, barrier(11, "round 1 pick 1")], [2, barrier(11, "round 1 pick 2")]]);
    const taps = new Map<number, number[]>([[3, []], [2, []]]);
    const hooks: SeatHooks = {
      async submit(phone, decision) {
        const arrive = decision.kind === "Card to keep" && decision.round === 1 ? picks.get(decision.options.length) : undefined;
        if (!arrive) return false;
        await arrive();
        taps.get(decision.options.length)!.push(Date.now());
        await send(phone, decision.confirm, decision.kind, false);
        return true;
      },
    };

    await playToResults(phones, deadline, hooks);
    const duration = Date.now() - matchStartedAt;
    await watcher.stop();
    const synchronized = [...taps.entries()].map(([options, times]) => {
      expect(times, `round 1 pick ${options === 3 ? 1 : 2} confirmations`).toHaveLength(11);
      return { pick: options === 3 ? 1 : 2, seats: times.length, tapSpreadMs: Math.max(...times) - Math.min(...times) };
    });

    const report = await verifyMatch(phones, observer, matchId, secrets, watcher.snapshots);
    const recorded = await expectRecordedOnce(phones, report);
    Object.assign(summary, matchFields(report, duration, phones), recorded, {
      twelfthRejected: { status: 409, code: "ROOM_FULL", message: "All 11 seats are taken." },
      inducedErrors: ["twelfth account join: 409 ROOM_FULL"],
      denseLayout: layouts,
      synchronizedDraft: synchronized,
      pageErrors: 0,
      failedWrites: 0,
    });
  } catch (error) {
    recordFailure(summary, phones, error);
    throw error;
  } finally {
    await watcher?.stop().catch(() => undefined);
    summary.finishedAt = new Date().toISOString();
    await writeEvidence("B6", run, summary);
    await closePhones(opened);
    await observer.end({ timeout: 5 });
  }
});
