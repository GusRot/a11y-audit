import { describe, expect, it } from 'vitest';

import {
  MockAccessibilityEvaluator,
  runEvaluationBenchmark,
  runEvaluationSet,
  type ClassifiedEvaluationCase,
} from '../../src/evaluation/index.js';
import { CLASSIFIED_EVALUATION_SET } from '../fixtures/classified-evaluation-set.js';

describe('runEvaluationSet', () => {
  it('compares provider responses with contextual and visual classifications', async () => {
    const evaluator = new MockAccessibilityEvaluator(
      CLASSIFIED_EVALUATION_SET.map(serializedExpected),
    );

    const outcomes = await runEvaluationSet(
      evaluator,
      CLASSIFIED_EVALUATION_SET,
    );

    expect(outcomes).toHaveLength(5);
    expect(outcomes.every((outcome) => outcome.status === 'matched')).toBe(
      true,
    );
    expect(evaluator.calls.map((call) => call.input.id)).toEqual(
      CLASSIFIED_EVALUATION_SET.map((scenario) => scenario.input.id),
    );
  });

  it('reports precision, recall, false results and inconclusive cases against expert labels', async () => {
    const responses = CLASSIFIED_EVALUATION_SET.map((scenario, index) => {
      const actual = ['fail', 'fail', 'inconclusive', 'pass', 'pass'][index] as
        'pass' | 'fail' | 'inconclusive';
      return {
        ...serializedExpected(scenario),
        result: actual,
        confidence: actual === 'inconclusive' ? 0 : 0.9,
        ...(actual === 'fail'
          ? { finding: finding() }
          : { finding: undefined }),
        requires_human_review: actual === 'inconclusive',
      };
    });
    const report = await runEvaluationBenchmark(
      new MockAccessibilityEvaluator(responses),
      CLASSIFIED_EVALUATION_SET,
    );

    expect(report.cases).toHaveLength(5);
    expect(report.metrics).toMatchObject({
      layer: 'ai',
      total: 5,
      conclusive: 4,
      inconclusive: 1,
      truePositives: 1,
      falsePositives: 1,
      trueNegatives: 1,
      falseNegatives: 1,
      precision: 0.5,
      recall: 0.5,
      accuracy: 0.5,
    });
  });

  it('reports mismatches and schema errors without stopping later cases', async () => {
    const cases = CLASSIFIED_EVALUATION_SET.slice(0, 3);
    const evaluator = new MockAccessibilityEvaluator([
      { ...serializedExpected(cases[0]!), result: 'fail', finding: finding() },
      { ...serializedExpected(cases[1]!), confidence: 4 },
      serializedExpected(cases[2]!),
    ]);

    const outcomes = await runEvaluationSet(evaluator, cases);

    expect(outcomes.map((outcome) => outcome.status)).toEqual([
      'mismatched',
      'error',
      'matched',
    ]);
  });

  it('requires a non-empty set with unique IDs', async () => {
    const evaluator = new MockAccessibilityEvaluator([]);
    await expect(runEvaluationSet(evaluator, [])).rejects.toThrow(RangeError);
    await expect(
      runEvaluationSet(evaluator, [
        CLASSIFIED_EVALUATION_SET[0]!,
        CLASSIFIED_EVALUATION_SET[0]!,
      ]),
    ).rejects.toThrow(RangeError);
  });
});

function serializedExpected(scenario: ClassifiedEvaluationCase) {
  return {
    schema_version: '0.1',
    result: scenario.expectedResult,
    confidence: scenario.expectedResult === 'inconclusive' ? 0 : 0.9,
    ...(scenario.expectedResult === 'fail' ? { finding: finding() } : {}),
    evidence_ids: [scenario.input.evidence[0]!.id],
    requires_human_review: scenario.expectedHumanReview,
  };
}

function finding() {
  return {
    title: 'Focus indicator is not perceptible',
    summary: 'The observed visual difference is insufficient.',
    category: 'focus_visible',
    wcag: ['2.4.7'],
  };
}
