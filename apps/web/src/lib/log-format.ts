import type { PublicLogEntry } from '@notn/shared';

export interface ToastNotice {
  id: string;
  kind: 'KILL' | 'HOUSE_FLIP' | 'HONOR';
  label: string;
  text: string;
  isPrivate: boolean;
}

/**
 * Produces concise wording for the main-screen compact feed & mobile strip
 * while keeping the full descriptive sentence inside the Intel/Log drawer.
 */
export function formatCompactLog(entry: PublicLogEntry): string {
  const t = entry.text;

  // Empty phase: "No Spy cards were revealed." -> "Spy phase: no cards"
  const emptyPhase = /^No (.+?) cards were revealed\.$/.exec(t);
  if (emptyPhase) return `${emptyPhase[1]} phase: no cards`;

  // Phase begins: "Spy Phase begins." -> "Spy phase begins"
  const phaseBegin = /^(.+?) Phase begins\.$/.exec(t);
  if (phaseBegin) return `${phaseBegin[1]} phase begins`;

  // Revealed cards: "Revealed in Spy Phase: Kenji (Spy #2)." -> "Spy: Kenji (Spy #2)"
  const revealedPhase = /^Revealed in (.+?) Phase: (.+?)\.$/.exec(t);
  if (revealedPhase) return `${revealedPhase[1]}: ${revealedPhase[2]}`;

  // Private Spy result: "Spy result: Aiko is Crane 1." -> "Aiko is Crane #1"
  const spyPriv = /^Spy result: (.+?) is (.+?)\.$/.exec(t);
  if (spyPriv) return `${spyPriv[1]} is ${spyPriv[2]}`;

  // Private Mystic result: "Mystic result: Aiko is Crane 1 and holds Spy #2."
  const mysticPriv = /^Mystic result: (.+?) is (.+?) and holds (.+?)\.$/.exec(t);
  if (mysticPriv) return `${mysticPriv[1]}: ${mysticPriv[2]}, ${mysticPriv[3]}`;

  // Public Spy / Mystic inspections
  const spyPub = /^(.+?) \(Spy\) inspected (.+?)'s House\.$/.exec(t);
  if (spyPub) return `${spyPub[1]} spied on ${spyPub[2]}`;

  const mysticPub = /^(.+?) \(Mystic\) inspected (.+?)'s House and a Ninja card\.$/.exec(t);
  if (mysticPub) return `${mysticPub[1]} mysticed ${mysticPub[2]}`;

  // Public House flips
  const thiefFlip = /^(.+?) \((Thief|Judge)\) revealed their House: (.+?)\.$/.exec(t);
  if (thiefFlip) return `${thiefFlip[1]} flipped ${thiefFlip[3]} (${thiefFlip[2]})`;

  const tmFlip = /^(.+?) \(Troublemaker\) revealed (.+?)'s House: (.+?)!$/.exec(t);
  if (tmFlip) return `${tmFlip[1]} exposed ${tmFlip[2]}: ${tmFlip[3]}`;

  const mmFlip = /^(.+?) revealed Mastermind \((.+?)\)!/.exec(t);
  if (mmFlip) return `${mmFlip[1]} revealed Mastermind (${mmFlip[2]})!`;

  // Kills & reflections
  const killedBy = /^(.+?) was killed by (.+?) \((.+?)\)\.$/.exec(t);
  if (killedBy) return `${killedBy[2]} killed ${killedBy[1]} (${killedBy[3]})`;

  const judgeKill = /^(.+?) \(Judge\) killed (.+?)!/.exec(t);
  if (judgeKill) return `${judgeKill[1]} judged ${judgeKill[2]}`;

  const mirrorKill = /^(.+?) revealed Mirror Monk! (.+?) was killed instead!/.exec(t);
  if (mirrorKill) return `Mirror Monk! ${mirrorKill[2]} died`;

  const martyrKill = /^(.+?) revealed Martyr!/.exec(t);
  if (martyrKill) return `${martyrKill[1]} Martyr (+1 Honor, died)`;

  // Honor awards
  const honorAward = /^Honor tokens awarded to: (.+?)\.$/.exec(t);
  if (honorAward) return `Honor: ${honorAward[1]}`;

  const honorDraw = /^You drew a (\d)-point Honor token \(total: (\d+)\)\.$/.exec(t);
  if (honorDraw) return `Drew +${honorDraw[1]} Honor (${honorDraw[2]} pts)`;

  // Round / Draft
  const roundStart = /^Round (\d+) begins\. House cards dealt\.$/.exec(t);
  if (roundStart) return `Round ${roundStart[1]}: Houses dealt`;

  const secretHouse = /^Your secret House card is (.+?)\.$/.exec(t);
  if (secretHouse) return `Your House: ${secretHouse[1]}`;

  if (t.startsWith('Ninja Draft (Pick 1')) return 'Draft Pick 1 started';
  if (t.startsWith('Cards passed left. Ninja Draft (Pick 2')) return 'Passed left · Draft Pick 2';
  if (t.startsWith('Ninja Draft complete')) return 'Draft done · Night falls';

  return t;
}

/**
 * Classifies high-signal events (Kills, House flips, Honor gained) into short toasts.
 */
export function classifyToastEvent(entry: PublicLogEntry): ToastNotice | null {
  const t = entry.text;

  // Kills (including Judge, Shinobi, Blind Assassin, Mirror Monk, Martyr)
  if (
    t.includes('was killed') ||
    t.includes('(Judge) killed') ||
    t.includes('revealed Mirror Monk!') ||
    t.includes('revealed Martyr!')
  ) {
    return {
      id: entry.id,
      kind: 'KILL',
      label: 'Elimination',
      text: formatCompactLog(entry),
      isPrivate: entry.isPrivate,
    };
  }

  // Public House flips (Thief, Judge, Troublemaker, Mastermind)
  if (
    t.includes('revealed their House:') ||
    (t.includes('(Troublemaker) revealed') && t.includes("'s House:")) ||
    t.includes('revealed Mastermind')
  ) {
    return {
      id: entry.id,
      kind: 'HOUSE_FLIP',
      label: 'House Flipped',
      text: formatCompactLog(entry),
      isPrivate: entry.isPrivate,
    };
  }

  // Honor gained (private draw or public award summary)
  if (
    t.startsWith('You drew a ') ||
    t.startsWith('Honor tokens awarded to:')
  ) {
    return {
      id: entry.id,
      kind: 'HONOR',
      label: 'Honor Gained',
      text: formatCompactLog(entry),
      isPrivate: entry.isPrivate,
    };
  }

  return null;
}
