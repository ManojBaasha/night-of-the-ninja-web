import { ALL_HOUSE_IDS, ALL_NINJA_IDS, NINJA_TOTAL, RESERVE_MIX, cardSpec, preparedHouses } from "./manifest";
import type { LiveMatch, MatchState } from "./state";
import { NIGHT_PHASES, type CardId } from "./types";

const ACTIVE_SUPPLY = 35;
const SPARE_SUPPLY = RESERVE_MIX.length;
const BASE_VALUE = 14 * 2 + 14 * 3 + 7 * 4;
const BATCH_VALUE = RESERVE_MIX.reduce((sum, value) => sum + value, 0);

// Returns every structural violation found; an empty list means the state is
// consistent. Pure and safe to call after any transition.
export function invariantViolations(state: MatchState): string[] {
  if (state.status !== "live") return [];
  return liveViolations(state);
}

function liveViolations(s: LiveMatch): string[] {
  const issues: string[] = [];
  const zones = s.zones;
  const active = s.seats.filter((seat) => seat.active).map((seat) => seat.seatId);

  // Ninja conservation across exclusive zones.
  const located: CardId[] = [
    ...zones.unused,
    ...Object.values(zones.packets).flat(),
    ...Object.values(zones.hands).flat().map((card) => card.cardId),
    ...zones.discard,
    ...zones.table.map((card) => card.cardId),
  ];
  if (located.length !== NINJA_TOTAL) issues.push(`ninja count ${located.length}`);
  if (new Set(located).size !== located.length) issues.push("ninja duplicated across zones");
  if (!ALL_NINJA_IDS.every((id) => located.includes(id))) issues.push("ninja missing");
  for (const cardId of zones.queue) {
    const entry = zones.table.find((card) => card.cardId === cardId);
    if (!entry || entry.status !== "queued") issues.push(`queue reference ${cardId} not queued on table`);
    else if (!zones.alive[entry.seatId]) issues.push(`dead actor ${entry.seatId} has queued card`);
  }
  if (new Set(zones.queue).size !== zones.queue.length) issues.push("queue duplicates");
  for (let i = 1; i < zones.queue.length; i++) {
    if ((cardSpec(zones.queue[i - 1]).priority ?? 0) > (cardSpec(zones.queue[i]).priority ?? 0)) {
      issues.push("queue priority order");
    }
  }

  // Houses.
  const dealt = Object.keys(zones.houses);
  const houseIds = [...Object.values(zones.houses), ...zones.houseBox];
  if (houseIds.length !== ALL_HOUSE_IDS.length || new Set(houseIds).size !== houseIds.length) {
    issues.push("house conservation");
  }
  const prepared = [...preparedHouses(dealt.length)].sort().join();
  if ([...Object.values(zones.houses)].sort().join() !== prepared) issues.push("prepared houses mismatch");
  for (const seat of zones.ring) {
    if (!zones.houses[seat]) issues.push(`seat ${seat} lacks house`);
    if (!active.includes(seat)) issues.push(`inactive seat ${seat} in ring`);
  }
  if (s.phase.kind !== "recap" && zones.ring.length !== active.length) issues.push("ring differs from active seats");

  // Life.
  if (new Set(zones.deaths).size !== zones.deaths.length) issues.push("double death");
  for (const seat of zones.ring) {
    if (zones.alive[seat] === zones.deaths.includes(seat)) issues.push(`life state mismatch ${seat}`);
  }

  // Expiry: no held card from a past or resolving phase.
  const night = s.phase.kind === "declare" || s.phase.kind === "resolve" ? s.phase.night : null;
  if (night) {
    const index = NIGHT_PHASES.indexOf(night);
    for (const [seat, hand] of Object.entries(zones.hands)) {
      for (const card of hand) {
        const phase = cardSpec(card.cardId).phase;
        if (card.status !== "held" || phase === "special") continue;
        const cardIndex = NIGHT_PHASES.indexOf(phase);
        if (cardIndex < index || (cardIndex === index && s.phase.kind === "resolve")) {
          issues.push(`stale held card ${card.cardId} for ${seat}`);
        }
      }
    }
  }

  // Honor conservation including reserves.
  const ledger = s.tokens;
  const tokens = [
    ...ledger.stack,
    ...ledger.spares,
    ...Object.values(ledger.owned).flat().map((token) => token.tokenId),
    ...Object.values(ledger.frozen).flat(),
  ];
  const expectedCount = ACTIVE_SUPPLY + SPARE_SUPPLY + SPARE_SUPPLY * ledger.batches.length;
  if (tokens.length !== expectedCount) issues.push(`token count ${tokens.length} != ${expectedCount}`);
  if (new Set(tokens).size !== tokens.length) issues.push("token duplicated");
  const value = tokens.reduce((sum, id) => sum + (ledger.values[id] ?? NaN), 0);
  if (value !== BASE_VALUE + BATCH_VALUE + BATCH_VALUE * ledger.batches.length) issues.push(`token value ${value}`);
  if (ledger.sparesReleased !== (ledger.spares.length === 0)) issues.push("spare release state");
  const handles = Object.values(ledger.owned).flat().map((token) => token.handle);
  if (new Set(handles).size !== handles.length || handles.some((handle) => !handle)) issues.push("token handles");
  for (const seat of Object.keys(ledger.owned)) if (!active.includes(seat)) issues.push(`inactive owner ${seat}`);
  for (const seat of Object.keys(ledger.frozen)) if (active.includes(seat)) issues.push(`active frozen ${seat}`);

  // Effects and step.
  for (const frame of zones.effects) {
    if (!zones.table.some((card) => card.cardId === frame.cardId)) issues.push(`frame card ${frame.cardId} off table`);
  }
  if (s.step.open && !s.step.id) issues.push("open step without id");
  return issues;
}
