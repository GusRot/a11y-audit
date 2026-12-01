import { describe, expect, it } from 'vitest';

import {
  BudgetedEvaluator,
  EvaluationRouter,
  EvaluationValidationError,
  MockAccessibilityEvaluator,
  MockEvaluatorExhaustedError,
  type EvaluationInput,
} from '../../src/evaluation/index.js';

describe('MockAccessibilityEvaluator', () => {
  it('exercises parsing, budgeting and routing without a provider call', async () => {
    const mock = new MockAccessibilityEvaluator([SERIALIZED_PASS]);
    const evaluator = new BudgetedEvaluator(mock, { maximumCalls: 1 });

    await expect(
      new EvaluationRouter(evaluator).route({
        evaluation: INPUT,
        evaluatorUse: {
          type: 'declared_contextual_ambiguity',
          reason: 'test_context_requires_evaluation',
        },
      }),
    ).resolves.toMatchObject({
      route: 'evaluator',
      result: { result: 'pass', confidence: 0.9 },
    });
    expect(mock.calls).toHaveLength(1);
    expect(mock.calls[0]?.input).toBe(INPUT);
    expect(mock.calls[0]?.signal).toBeInstanceOf(AbortSignal);
    expect(evaluator.remainingCalls).toBe(0);
  });

  it('rejects a scripted response that violates the public schema', async () => {
    const mock = new MockAccessibilityEvaluator([
      { ...SERIALIZED_PASS, confidence: 2 },
    ]);

    await expect(mock.evaluate(INPUT)).rejects.toBeInstanceOf(
      EvaluationValidationError,
    );
  });

  it('distinguishes an undefined provider response from an exhausted queue', async () => {
    const mock = new MockAccessibilityEvaluator([undefined]);

    await expect(mock.evaluate(INPUT)).rejects.toBeInstanceOf(
      EvaluationValidationError,
    );
  });

  it('supports failures and dynamic responses in sequence', async () => {
    const temporaryFailure = new Error('temporary provider failure');
    const mock = new MockAccessibilityEvaluator([
      temporaryFailure,
      (input: EvaluationInput) => ({
        ...SERIALIZED_PASS,
        evidence_ids: [input.evidence[0]?.id],
      }),
    ]);

    await expect(mock.evaluate(INPUT)).rejects.toBe(temporaryFailure);
    await expect(mock.evaluate(INPUT)).resolves.toMatchObject({
      result: 'pass',
      evidenceIds: ['evidence_navigation'],
    });
    await expect(mock.evaluate(INPUT)).rejects.toBeInstanceOf(
      MockEvaluatorExhaustedError,
    );
  });
});

const INPUT: EvaluationInput = {
  id: 'evaluation_navigation',
  test: {
    id: 'navigation',
    objective: 'Evaluate navigation.',
    category: 'keyboard_navigation',
    wcag: ['2.1.1'],
  },
  question: 'Is navigation logical?',
  allowedResults: ['pass', 'fail', 'inconclusive'],
  evidence: [
    {
      id: 'evidence_navigation',
      kind: 'focus_sequence',
      page: { url: 'https://shop.example/', journeyStage: 'homepage' },
      action: { sequence: 1, type: 'run_keyboard_navigation_test' },
      artifacts: [
        {
          id: 'artifact_navigation',
          kind: 'json',
          mediaType: 'application/json',
          content: '{"reached":true}',
        },
      ],
      truncated: false,
    },
  ],
};

const SERIALIZED_PASS = {
  schema_version: '0.1',
  result: 'pass',
  confidence: 0.9,
  evidence_ids: ['evidence_navigation'],
  requires_human_review: false,
};
