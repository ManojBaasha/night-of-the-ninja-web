// Council tally, round awards and final standings.

import { AWARDS, WIN_EMBERS } from "./manifest";
import type { Allegiance, Standing, VoteRecord } from "./state";

/** Strict plurality with at least two votes, otherwise nobody. */
export function tallyExile(votes: readonly { voter: number; target: number | null }[]): number | null {
  const counts = new Map<number, number>();
  for (const { target } of votes) if (target !== null) counts.set(target, (counts.get(target) ?? 0) + 1);
  let best: number | null = null;
  let bestCount = 0;
  let tied = false;
  for (const [seat, count] of counts) {
    if (count > bestCount) { best = seat; bestCount = count; tied = false; }
    else if (count === bestCount) tied = true;
  }
  return !tied && bestCount >= 2 ? best : null;
}

/** Ember awards per seat (index aligned with players) for one round. */
export function roundAwards(
  allegiance: readonly (Allegiance | null)[],
  votes: readonly (VoteRecord | null)[],
  exiled: number | null,
): number[] {
  const awards = allegiance.map(() => 0);
  const exiledSide = exiled === null ? null : allegiance[exiled];
  allegiance.forEach((side, seat) => {
    if (!side) return;
    if (exiledSide === "moth") {
      if (side === "lantern") awards[seat] += AWARDS.lanternsOnMothExile;
      if (votes[seat]?.target === exiled) awards[seat] += AWARDS.accurateVoter;
    } else if (exiledSide === "lantern") {
      if (side === "moth") awards[seat] += AWARDS.mothsOnLanternExile;
    } else if (side === "moth") {
      awards[seat] += AWARDS.mothsOnNoExile;
    }
  });
  return awards;
}

/** Final standings if the match is over, otherwise null. Retired seats are forfeits. */
export function finalStandings(players: readonly { embers: number; retired: boolean }[]): Standing[] | null {
  const active = players.flatMap((player, seat) => (player.retired ? [] : [{ seat, embers: player.embers }]));
  const top = Math.max(...active.map(({ embers }) => embers));
  if (top < WIN_EMBERS) return null;
  const sorted = [...active].sort((a, b) => b.embers - a.embers || a.seat - b.seat);
  const standings: Standing[] = sorted.map(({ seat, embers }) => ({
    seat,
    embers,
    place: 1 + sorted.filter((other) => other.embers > embers).length,
    winner: embers === top,
  }));
  players.forEach((player, seat) => {
    if (player.retired) standings.push({ seat, embers: player.embers, place: null, winner: false });
  });
  return standings;
}
