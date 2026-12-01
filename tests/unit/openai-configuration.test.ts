import { describe, expect, it, vi } from 'vitest';

import {
  AIConfigurationError,
  ConfiguredOpenAIResponsesClient,
  OpenAIOperationalError,
  OpenAIResponsesClientError,
  parseAIProviderConfiguration,
  type OpenAIResponsesClient,
} from '../../src/evaluation/index.js';

describe('explicit OpenAI configuration', () => {
  it('keeps AI disabled by default and rejects orphan provider options', () => {
    expect(parseAIProviderConfiguration({})).toEqual({
      version: '0.1',
      provider: 'none',
    });
    expect(() =>
      parseAIProviderConfiguration({ model: 'model-without-provider' }),
    ).toThrow(AIConfigurationError);
  });

  it('normalizes explicit OpenAI defaults and overrides', () => {
    expect(
      parseAIProviderConfiguration({ provider: 'openai', model: 'gpt-test' }),
    ).toEqual({
      version: '0.1',
      provider: 'openai',
      model: 'gpt-test',
      timeoutMs: 30_000,
      maxAttempts: 2,
      maxOutputTokens: 1_000,
    });
    expect(
      parseAIProviderConfiguration({
        provider: 'openai',
        model: 'model-2026-08-26',
        timeout: '45000',
        attempts: '3',
        maxOutputTokens: '2048',
      }),
    ).toMatchObject({
      timeoutMs: 45_000,
      maxAttempts: 3,
      maxOutputTokens: 2_048,
    });
  });

  it.each([
    { provider: 'other', model: 'm' },
    { provider: 'openai' },
    { provider: 'openai', model: '../unsafe' },
    { provider: 'openai', model: 'm', timeout: '999' },
    { provider: 'openai', model: 'm', attempts: '6' },
    { provider: 'openai', model: 'm', maxOutputTokens: '63' },
  ])('rejects invalid configuration %#', (input) => {
    expect(() => parseAIProviderConfiguration(input)).toThrow(
      AIConfigurationError,
    );
  });

  it('applies the configured attempt ceiling and forwards a timeout signal', async () => {
    const create = vi
      .fn<OpenAIResponsesClient['create']>()
      .mockRejectedValueOnce(
        new OpenAIResponsesClientError('temporary', { status: 500 }),
      )
      .mockResolvedValueOnce({ id: 'resp_success' });
    const sleep = vi.fn<
      (milliseconds: number, signal?: AbortSignal) => Promise<void>
    >(async () => undefined);
    const client = new ConfiguredOpenAIResponsesClient(
      { create },
      parseAIProviderConfiguration({
        provider: 'openai',
        model: 'm',
        timeout: '1000',
        attempts: '2',
      }) as Exclude<
        ReturnType<typeof parseAIProviderConfiguration>,
        { provider: 'none' }
      >,
      { sleep },
    );

    await expect(
      client.create({ model: 'm', input: [], store: false }),
    ).resolves.toEqual({ id: 'resp_success' });
    expect(create).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(250, undefined);
    expect(create.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('does not retry permanent authentication failures', async () => {
    const create = vi.fn<OpenAIResponsesClient['create']>().mockRejectedValue(
      new OpenAIResponsesClientError('authentication failed', {
        status: 401,
      }),
    );
    const configuration = openAIConfiguration({ attempts: '5' });
    const client = new ConfiguredOpenAIResponsesClient(
      { create },
      configuration,
      { sleep: vi.fn(async () => undefined) },
    );

    await expect(
      client.create({ model: 'm', input: [], store: false }),
    ).rejects.toMatchObject({ status: 401 });
    expect(create).toHaveBeenCalledOnce();
  });

  it('shares a hard call budget across requests in one client instance', async () => {
    const create = vi
      .fn<OpenAIResponsesClient['create']>()
      .mockResolvedValue({ id: 'response' });
    const client = new ConfiguredOpenAIResponsesClient(
      { create },
      openAIConfiguration({ attempts: '1' }),
      { maximumCalls: 2 },
    );
    const request = { model: 'm', input: [], store: false } as const;

    await client.create(request);
    await client.create(request);
    await expect(client.create(request)).rejects.toMatchObject({
      code: 'openai_call_budget_exhausted',
    });
    expect(client.calls).toBe(2);
    expect(client.remainingCalls).toBe(0);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('opens the run circuit after repeated transient failures', async () => {
    const create = vi
      .fn<OpenAIResponsesClient['create']>()
      .mockRejectedValue(
        new OpenAIResponsesClientError('server unavailable', { status: 503 }),
      );
    const client = new ConfiguredOpenAIResponsesClient(
      { create },
      openAIConfiguration({ attempts: '1' }),
      { circuitFailureThreshold: 2 },
    );
    const request = { model: 'm', input: [], store: false } as const;

    await expect(client.create(request)).rejects.toMatchObject({ status: 503 });
    await expect(client.create(request)).rejects.toBeInstanceOf(
      OpenAIOperationalError,
    );
    await expect(client.create(request)).rejects.toMatchObject({
      code: 'openai_circuit_open',
    });
    expect(client.circuitOpen).toBe(true);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('caps exponential backoff and resets failures after success', async () => {
    const transient = new OpenAIResponsesClientError('temporary', {
      status: 429,
    });
    const create = vi
      .fn<OpenAIResponsesClient['create']>()
      .mockRejectedValueOnce(transient)
      .mockRejectedValueOnce(transient)
      .mockRejectedValueOnce(transient)
      .mockRejectedValueOnce(transient)
      .mockResolvedValueOnce({ id: 'recovered' });
    const sleep = vi.fn<
      (milliseconds: number, signal?: AbortSignal) => Promise<void>
    >(async () => undefined);
    const client = new ConfiguredOpenAIResponsesClient(
      { create },
      openAIConfiguration({ attempts: '5' }),
      { circuitFailureThreshold: 5, sleep },
    );

    await expect(
      client.create({ model: 'm', input: [], store: false }),
    ).resolves.toEqual({ id: 'recovered' });
    expect(sleep.mock.calls.map(([milliseconds]) => milliseconds)).toEqual([
      250, 500, 1_000, 2_000,
    ]);
    expect(client.circuitOpen).toBe(false);
  });

  it('does not call or retry after caller cancellation', async () => {
    const create = vi.fn<OpenAIResponsesClient['create']>();
    const configuration = parseAIProviderConfiguration({
      provider: 'openai',
      model: 'm',
    });
    if (configuration.provider !== 'openai') throw new Error('unreachable');
    const client = new ConfiguredOpenAIResponsesClient(
      { create },
      configuration,
    );
    const controller = new AbortController();
    controller.abort(new Error('cancelled by caller'));

    await expect(
      client.create(
        { model: 'm', input: [], store: false },
        { signal: controller.signal },
      ),
    ).rejects.toThrow('cancelled by caller');
    expect(create).not.toHaveBeenCalled();
  });
});

function openAIConfiguration(input: { readonly attempts?: string } = {}) {
  const configuration = parseAIProviderConfiguration({
    provider: 'openai',
    model: 'm',
    ...input,
  });
  if (configuration.provider !== 'openai') throw new Error('unreachable');
  return configuration;
}
