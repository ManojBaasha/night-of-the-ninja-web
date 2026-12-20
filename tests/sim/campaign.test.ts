import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RULES_VERSION } from "@/game";
import { runMatch, type MatchReport } from "./driver";

// Full campaign: seats 4–11 × seeds 0–999 = 8,000 matches.
// Single-seed replay: SIM_SEATS=7 SIM_SEED=123 pnpm test:sim
const seatCounts = process.env.SIM_SEATS ? [Number(process.env.SIM_SEATS)] : [4, 5, 6, 7, 8, 9, 10, 11];
const seeds = process.env.SIM_SEED
  ? [Number(process.env.SIM_SEED)]
  : Array.from({ length: 1000 }, (_, seed) => seed);
const forfeitSeeds = process.env.SIM_SEED ? seeds : Array.from({ length: 100 }, (_, seed) => seed);
const failureDir = join(process.cwd(), "tmp", "sim-failures");

function preserve(report: MatchReport, label: string) {
  mkdirSync(failureDir, { recursive: true });
  const file = join(failureDir, `${label}-${report.count}-${report.seed}.json`);
  writeFileSync(
    file,
    JSON.stringify(
      {
        rulesVersion: RULES_VERSION,
        count: report.count,
        seed: report.seed,
        policy: report.policy,
        outcome: report.outcome,
        error: report.error,
        commands: report.commands,
        accepted: report.accepted,
      },
      null,
      2,
    ),
  );
  return file;
}

type Totals = {
  attempted: number;
  completed: number;
  voided: number;
  stalled: number;
  failed: number;
  longestRounds: number;
  longestCommands: number;
  probes: number;
  coverage: Record<string, number>;
};

function summarize(reports: MatchReport[]): Totals {
  const totals: Totals = {
    attempted: reports.length,
    completed: 0,
    voided: 0,
    stalled: 0,
    failed: 0,
    longestRounds: 0,
    longestCommands: 0,
    probes: 0,
    coverage: {},
  };
  for (const report of reports) {
    if (report.outcome === "completed") totals.completed += 1;
    if (report.outcome === "void") totals.voided += 1;
    if (report.outcome === "stalled") totals.stalled += 1;
    if (report.outcome === "failed") totals.failed += 1;
    totals.longestRounds = Math.max(totals.longestRounds, report.rounds);
    totals.longestCommands = Math.max(totals.longestCommands, report.commands);
    totals.probes += report.probes;
    for (const [key, value] of Object.entries(report.coverage)) totals.coverage[key] = (totals.coverage[key] ?? 0) + value;
  }
  return totals;
}

const campaign: Record<number, Totals> = {};

describe("engine campaign", () => {
  it.each(seatCounts)("completes every seed at %i seats", (count) => {
    const reports = seeds.map((seed) => runMatch({ count, seed, replay: true }));
    const failures = reports.filter((report) => report.outcome !== "completed");
    const files = failures.map((report) => preserve(report, "campaign"));
    const totals = summarize(reports);
    campaign[count] = totals;
    console.info(
      `[sim] seats=${count} attempted=${totals.attempted} completed=${totals.completed} stalled=${totals.stalled} ` +
        `failed=${totals.failed} longestRounds=${totals.longestRounds} longestCommands=${totals.longestCommands} ` +
        `probes=${totals.probes}`,
    );
    for (const report of failures.slice(0, 3)) console.error(`[sim] seed ${report.seed}: ${report.error}`);
    if (files.length) console.error(`[sim] preserved ${files.length} failing runs in ${failureDir}`);
    expect(totals.failed).toBe(0);
    expect(totals.stalled).toBe(0);
    expect(totals.completed).toBe(seeds.length);
  });

  it("reports totals and effect coverage", () => {
    const all = Object.values(campaign);
    const completed = all.reduce((sum, totals) => sum + totals.completed, 0);
    const coverage: Record<string, number> = {};
    for (const totals of all) {
      for (const [key, value] of Object.entries(totals.coverage)) coverage[key] = (coverage[key] ?? 0) + value;
    }
    const summary = {
      perSeat: campaign,
      completed,
      expected: seatCounts.length * seeds.length,
      coverage: Object.fromEntries(Object.entries(coverage).sort()),
    };
    mkdirSync(failureDir, { recursive: true });
    writeFileSync(join(failureDir, "campaign-summary.json"), JSON.stringify(summary, null, 2));
    console.info(`[sim] total completed=${completed} of ${seatCounts.length * seeds.length}`);
    console.info(`[sim] coverage ${JSON.stringify(summary.coverage)}`);
    expect(completed).toBe(seatCounts.length * seeds.length);
    if (seeds.length === 1000 && seatCounts.length === 8) {
      for (const key of [
        "effect:spy",
        "effect:mystic",
        "effect:shapeshifter",
        "effect:graveDigger",
        "effect:troublemaker",
        "effect:spiritMerchant",
        "effect:thief",
        "effect:judge",
        "effect:blindAssassin",
        "effect:shinobi",
        "reaction:mirrorMonk",
        "reaction:martyr",
        "recover:immediate",
        "recover:keep",
        "award:override:crane",
        "award:override:lotus",
        "award:override:ronin",
        "award:tie",
        "victory:shared",
        "night:endedEarly",
        "death:self",
      ]) {
        expect(coverage[key] ?? 0, key).toBeGreaterThan(0);
      }
    }
  });
});

// Departures are tallied separately so they never inflate completion totals.
describe("forfeit campaign", () => {
  it.each(seatCounts)("restores checkpoints or voids at %i seats", (count) => {
    // Forfeit during early draft/night so every match still has a live seat to
    // remove. Large command indexes can fall after a short match ends, which
    // would skip the departure path and inflate completion totals.
    const reports = forfeitSeeds.map((seed) => runMatch({ count, seed, forfeitAt: 2 + (seed % 12) }));
    const totals = summarize(reports);
    const failures = reports.filter((report) => report.outcome === "failed" || report.outcome === "stalled");
    failures.forEach((report) => preserve(report, "forfeit"));
    for (const report of failures.slice(0, 3)) console.error(`[sim] forfeit seed ${report.seed}: ${report.error}`);
    console.info(
      `[sim:forfeit] seats=${count} attempted=${totals.attempted} completed=${totals.completed} voided=${totals.voided} ` +
        `stalled=${totals.stalled} failed=${totals.failed}`,
    );
    expect(totals.failed + totals.stalled).toBe(0);
    if (count === 4) expect(totals.voided).toBe(totals.attempted);
    else expect(totals.completed).toBe(totals.attempted);
  });
});
