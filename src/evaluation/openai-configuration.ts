import {
  OpenAIResponsesClientError,
  type OpenAIResponsesClient,
} from './openai-responses-client.js';
import {
  estimateOpenAICost,
  readSanitizedResponseTelemetry,
  type OpenAITelemetrySink,
  type OpenAIRoute,
  type OpenAITokenPrices,
} from './openai-telemetry.js';

export const AI_CONFIGURATION_VERSION = '0.1' as const;
export const DEFAULT_OPENAI_TIMEOUT_MS = 30_000;
export const DEFAULT_OPENAI_MAX_ATTEMPTS = 2;
export const DEFAULT_OPENAI_MAX_OUTPUT_TOKENS = 1_000;
export const DEFAULT_OPENAI_MAX_CALLS_PER_RUN = 20;
export const DEFAULT_OPENAI_CIRCUIT_FAILURE_THRESHOLD = 3;
export const DEFAULT_OPENAI_BACKOFF_BASE_MS = 250;
export const DEFAULT_OPENAI_BACKOFF_MAX_MS = 2_000;

export type AIProviderConfiguration =
  | {
      readonly version: typeof AI_CONFIGURATION_VERSION;
      readonly provider: 'none';
    }
  | OpenAIProviderConfiguration;

export interface OpenAIProviderConfiguration {
  readonly version: typeof AI_CONFIGURATION_VERSION;
  readonly provider: 'openai';
  readonly model: string;
  readonly timeoutMs: number;
  readonly maxAttempts: number;
  readonly maxOutputTokens: number;
}

export interface AIConfigurationInput {
  readonly provider?: string;
  readonly model?: string;
  readonly timeout?: string;
  readonly attempts?: string;
  readonly maxOutputTokens?: string;
}

export class AIConfigurationError extends Error {
  readonly code = 'ai_configuration_invalid';

  constructor(message: string) {
    super(message);
    this.name = 'AIConfigurationError';
  }
}

export function parseAIProviderConfiguration(
  input: AIConfigurationInput,
): AIProviderConfiguration {
  const provider = input.provider ?? 'none';
  if (provider === 'none') {
    if (
      input.model !== undefined ||
      input.timeout !== undefined ||
      input.attempts !== undefined ||
      input.maxOutputTokens !== undefined
    ) {
      throw new AIConfigurationError(
        'AI model and limits require --ai-provider openai',
      );
    }
    return { version: AI_CONFIGURATION_VERSION, provider: 'none' };
  }
  if (provider !== 'openai') {
    throw new AIConfigurationError('AI provider must be none or openai');
  }
  const model = input.model?.trim();
  if (
    model === undefined ||
    model.length === 0 ||
    model.length > 256 ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(model)
  ) {
    throw new AIConfigurationError(
      'OpenAI model is required and must use a safe model identifier',
    );
  }
  return {
    version: AI_CONFIGURATION_VERSION,
    provider,
    model,
    timeoutMs: parseInteger(
      input.timeout,
      DEFAULT_OPENAI_TIMEOUT_MS,
      1_000,
      120_000,
      'OpenAI timeout',
    ),
    maxAttempts: parseInteger(
      input.attempts,
      DEFAULT_OPENAI_MAX_ATTEMPTS,
      1,
      5,
      'OpenAI attempts',
    ),
    maxOutputTokens: parseInteger(
      input.maxOutputTokens,
      DEFAULT_OPENAI_MAX_OUTPUT_TOKENS,
      64,
      16_384,
      'OpenAI max output tokens',
    ),
  };
}

export class ConfiguredOpenAIResponsesClient implements OpenAIResponsesClient {
  readonly #client: OpenAIResponsesClient;
  readonly #configuration: OpenAIProviderConfiguration;
  readonly #operational: Required<
    Pick<
      OpenAIOperationalLimits,
      | 'maximumCalls'
      | 'circuitFailureThreshold'
      | 'backoffBaseMs'
      | 'backoffMaximumMs'
      | 'sleep'
    >
  >;
  readonly #telemetry: OpenAITelemetrySink | undefined;
  readonly #tokenPrices: OpenAITokenPrices | undefined;
  #calls = 0;
  #consecutiveFailures = 0;
  #circuitOpen = false;

