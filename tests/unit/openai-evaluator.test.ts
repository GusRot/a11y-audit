import { describe, expect, it, vi } from 'vitest';

import {
  EvaluationValidationError,
  EvidencePackPrivacyError,
  FetchOpenAIResponsesClient,
  OpenAIAccessibilityEvaluator,
  OpenAIEvaluatorResponseError,
  OpenAIResponseStateError,
  type EvaluationInput,
  type OpenAIResponsesClient,
} from '../../src/evaluation/index.js';

describe('OpenAI Responses accessibility evaluator', () => {
  it('adapts the provider-neutral contract without fixing an SDK or model', async () => {
    const create = vi.fn<OpenAIResponsesClient['create']>().mockResolvedValue({
      id: 'resp_test',
      output: [
        {
          type: 'message',
          content: [{ type: 'output_text', text: JSON.stringify(PASS) }],
        },
      ],
    });
    const evaluator = new OpenAIAccessibilityEvaluator({
      client: { create },
      model: 'model-selected-by-caller',
    });
    const controller = new AbortController();

    await expect(
      evaluator.evaluate(INPUT, { signal: controller.signal }),
    ).resolves.toMatchObject({
      schemaVersion: '0.1',
      result: 'pass',
      evidenceIds: ['evidence_navigation'],
      assistedProvenance: {
        version: '0.1',
        provider: 'openai',
        model: 'model-selected-by-caller',
        responseId: 'resp_test',
        prompt: { id: 'accessibility_evaluator', version: '0.2' },
        input: { type: 'evidence_pack', id: 'evaluation_navigation' },
        evidenceIds: ['evidence_navigation'],
        validatedOutputSha256: expect.stringMatching(/^[a-f0-9]{64}$/),
      },
    });
    expect(evaluator.metadata).toEqual({
      id: 'openai-responses',
      version: '0.1',
    });
    expect(evaluator.model).toBe('model-selected-by-caller');
    expect(create).toHaveBeenCalledOnce();
    const [request, context] = create.mock.calls[0]!;
    expect(request).toMatchObject({
      model: 'model-selected-by-caller',
      store: false,
      max_output_tokens: 1000,
      input: [{ role: 'system' }, { role: 'user' }],
      text: {
        format: {
          type: 'json_schema',
          name: 'accessibility_evaluation_result_0_1',
          strict: true,
          schema: {
            type: 'object',
            additionalProperties: false,
          },
        },
      },
    });
    expect(context?.signal).toBe(controller.signal);
    const payload = JSON.parse(request.input[1]!.content);
    expect(payload).toMatchObject({
      id: 'evaluation_navigation',
      allowed_results: ['pass', 'fail', 'inconclusive'],
      evidence: [
        {
          id: 'evidence_navigation',
          artifacts: [],
          truncated: true,
        },
      ],
    });
  });

  it('requires a redacted Evidence Pack and redacts again at transmission', () => {
    const evaluator = new OpenAIAccessibilityEvaluator({
      model: 'configured-model',
      client: clientReturning({}),
    });
    const { evidencePack, ...inputWithoutPack } = INPUT;
    expect(evidencePack).toBeDefined();
    expect(() => evaluator.createRequest(inputWithoutPack)).toThrow(
      EvidencePackPrivacyError,
    );

    const request = evaluator.createRequest({
      ...INPUT,
      question: 'Evaluate person@example.com',
      evidence: [
        {
          ...INPUT.evidence[0]!,
          page: {
            ...INPUT.evidence[0]!.page,
            url: 'https://shop.example/account?token=private',
          },
          inlineData: { email: 'person@example.com' },
          artifacts: [
            {
              id: 'artifact_private',
              kind: 'json',
              mediaType: 'application/json',
              content: JSON.stringify({ password: 'private-value' }),
            },
          ],
        },
      ],
    });
    const serialized = request.input[1]!.content;
    expect(serialized).not.toMatch(
      /person@example\.com|token=private|private-value/,
    );
    expect(serialized).toContain('[REDACTED]');
  });

  it('supports output_text convenience responses and validates the public schema', async () => {
    const valid = new OpenAIAccessibilityEvaluator({
      model: 'configured-model',
      client: clientReturning({ output_text: JSON.stringify(PASS) }),
    });
    await expect(valid.evaluate(INPUT)).resolves.toMatchObject({
      result: 'pass',
    });

    const invalid = new OpenAIAccessibilityEvaluator({
      model: 'configured-model',
      client: clientReturning({
        output_text: JSON.stringify({ ...PASS, confidence: 2 }),
      }),
    });
    await expect(invalid.evaluate(INPUT)).rejects.toBeInstanceOf(
      EvaluationValidationError,
    );
  });

  it('rejects absent or non-JSON model output explicitly', async () => {
    const absent = new OpenAIAccessibilityEvaluator({
      model: 'configured-model',
      client: clientReturning({ output: [] }),
    });
    const malformed = new OpenAIAccessibilityEvaluator({
      model: 'configured-model',
      client: clientReturning({ output_text: 'not-json' }),
    });

    await expect(absent.evaluate(INPUT)).rejects.toBeInstanceOf(
      OpenAIEvaluatorResponseError,
    );
    await expect(malformed.evaluate(INPUT)).rejects.toThrow(/not valid JSON/);
    expect(
      () =>
        new OpenAIAccessibilityEvaluator({
          model: ' ',
          client: clientReturning({}),
        }),
    ).toThrow(/model/);
  });

  it('rejects an incomplete response before consuming partial output', async () => {
    const evaluator = new OpenAIAccessibilityEvaluator({
      model: 'configured-model',
      client: clientReturning({
        status: 'incomplete',
        incomplete_details: { reason: 'max_output_tokens' },
        output_text: JSON.stringify(PASS),
      }),
    });

    await expect(evaluator.evaluate(INPUT)).rejects.toBeInstanceOf(
      OpenAIResponseStateError,
    );
  });
});

