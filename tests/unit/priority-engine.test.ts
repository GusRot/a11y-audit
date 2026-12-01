import { describe, expect, it } from 'vitest';

import {
  calculateFinalPriority,
  decideFindingPriority,
} from '../../src/priority/index.js';
import type {
  FinalPriority,
  JourneyImpact,
  TechnicalImpact,
} from '../../src/findings/index.js';
import type { ResearchPriority } from '../../src/protocol/index.js';

describe('calculateFinalPriority', () => {
  it('makes a journey blocker critical regardless of other factors', () => {
    expect(
      calculateFinalPriority({
        researchPriority: 'medium',
        technicalImpact: 'minor',
        journeyImpact: 'blocking',
      }),
    ).toBe('critical');
  });

  it.each([
    ['critical technical impact', 'medium', 'critical', 'none'],
    ['major journey impact', 'medium', 'minor', 'major'],
    ['high research with serious impact', 'high', 'serious', 'none'],
  ] as const)(
    'makes %s high',
    (_label, researchPriority, technicalImpact, journeyImpact) => {
      expect(
        calculateFinalPriority({
          researchPriority,
          technicalImpact,
          journeyImpact,
        }),
      ).toBe('high');
    },
  );

  it.each([
    ['moderate technical impact', 'high', 'moderate', 'none'],
    ['moderate journey impact', 'high', 'minor', 'moderate'],
    ['medium research priority', 'medium', 'minor', 'none'],
    ['medium research with serious impact', 'medium', 'serious', 'minor'],
  ] as const)(
    'makes %s medium',
    (_label, researchPriority, technicalImpact, journeyImpact) => {
      expect(
        calculateFinalPriority({
          researchPriority,
          technicalImpact,
          journeyImpact,
        }),
      ).toBe('medium');
    },
  );

  it('keeps low-impact high-research observations low', () => {
    expect(
      calculateFinalPriority({
        researchPriority: 'high',
        technicalImpact: 'minor',
        journeyImpact: 'none',
      }),
    ).toBe('low');
  });

  it.each(priorityCombinations())(
    'maps research=%s, technical=%s and journey=%s to %s',
    (researchPriority, technicalImpact, journeyImpact, expected) => {
      expect(
        calculateFinalPriority({
          researchPriority,
          technicalImpact,
          journeyImpact,
        }),
      ).toBe(expected);
    },
  );
});

describe('decideFindingPriority', () => {
  it('changes low confidence to review without lowering potential priority', () => {
    const highConfidence = decideFindingPriority({
      researchPriority: 'medium',
      technicalImpact: 'minor',
      journeyImpact: 'blocking',
      confidence: 0.95,
      status: 'ai_supported',
    });
    const lowConfidence = decideFindingPriority({
      researchPriority: 'medium',
      technicalImpact: 'minor',
      journeyImpact: 'blocking',
      confidence: 0.4,
      status: 'ai_supported',
    });

    expect(highConfidence).toEqual({
      finalPriority: 'critical',
      status: 'ai_supported',
      requiresHumanReview: false,
    });
    expect(lowConfidence).toEqual({
      finalPriority: 'critical',
      status: 'requires_human_review',
      requiresHumanReview: true,
    });
  });

  it('preserves an explicit review status at high confidence', () => {
    expect(
      decideFindingPriority({
        researchPriority: 'high',
        technicalImpact: 'serious',
        journeyImpact: 'none',
        confidence: 1,
        status: 'requires_human_review',
      }),
    ).toEqual({
      finalPriority: 'high',
      status: 'requires_human_review',
      requiresHumanReview: true,
    });
  });

  it.each([
    ['critical', 'medium', 'minor', 'blocking'],
    ['high', 'high', 'serious', 'none'],
    ['medium', 'medium', 'minor', 'none'],
    ['low', 'high', 'minor', 'none'],
  ] as const)(
    'preserves %s priority when confidence is low',
    (expected, researchPriority, technicalImpact, journeyImpact) => {
      expect(
        decideFindingPriority({
          researchPriority,
          technicalImpact,
          journeyImpact,
          confidence: 0.2,
          status: 'ai_supported',
        }),
      ).toMatchObject({
        finalPriority: expected,
        status: 'requires_human_review',
        requiresHumanReview: true,
      });
    },
  );

  it('supports a configured threshold and validates confidence values', () => {
    const factors = {
      researchPriority: 'high',
      technicalImpact: 'minor',
      journeyImpact: 'none',
      confidence: 0.6,
      status: 'ai_supported',
    } as const;

    expect(
      decideFindingPriority(factors, { minimumConfidence: 0.5 }).status,
    ).toBe('ai_supported');
    expect(() =>
      decideFindingPriority({ ...factors, confidence: Number.NaN }),
    ).toThrow(RangeError);
    expect(() =>
      decideFindingPriority(factors, { minimumConfidence: 1.1 }),
    ).toThrow(RangeError);
  });
});

const JOURNEY_IMPACTS: readonly JourneyImpact[] = [
  'none',
  'minor',
  'moderate',
  'major',
  'blocking',
];

const EXPECTED_PRIORITIES: Readonly<
  Record<
    ResearchPriority,
    Readonly<Record<TechnicalImpact, readonly FinalPriority[]>>
  >
> = {
  high: {
    critical: ['high', 'high', 'high', 'high', 'critical'],
    serious: ['high', 'high', 'high', 'high', 'critical'],
    moderate: ['medium', 'medium', 'medium', 'high', 'critical'],
    minor: ['low', 'low', 'medium', 'high', 'critical'],
  },
  medium: {
    critical: ['high', 'high', 'high', 'high', 'critical'],
    serious: ['medium', 'medium', 'medium', 'high', 'critical'],
    moderate: ['medium', 'medium', 'medium', 'high', 'critical'],
    minor: ['medium', 'medium', 'medium', 'high', 'critical'],
  },
};

function priorityCombinations(): readonly (readonly [
  ResearchPriority,
  TechnicalImpact,
  JourneyImpact,
  FinalPriority,
])[] {
  const combinations: Array<
    readonly [ResearchPriority, TechnicalImpact, JourneyImpact, FinalPriority]
  > = [];
  for (const researchPriority of ['high', 'medium'] as const) {
    for (const technicalImpact of [
      'critical',
      'serious',
      'moderate',
      'minor',
    ] as const) {
      JOURNEY_IMPACTS.forEach((journeyImpact, index) => {
        combinations.push([
          researchPriority,
          technicalImpact,
          journeyImpact,
          EXPECTED_PRIORITIES[researchPriority][technicalImpact][index]!,
        ]);
      });
    }
  }
  return combinations;
}