  constructor(
    client: OpenAIResponsesClient,
    configuration: OpenAIProviderConfiguration,
    operational: OpenAIOperationalLimits = {},
  ) {
    this.#client = client;
    this.#configuration = configuration;
    this.#operational = {
      maximumCalls:
        operational.maximumCalls ?? DEFAULT_OPENAI_MAX_CALLS_PER_RUN,
      circuitFailureThreshold:
        operational.circuitFailureThreshold ??
        DEFAULT_OPENAI_CIRCUIT_FAILURE_THRESHOLD,
      backoffBaseMs:
        operational.backoffBaseMs ?? DEFAULT_OPENAI_BACKOFF_BASE_MS,
      backoffMaximumMs:
        operational.backoffMaximumMs ?? DEFAULT_OPENAI_BACKOFF_MAX_MS,
      sleep: operational.sleep ?? abortableSleep,
    };
    validateOperationalLimits(this.#operational);
    validateTokenPrices(operational.tokenPrices);
    this.#telemetry = operational.telemetry;
    this.#tokenPrices = operational.tokenPrices;
  }

  get calls(): number {
    return this.#calls;
  }

  get remainingCalls(): number {
    return Math.max(0, this.#operational.maximumCalls - this.#calls);
  }

  get circuitOpen(): boolean {
    return this.#circuitOpen;
  }

  async create(
    request: Parameters<OpenAIResponsesClient['create']>[0],
    context?: Parameters<OpenAIResponsesClient['create']>[1],
  ): Promise<unknown> {
    let lastError: unknown;
    const startedAt = performance.now();
    let attempts = 0;
    for (
      let attempt = 1;
      attempt <= this.#configuration.maxAttempts;
      attempt += 1
    ) {
      if (isAborted(context?.signal)) throw context?.signal?.reason;
      this.#assertAvailable();
      this.#calls += 1;
      attempts += 1;
      try {
        const response = await this.#client.create(request, {
          signal: combineWithTimeout(
            context?.signal,
            this.#configuration.timeoutMs,
          ),
        });
        this.#consecutiveFailures = 0;
        this.#recordTelemetry(response, context?.route, attempts, startedAt);
        return response;
      } catch (cause) {
        if (isAborted(context?.signal)) throw context?.signal?.reason;
        lastError = cause;
        if (!isRetryableOpenAIError(cause)) {
          this.#recordTelemetry(undefined, context?.route, attempts, startedAt);
          throw cause;
        }
        this.#consecutiveFailures += 1;
        if (
          this.#consecutiveFailures >= this.#operational.circuitFailureThreshold
        ) {
          this.#circuitOpen = true;
          this.#recordTelemetry(undefined, context?.route, attempts, startedAt);
          throw new OpenAIOperationalError(
            'openai_circuit_open',
            `OpenAI circuit opened after ${this.#consecutiveFailures} consecutive failures`,
            { cause },
          );
        }
        if (attempt < this.#configuration.maxAttempts) {
          await this.#operational.sleep(
            backoffDelay(
              attempt,
              this.#operational.backoffBaseMs,
              this.#operational.backoffMaximumMs,
            ),
            context?.signal,
          );
        }
      }
    }
    this.#recordTelemetry(undefined, context?.route, attempts, startedAt);
    throw lastError;
  }

  #recordTelemetry(
    response: unknown,
    route: OpenAIRoute | undefined,
    attempts: number,
    startedAt: number,
  ): void {
    if (this.#telemetry === undefined || route === undefined) return;
    const sanitized = readSanitizedResponseTelemetry(response);
    const estimatedCostUsd = estimateOpenAICost(
      sanitized.tokens,
      this.#tokenPrices,
    );
    try {
      this.#telemetry.record({
        version: '0.1',
        ...sanitized,
        model: this.#configuration.model,
        latencyMs: Math.max(0, Math.round(performance.now() - startedAt)),
        attempts,
        route,
        ...(estimatedCostUsd === undefined ? {} : { estimatedCostUsd }),
        outcome: response === undefined ? 'failed' : 'completed',
      });
    } catch {
      // Telemetry is best-effort and must never change an audit conclusion.
    }
  }

  #assertAvailable(): void {
    if (this.#circuitOpen) {
      throw new OpenAIOperationalError(
        'openai_circuit_open',
        'OpenAI circuit is open for this run',
      );
    }
    if (this.#calls >= this.#operational.maximumCalls) {
      throw new OpenAIOperationalError(
        'openai_call_budget_exhausted',
        `OpenAI call budget of ${this.#operational.maximumCalls} was exhausted`,
      );
    }
  }
}

