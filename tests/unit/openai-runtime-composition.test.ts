import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it, vi } from 'vitest';

import type { PreparedRunConfiguration } from '../../src/cli/run-command.js';
import type {
  EvaluationInput,
  OpenAIResponsesClient,
} from '../../src/evaluation/index.js';
import { parseProtocolYaml } from '../../src/protocol/index.js';
import { createConfiguredOpenAIProviders } from '../../src/run/browser-audit-executor.js';

const protocolPath = fileURLToPath(
  new URL('../../protocols/ecommerce-desktop.yaml', import.meta.url),
);

describe('OpenAI runtime composition', () => {
  it('keeps provider none fully local', () => {
    expect(
      createConfiguredOpenAIProviders(
        configuration({ version: '0.1', provider: 'none' }),
      ),
    ).toBeUndefined();
  });

  it('shares one configured client between evaluation and journey decisions', async () => {
    const create = vi
      .fn<OpenAIResponsesClient['create']>()
      .mockResolvedValueOnce({
        id: 'resp_evaluation',
        status: 'completed',
        output_text: JSON.stringify({
          schema_version: '0.1',
          result: 'pass',
          confidence: 0.9,
          finding: null,
          evidence_ids: ['evidence_1'],
          requires_human_review: false,
        }),
      })
      .mockResolvedValueOnce({
        id: 'resp_journey',
        status: 'completed',
        output_text: JSON.stringify({
          candidate_id: 'candidate_1',
          confidence: 0.75,
          rationale: 'The supplied candidate reaches the requested state.',
        }),
      });
    const providers = createConfiguredOpenAIProviders(
      configuration({
        version: '0.1',
        provider: 'openai',
        model: 'test-model',
        timeoutMs: 1_000,
        maxAttempts: 1,
        maxOutputTokens: 256,
      }),
      { create },
    );
    expect(providers).toBeDefined();

    await providers!.evaluator.evaluate(EVALUATION_INPUT);
    await providers!.journey.choose({
      currentUrl: 'https://store.example/',
      targetState: 'product_listing',
      candidates: [
        {
          id: 'local_candidate',
          targetState: 'product_listing',
          kind: 'link',
          accessibleName: 'Products',
          url: 'https://store.example/products',
          confidence: 0.7,
          strategy: 'accessible_semantics',
          signals: ['same-origin'],
        },
      ],
    });

    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls.map(([, context]) => context?.route)).toEqual([
      'evaluation',
      'journey_decision',
    ]);
  });
});

function configuration(
  ai: NonNullable<PreparedRunConfiguration['ai']>,
): PreparedRunConfiguration {
  return {
    targetUrl: 'https://store.example/',
    protocolPath,
    outputDirectory: '/tmp/a11y-openai-composition-test',
    headless: true,
    browserTimeoutMs: 5_000,
    protocol: parseProtocolYaml(readFileSync(protocolPath, 'utf8'), {
      environment: { AUDIT_BASE_URL: 'https://store.example/' },
    }),
    ai,
  };
}

const EVALUATION_INPUT: EvaluationInput = {
  id: 'pack_1',
  evidencePack: { version: '0.1', redaction: 'applied' },
  test: {
    id: 'test_1',
    objective: 'Evaluate focus order.',
    category: 'keyboard_navigation',
    wcag: ['2.1.1'],
  },
  question: 'Is the supplied sequence logical?',
  allowedResults: ['pass', 'fail', 'inconclusive'],
  evidence: [
    {
      id: 'evidence_1',
      kind: 'focus_sequence',
      page: { url: 'https://store.example/', journeyStage: 'homepage' },
      action: { sequence: 1, type: 'press_repeatedly' },
      inlineData: { sequence: ['menu', 'products'] },
      artifacts: [],
      truncated: false,
    },
  ],
};
