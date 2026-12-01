import { describe, expect, it, vi } from 'vitest';

import {
  EvaluationRouter,
  EvaluationRoutingError,
  OpenAIEvaluatorResponseError,
  OpenAIEnvironmentBlockedError,
  OpenAIResponseStateError,
  OpenAIResponsesClientError,
  type AccessibilityEvaluator,
  type EvaluationInput,
  type EvaluationResult,
} from '../../src/evaluation/index.js';

describe('EvaluationRouter', () => {
  it.each(['pass', 'fail'] as const)(
    'returns deterministic %s without calling the evaluator',
    async (result) => {
      const evaluator = fakeEvaluator(inconclusive());
      const deterministic = result === 'pass' ? passResult() : failResult();

      await expect(
        new EvaluationRouter(evaluator).route({
          evaluation: evaluationInput(),
          deterministic,
        }),
      ).resolves.toEqual({ route: 'deterministic', result: deterministic });
      expect(evaluator.evaluate).not.toHaveBeenCalled();
    },
  );

  it('calls the evaluator only after an inconclusive rule result', async () => {
    const evaluated = failResult();
    const evaluator = fakeEvaluator(evaluated);

    await expect(
      new EvaluationRouter(evaluator).route({
        evaluation: evaluationInput(),
        deterministic: inconclusive(),
        evaluatorUse: contextualAmbiguity(),
      }),
    ).resolves.toEqual({ route: 'evaluator', result: evaluated });
    expect(evaluator.evaluate).toHaveBeenCalledOnce();
  });

  it('converts low evaluator confidence into human review', async () => {
    const evaluator = fakeEvaluator({ ...passResult(), confidence: 0.69 });

    await expect(
      new EvaluationRouter(evaluator).route({
        evaluation: evaluationInput(),
        evaluatorUse: contextualAmbiguity(),
      }),
    ).resolves.toEqual({
      route: 'human_review',
      result: {
        schemaVersion: '0.1',
        result: 'inconclusive',
        confidence: 0,
        evidenceIds: ['evidence_navigation'],
        requiresHumanReview: true,
      },
    });
  });

  it.each([
    {
      label: 'missing payload',
      evidence: [{ ...evidenceReference(), artifacts: [] }],
    },
    {
      label: 'truncated payload',
      evidence: [{ ...evidenceReference(), truncated: true }],
    },
  ])('routes $label directly to human review', async ({ evidence }) => {
    const evaluator = fakeEvaluator(passResult());

    const routed = await new EvaluationRouter(evaluator).route({
      evaluation: { ...evaluationInput(), evidence },
      evaluatorUse: contextualAmbiguity(),
    });

    expect(routed.route).toBe('human_review');
    expect(routed.result).toMatchObject({
      result: 'inconclusive',
      requiresHumanReview: true,
    });
    expect(evaluator.evaluate).not.toHaveBeenCalled();
  });

  it('validates the confidence threshold', () => {
    expect(
      () => new EvaluationRouter(undefined, { minimumConfidence: 1.1 }),
    ).toThrow(RangeError);
  });

  it('preserves inconclusive for human review when no evaluator exists', async () => {
    await expect(
      new EvaluationRouter().route({ evaluation: evaluationInput() }),
    ).resolves.toEqual({
      route: 'human_review',
      result: inconclusive(),
    });
  });

  it('does not call a configured evaluator without declared contextual ambiguity', async () => {
    const evaluator = fakeEvaluator(passResult());
    await expect(
      new EvaluationRouter(evaluator).route({ evaluation: evaluationInput() }),
    ).resolves.toMatchObject({
      route: 'human_review',
      result: { result: 'inconclusive', requiresHumanReview: true },
    });
    expect(evaluator.evaluate).not.toHaveBeenCalled();
  });

  it('rejects an empty contextual ambiguity declaration', async () => {
    await expect(
      new EvaluationRouter(fakeEvaluator(passResult())).route({
        evaluation: evaluationInput(),
        evaluatorUse: {
          type: 'declared_contextual_ambiguity',
          reason: ' ',
        },
      }),
    ).rejects.toThrow(/ambiguity reason/);
  });

  it.each([
    {
      label: 'rate limit',
      error: new OpenAIResponsesClientError('rate limited', { status: 429 }),
      reason: 'rate_limit',
    },
    {
      label: 'timeout',
      error: new DOMException('timed out', 'TimeoutError'),
      reason: 'timeout',
    },
    {
      label: 'incomplete response',
      error: new OpenAIResponseStateError('response incomplete'),
      reason: 'incomplete_response',
    },
    {
      label: 'invalid schema',
      error: new OpenAIEvaluatorResponseError('invalid output'),
      reason: 'invalid_response',
    },
  ])('maps $label to explicit human review', async ({ error, reason }) => {
    const routed = await new EvaluationRouter(rejectingEvaluator(error)).route({
      evaluation: evaluationInput(),
      evaluatorUse: contextualAmbiguity(),
    });

    expect(routed).toMatchObject({
      route: 'human_review',
      result: { result: 'inconclusive', requiresHumanReview: true },
      failure: { provider: 'openai', reason },
    });
  });

  it('maps authentication failure to an explicit environment block', async () => {
    await expect(
      new EvaluationRouter(
        rejectingEvaluator(
          new OpenAIResponsesClientError('authentication failed', {
            status: 401,
          }),
        ),
      ).route({
        evaluation: evaluationInput(),
        evaluatorUse: contextualAmbiguity(),
      }),
    ).rejects.toMatchObject({
      code: 'openai_environment_blocked',
      reason: 'authentication_required',
    });
    await expect(
      new EvaluationRouter(
        rejectingEvaluator(
          new OpenAIResponsesClientError('forbidden', { status: 403 }),
        ),
      ).route({
        evaluation: evaluationInput(),
        evaluatorUse: contextualAmbiguity(),
      }),
    ).rejects.toBeInstanceOf(OpenAIEnvironmentBlockedError);
  });

  it('rejects a result outside the test allowed results', async () => {
    const input = {
      ...evaluationInput(),
      allowedResults: ['inconclusive'] as const,
    };

    await expect(
      new EvaluationRouter().route({
        evaluation: input,
        deterministic: passResult(),
      }),
    ).rejects.toBeInstanceOf(EvaluationRoutingError);
  });
});

