import { describe, expect, it } from 'vitest';

import {
  calculateEvaluationMetrics,
  type EvaluationMetricObservation,
} from '../../src/evaluation/index.js';

describe('calculateEvaluationMetrics', () => {
  it('measures rule, AI and complete pipeline independently', () => {
    const metrics = calculateEvaluationMetrics([
      observation('rule', 'fail', 'fail'),
      observation('rule', 'pass', 'pass'),
      observation('ai', 'fail', 'pass'),
      observation('ai', 'pass', 'fail'),
      observation('pipeline', 'fail', 'fail'),
      observation('pipeline', 'pass', 'pass'),
    ]);

    expect(metrics.rule).toMatchObject({
      total: 2,
      conclusive: 2,
      accuracy: 1,
      precision: 1,
      recall: 1,
    });
    expect(metrics.ai).toMatchObject({
      total: 2,
      falsePositives: 1,
      falseNegatives: 1,
      accuracy: 0,
      precision: 0,
      recall: 0,
    });
    expect(metrics.pipeline).toMatchObject({ total: 2, accuracy: 1 });
  });

  it('keeps inconclusive results and errors outside pass/fail metrics', () => {
    const metrics = calculateEvaluationMetrics([
      observation('ai', 'fail', 'inconclusive'),
      observation('ai', 'pass', undefined, new Error('provider failed')),
      observation('ai', 'inconclusive', 'pass'),
      observation('ai', 'fail', 'fail'),
    ]).ai;

    expect(metrics).toMatchObject({
      total: 4,
      conclusive: 1,
      inconclusive: 1,
      errors: 1,
      excludedExpectedInconclusive: 1,
      truePositives: 1,
      falsePositives: 0,
      falseNegatives: 0,
      precision: 1,
      recall: 1,
      accuracy: 1,
    });
  });

  it('uses null when a metric has no valid denominator', () => {
    const metrics = calculateEvaluationMetrics([
      observation('pipeline', 'pass', 'pass'),
    ]).pipeline;

    expect(metrics.precision).toBeNull();
    expect(metrics.recall).toBeNull();
    expect(metrics.accuracy).toBe(1);
    expect(calculateEvaluationMetrics([]).rule.accuracy).toBeNull();
  });
});

function observation(
  layer: EvaluationMetricObservation['layer'],
  expected: EvaluationMetricObservation['expected'],
  actual?: EvaluationMetricObservation['actual'],
  error?: unknown,
): EvaluationMetricObservation {
  return {
    layer,
    expected,
    ...(actual === undefined ? {} : { actual }),
    ...(error === undefined ? {} : { error }),
  };
}
