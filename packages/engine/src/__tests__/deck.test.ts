import { describe, expect, it } from 'vitest';
import {
  buildHonorTokens,
  createHouseDeck,
  createInitialGameState,
  createNinjaDeck,
  createShuffledTokenBags,
  DEFAULT_EXTRA_HONOR_TOKEN_DISTRIBUTION,
  DEFAULT_HONOR_TOKEN_DISTRIBUTION,
  MAX_PLAYERS,
  MIN_PLAYERS,
  RULES_VERSION,
  validateFullHouseCatalog,
  validateNinjaDeck,
  validateTokenDistributions,
} from '../index.js';

describe('Deck and Honor Token Catalog', () => {
  it('builds the default 33-card Ninja deck with unique IDs and 1-6 initiatives', () => {
    const deck = createNinjaDeck();
    expect(deck).toHaveLength(33);

    const uniqueIds = new Set(deck.map((c) => c.id));
    expect(uniqueIds.size).toBe(33);

    const byCategory = (cat: string) => deck.filter((c) => c.category === cat);
    expect(byCategory('SPY').map((c) => c.initiative)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(byCategory('MYSTIC').map((c) => c.initiative)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(byCategory('TRICKSTER').map((c) => c.initiative)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(byCategory('BLIND_ASSASSIN').map((c) => c.initiative)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(byCategory('SHINOBI').map((c) => c.initiative)).toEqual([1, 2, 3, 4, 5, 6]);

    expect(byCategory('TRICKSTER').map((c) => c.kind)).toEqual([
      'SHAPESHIFTER',
      'GRAVE_DIGGER',
      'TROUBLEMAKER',
      'SPIRIT_MERCHANT',
      'THIEF',
      'JUDGE',
    ]);
    expect(byCategory('REACTION').map((c) => c.kind)).toEqual(['MIRROR_MONK', 'MARTYR']);
    expect(byCategory('REVEAL').map((c) => c.kind)).toEqual(['MASTERMIND']);
  });

  it('builds exact House decks for every player count from 4 to 11', () => {
    for (let n = MIN_PLAYERS; n <= MAX_PLAYERS; n++) {
      const houses = createHouseDeck(n);
      expect(houses).toHaveLength(n);

      const expectedRanks = Math.floor(n / 2);
      const lotus = houses.filter((h) => h.house === 'LOTUS').map((h) => h.rank);
      const crane = houses.filter((h) => h.house === 'CRANE').map((h) => h.rank);
      const ronin = houses.filter((h) => h.house === 'RONIN');

      expect(lotus).toHaveLength(expectedRanks);
      expect(crane).toHaveLength(expectedRanks);
      expect(lotus).toEqual(Array.from({ length: expectedRanks }, (_, i) => i + 1));
      expect(crane).toEqual(Array.from({ length: expectedRanks }, (_, i) => i + 1));
      expect(ronin).toHaveLength(n % 2 === 1 ? 1 : 0);
    }

    expect(() => createHouseDeck(3)).toThrow();
    expect(() => createHouseDeck(12)).toThrow();
  });

  it('creates configurable 35 primary (14/14/7) + 5 extra (2/2/1) Honor tokens with 112 combined points', () => {
    const primary = buildHonorTokens(DEFAULT_HONOR_TOKEN_DISTRIBUTION);
    const extra = buildHonorTokens(DEFAULT_EXTRA_HONOR_TOKEN_DISTRIBUTION, 'extra');
    expect(primary).toHaveLength(35);
    expect(extra).toHaveLength(5);

    expect(primary.filter((t) => t.value === 2)).toHaveLength(14);
    expect(primary.filter((t) => t.value === 3)).toHaveLength(14);
    expect(primary.filter((t) => t.value === 4)).toHaveLength(7);

    expect(extra.filter((t) => t.value === 2)).toHaveLength(2);
    expect(extra.filter((t) => t.value === 3)).toHaveLength(2);
    expect(extra.filter((t) => t.value === 4)).toHaveLength(1);

    const primaryPoints = primary.reduce((s, t) => s + t.value, 0);
    const totalPoints = [...primary, ...extra].reduce((s, t) => s + t.value, 0);
    expect(primaryPoints).toBe(98);
    expect(totalPoints).toBe(112);
    // Guarantees an 11-player game can never exhaust tokens before someone reaches 10
    expect(totalPoints).toBeGreaterThanOrEqual(11 * 9 + 1);

    const custom = createShuffledTokenBags(123, { 2: 10, 3: 15, 4: 10 }, { 2: 1, 3: 2, 4: 2 });
    expect(custom.primaryBag).toHaveLength(35);
    expect(custom.reserveBag).toHaveLength(5);
  });

  it('validates manifests at startup and freezes rulesVersion on GameState', () => {
    const state = createInitialGameState({ roomCode: 'VALD' });
    expect(state.rulesVersion).toBe(RULES_VERSION);
    expect(() => validateFullHouseCatalog()).not.toThrow();

    const validDeck = createNinjaDeck();
    expect(() => validateNinjaDeck(validDeck)).not.toThrow();

    // Wrong total
    expect(() => validateNinjaDeck(validDeck.slice(0, 32))).toThrow(/expected 33/);

    // Duplicate ID
    const dupIdDeck = [...validDeck];
    dupIdDeck[1] = { ...dupIdDeck[0]! };
    expect(() => validateNinjaDeck(dupIdDeck)).toThrow(/duplicate card ID/);

    // Duplicate priority within phase
    const dupPrioDeck = validDeck.map((c) =>
      c.id === 'spy-2' ? { ...c, initiative: 1 } : c,
    );
    expect(() => validateNinjaDeck(dupPrioDeck)).toThrow(/duplicate priority/);

    // Invalid Honor token totals
    expect(() =>
      validateTokenDistributions({ 2: 10, 3: 10, 4: 10 }, { 2: 2, 3: 2, 4: 1 }),
    ).toThrow(/expected 35/);
    expect(() =>
      validateTokenDistributions({ 2: 14, 3: 14, 4: 7 }, { 2: 1, 3: 1, 4: 1 }),
    ).toThrow(/expected 5/);
    expect(() =>
      createInitialGameState({
        roomCode: 'BAD',
        tokenDistribution: { 2: 10, 3: 10, 4: 10 },
      }),
    ).toThrow();
  });
});
