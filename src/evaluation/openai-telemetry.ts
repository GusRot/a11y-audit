export const OPENAI_TELEMETRY_VERSION = '0.1' as const;

export type OpenAIRoute = 'evaluation' | 'journey_decision';

export interface OpenAITokenUsage {
  readonly input: number;
  readonly output: number;
  readonly total: number;
}

export interface OpenAITelemetryEvent {
  readonly version: typeof OPENAI_TELEMETRY_VERSION;
  readonly responseId?: string;
  readonly model: string;
  readonly latencyMs: number;
  readonly tokens?: OpenAITokenUsage;
  readonly attempts: number;
  readonly route: OpenAIRoute;
  readonly estimatedCostUsd?: number;
  readonly outcome: 'completed' | 'failed';
}

export interface OpenAITokenPrices {
  readonly inputPerMillion: number;
  readonly outputPerMillion: number;
}

export interface OpenAITelemetrySink {
  record(event: OpenAITelemetryEvent): void;
}

export class OpenAITelemetryCollector implements OpenAITelemetrySink {
  readonly #events: OpenAITelemetryEvent[] = [];

  record(event: OpenAITelemetryEvent): void {
    this.#events.push(structuredClone(event));
  }

  snapshot(): readonly OpenAITelemetryEvent[] {
    return structuredClone(this.#events);
  }
}

export function readSanitizedResponseTelemetry(value: unknown): {
  readonly responseId?: string;
  readonly tokens?: OpenAITokenUsage;
} {
  if (!isRecord(value)) return {};
  const responseId =
    typeof value.id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value.id)
      ? value.id
      : undefined;
  const usage = isRecord(value.usage) ? value.usage : undefined;
  const input = safeCount(usage?.input_tokens);
  const output = safeCount(usage?.output_tokens);
  const total = safeCount(usage?.total_tokens);
  const tokens =
    input === undefined || output === undefined
      ? undefined
      : { input, output, total: total ?? input + output };
  return {
    ...(responseId === undefined ? {} : { responseId }),
    ...(tokens === undefined ? {} : { tokens }),
  };
}

export function estimateOpenAICost(
  tokens: OpenAITokenUsage | undefined,
  prices: OpenAITokenPrices | undefined,
): number | undefined {
  if (tokens === undefined || prices === undefined) return undefined;
  return (
    (tokens.input * prices.inputPerMillion +
      tokens.output * prices.outputPerMillion) /
    1_000_000
  );
}

function safeCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
