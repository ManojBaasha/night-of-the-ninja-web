# Lanterns & Moths • original engine contract

Working title for the game played in Moonlit Table rooms. This is an original hidden-allegiance design for 4–11 friends on an external voice call. It replaces [docs/game.md](game.md) as the gameplay target: that file describes a published tabletop game and is kept only as historical planning material. The room, delivery, privacy and departure infrastructure from milestones 1–3 is unchanged.

Rules version: `moonlit-lanterns-1`. Freeze every rule below under that version for the life of a match.

## Overview

Each round, every player is secretly dealt an allegiance: most are **Lanterns**, a few are **Moths**. Players hold three **charms**. Over two **watches** everyone simultaneously plays one charm (or passes); the charms are revealed together and resolve in speed order, giving private readings, public signals and small advantages. Then the table holds a **council** and simultaneously votes to exile one player. Exiling a Moth rewards the Lanterns and the accurate voters; exiling a Lantern, or nobody, rewards the Moths. Points are called **embers** and are public. After any round in which someone has 10 or more embers, the highest total wins. There is no fixed number of rounds.

## Components

| Object | Manifest |
|---|---|
| Allegiance | Dealt per round from the table below. Not physical cards. |
| Charms | 40 cards with physical IDs `c01`–`c40`, kinds below |
| Embers | Unlimited public counter per seat |

| Charm | Speed | Copies | Target | Effect when it resolves |
|---|---:|---:|---|---|
| Veil | 1 | 5 | none (self) | Every other charm that targets the actor in this watch fizzles. |
| Mask | 1 | 5 | none (self) | For the rest of the round the actor *appears* as the opposite allegiance to Lantern and Bell readings. |
| Ink | 2 | 5 | another seat | If the target's charm in this watch has not resolved yet, it fizzles. |
| Lantern | 3 | 8 | another seat | Actor privately learns the target's apparent allegiance. |
| Bell | 4 | 6 | another seat | Publicly announces whether actor and target appear to share an allegiance. |
| Mirror | 5 | 5 | another seat | Actor privately sees the target's held charms, then may trade one held charm for one of theirs. |
| Ember | 6 | 6 | none (self) | Actor gains 1 ember immediately. |

Apparent allegiance = true allegiance, flipped if that seat resolved a Mask earlier this round. Bell compares the apparent allegiance of both actor and target.

| Active seats | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Moths | 1 | 2 | 2 | 2 | 3 | 3 | 3 | 4 |
| Charms dealt / left in deck | 12 / 28 | 15 / 25 | 18 / 22 | 21 / 19 | 24 / 16 | 27 / 13 | 30 / 10 | 33 / 7 |

Validation must reject duplicate charm IDs, unknown kinds, a speed missing for a kind, totals other than 40 charms, and any seat count outside 4–11.

## Round sequence

The engine receives seats already shuffled by the room service and keeps that ring order. The **leader** of round *r* is active seat `(r − 1) mod N`. The leader breaks speed ties: equal-speed charms resolve clockwise from the leader.

1. **Deal.** Checkpoint all embers and counters. Shuffle all 40 charms and deal three to each active seat. Uniformly choose the Moths. Each seat privately learns its allegiance; when there are two or more Moths, each Moth also privately learns the other Moths.
2. **Watch 1 and Watch 2.** Every active seat submits `COMMIT` with one held charm and a target (if the charm needs one), or a pass. Commitments are hidden and final until all seats have locked, then all are revealed together: actor, charm kind and target, plus who passed. Played charms leave the hand. Resolve in ascending speed, ties clockwise from the leader. A fizzled charm stays revealed and has no effect.
3. **Mirror pause.** When a Mirror resolves, the actor sees the target's held charms and must answer `TRADE` with a pair (one of their own, one of the target's) or a decline. Resolution of the remaining queue waits for that answer. If either hand is empty, Mirror shows what there is and ends without a prompt.
4. **Council.** Every active seat submits `VOTE` for another active seat or abstains. Votes are hidden until all lock, then revealed together. The seat with the strictly highest vote count is exiled if it received at least two votes; otherwise nobody is exiled. The exiled seat's true allegiance becomes public.
5. **Awards.**
   - Moth exiled: each Lantern gains 2; each seat that voted for the exiled Moth gains 1 more.
   - Lantern exiled: each Moth gains 3.
   - Nobody exiled: each Moth gains 2.
6. **End check.** After all awards, if the highest ember total among active seats is 10 or more, the match ends. Every active seat at that total wins. Standings rank by embers descending with shared places (1, 1, 3). Retired seats are forfeits with no place.
7. **Recap.** Otherwise every seat's true allegiance and the round's awards become public. Every active seat must send `CONTINUE`; the next round starts when all have confirmed. Unplayed charms are discarded with the deck.

Termination: every round awards at least 2 embers to at least one active seat, so the maximum total reaches 10 within 5 × N rounds. Test harnesses may cap rounds; real matches are never capped.

## Server reducer

Pure strict TypeScript under `src/game`: `manifest`, `random`, `state`, `actions`, `effects`, `score`, `reduce`, `project`, `adapter`. No React, database or transport imports. Public functions: `initMatch`, `legalActions`, `applyAction`, `viewFor`, `retireSeats`.

