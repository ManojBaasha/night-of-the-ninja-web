import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { test, expect, type Browser } from "@playwright/test";
import {
  closePhones, expectFreshTable, expectLeaderboard, expectLobby, expectNoUnexpectedErrors, expectPrivateShells,
  expectProfile, expectResultsDelta, lastViewOf, observerConnection, openPhone, origin, playToResults, readResults,
  readScreens, readyAndStart, resetMatchRecords, runLimit, sendStale, signIn, signUp, startedMatch, verifyMatch, viewports,
  watchDraftSnapshots, writeEvidence, type Observer, type Phone, type ResultRow,
} from "./helpers";

// B1: four isolated Chrome phones play one real match to visible results.
// B2: the same room, accounts and open phones reopen, ready again and play a
// second match from fresh hands. B2 needs B1's table: select it with
// `--grep "B1|B2"`. Selected alone, B2 runs B1 as its setup first.

const run = randomBytes(4).toString("hex");
const seed = Number.parseInt(run, 16);

type Table = {
  host: Phone;
  roomId: string;
  roomPath: string;
  code: string;
  b1: { matchId: string; results: ResultRow[] };
};

function baseSummary(caseId: string, browser: Browser): Record<string, unknown> {
  return {
    case: caseId, commit: execSync("git rev-parse --short HEAD").toString().trim(),
    browser: `chrome channel ${browser.version()}`, seats: 4, viewports: viewports.map(({ width, height }) => `${width}x${height}`),
    seed: run,
  };
}

function failure(summary: Record<string, unknown>, phones: Phone[], error: unknown) {
  summary.failure = error instanceof Error ? error.message.split("\n")[0].slice(0, 300) : "unknown";
  summary.timeline = phones.map((phone) => ({ seat: phone.label, steps: phone.timeline.slice(-15) }));
}

