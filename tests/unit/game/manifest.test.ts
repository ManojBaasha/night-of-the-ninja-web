import { describe, expect, it } from "vitest";
import {
  CORE_MANIFEST,
  NIGHT_PHASES,
  RULES_VERSION,
  SEAT_SETUP,
  SUPPORTED_EFFECTS,
  preparedHouses,
  validateManifest,
  type HonorSpec,
  type HouseSpec,
  type NinjaCardSpec,
} from "@/game";

type MutableManifest = { version: string; ninja: NinjaCardSpec[]; houses: HouseSpec[]; honor: HonorSpec[]; spareHonor: HonorSpec[] };

function variant(change: (manifest: MutableManifest) => void) {
  const copy: MutableManifest = JSON.parse(JSON.stringify(CORE_MANIFEST));
  change(copy);
  return validateManifest(copy, SUPPORTED_EFFECTS).map((issue) => issue.code);
}

describe("versioned inventory", () => {
  it("freezes one provisional rules version", () => {
    expect(RULES_VERSION).toBe("notn-core-v1-provisional");
  });

  it("validates the core manifest with every effect supported", () => {
    expect(validateManifest(CORE_MANIFEST, SUPPORTED_EFFECTS)).toEqual([]);
  });

  it("has 33 Ninja: 24 normal with priorities 1–6, six Tricksters and three Specials", () => {
    expect(CORE_MANIFEST.ninja).toHaveLength(33);
    for (const kind of ["spy", "mystic", "blindAssassin", "shinobi"] as const) {
      const cards = CORE_MANIFEST.ninja.filter((card) => card.kind === kind);
      expect(cards.map((card) => card.priority)).toEqual([1, 2, 3, 4, 5, 6]);
      expect(cards.every((card) => card.phase === kind)).toBe(true);
    }
    const tricksters = CORE_MANIFEST.ninja.filter((card) => card.phase === "trickster");
    expect(tricksters.map((card) => [card.kind, card.priority])).toEqual([
      ["shapeshifter", 1],
      ["graveDigger", 2],
      ["troublemaker", 3],
      ["spiritMerchant", 4],
      ["thief", 5],
      ["judge", 6],
    ]);
    const specials = CORE_MANIFEST.ninja.filter((card) => card.phase === "special");
    expect(specials.map((card) => card.kind).sort()).toEqual(["martyr", "mastermind", "mirrorMonk"]);
    expect(specials.every((card) => card.priority === null)).toBe(true);
    expect(NIGHT_PHASES).toEqual(["spy", "mystic", "trickster", "blindAssassin", "shinobi"]);
  });

  it("has 11 Houses: Crane 1–5, Lotus 1–5 and one unranked Ronin", () => {
    expect(CORE_MANIFEST.houses).toHaveLength(11);
    for (const faction of ["crane", "lotus"]) {
      expect(CORE_MANIFEST.houses.filter((house) => house.faction === faction).map((house) => house.rank)).toEqual([1, 2, 3, 4, 5]);
    }
    expect(CORE_MANIFEST.houses.filter((house) => house.faction === "ronin")).toEqual([
      { id: "house-ronin", faction: "ronin", rank: null },
    ]);
  });

  it("has 35 active Honor (14×2, 14×3, 7×4) and a separate 2,2,3,3,4 spare set", () => {
    const count = (value: number) => CORE_MANIFEST.honor.filter((token) => token.value === value).length;
    expect(CORE_MANIFEST.honor).toHaveLength(35);
    expect([count(2), count(3), count(4)]).toEqual([14, 14, 7]);
    expect(CORE_MANIFEST.spareHonor.map((token) => token.value)).toEqual([2, 2, 3, 3, 4]);
    const active = new Set(CORE_MANIFEST.honor.map((token) => token.id));
    expect(CORE_MANIFEST.spareHonor.some((token) => active.has(token.id))).toBe(false);
  });

  it.each([4, 5, 6, 7, 8, 9, 10, 11])("matches the setup table at %i seats", (seats) => {
    const expected = {
      4: [2, false, 12, 21],
      5: [2, true, 15, 18],
      6: [3, false, 18, 15],
      7: [3, true, 21, 12],
      8: [4, false, 24, 9],
      9: [4, true, 27, 6],
      10: [5, false, 30, 3],
      11: [5, true, 33, 0],
    }[seats] as [number, boolean, number, number];
    const setup = SEAT_SETUP[seats];
    expect([setup.ranksPerHouse, setup.ronin, setup.dealt, setup.unused]).toEqual(expected);
    expect(setup.draftDiscards).toBe(seats);
    const houses = preparedHouses(seats);
    expect(houses).toHaveLength(seats);
    expect(houses.includes("house-ronin")).toBe(expected[1]);
  });

  it("rejects duplicate physical IDs", () => {
    expect(variant((m) => (m.ninja[1] = { ...m.ninja[1], id: m.ninja[0].id }))).toContain("DUPLICATE_ID");
    expect(variant((m) => (m.honor[3] = { ...m.honor[3], id: m.spareHonor[0].id }))).toContain("DUPLICATE_ID");
    expect(variant((m) => (m.houses[2] = { ...m.houses[2], id: m.houses[0].id }))).toContain("DUPLICATE_ID");
  });

  it("rejects unsupported effects", () => {
    expect(variant((m) => (m.ninja[0] = { ...m.ninja[0], kind: "dragon" as never }))).toContain("UNSUPPORTED_EFFECT");
    const withoutJudge = validateManifest(CORE_MANIFEST, SUPPORTED_EFFECTS.filter((kind) => kind !== "judge"));
    expect(withoutJudge.map((issue) => issue.code)).toContain("UNSUPPORTED_EFFECT");
  });

  it("rejects nonunique priority within a phase", () => {
    expect(variant((m) => (m.ninja[1] = { ...m.ninja[1], priority: 1 }))).toContain("DUPLICATE_PRIORITY");
  });

  it("rejects totals other than 33 Ninja, 11 Houses or 35 active tokens", () => {
    expect(variant((m) => m.ninja.pop())).toContain("NINJA_TOTAL");
    expect(variant((m) => m.houses.pop())).toContain("HOUSE_TOTAL");
    expect(variant((m) => m.honor.pop())).toContain("HONOR_TOTAL");
    expect(variant((m) => m.spareHonor.pop())).toContain("SPARE_MIX");
  });

  it("rejects a Special with a priority or a phase mismatch", () => {
    const special = CORE_MANIFEST.ninja.findIndex((card) => card.kind === "martyr");
    expect(variant((m) => (m.ninja[special] = { ...m.ninja[special], priority: 3 }))).toContain("INVALID_PRIORITY");
    expect(variant((m) => (m.ninja[0] = { ...m.ninja[0], phase: "mystic" }))).toContain("PHASE_MISMATCH");
  });
});
