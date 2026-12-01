import { describe, expect, it } from 'vitest';

import {
  EvaluationRouter,
  OpenAIAccessibilityEvaluator,
  OpenAIResponsesClientError,
  type EvaluationInput,
  type OpenAIResponsesClient,
} from '../../src/evaluation/index.js';

describe('OpenAI offline CI contract', () => {
  it.each([
    {
      scenario: 'success',
      response: responseFor({
        schema_version: '0.1',
        result: 'pass',
        confidence: 0.95,
        finding: null,
        evidence_ids: ['evidence_1'],
        requires_human_review: false,
      }),
      expectedRoute: 'evaluator',
      expectedResult: 'pass',
    },
    {
      scenario: 'refusal',
      response: {
        status: 'completed',
        output: [
          {
            type: 'message',
            content: [{ type: 'refusal', refusal: 'sensitive detail' }],
          },
        ],
      },
      expectedRoute: 'human_review',
      expectedResult: 'inconclusive',
      expectedReason: 'refusal',
    },
    {
      scenario: 'low confidence',
      response: responseFor({
        schema_version: '0.1',
        result: 'pass',
        confidence: 0.2,
        finding: null,
        evidence_ids: ['evidence_1'],
        requires_human_review: false,
      }),
      expectedRoute: 'human_review',
      expectedResult: 'inconclusive',
    },
    {
      scenario: 'invalid response',
      response: responseFor({ unexpected: true }),
      expectedRoute: 'human_review',
      expectedResult: 'inconclusive',
      expectedReason: 'invalid_response',
    },
  ])(
    'handles $scenario with an in-memory Responses mock',
    async ({ response, expectedRoute, expectedResult, expectedReason }) => {
      const routed = await routeWithClient({ create: async () => response });
      expect(routed).toMatchObject({
        route: expectedRoute,
        result: { result: expectedResult },
        ...(expectedReason === undefined
          ? {}
          : { failure: { provider: 'openai', reason: expectedReason } }),
      });
      expect(JSON.stringify(routed)).not.toContain('sensitive detail');
    },
  );

  it.each([
    {
      scenario: 'timeout',
      error: new DOMException('private timeout detail', 'TimeoutError'),
      reason: 'timeout',
    },
    {
      scenario: 'rate limit',
      error: new OpenAIResponsesClientError('private rate-limit body', {
        status: 429,
      }),
      reason: 'rate_limit',
    },
  ])('handles $scenario without network access', async ({ error, reason }) => {
    const routed = await routeWithClient({
      create: async () => Promise.reject(error),
    });
    expect(routed).toMatchObject({
      route: 'human_review',
      result: { result: 'inconclusive' },
      failure: { provider: 'openai', reason },
    });
    expect(JSON.stringify(routed)).not.toMatch(/private|body/);
  });
});

async function routeWithClient(client: OpenAIResponsesClient) {
  const evaluator = new OpenAIAccessibilityEvaluator({
    client,
    model: 'offline-test-model',
  });
  return new EvaluationRouter(evaluator).route({
    evaluation: INPUT,
    evaluatorUse: {
      type: 'declared_contextual_ambiguity',
      reason: 'offline_contract_test',
    },
  });
}

function responseFor(value: unknown): unknown {
  return { status: 'completed', output_text: JSON.stringify(value) };
}

const INPUT: EvaluationInput = {
  id: 'offline_pack_1',
  evidencePack: { version: '0.1', redaction: 'applied' },
  test: {
    id: 'offline_test',
    objective: 'Evaluate the supplied evidence.',
    category: 'keyboard_navigation',
    wcag: ['2.1.1'],
  },
  question: 'Does the evidence answer the bounded question?',
  allowedResults: ['pass', 'fail', 'inconclusive'],
  evidence: [
    {
      id: 'evidence_1',
      kind: 'focus_sequence',
      page: { url: 'https://shop.example/', journeyStage: 'homepage' },
      action: { sequence: 1, type: 'press_repeatedly' },
      inlineData: { reached: true },
      artifacts: [],
      truncated: false,
    },
  ],
};