export interface OpenAIOperationalLimits {
  readonly maximumCalls?: number;
  readonly circuitFailureThreshold?: number;
  readonly backoffBaseMs?: number;
  readonly backoffMaximumMs?: number;
  readonly sleep?: (
    milliseconds: number,
    signal?: AbortSignal,
  ) => Promise<void>;
  readonly telemetry?: OpenAITelemetrySink;
  readonly tokenPrices?: OpenAITokenPrices;
}

export type OpenAIOperationalErrorCode =
  'openai_call_budget_exhausted' | 'openai_circuit_open';

export class OpenAIOperationalError extends Error {
  readonly code: OpenAIOperationalErrorCode;

  constructor(
    code: OpenAIOperationalErrorCode,
    message: string,
    options?: { readonly cause?: unknown },
  ) {
    super(message, options);
    this.name = 'OpenAIOperationalError';
    this.code = code;
  }
}

function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

function combineWithTimeout(
  signal: AbortSignal | undefined,
  timeoutMs: number,
): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  return signal === undefined ? timeout : AbortSignal.any([signal, timeout]);
}

function isRetryableOpenAIError(error: unknown): boolean {
  if (error instanceof OpenAIResponsesClientError) {
    const status = error.status;
    return (
      status === 408 ||
      status === 409 ||
      status === 429 ||
      (status !== undefined && status >= 500)
    );
  }
  if (error instanceof DOMException) {
    return error.name === 'AbortError' || error.name === 'TimeoutError';
  }
  return error instanceof TypeError;
}

function backoffDelay(attempt: number, base: number, maximum: number): number {
  return Math.min(maximum, base * 2 ** (attempt - 1));
}

function abortableSleep(
  milliseconds: number,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted === true) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, milliseconds);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function validateOperationalLimits(
  limits: Required<
    Pick<
      OpenAIOperationalLimits,
      | 'maximumCalls'
      | 'circuitFailureThreshold'
      | 'backoffBaseMs'
      | 'backoffMaximumMs'
      | 'sleep'
    >
  >,
): void {
  for (const [name, value] of Object.entries(limits)) {
    if (name === 'sleep') continue;
    if (!Number.isSafeInteger(value) || (value as number) < 1) {
      throw new RangeError(`${name} must be a positive integer`);
    }
  }
  if (limits.backoffBaseMs > limits.backoffMaximumMs) {
    throw new RangeError('backoffBaseMs must not exceed backoffMaximumMs');
  }
}

function validateTokenPrices(prices: OpenAITokenPrices | undefined): void {
  for (const price of Object.values(prices ?? {})) {
    if (typeof price !== 'number' || !Number.isFinite(price) || price < 0) {
      throw new RangeError('OpenAI token prices must be non-negative numbers');
    }
  }
}

function parseInteger(
  value: string | undefined,
  defaultValue: number,
  minimum: number,
  maximum: number,
  label: string,
): number {
  if (value === undefined) return defaultValue;
  if (!/^\d+$/.test(value)) {
    throw new AIConfigurationError(`${label} must be an integer`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new AIConfigurationError(
      `${label} must be between ${minimum} and ${maximum}`,
    );
  }
  return parsed;
}
