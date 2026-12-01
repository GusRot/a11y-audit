import { parse as parsePath, resolve as resolvePath } from 'node:path';

import {
  assertProtocolAxeSelections,
  AxeSelectionError,
} from '../audit/index.js';
import { loadProtocol } from '../protocol/loader.js';
import type { ProtocolDefinition } from '../protocol/types.js';
import {
  OpenAICredentialError,
  parseAIProviderConfiguration,
  requireOpenAIApiKey,
  type AIProviderConfiguration,
} from '../evaluation/index.js';

export const DEFAULT_BROWSER_TIMEOUT_MS = 30_000;
export const MIN_BROWSER_TIMEOUT_MS = 1_000;
export const MAX_BROWSER_TIMEOUT_MS = 120_000;

export interface RunCommandInput {
  readonly url: string;
  readonly protocol: string;
  readonly output: string;
  readonly headed: boolean;
  readonly timeout: string;
  readonly lighthouse?: boolean;
  readonly trustedCertificateSpki?: string;
  readonly aiProvider?: string;
  readonly aiModel?: string;
  readonly aiTimeout?: string;
  readonly aiAttempts?: string;
  readonly aiMaxOutputTokens?: string;
}

export interface PreparedRunConfiguration {
  readonly runId?: string;
  readonly targetUrl: string;
  readonly protocolPath: string;
  readonly outputDirectory: string;
  readonly headless: boolean;
  readonly browserTimeoutMs: number;
  readonly lighthouseEnabled?: boolean;
  readonly trustedCertificateSpki?: string;
  readonly protocol: ProtocolDefinition;
  readonly ai?: AIProviderConfiguration;
}

export class RunConfigurationError extends Error {
  readonly code = 'run_configuration_invalid';

  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, { cause: options?.cause });
    this.name = 'RunConfigurationError';
  }
}

export async function prepareRunConfiguration(
  input: RunCommandInput,
  options: {
    readonly cwd?: string;
    readonly environment?: Readonly<Record<string, string | undefined>>;
  } = {},
): Promise<PreparedRunConfiguration> {
  const cwd = options.cwd ?? process.cwd();
  const targetUrl = parseTargetUrl(input.url);
  const protocolPath = resolvePath(cwd, input.protocol);
  const outputDirectory = parseOutputDirectory(cwd, input.output);
  const browserTimeoutMs = parseBrowserTimeout(input.timeout);
  const trustedCertificateSpki = parseTrustedCertificateSpki(
    input.trustedCertificateSpki,
  );
  const environment = options.environment ?? process.env;
  const ai = parseAIProviderConfiguration({
    ...(input.aiProvider === undefined ? {} : { provider: input.aiProvider }),
    ...(input.aiModel === undefined ? {} : { model: input.aiModel }),
    ...(input.aiTimeout === undefined ? {} : { timeout: input.aiTimeout }),
    ...(input.aiAttempts === undefined ? {} : { attempts: input.aiAttempts }),
    ...(input.aiMaxOutputTokens === undefined
      ? {}
      : { maxOutputTokens: input.aiMaxOutputTokens }),
  });
  if (ai.provider === 'openai') {
    try {
      requireOpenAIApiKey(environment);
    } catch (cause) {
      if (cause instanceof OpenAICredentialError) {
        throw new RunConfigurationError(cause.message, { cause });
      }
      throw cause;
    }
  }

  const protocol = await loadProtocol(protocolPath, {
    environment: {
      AUDIT_BASE_URL: targetUrl,
      AUDIT_CATEGORY_URL: environment['AUDIT_CATEGORY_URL'],
      AUDIT_PRODUCT_URL: environment['AUDIT_PRODUCT_URL'],
    },
  });
  try {
    assertProtocolAxeSelections(protocol);
  } catch (cause) {
    if (cause instanceof AxeSelectionError) {
      throw new RunConfigurationError(
        'Protocol contains an invalid axe rule selection',
        { cause },
      );
    }
    throw cause;
  }

  return {
    targetUrl,
    protocolPath,
    outputDirectory,
    headless: !input.headed,
    browserTimeoutMs,
    ...(input.lighthouse === true ? { lighthouseEnabled: true } : {}),
    ...(trustedCertificateSpki === undefined ? {} : { trustedCertificateSpki }),
    protocol,
    ai,
  };
}

function parseTrustedCertificateSpki(value: string | undefined) {
  if (value === undefined) return undefined;
  if (!/^[A-Za-z0-9+/]{43}=$/.test(value)) {
    throw new RunConfigurationError(
      'Trusted certificate SPKI must be a base64-encoded SHA-256 digest',
    );
  }
  const decoded = Buffer.from(value, 'base64');
  if (decoded.length !== 32 || decoded.toString('base64') !== value) {
    throw new RunConfigurationError(
      'Trusted certificate SPKI must be a base64-encoded SHA-256 digest',
    );
  }
  return value;
}

function parseTargetUrl(value: string): string {
  let url: URL;

  try {
    url = new URL(value);
  } catch (cause) {
    throw new RunConfigurationError('Target URL must be an absolute URL', {
      cause,
    });
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new RunConfigurationError('Target URL must use HTTP or HTTPS');
  }

  if (url.username.length > 0 || url.password.length > 0) {
    throw new RunConfigurationError(
      'Target URL must not contain embedded credentials',
    );
  }

  return url.toString();
}

function parseOutputDirectory(cwd: string, value: string): string {
  if (value.trim().length === 0) {
    throw new RunConfigurationError('Output directory must not be empty');
  }

  const outputDirectory = resolvePath(cwd, value);
  if (outputDirectory === parsePath(outputDirectory).root) {
    throw new RunConfigurationError(
      'Filesystem root cannot be used as the output directory',
    );
  }

  return outputDirectory;
}

function parseBrowserTimeout(value: string): number {
  if (!/^\d+$/.test(value)) {
    throw new RunConfigurationError(
      'Browser timeout must be an integer in milliseconds',
    );
  }

  const timeout = Number(value);
  if (
    !Number.isSafeInteger(timeout) ||
    timeout < MIN_BROWSER_TIMEOUT_MS ||
    timeout > MAX_BROWSER_TIMEOUT_MS
  ) {
    throw new RunConfigurationError(
      `Browser timeout must be between ${MIN_BROWSER_TIMEOUT_MS} and ${MAX_BROWSER_TIMEOUT_MS} milliseconds`,
    );
  }

  return timeout;
}
