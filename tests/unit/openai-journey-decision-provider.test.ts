import { describe, expect, it, vi } from 'vitest';

import type { OpenAIResponsesClient } from '../../src/evaluation/index.js';
import {
  OpenAIEnvironmentBlockedError,
  OpenAIResponsesClientError,
  OpenAIReviewRequiredError,
} from '../../src/evaluation/index.js';
import {
  OpenAIJourneyDecisionProvider,
  type JourneyDecisionContext,
} from '../../src/journey/index.js';

describe('OpenAI journey decision provider', () => {
  it('selects only a supplied safe candidate through the Responses client', async () => {
    const create = vi.fn<OpenAIResponsesClient['create']>().mockResolvedValue({
      id: 'resp_journey_test',
      output: [
        {
          content: [
            {
              type: 'output_text',
              text: JSON.stringify({
                candidate_id: 'candidate_1',
                confidence: 0.76,
                rationale:
                  'The category candidate reaches the product listing.',
              }),
            },
          ],
        },
      ],
    });
    const provider = new OpenAIJourneyDecisionProvider({
      client: { create },
      model: 'model-selected-by-caller',
    });

    await expect(provider.choose(CONTEXT)).resolves.toMatchObject({
      candidateId: 'category-shoes',
      confidence: 0.76,
      rationale: 'The category candidate reaches the product listing.',
      assistedProvenance: {
        provider: 'openai',
        model: 'model-selected-by-caller',
        responseId: 'resp_journey_test',
        prompt: { id: 'journey_decision', version: '0.1' },
        input: {
          type: 'journey_candidate_set',
          id: expect.stringMatching(/^sha256:[a-f0-9]{64}$/),
        },
        evidenceIds: [],
        validatedOutputSha256: expect.stringMatching(/^[a-f0-9]{64}$/),
      },
    });
    expect(provider.metadata).toEqual({
      id: 'openai-responses-journey',
      version: '0.1',
    });
    const request = create.mock.calls[0]?.[0];
    expect(request).toMatchObject({
      model: 'model-selected-by-caller',
      store: false,
      max_output_tokens: 1000,
      input: [{ role: 'system' }, { role: 'user' }],
      text: {
        format: {
          type: 'json_schema',
          name: 'journey_candidate_decision_0_1',
          strict: true,
          schema: {
            type: 'object',
            additionalProperties: false,
            properties: {
              candidate_id: {
                enum: ['candidate_1', 'candidate_2'],
              },
            },
          },
        },
      },
    });
    const input = JSON.parse(request!.input[1]!.content);
    expect(input).toEqual({
      current_url: 'https://shop.example/',
      target_state: 'product_listing',
      candidates: [
        {
          id: 'candidate_1',
          target_state: 'product_listing',
          kind: 'link',
          accessible_name: 'Shoes',
          url: 'https://shop.example/categories/shoes',
          confidence: 0.72,
          strategy: 'structural_heuristic',
          signals: ['url:category'],
        },
        {
          id: 'candidate_2',
          target_state: 'product_listing',
          kind: 'link',
          accessible_name: 'Sale',
          url: 'https://shop.example/sale',
          confidence: 0.68,
          strategy: 'structural_heuristic',
          signals: ['accessible-name:sale'],
        },
      ],
    });
  });

  it('aliases candidate ids and redacts contextual data before transmission', async () => {
    const create = vi.fn<OpenAIResponsesClient['create']>().mockResolvedValue({
      output_text: JSON.stringify({
        candidate_id: 'candidate_1',
        confidence: 0.6,
        rationale: 'Selected supplied candidate',
      }),
    });
    const provider = new OpenAIJourneyDecisionProvider({
      client: { create },
      model: 'configured-model',
    });
    const privateContext: JourneyDecisionContext = {
      ...CONTEXT,
      currentUrl: 'https://shop.example/?email=person@example.com',
      candidates: [
        {
          ...CONTEXT.candidates[0]!,
          id: 'person@example.com',
          accessibleName: 'Account person@example.com',
          url: 'https://shop.example/categories/shoes?token=private',
          selector: '[data-email="person@example.com"]',
          signals: ['owner:person@example.com'],
        },
      ],
    };

    await expect(provider.choose(privateContext)).resolves.toMatchObject({
      candidateId: 'person@example.com',
    });
    const serialized = create.mock.calls[0]?.[0].input[1]!.content ?? '';
    expect(serialized).not.toMatch(/person@example\.com|token=private/);
    expect(serialized).toContain('candidate_1');
  });

  it('rejects invented candidates even when the response is otherwise valid', async () => {
    const provider = providerReturning({
      output_text: JSON.stringify({
        candidate_id: 'https://external.example/invented',
        confidence: 1,
        rationale: 'Invented destination',
      }),
    });

    await expect(provider.choose(CONTEXT)).rejects.toMatchObject({
      code: 'openai_review_required',
      reason: 'invalid_response',
    });
  });

  it('rejects extra actions, malformed output, empty candidates, and mixed targets', async () => {
    await expect(
      providerReturning({
        output_text: JSON.stringify({
          candidate_id: 'candidate_1',
          confidence: 0.9,
          rationale: 'Candidate selected',
          selector: '#invented',
        }),
      }).choose(CONTEXT),
    ).rejects.toBeInstanceOf(OpenAIReviewRequiredError);
    await expect(
      providerReturning({ output_text: 'not-json' }).choose(CONTEXT),
    ).rejects.toBeInstanceOf(OpenAIReviewRequiredError);
    await expect(
      providerReturning({ output_text: '{}' }).choose({
        ...CONTEXT,
        candidates: [],
      }),
    ).rejects.toThrow(/requires safe candidates/);
    await expect(
      providerReturning({ output_text: '{}' }).choose({
        ...CONTEXT,
        candidates: [{ ...CONTEXT.candidates[0]!, targetState: 'cart' }],
      }),
    ).rejects.toThrow(/target/);
  });

  it('maps incomplete output to review and authentication to a block', async () => {
    await expect(
      providerReturning({
        status: 'incomplete',
        incomplete_details: { reason: 'max_output_tokens' },
        output_text: JSON.stringify({
          candidate_id: 'candidate_1',
          confidence: 1,
          rationale: 'partial',
        }),
      }).choose(CONTEXT),
    ).rejects.toMatchObject({
      code: 'openai_review_required',
      reason: 'incomplete_response',
    });

    const provider = new OpenAIJourneyDecisionProvider({
      model: 'configured-model',
      client: {
        create: async () => {
          throw new OpenAIResponsesClientError('private upstream detail', {
            status: 401,
          });
        },
      },
    });
    await expect(provider.choose(CONTEXT)).rejects.toBeInstanceOf(
      OpenAIEnvironmentBlockedError,
    );
  });
});

function providerReturning(response: unknown) {
  return new OpenAIJourneyDecisionProvider({
    model: 'configured-model',
    client: { create: async () => response },
  });
}

const CONTEXT: JourneyDecisionContext = {
  currentUrl: 'https://shop.example/',
  targetState: 'product_listing',
  candidates: [
    {
      id: 'category-shoes',
      targetState: 'product_listing',
      kind: 'link',
      accessibleName: 'Shoes',
      url: 'https://shop.example/categories/shoes',
      confidence: 0.72,
      strategy: 'structural_heuristic',
      signals: ['url:category'],
    },
    {
      id: 'category-sale',
      targetState: 'product_listing',
      kind: 'link',
      accessibleName: 'Sale',
      url: 'https://shop.example/sale',
      confidence: 0.68,
      strategy: 'structural_heuristic',
      signals: ['accessible-name:sale'],
    },
  ],
};
