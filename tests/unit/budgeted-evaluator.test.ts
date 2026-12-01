import { describe, expect, it, vi } from 'vitest';

import {
  BudgetedEvaluator,
  type AccessibilityEvaluator,
  type EvaluationInput,
  type EvaluationResult,
} from '../../src/evaluation/index.js';

describe('BudgetedEvaluator', () => {
  it('enforces the total call budget', async () => {
    const delegate = fakeEvaluator(async () => passResult());
    const evaluator = new BudgetedEvaluator(delegate, { maximumCalls: 1 });

    await expect(evaluator.evaluate(INPUT)).resolves.toEqual(passResult());
    await expect(evaluator.evaluate(INPUT)).rejects.toMatchObject({
      code: 'evaluator_budget_exhausted',
    });
    expect(evaluator.calls).toBe(1);
    expect(evaluator.remainingCalls).toBe(0);
  });

  it('aborts and classifies a timed-out call', async () => {
    let receivedSignal: AbortSignal | undefined;
    const delegate = fakeEvaluator(
      (_input, context) =>
        new Promise((_resolve, reject) => {
          receivedSignal = context?.signal;
          context?.signal.addEventListener('abort', () =>
            reject(new Error('aborted')),
          );
        }),
    );
    const evaluator = new BudgetedEvaluator(delegate, { timeoutMs: 10 });

    await expect(evaluator.evaluate(INPUT)).rejects.toMatchObject({
      code: 'evaluator_timeout',
    });
    expect(receivedSignal?.aborted).toBe(true);
    expect(evaluator.calls).toBe(1);
  });

  it('retries failures without exceeding the configured attempts', async () => {
    const delegate = fakeEvaluator(
      vi
        .fn<AccessibilityEvaluator['evaluate']>()
        .mockRejectedValueOnce(new Error('temporary'))
        .mockResolvedValueOnce(passResult()),
    );
    const evaluator = new BudgetedEvaluator(delegate, {
      maximumAttempts: 2,
      maximumCalls: 2,
    });

    await expect(evaluator.evaluate(INPUT)).resolves.toEqual(passResult());
    expect(delegate.evaluate).toHaveBeenCalledTimes(2);
    expect(evaluator.remainingCalls).toBe(0);
  });

  it('rejects invalid limits', () => {
    expect(
      () =>
        new BudgetedEvaluator(
          fakeEvaluator(async () => passResult()),
          {
            maximumAttempts: 0,
          },
        ),
    ).toThrow(RangeError);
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
  question: 'Is navigation reachable?',
  allowedResults: ['pass', 'fail', 'inconclusive'],
  evidence: [],
};

function fakeEvaluator(
  evaluate: AccessibilityEvaluator['evaluate'],
): AccessibilityEvaluator {
  return { metadata: { id: 'fake', version: '1.0' }, evaluate };
}

function passResult(): EvaluationResult {
  return {
    schemaVersion: '0.1',
    result: 'pass',
    confidence: 0.9,
    evidenceIds: ['evidence_navigation'],
    requiresHumanReview: false,
  };
}