describe('fetch OpenAI Responses client', () => {
  it('sends an authenticated Responses request and forwards cancellation', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ id: 'resp_test', output: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const client = new FetchOpenAIResponsesClient({
      apiKey: 'secret-test-key',
      fetch: fetchMock,
    });
    const controller = new AbortController();
    const request = {
      model: 'configured-model',
      store: false,
      input: [{ role: 'user' as const, content: '{}' }],
    };

    await expect(
      client.create(request, { signal: controller.signal }),
    ).resolves.toMatchObject({ id: 'resp_test' });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.openai.com/v1/responses',
      expect.objectContaining({
        method: 'POST',
        headers: {
          authorization: 'Bearer secret-test-key',
          'content-type': 'application/json',
        },
        body: JSON.stringify(request),
        signal: controller.signal,
      }),
    );
  });

  it('rejects insecure endpoints and exposes status without response bodies', async () => {
    expect(
      () =>
        new FetchOpenAIResponsesClient({
          apiKey: 'key',
          endpoint: 'http://api.openai.test/v1/responses',
        }),
    ).toThrow(/HTTPS/);
    const client = new FetchOpenAIResponsesClient({
      apiKey: 'secret-test-key',
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          new Response('sensitive upstream response', { status: 429 }),
        ),
    });

    await expect(
      client.create({ model: 'm', store: false, input: [] }),
    ).rejects.toMatchObject({
      code: 'openai_responses_request_failed',
      status: 429,
      message: 'OpenAI Responses API returned HTTP 429',
    });
  });
});

function clientReturning(response: unknown): OpenAIResponsesClient {
  return { create: async () => response };
}

const INPUT: EvaluationInput = {
  id: 'evaluation_navigation',
  evidencePack: { version: '0.1', redaction: 'applied' },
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
          id: 'artifact_binary',
          kind: 'image',
          mediaType: 'image/png',
          content: new Uint8Array([1, 2, 3]),
        },
      ],
      truncated: false,
    },
  ],
};

const PASS = {
  schema_version: '0.1',
  result: 'pass',
  confidence: 0.9,
  finding: null,
  evidence_ids: ['evidence_navigation'],
  requires_human_review: false,
};
