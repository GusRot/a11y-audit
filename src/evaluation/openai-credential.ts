import type { OpenAIProviderConfiguration } from './openai-configuration.js';
import { ConfiguredOpenAIResponsesClient } from './openai-configuration.js';
import {
  FetchOpenAIResponsesClient,
  type OpenAIResponsesClient,
} from './openai-responses-client.js';

export const OPENAI_API_KEY_ENVIRONMENT_VARIABLE = 'OPENAI_API_KEY' as const;

export class OpenAICredentialError extends Error {
  readonly code = 'openai_credential_unavailable';

  constructor() {
    super(
      'OPENAI_API_KEY is required when the OpenAI provider is enabled; credential values are never included in diagnostics',
    );
    this.name = 'OpenAICredentialError';
  }
}

export interface OpenAIClientEnvironmentOptions {
  readonly environment?: Readonly<Record<string, string | undefined>>;
  readonly fetch?: typeof fetch;
}

export function requireOpenAIApiKey(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): string {
  const value = environment[OPENAI_API_KEY_ENVIRONMENT_VARIABLE];
  if (
    value === undefined ||
    value.trim().length === 0 ||
    value.includes('\r') ||
    value.includes('\n')
  ) {
    throw new OpenAICredentialError();
  }
  return value;
}

export function createOpenAIResponsesClientFromEnvironment(
  configuration: OpenAIProviderConfiguration,
  options: OpenAIClientEnvironmentOptions = {},
): OpenAIResponsesClient {
  const apiKey = requireOpenAIApiKey(options.environment);
  return new ConfiguredOpenAIResponsesClient(
    new FetchOpenAIResponsesClient({
      apiKey,
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    }),
    configuration,
  );
}
