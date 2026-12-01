import { describe, expect, it, vi } from 'vitest';

import {
  parseRealEvaluationSetArguments,
  runOpenAIRealEvaluationSet,
} from '../../src/cli/openai-real-evaluation-set.js';
import { CLASSIFIED_EVALUATION_SET } from '../../src/evaluation/index.js';
import type { OpenAIResponsesClient } from '../../src/evaluation/index.js';

describe('real OpenAI evaluation set command', () => {
  it('requires confirmation, model and output path', () => {
    expect(() =>
      parseRealEvaluationSetArguments([
        '--model',
        'test-model',
        '--output',
        'report.json',
      ]),
    ).toThrow(/confirm-real-api/);
    expect(() =>
      parseRealEvaluationSetArguments(['--confirm-real-api']),
    ).toThrow(/Usage/);
  });

  it('remains disabled in CI', async () => {
    const create = vi.fn<OpenAIResponsesClient['create']>();
    await expect(
      runOpenAIRealEvaluationSet({
        arguments: validArguments(),
        environment: { CI: '1' },
        client: { create },
      }),
    ).rejects.toThrow(/disabled in CI/);
    expect(create).not.toHaveBeenCalled();
  });

  it('compares the provider with every label and aggregates consumption', async () => {
    const create = vi.fn<OpenAIResponsesClient['create']>();
    for (const [index, scenario] of CLASSIFIED_EVALUATION_SET.entries()) {
      create.mockResolvedValueOnce({
        id: `resp_case_${index + 1}`,
        status: 'completed',
        output_text: JSON.stringify({
          schema_version: '0.1',
          result: scenario.expectedResult,
          confidence: scenario.expectedResult === 'inconclusive' ? 0 : 0.9,
          finding:
            scenario.expectedResult === 'fail'
              ? {
                  title: 'Controlled accessibility barrier',
                  summary: 'The supplied evidence demonstrates the barrier.',
                  category: scenario.input.test.category,
                  wcag: scenario.input.test.wcag,
                }
              : null,
          evidence_ids: [scenario.input.evidence[0]!.id],
          requires_human_review: scenario.expectedHumanReview,
        }),
        usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 },
      });
    }

    const report = await runOpenAIRealEvaluationSet({
      arguments: validArguments(),
      environment: {},
      client: { create },
    });

    expect(create).toHaveBeenCalledTimes(CLASSIFIED_EVALUATION_SET.length);
    expect(
      report.cases.every((scenario) => scenario.status === 'matched'),
    ).toBe(true);
    expect(report.metrics).toMatchObject({
      total: 5,
      conclusive: 4,
      inconclusive: 1,
      precision: 1,
      recall: 1,
      accuracy: 1,
    });
    expect(report.consumption).toMatchObject({
      calls: 5,
      attempts: 5,
      tokens: { input: 500, output: 100, total: 600 },
    });
    expect(JSON.stringify(report)).not.toContain('The supplied evidence');
  });
});

function validArguments(): string[] {
  return [
    '--model',
    'test-model',
    '--output',
    'evaluation-report.json',
    '--confirm-real-api',
  ];
}
