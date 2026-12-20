import type { Entropy } from "./entropy";
import { Rng } from "./entropy";
import { cardSpec, houseSpec } from "./manifest";
import type { EventBody, LiveMatch, ObservedFact, OwnedToken } from "./state";
import { GameRuleError, type CardId, type HouseFaction, type SeatId, type TokenHandle } from "./types";

export type Ctx = { s: LiveMatch; rng: Rng };

export function makeCtx(state: LiveMatch, entropy: Entropy): Ctx {
  if (entropy.streamId !== state.entropy.streamId) throw new GameRuleError("ENTROPY_MISMATCH");
  return { s: state, rng: new Rng(entropy, state.entropy) };
}

export function emit(ctx: Ctx, body: EventBody) {
  ctx.s.eventSeq += 1;
  ctx.s.events.push({ seq: ctx.s.eventSeq, ...body });
}

export function observe(ctx: Ctx, observer: SeatId, source: CardId | "deal", fact: ObservedFact) {
  ctx.s.observationSeq += 1;
  ctx.s.observations.push({ seq: ctx.s.observationSeq, observer, source, ...fact });
}

export function ring(s: LiveMatch): SeatId[] {
  return s.zones.ring;
}

export function isAlive(s: LiveMatch, seat: SeatId): boolean {
  return s.zones.alive[seat] === true;
}

export function livingSeats(s: LiveMatch): SeatId[] {
  return s.zones.ring.filter((seat) => s.zones.alive[seat]);
}

export function factionOf(s: LiveMatch, seat: SeatId): HouseFaction {
  return houseSpec(s.zones.houses[seat]).faction;
}

export function ownedTokens(s: LiveMatch, seat: SeatId): OwnedToken[] {
  return s.tokens.owned[seat] ?? [];
}

export function pointsOf(s: LiveMatch, seat: SeatId): number {
  return ownedTokens(s, seat).reduce((sum, token) => sum + s.tokens.values[token.tokenId], 0);
}

function allHandles(s: LiveMatch): Set<TokenHandle> {
  const handles = new Set<TokenHandle>();
  for (const pile of Object.values(s.tokens.owned)) for (const token of pile) handles.add(token.handle);
  return handles;
}

export function freshHandle(ctx: Ctx, taken: Set<TokenHandle> = allHandles(ctx.s)): TokenHandle {
  for (;;) {
    const handle = `t${ctx.rng.hex(2)}`;
    if (!taken.has(handle)) {
      taken.add(handle);
      return handle;
    }
  }
}

// Handles are opaque and sorted by handle so slot order never encodes value
// or arrival order.
export function sortPile(pile: OwnedToken[]) {
  pile.sort((a, b) => (a.handle < b.handle ? -1 : a.handle > b.handle ? 1 : 0));
}

export function renewAllHandles(ctx: Ctx) {
  const taken = new Set<TokenHandle>();
  for (const seat of Object.keys(ctx.s.tokens.owned).sort()) {
    const pile = ctx.s.tokens.owned[seat];
    for (const token of pile) token.handle = freshHandle(ctx, taken);
    sortPile(pile);
  }
}

export function giveToken(ctx: Ctx, seat: SeatId, tokenId: string) {
  const pile = (ctx.s.tokens.owned[seat] ??= []);
  pile.push({ tokenId, handle: freshHandle(ctx) });
  sortPile(pile);
}

export function moveToken(ctx: Ctx, from: SeatId, handle: TokenHandle, to: SeatId) {
  const source = ctx.s.tokens.owned[from] ?? [];
  const index = source.findIndex((token) => token.handle === handle);
  if (index < 0) throw new GameRuleError("INVARIANT", "missing token handle");
  const [token] = source.splice(index, 1);
  giveToken(ctx, to, token.tokenId);
}

export function handCards(s: LiveMatch, seat: SeatId) {
  return s.zones.hands[seat] ?? [];
}

export function kindOf(cardId: CardId) {
  return cardSpec(cardId).kind;
}