test.describe.serial("four phones, one room, two matches", () => {
  const phones: Phone[] = [];
  let observer: Observer;
  let table: Table | undefined;

  test.beforeAll(() => {
    observer = observerConnection();
  });

  test.afterAll(async () => {
    await closePhones(phones);
    await observer.end({ timeout: 5 });
  });

  async function runB1(browser: Browser): Promise<Table> {
    const startedAt = Date.now();
    const deadline = startedAt + runLimit;
    let watcher: ReturnType<typeof watchDraftSnapshots> | undefined;
    const summary = baseSummary("B1", browser);
    try {
      for (let index = 0; index < 4; index++) phones.push(await openPhone(browser, index, seed, "B1", run));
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

      await expectLobby(phones, host);
      await readyAndStart(phones, host, roomId);
      const matchStartedAt = Date.now();

      const { matchId, secrets } = await startedMatch(observer, roomId);
      watcher = watchDraftSnapshots(observer, matchId);
      await expectPrivateShells(host.page, roomId, [code, host.username, matchId, "ninja-", "house-", "honor-"]);

      await playToResults(phones, deadline);
      const duration = Date.now() - matchStartedAt;
      await watcher.stop();

      const report = await verifyMatch(phones, observer, matchId, secrets, watcher.snapshots);
      Object.assign(summary, {
        totals: report.totals,
        terminal: "results visible on 4/4 phones",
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
        pageErrors: 0,
        failedWrites: 0,
      });
      return { host, roomId, roomPath, code, b1: { matchId, results: report.results } };
    } catch (error) {
      failure(summary, phones, error);
      throw error;
    } finally {
      await watcher?.stop().catch(() => undefined);
      summary.finishedAt = new Date().toISOString();
      await writeEvidence("B1", run, summary);
    }
  }

  test("B1 four Chrome phones play a clean match to visible results with mixed invites on small screens", async ({ browser }) => {
    table = await runB1(browser);
  });

  test("B2 same room and accounts reopen, ready again and play a second distinct match from fresh hands", async ({ browser }) => {
    if (!table) {
      test.info().annotations.push({ type: "setup", description: "B2 selected without B1; running B1 first in this test" });
      test.setTimeout(2 * test.info().timeout);
      table = await runB1(browser);
    }
    const { host, roomId, roomPath, code, b1 } = table;
    const [, , , roundTrip] = phones;
    let watcher: ReturnType<typeof watchDraftSnapshots> | undefined;
    const summary: Record<string, unknown> = { ...baseSummary("B2", browser), sameRoomAndAccountsAsB1: true };
    const induced: string[] = [];
    try {
      // B1 results: stats count the match once, final-round Honor agrees with
      // the standings, and only the host can open the rematch lobby.
      let b1Awarded = 0;
      for (const phone of phones) {
        const own = b1.results.find(({ username }) => username === phone.username)!;
        if ((await expectResultsDelta(phone, { games: 0, wins: 0 }, own.won)).awarded) b1Awarded++;
        await expect(phone.page.getByRole("button", { name: "Open rematch lobby" })).toHaveCount(phone === host ? 1 : 0);
        if (phone !== host) {
          await expect(phone.page.getByText("Waiting for the host to open the rematch lobby.", { exact: true })).toBeVisible();
        }
      }

      // Each phone keeps the last B1 view it was given, as a stale client would.
      const stale = phones.map((phone) => {
        const view = lastViewOf(phone, b1.matchId);
        expect(view, `${phone.label} kept a B1 view`).toBeDefined();
        return { phone, view: view! };
      });
      const probeStale = async (when: string) => {
        for (const { phone, view } of stale) {
          for (const kind of ["CONTINUE", "CHOOSE"] as const) {
            const outcome = await sendStale(phone, roomId, view, kind);
            expect(outcome, `${phone.label} stale B1 ${kind} ${when}`).toEqual({ status: 409, code: "ROOM_CHANGED" });
            induced.push(`${when} ${phone.label} ${kind}: ${outcome.status} ${outcome.code}`);
          }
        }
      };
      phones.forEach(resetMatchRecords);

      const reopened = host.page.waitForResponse((response) => response.url().endsWith("/commands") && response.request().method() === "POST");
      await host.page.getByRole("button", { name: "Open rematch lobby" }).click();
      expect((await reopened).ok(), "host REOPEN").toBe(true);
      for (const phone of phones) await expect(phone.page).toHaveURL(origin + roomPath, { timeout: 15_000 });
      // Same room and members; everyone must ready again.
      await expect(host.page.locator(".invite-code")).toHaveText(code);
      await expectLobby(phones, host);
      await probeStale("lobby");
      await expectLobby(phones, host);

      await readyAndStart(phones, host, roomId);
      const matchStartedAt = Date.now();
      const deadline = matchStartedAt + runLimit;
      const { matchId, secrets } = await startedMatch(observer, roomId);
      expect(matchId, "B2 is a new match").not.toBe(b1.matchId);
      watcher = watchDraftSnapshots(observer, matchId);
      await expectPrivateShells(host.page, roomId, [code, host.username, matchId, b1.matchId, "ninja-", "house-", "honor-"]);

      // Stale B1 inputs against the live B2 table change nothing.
      const [beforeProbe] = await observer`select step_id from private.matches where id = ${matchId}`;
      await probeStale("live");
      const [afterProbe] = await observer`select step_id, status from private.matches where id = ${matchId}`;
      expect(afterProbe).toEqual({ step_id: beforeProbe.step_id, status: "live" });

      for (const phone of phones) await expectFreshTable(phone, phones.length);

      await playToResults(phones, deadline);
      const duration = Date.now() - matchStartedAt;
      await watcher.stop();

      const report = await verifyMatch(phones, observer, matchId, secrets, watcher.snapshots);
      expect(await readResults(observer, b1.matchId), "B1 results unchanged by the rematch").toEqual(b1.results);
      const [b1Match] = await observer`select status from private.matches where id = ${b1.matchId}`;
      expect(b1Match.status).toBe("completed");

      let b2Awarded = 0;
      for (const phone of phones) {
        const first = b1.results.find(({ username }) => username === phone.username)!;
        const second = report.results.find(({ username }) => username === phone.username)!;
        const before = { games: 1, wins: first.won ? 1 : 0 };
        if ((await expectResultsDelta(phone, before, second.won)).awarded) b2Awarded++;
      }

      // Reloaded results show the same standings and still count B2 once.
      await host.page.reload();
      expect((await readScreens([host]))[0]).toEqual(report.screens[0]);
      const hostFirst = b1.results.find(({ username }) => username === host.username)!;
      const hostSecond = report.results.find(({ username }) => username === host.username)!;
      await expectResultsDelta(host, { games: 1, wins: hostFirst.won ? 1 : 0 }, hostSecond.won);

      // History keeps both matches; one seat signs out and back in first.
      const matches = [b1.results, report.results];
      for (const phone of phones) await expectProfile(phone, matches);
      await roundTrip.page.getByRole("button", { name: "Sign out" }).click();
      await expect(roundTrip.page).toHaveURL(`${origin}/login`);
      await signIn(roundTrip.page, roundTrip.username);
      await expect(roundTrip.page).toHaveURL(`${origin}/avatar`);
      await expectProfile(roundTrip, matches);
      const board = await expectLeaderboard(roundTrip, phones, matches);
      expectNoUnexpectedErrors(phones);

      Object.assign(summary, {
        totals: report.totals,
        terminal: "results visible on 4/4 phones",
        distinctMatch: true,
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
        freshTableChecked: phones.length,
        statsDeltaChecked: { b1: phones.length, b2: phones.length, b2Reload: 1 },
        finalHonorAwardedSeats: { b1: b1Awarded, b2: b2Awarded },
        historyChecked: { phones: phones.length, relogin: 1, matchesPerHistory: matches.length },
        b1RetainedUnchanged: true,
        leaderboard: board,
        inducedErrors: induced,
        pageErrors: 0,
        failedWrites: 0,
      });
    } catch (error) {
      if (induced.length) summary.inducedErrors = induced;
      failure(summary, phones, error);
      throw error;
    } finally {
      await watcher?.stop().catch(() => undefined);
      summary.finishedAt = new Date().toISOString();
      await writeEvidence("B2", run, summary);
    }
  });
});
