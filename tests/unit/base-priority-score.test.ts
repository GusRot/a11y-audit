import { describe, expect, it } from 'vitest';

import {
  calculateBasePriorityScore,
  DEFAULT_BASE_PRIORITY_POLICY,
  type OperationalPriorityDimensions,
} from '../../src/priority/index.js';

describe('explainable base priority score', () => {
  it('calculates all contributions with complete data', () => {
    const result = calculateBasePriorityScore(dimensions());

    expect(result).toMatchObject({
      policyVersion: '0.1',
      score: 100,
      availableWeight: 100,
      totalWeight: 100,
      dataCoverage: 1,
    });
    expect(result.contributions).toHaveLength(7);
    expect(result.contributions).toContainEqual(
      expect.objectContaining({
        dimension: 'regression_bonus',
        value: 'yes',
        basis: 'observed',
        weight: 5,
        weightedPoints: 5,
        available: true,
      }),
    );
    expect(result.reasons).toContain(
      'user_impact: critical (observed) contributed 30/30',
    );
  });

  it('excludes unknown values instead of treating them as zero', () => {
    const withUnknown = calculateBasePriorityScore(
      dimensions({
        journeyCriticality: unknown('No stage policy'),
        exposure: unknown('No analytics'),
        persistence: unknown('Only a run snapshot is available'),
        regression: unknown('History was not loaded'),
      }),
    );

    expect(withUnknown).toMatchObject({
      score: 100,
      availableWeight: 50,
      totalWeight: 100,
      dataCoverage: 0.5,
    });
    expect(
      withUnknown.contributions.find(
        (item) => item.dimension === 'observed_exposure',
      ),
    ).toMatchObject({
      value: 'unknown',
      normalizedValue: null,
      weightedPoints: null,
      available: false,
    });
    expect(withUnknown.reasons).toContain(
      'observed_exposure: unknown; excluded from score normalization',
    );
  });

  it('keeps known absence of regression as a real zero contribution', () => {
    const result = calculateBasePriorityScore(
      dimensions({
        regression: {
          value: 'no',
          basis: 'observed',
          reason: 'No regression in history',
        },
      }),
    );

    expect(result.score).toBe(95);
    expect(
      result.contributions.find(
        (item) => item.dimension === 'regression_bonus',
      ),
    ).toMatchObject({
      normalizedValue: 0,
      weightedPoints: 0,
      available: true,
    });
  });

  it('makes configured weights visible and reproducible', () => {
    const policy = {
      ...DEFAULT_BASE_PRIORITY_POLICY,
      weights: {
        ...DEFAULT_BASE_PRIORITY_POLICY.weights,
        user_impact: 60,
      },
    };
    const result = calculateBasePriorityScore(
      dimensions({
        severity: {
          value: 'medium',
          basis: 'observed',
          reason: 'Material non-blocking barrier',
        },
      }),
      policy,
    );

    expect(result.totalWeight).toBe(130);
    expect(
      result.contributions.find((item) => item.dimension === 'user_impact'),
    ).toMatchObject({ weight: 60, normalizedValue: 0.5, weightedPoints: 30 });
  });

  it('rejects invalid weights and unsupported policy versions', () => {
    expect(() =>
      calculateBasePriorityScore(dimensions(), {
        ...DEFAULT_BASE_PRIORITY_POLICY,
        weights: { ...DEFAULT_BASE_PRIORITY_POLICY.weights, user_impact: 0 },
      }),
    ).toThrow(/positive/);
    expect(() =>
      calculateBasePriorityScore(dimensions(), {
        ...DEFAULT_BASE_PRIORITY_POLICY,
        version: '0.2' as '0.1',
      }),
    ).toThrow(/Unsupported/);
    expect(() =>
      calculateBasePriorityScore(dimensions(), {
        ...DEFAULT_BASE_PRIORITY_POLICY,
        scales: {
          ...DEFAULT_BASE_PRIORITY_POLICY.scales,
          user_impact: {
            ...DEFAULT_BASE_PRIORITY_POLICY.scales.user_impact,
            critical: 2,
          },
        },
      }),
    ).toThrow(/normalized values/);
  });
});

function dimensions(
  overrides: Partial<OperationalPriorityDimensions> = {},
): OperationalPriorityDimensions {
  return {
    severity: {
      value: 'critical',
      basis: 'observed',
      reason: 'Journey is blocked',
    },
    journeyCriticality: {
      value: 'essential',
      basis: 'configured',
      reason: 'Checkout is essential',
    },
    affectedScope: {
      value: 'global',
      basis: 'configured',
      reason: 'Shared header',
    },
    exposure: {
      value: 'ubiquitous',
      basis: 'observed',
      reason: 'Present in every session',
    },
    persistence: {
      value: 'persistent',
      basis: 'observed',
      reason: 'Repeated across runs',
    },
    regression: {
      value: 'yes',
      basis: 'observed',
      reason: 'Reappeared after resolution',
    },
    researchRecurrence: {
      value: 'high',
      basis: 'scientific_provenance',
      reason: 'Research category recurrence',
    },
    ...overrides,
  };
}

function unknown(reason: string) {
  return { value: 'unknown', basis: 'unknown', reason } as const;
}
