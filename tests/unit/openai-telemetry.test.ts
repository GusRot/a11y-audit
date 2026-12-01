import { describe, expect, it, vi } from 'vitest';

import {
  ConfiguredOpenAIResponsesClient,
  parseAIProviderConfiguration,
} from '../../src/evaluation/openai-configuration.js';
import {
  OpenAIResponsesClientError,
  type OpenAIResponsesClient,
} from '../../src/evaluation/openai-responses-client.js';
import { OpenAITelemetryCollector } from '../../src/evaluation/openai-telemetry.js';

describe('OpenAI sanitized telemetry', () => {
  it('records operational metadata and estimated cost without payloads', async () => {
    const telemetry = new OpenAITelemetryCollector();
    const client = configuredClient(
      vi.fn().mockResolvedValue({
        id: 'resp_safe-123',
        output_text: 'sensitive response',
        usage: {
          input_tokens: 1_000,
          output_tokens: 250,
          total_tokens: 1_250,
        },
      }),
      telemetry,
    );

    await client.create(
      {
        model: 'configured-model',
        input: [{ role: 'user', content: 'private prompt' }],
        store: false,
      },
      { route: 'evaluation' },
    );

    expect(telemetry.snapshot()).toEqual([
      expect.objectContaining({
        responseId: 'resp_safe-123',
        model: 'configured-model',
        tokens: { input: 1_000, output: 250, total: 1_250 },
        attempts: 1,
        route: 'evaluation',
        estimatedCostUsd: 0.0125,
        outcome: 'completed',
      }),
    ]);
    const serialized = JSON.stringify(telemetry.snapshot());
    expect(serialized).not.toContain('private prompt');
    expect(serialized).not.toContain('sensitive response');
  });

  it('records retries without leaking errors', async () => {
    const telemetry = new OpenAITelemetryCollector();
    const client = configuredClient(
      vi.fn().mockRejectedValue(
        new OpenAIResponsesClientError('secret upstream body', {
          status: 503,
        }),
      ),
      telemetry,
    );

    await expect(
      client.create(
        { model: 'configured-model', input: [], store: false },
        { route: 'journey_decision' },
      ),
    ).rejects.toBeInstanceOf(OpenAIResponsesClientError);

    expect(telemetry.snapshot()).toEqual([
      expect.objectContaining({
        attempts: 2,
        route: 'journey_decision',
        outcome: 'failed',
      }),
    ]);
    expect(JSON.stringify(telemetry.snapshot())).not.toContain('secret');
  });

  it('drops unsafe response IDs and malformed usage', async () => {
    const telemetry = new OpenAITelemetryCollector();
    const client = configuredClient(
      vi.fn().mockResolvedValue({
        id: 'resp_<private>',
        usage: { input_tokens: -1, output_tokens: '20' },
      }),
      telemetry,
    );

    await client.create(
      { model: 'configured-model', input: [], store: false },
      { route: 'evaluation' },
    );

    expect(telemetry.snapshot()[0]).not.toHaveProperty('responseId');
    expect(telemetry.snapshot()[0]).not.toHaveProperty('tokens');
    expect(telemetry.snapshot()[0]).not.toHaveProperty('estimatedCostUsd');
  });

  it('does not let a telemetry sink change the provider result', async () => {
    const configuration = parseAIProviderConfiguration({
      provider: 'openai',
      model: 'configured-model',
    });
    if (configuration.provider !== 'openai') throw new Error('unreachable');
    const client = new ConfiguredOpenAIResponsesClient(
      { create: async () => ({ id: 'resp_ok' }) },
      configuration,
      {
        telemetry: {
          record: () => {
            throw new Error('telemetry unavailable');
          },
        },
      },
    );

    await expect(
      client.create(
        { model: 'configured-model', input: [], store: false },
        { route: 'evaluation' },
      ),
    ).resolves.toEqual({ id: 'resp_ok' });
  });
});

function configuredClient(
  create: OpenAIResponsesClient['create'],
  telemetry: OpenAITelemetryCollector,
) {
  const configuration = parseAIProviderConfiguration({
    provider: 'openai',
    model: 'configured-model',
    attempts: '2',
  });
  if (configuration.provider !== 'openai') throw new Error('unreachable');
  return new ConfiguredOpenAIResponsesClient({ create }, configuration, {
    telemetry,
    tokenPrices: { inputPerMillion: 10, outputPerMillion: 10 },
    sleep: async () => undefined,
    circuitFailureThreshold: 3,
  });
}
