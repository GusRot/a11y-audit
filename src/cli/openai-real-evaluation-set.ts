import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  CLASSIFIED_EVALUATION_SET,
  CLASSIFIED_EVALUATION_SET_VERSION,
  ConfiguredOpenAIResponsesClient,
  FetchOpenAIResponsesClient,
  OpenAIAccessibilityEvaluator,
  OpenAITelemetryCollector,
  classifyOpenAIFailure,
  parseAIProviderConfiguration,
  requireOpenAIApiKey,
  runEvaluationBenchmark,
  type OpenAIResponsesClient,
} from '../evaluation/index.js';

export interface RealEvaluationSetArguments {
  readonly model: string;
  readonly output: string;
}

export async function runOpenAIRealEvaluationSet(options: {
  readonly arguments: readonly string[];
  readonly environment?: Readonly<Record<string, string | undefined>>;
  readonly client?: OpenAIResponsesClient;
}) {
  const environment = options.environment ?? process.env;
  if (environment['CI'] !== undefined) {
    throw new Error('The real OpenAI evaluation set is disabled in CI');
  }
  const { model } = parseRealEvaluationSetArguments(options.arguments);
  const configuration = parseAIProviderConfiguration({
    provider: 'openai',
    model,
    attempts: '1',
    timeout: '30000',
    maxOutputTokens: '1000',
  });
  if (configuration.provider !== 'openai') throw new Error('unreachable');
  const telemetry = new OpenAITelemetryCollector();
  const transport =
    options.client ??
    new FetchOpenAIResponsesClient({
      apiKey: requireOpenAIApiKey(environment),
    });
  const client = new ConfiguredOpenAIResponsesClient(transport, configuration, {
    maximumCalls: CLASSIFIED_EVALUATION_SET.length,
    circuitFailureThreshold: CLASSIFIED_EVALUATION_SET.length,
    telemetry,
  });
  const benchmark = await runEvaluationBenchmark(
    new OpenAIAccessibilityEvaluator({
      client,
      model,
      maxOutputTokens: configuration.maxOutputTokens,
    }),
    CLASSIFIED_EVALUATION_SET,
  );
  const events = telemetry.snapshot();
  const inputTokens = sum(events.map((event) => event.tokens?.input ?? 0));
  const outputTokens = sum(events.map((event) => event.tokens?.output ?? 0));
  const latencies = events.map((event) => event.latencyMs);

  return {
    version: '0.1' as const,
    evaluationSetVersion: CLASSIFIED_EVALUATION_SET_VERSION,
    provider: 'openai' as const,
    model,
    cases: benchmark.cases.map((scenario) => ({
      id: scenario.id,
      expectedResult: scenario.expectedResult,
      expectedHumanReview: scenario.expectedHumanReview,
      status: scenario.status,
      ...(scenario.actual === undefined
        ? {}
        : {
            actualResult: scenario.actual.result,
            actualHumanReview: scenario.actual.requiresHumanReview,
            confidence: scenario.actual.confidence,
            responseId: scenario.actual.assistedProvenance?.responseId,
          }),
      ...(scenario.error === undefined
        ? {}
        : { failureReason: classifyOpenAIFailure(scenario.error).reason }),
    })),
    metrics: benchmark.metrics,
    consumption: {
      calls: events.length,
      attempts: sum(events.map((event) => event.attempts)),
      tokens: {
        input: inputTokens,
        output: outputTokens,
        total: inputTokens + outputTokens,
      },
      latencyMs: {
        total: sum(latencies),
        average:
          latencies.length === 0 ? null : sum(latencies) / latencies.length,
        maximum: latencies.length === 0 ? null : Math.max(...latencies),
      },
    },
  };
}

export function parseRealEvaluationSetArguments(
  arguments_: readonly string[],
): RealEvaluationSetArguments {
  if (!arguments_.includes('--confirm-real-api')) {
    throw new Error(
      `Pass --confirm-real-api to authorize ${CLASSIFIED_EVALUATION_SET.length} real API calls`,
    );
  }
  const model = optionValue(arguments_, '--model');
  const output = optionValue(arguments_, '--output');
  const known = new Set([
    '--confirm-real-api',
    '--model',
    '--output',
    model,
    output,
  ]);
  if (
    model === undefined ||
    output === undefined ||
    model.startsWith('--') ||
    output.startsWith('--') ||
    arguments_.some((value) => !known.has(value))
  ) {
    throw new Error(
      'Usage: npm run test:openai:evaluation-set -- --model <model> --output <report.json> --confirm-real-api',
    );
  }
  return { model, output };
}

function optionValue(
  arguments_: readonly string[],
  option: string,
): string | undefined {
  const index = arguments_.indexOf(option);
  return index < 0 ? undefined : arguments_[index + 1];
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

async function main(): Promise<void> {
  try {
    const parsed = parseRealEvaluationSetArguments(process.argv.slice(2));
    const report = await runOpenAIRealEvaluationSet({
      arguments: process.argv.slice(2),
    });
    await mkdir(dirname(parsed.output), { recursive: true });
    await writeFile(parsed.output, `${JSON.stringify(report, null, 2)}\n`, {
      encoding: 'utf8',
      flag: 'wx',
    });
    process.stdout.write(
      `OpenAI evaluation report written to ${parsed.output}\n`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    process.stderr.write(`OpenAI evaluation set failed: ${message}\n`);
    process.exitCode = 1;
  }
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main();
}
