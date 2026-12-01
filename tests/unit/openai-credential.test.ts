import { describe, expect, it, vi } from 'vitest';

import {
  createOpenAIResponsesClientFromEnvironment,
  OpenAICredentialError,
  parseAIProviderConfiguration,
  requireOpenAIApiKey,
} from '../../src/evaluation/index.js';

describe('OpenAI credential boundary', () => {
  it('reads only OPENAI_API_KEY and rejects missing or malformed values', () => {
    expect(requireOpenAIApiKey({ OPENAI_API_KEY: 'sk-test-secret' })).toBe(
      'sk-test-secret',
    );
    expect(() => requireOpenAIApiKey({ OTHER_API_KEY: 'secret' })).toThrow(
      OpenAICredentialError,
    );
    expect(() => requireOpenAIApiKey({ OPENAI_API_KEY: '   ' })).toThrow(
      OpenAICredentialError,
    );
    expect(() =>
      requireOpenAIApiKey({ OPENAI_API_KEY: 'secret\nheader' }),
    ).toThrow(OpenAICredentialError);
  });

  it('passes the secret only to the authorization header', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ id: 'resp_safe' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const configuration = parseAIProviderConfiguration({
      provider: 'openai',
      model: 'gpt-test',
      attempts: '1',
    });
    if (configuration.provider !== 'openai') throw new Error('unreachable');
    const client = createOpenAIResponsesClientFromEnvironment(configuration, {
      environment: { OPENAI_API_KEY: 'sk-test-secret' },
      fetch: fetchMock,
    });

    await client.create({ model: 'gpt-test', input: [], store: false });

    const request = fetchMock.mock.calls[0]?.[1];
    expect(request?.headers).toMatchObject({
      authorization: 'Bearer sk-test-secret',
    });
    expect(request?.body).not.toContain('sk-test-secret');
    expect(JSON.stringify(configuration)).not.toContain('sk-test-secret');
  });

  it('never includes an invalid credential value in its diagnosis', () => {
    const invalid = 'secret-value-that-must-not-leak\n';
    let error: unknown;
    try {
      requireOpenAIApiKey({ OPENAI_API_KEY: invalid });
    } catch (cause) {
      error = cause;
    }
    expect(error).toBeInstanceOf(OpenAICredentialError);
    expect(String(error)).not.toContain('secret-value-that-must-not-leak');
  });
});
