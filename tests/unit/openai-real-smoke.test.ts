import { describe, expect, it, vi } from 'vitest';

import {
  parseArguments,
  runOpenAIRealSmoke,
} from '../../src/cli/openai-real-smoke.js';
import type { OpenAIResponsesClient } from '../../src/evaluation/index.js';

describe('real OpenAI opt-in smoke command', () => {
  it('requires explicit confirmation and a model', () => {
    expect(() => parseArguments(['--model', 'test-model'])).toThrow(
      /confirm-real-api/,
    );
    expect(() => parseArguments(['--confirm-real-api'])).toThrow(/Usage/);
    expect(() =>
      parseArguments([
        '--model',
        'test-model',
        '--confirm-real-api',
        '--unexpected',
      ]),
    ).toThrow(/Usage/);
  });

  it('is disabled in CI before reading credentials or calling a client', async () => {
    const create = vi.fn<OpenAIResponsesClient['create']>();
    await expect(
      runOpenAIRealSmoke({
        arguments: ['--model', 'test-model', '--confirm-real-api'],
        environment: { CI: 'true' },
        client: { create },
      }),
    ).rejects.toThrow(/disabled in CI/);
    expect(create).not.toHaveBeenCalled();
  });

  it('executes exactly one evaluation and one confined decision', async () => {
    const create = vi
      .fn<OpenAIResponsesClient['create']>()
      .mockResolvedValueOnce({
        id: 'resp_evaluation',
        status: 'completed',
        output_text: JSON.stringify({
          schema_version: '0.1',
          result: 'pass',
          confidence: 0.95,
          finding: null,
          evidence_ids: ['openai_real_smoke_focus_sequence'],
          requires_human_review: false,
        }),
        usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 },
      })
      .mockResolvedValueOnce({
        id: 'resp_journey',
        status: 'completed',
        output_text: JSON.stringify({
          candidate_id: 'candidate_1',
          confidence: 0.8,
          rationale: 'The only supplied candidate reaches the target state.',
        }),
        usage: { input_tokens: 80, output_tokens: 15, total_tokens: 95 },
      });

    const summary = await runOpenAIRealSmoke({
      arguments: ['--model', 'test-model', '--confirm-real-api'],
      environment: {},
      client: { create },
    });

    expect(create).toHaveBeenCalledTimes(2);
    expect(summary).toMatchObject({
      evaluation: {
        result: 'pass',
        responseId: 'resp_evaluation',
      },
      journeyDecision: {
        candidateId: 'local_category_candidate',
        responseId: 'resp_journey',
      },
      telemetry: [
        { route: 'evaluation', attempts: 1 },
        { route: 'journey_decision', attempts: 1 },
      ],
    });
    expect(create.mock.calls[1]?.[0].input[1]?.content).toContain(
      'candidate_1',
    );
    expect(create.mock.calls[1]?.[0].input[1]?.content).not.toContain(
      'local_category_candidate',
    );
  });
});
