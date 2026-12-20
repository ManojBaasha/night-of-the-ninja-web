import { describe, expect, it } from 'vitest';
import {
  CARD_GUIDEBOOK,
  ENGINE_RULE_IDS,
  RULES_GUIDEBOOK_PAGES,
  type EngineRuleId,
} from '@notn/shared';
import {
  createNinjaDeck,
  getValidTargetIds,
  NINJA_DECK_CONFIG,
} from '../index.js';
import { createScriptedNightState } from './test-helpers.js';

describe('Guidebook Data Completeness & Engine Alignment', () => {
  it('covers every card kind in the deck with all required fields and matches engine metadata & targeting rules', () => {
    const deck = createNinjaDeck();
    const deckKinds = new Set(deck.map((c) => c.kind));
    const guideKinds = CARD_GUIDEBOOK.map((g) => g.kind);

    // Exact 1-to-1 coverage with no duplicates or missing card kinds
    expect(new Set(guideKinds).size).toBe(guideKinds.length);
    expect(new Set(guideKinds)).toEqual(deckKinds);

    // Setup a live state with one living and one dead opponent (with more tokens) to verify targeting flags
    const testState = createScriptedNightState({
      phase: 'NIGHT_SPY',
      players: [
        { id: 'p1', house: { id: 'lotus-1', house: 'LOTUS', rank: 1 }, hand: [], tokenValues: [2] },
        { id: 'p2', house: { id: 'crane-1', house: 'CRANE', rank: 1 }, hand: [], alive: false, tokenValues: [4, 3] },
        { id: 'p3', house: { id: 'lotus-2', house: 'LOTUS', rank: 2 }, hand: [], alive: true, tokenValues: [4, 3] },
        { id: 'p4', house: { id: 'crane-2', house: 'CRANE', rank: 2 }, hand: [], alive: true, tokenValues: [] },
      ],
    });

    const targetableKinds = new Set([
      'SPY',
      'MYSTIC',
      'SHAPESHIFTER',
      'TROUBLEMAKER',
      'SPIRIT_MERCHANT',
      'THIEF',
      'JUDGE',
      'BLIND_ASSASSIN',
      'SHINOBI',
    ]);

    for (const entry of CARD_GUIDEBOOK) {
      const spec = NINJA_DECK_CONFIG.find((s) => s.kind === entry.kind);
      expect(spec).toBeDefined();

      // Required non-empty fields
      expect(entry.name.trim().length).toBeGreaterThan(0);
      expect(entry.printedText.trim().length).toBeGreaterThan(0);
      expect(entry.summary.trim().length).toBeGreaterThan(0);
      expect(entry.whenItActs.trim().length).toBeGreaterThan(0);
      expect(entry.targetRule.trim().length).toBeGreaterThan(0);
      expect(entry.clarifications.length).toBeGreaterThan(0);
      for (const note of entry.clarifications) {
        expect(note.trim().length).toBeGreaterThan(0);
      }

      // Exact match against deck manifest
      expect(entry.name).toBe(spec!.name);
      expect(entry.category).toBe(spec!.category);
      expect(entry.printedText).toBe(spec!.description);
      const specNums = spec!.initiatives.filter((n): n is number => n !== null);
      expect(entry.numbers).toEqual(specNums.length > 0 ? specNums : null);

      // Verify targeting booleans match live engine getValidTargetIds
      if (targetableKinds.has(entry.kind)) {
        const valid = getValidTargetIds(
          testState,
          'p1',
          entry.kind as
            | 'SPY'
            | 'MYSTIC'
            | 'SHAPESHIFTER'
            | 'TROUBLEMAKER'
            | 'SPIRIT_MERCHANT'
            | 'THIEF'
            | 'JUDGE'
            | 'BLIND_ASSASSIN'
            | 'SHINOBI',
        );
        expect(entry.canTargetSelf).toBe(valid.includes('p1'));
        expect(entry.canTargetDead).toBe(valid.includes('p2'));
      }
    }
  });

  it('includes all required rules pages and covers every single rule enforced by the engine', () => {
    const pageIds = RULES_GUIDEBOOK_PAGES.map((p) => p.id);
    expect(new Set(pageIds).size).toBe(pageIds.length);
    expect(pageIds).toEqual(
      expect.arrayContaining([
        'how-to-play',
        'round-flow',
        'houses-and-ronin',
        'honor-and-scoring',
        'winning',
        'faq',
      ]),
    );

    const coveredRules = new Set<EngineRuleId>();
    let combinedText = '';

    for (const page of RULES_GUIDEBOOK_PAGES) {
      expect(page.title.trim().length).toBeGreaterThan(0);
      expect(page.summary.trim().length).toBeGreaterThan(0);
      expect(page.sections.length).toBeGreaterThan(0);
      expect(page.ruleIds.length).toBeGreaterThan(0);

      for (const ruleId of page.ruleIds) {
        coveredRules.add(ruleId);
      }
      for (const sec of page.sections) {
        expect(sec.heading.trim().length).toBeGreaterThan(0);
        expect(sec.body.trim().length).toBeGreaterThan(0);
        combinedText += ` ${sec.heading} ${sec.body} ${(sec.bullets ?? []).join(' ')}`;
      }
    }

    // Every single rule in ENGINE_RULE_IDS must be covered on at least one page
    for (const ruleId of ENGINE_RULE_IDS) {
      expect(coveredRules.has(ruleId), `Engine rule "${ruleId}" missing from RULES_GUIDEBOOK_PAGES`).toBe(
        true,
      );
    }

    // Spot-check that plain-English prose actually mentions core mechanics & rulings
    const lower = combinedText.toLowerCase();
    for (const phrase of [
      '4 to 11',
      'ronin',
      'pass',
      'covered',
      'grave digger',
      'spirit merchant',
      'thief',
      'judge',
      'mirror monk',
      'martyr',
      'mastermind',
      '10 honor',
      '1, 1, 3',
      'random',
      'dead',
      'yourself',
    ]) {
      expect(lower).toContain(phrase);
    }
  });
});
