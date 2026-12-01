import { pathToFileURL } from 'node:url';

import {
  ConfiguredOpenAIResponsesClient,
  FetchOpenAIResponsesClient,
  OpenAIAccessibilityEvaluator,
  OpenAITelemetryCollector,
  parseAIProviderConfiguration,
  requireOpenAIApiKey,
  type EvaluationInput,
  type OpenAIResponsesClient,
} from '../evaluation/index.js';
import { OpenAIJourneyDecisionProvider } from '../journey/index.js';

export interface OpenAIRealSmokeSummary {
  readonly evaluation: {
    readonly result: string;
    readonly confidence: number;
    readonly requiresHumanReview: boolean;
    readonly responseId?: string;
  };
  readonly journeyDecision: {
    readonly candidateId: string;
    readonly confidence: number;
    readonly responseId?: string;
  };
  readonly telemetry: ReturnType<OpenAITelemetryCollector['snapshot']>;
}

export async function runOpenAIRealSmoke(options: {
  readonly arguments: readonly string[];
  readonly environment?: Readonly<Record<string, string | undefined>>;
  readonly client?: OpenAIResponsesClient;
}): Promise<OpenAIRealSmokeSummary> {
  const environment = options.environment ?? process.env;
  if (environment['CI'] !== undefined) {
    throw new Error('The real OpenAI smoke test is disabled in CI');
  }
  const model = parseArguments(options.arguments);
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
    maximumCalls: 2,
    circuitFailureThreshold: 2,
    telemetry,
  });

  const evaluation = await new OpenAIAccessibilityEvaluator({
    client,
    model,
    maxOutputTokens: configuration.maxOutputTokens,
  }).evaluate(EVALUATION_INPUT);
  const journeyDecision = await new OpenAIJourneyDecisionProvider({
    client,
    model,
    maxOutputTokens: configuration.maxOutputTokens,
  }).choose(JOURNEY_CONTEXT);

  return {
    evaluation: {
      result: evaluation.result,
      confidence: evaluation.confidence,
      requiresHumanReview: evaluation.requiresHumanReview,
      ...(evaluation.assistedProvenance?.responseId === undefined
        ? {}
        : { responseId: evaluation.assistedProvenance.responseId }),
    },
    journeyDecision: {
      candidateId: journeyDecision.candidateId,
      confidence: journeyDecision.confidence,
      ...(journeyDecision.assistedProvenance?.responseId === undefined
        ? {}
        : { responseId: journeyDecision.assistedProvenance.responseId }),
    },
    telemetry: telemetry.snapshot(),
  };
}

export function parseArguments(arguments_: readonly string[]): string {
  if (!arguments_.includes('--confirm-real-api')) {
    throw new Error('Pass --confirm-real-api to authorize two real API calls');
  }
  const modelIndex = arguments_.indexOf('--model');
  const model = modelIndex < 0 ? undefined : arguments_[modelIndex + 1];
  const known = new Set(['--confirm-real-api', '--model', model]);
  if (
    model === undefined ||
    model.startsWith('--') ||
    arguments_.some((value) => !known.has(value))
  ) {
    throw new Error(
      'Usage: npm run test:openai:real -- --model <model> --confirm-real-api',
    );
  }
  return model;
}

const EVALUATION_INPUT: EvaluationInput = {
  id: 'openai_real_smoke_evidence_pack',
  evidencePack: { version: '0.1', redaction: 'applied' },
  test: {
    id: 'openai_real_smoke_evaluation',
    objective: 'Evaluate whether the supplied focus sequence reaches checkout.',
    category: 'keyboard_navigation',
    wcag: ['2.1.1'],
  },
  question:
    'Does the supplied evidence establish that keyboard focus reaches the checkout link?',
  allowedResults: ['pass', 'fail', 'inconclusive'],
  evidence: [
    {
      id: 'openai_real_smoke_focus_sequence',
      kind: 'focus_sequence',
      page: { url: 'https://example.test/cart', journeyStage: 'cart' },
      action: { sequence: 1, type: 'press_repeatedly' },
      inlineData: {
        steps: [
          { sequence: 1, role: 'button', accessible_name: 'Update cart' },
          { sequence: 2, role: 'link', accessible_name: 'Checkout' },
        ],
        checkout_reached: true,
      },
      artifacts: [],
      truncated: false,
    },
  ],
};

const JOURNEY_CONTEXT = {
  currentUrl: 'https://example.test/',
  targetState: 'product_listing',
  candidates: [
    {
      id: 'local_category_candidate',
      targetState: 'product_listing',
      kind: 'link',
      accessibleName: 'Shop products',
      url: 'https://example.test/products',
      confidence: 0.72,
      strategy: 'accessible_semantics',
      signals: ['same-origin', 'navigation-landmark'],
    },
  ],
} as const;

async function main(): Promise<void> {
  try {
    const summary = await runOpenAIRealSmoke({
      arguments: process.argv.slice(2),
    });
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    process.stderr.write(`OpenAI real smoke test failed: ${message}\n`);
    process.exitCode = 1;
  }
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main();
}