function fakeEvaluator(output: EvaluationResult): AccessibilityEvaluator & {
  evaluate: ReturnType<typeof vi.fn<AccessibilityEvaluator['evaluate']>>;
} {
  return {
    metadata: { id: 'fake', version: '1.0' },
    evaluate: vi.fn(async () => output),
  };
}

function rejectingEvaluator(error: unknown): AccessibilityEvaluator {
  return {
    metadata: { id: 'openai-responses', version: '0.1' },
    evaluate: async () => Promise.reject(error),
  };
}

function evaluationInput(): EvaluationInput {
  return {
    id: 'evaluation_navigation',
    test: {
      id: 'navigation',
      objective: 'Evaluate navigation.',
      category: 'keyboard_navigation',
      wcag: ['2.1.1'],
    },
    question: 'Is navigation reachable?',
    allowedResults: ['pass', 'fail', 'inconclusive'],
    evidence: [evidenceReference()],
  };
}

function evidenceReference(): EvaluationInput['evidence'][number] {
  return {
    id: 'evidence_navigation',
    kind: 'focus_sequence',
    page: { url: 'https://shop.example/', journeyStage: 'homepage' },
    action: { sequence: 1, type: 'press_repeatedly' },
    artifacts: [
      {
        id: 'artifact_navigation',
        kind: 'json',
        mediaType: 'application/json',
        content: '{"reached":true}',
      },
    ],
    truncated: false,
  };
}

function passResult(): EvaluationResult {
  return {
    schemaVersion: '0.1',
    result: 'pass',
    confidence: 1,
    evidenceIds: ['evidence_navigation'],
    requiresHumanReview: false,
  };
}

function failResult(): EvaluationResult {
  return {
    schemaVersion: '0.1',
    result: 'fail',
    confidence: 1,
    finding: {
      title: 'Navigation is unreachable',
      summary: 'The deterministic sequence did not reach navigation.',
      category: 'keyboard_navigation',
      wcag: ['2.1.1'],
    },
    evidenceIds: ['evidence_navigation'],
    requiresHumanReview: false,
  };
}

function inconclusive(): EvaluationResult {
  return {
    schemaVersion: '0.1',
    result: 'inconclusive',
    confidence: 0,
    evidenceIds: [],
    requiresHumanReview: true,
  };
}

function contextualAmbiguity() {
  return {
    type: 'declared_contextual_ambiguity' as const,
    reason: 'semantic_quality_requires_context',
  };
}