- **Entropy.** A seeded `sfc32` stream whose 128-bit state is stored in the match state and advanced by every shuffle or draw. The production seed comes from server cryptographic randomness through the adapter. The state is never sent to a client.
- **Step IDs.** The reducer increments `barrier` whenever a new input barrier opens (each watch, each Mirror pause, the council, the recap, a redeal). The adapter assigns a fresh random `stepId` from a separate source only when `barrier` changes. Step IDs are never derived from the game stream.
- **One location per charm.** Each charm ID is in exactly one of: deck, a hand, the current watch's played pile, the round's spent pile.
- **Barriers.** Input is collected only from active seats. A submission is rejected if the actor is not required, already locked, the barrier does not match, the card is not held, the target is invalid, or the charm's targeting rule is violated. Rejection never changes state or entropy.
- **Automatic transitions** run until the next input barrier or the end of the match.

## Information policy

`viewFor(state, viewerId)` is the security boundary. Clients render only that projection.

| Data | Audience |
|---|---|
| Seats, ring order, leader, embers, retired flags, phase, watch, locked count / required count | All seated players |
| Own allegiance, fellow Moths (Moths only) | Owner |
| Own hand (charm ID and kind) | Owner |
| Own pending commitment or vote | Owner until the barrier reveals |
| Revealed commitments, resolution results, Bell result, trade occurred yes/no | All seated players, after reveal |
| Lantern reading, Mirror view of a hand, trade details | Actor (and for a trade, the target sees what they gave and got) |
| Votes, exiled seat and its true allegiance | All, after the council reveal |
| All true allegiances and awards | All, at recap or end |
| Deck order, other hands, other allegiances, entropy | Server only |

Never send per-seat lock status during a barrier, only the aggregate count. Everyone sees the same Commit/Pass step regardless of hand contents. During a Mirror pause other seats see only "Waiting for [name]". Public reveal events carry charm kinds, never charm IDs. Private observations are immutable snapshots with a sequence number and are cleared at the next deal.

## Permanent departure

Follows the room service's existing retirement path (`MatchAdapter.retire`).

- During a deal, watch, Mirror pause or council: void the round. Restore every active seat's embers and counters to the round checkpoint, mark the departing seats retired with their checkpoint embers frozen, and redeal the same round number with fresh entropy for the remaining ring. The leader is recomputed for the new ring.
- During recap: keep the round's awards, remove departing seats from the confirmation set, and start the next round if everyone remaining has confirmed.
- After the end: mark seats retired only.
- The reducer requires at least four remaining seats; the room service already voids the match below four.

## Acceptance fixtures

Each fixture asserts resulting state, next barrier, required actors and the relevant viewers' projections.

| ID | Given and action | Expected |
|---|---|---|
| D1 | Every seat count 4–11, seeded start | Moth count and dealt totals match the table. Three charms per seat. All 40 IDs in exactly one zone. Moths see each other only when there are at least two. |
| D2 | Partial commitments in a watch | No reveal and no per-seat lock status until every active seat locks. Pass is a valid commitment. Duplicate or changed submission rejected. |
| D3 | Commit invalid card, self-target with Lantern, target on Veil, retired target | Rejected without state or entropy change. |
| C1 | Speed and leader order: two speed-3 Lanterns and a speed-1 Veil | Veil first, then Lanterns clockwise from the leader. |
| C2 | Veil actor targeted by Lantern and Ink | Both fizzle, both remain revealed. |
| C3 | Ink on a later charm, on an earlier charm, on a pass | Only the later charm fizzles. |
| C4 | Mask then Lantern on the masked seat, same watch and next watch | Reading shows opposite allegiance. A Lantern in an earlier watch is unaffected. |
| C5 | Bell between two Lanterns, Lantern and Moth, with one masked | Public same / different result using apparent allegiance. |
| C6 | Mirror then trade, and Mirror then decline | Actor sees the target's hand. Trade swaps exactly two IDs; target sees what moved; public sees only that a trade occurred. Queue resumes afterwards. |
| C7 | Ember | +1 immediately and public. |
| V1 | Votes with a unique leader of at least two | That seat is exiled and its true allegiance public. |
| V2 | Tie for most votes, or a single vote | Nobody exiled. |
| S1 | Moth exiled | Each Lantern +2, each voter for that seat +1 (including a Moth voter). |
| S2 | Lantern exiled; nobody exiled | Each Moth +3; each Moth +2. |
| S3 | One seat reaches 10 by an Ember charm mid-round, another finishes at 11 | No early end; only the 11 wins. Two at 11 share first. Maximum 9 continues to recap. |
| S4 | Next round | New leader, new allegiances, 40 charms reshuffled, observations cleared, embers kept. |
| R1 | Retire one seat during a watch at 6 seats | Embers restored to the round checkpoint, round redealt for 5 with new randomness, retired seat frozen and excluded. |
| R2 | Retire during recap | Awards kept, confirmations recomputed, next round starts when the rest have confirmed. |
| P1 | Two worlds differing in one hidden allegiance or hand card | Only the owner's projection differs. |
| P2 | Two worlds differing only in a Lantern reading or Mirror trade choice | Only the actor's (and trade target's) projection differs; public trade flag identical when both traded. |
| P3 | During a barrier | No per-seat lock status, no hidden commitments, no entropy, no other hands in any projection. |

## Simulation campaign

`pnpm test:sim` runs seeds 0–999 for each count 4–11 (8,000 matches) with mixed policies (uniform legal choice, aggressive Ink/Mirror, frequent passes, coordinated or scattered votes). Submission order at each barrier is shuffled. After every step check charm conservation, required actors each have a legal response, ember totals equal an independent recomputation from the event log, no seat is required twice, and no stall (200 rounds or 20,000 actions per match is a harness failure). Separately simulate retirements so they do not inflate completion totals. Replay one match with `SIM_SEATS=<n> SIM_SEED=<s> pnpm test:sim`.
