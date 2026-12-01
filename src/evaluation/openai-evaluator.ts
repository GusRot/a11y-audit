import {
  createEvaluatorSystemPrompt,
  EVALUATOR_SYSTEM_PROMPT_VERSION,
} from './system-prompt.js';
import { sanitizeEvidencePackForExternalProvider } from './evidence-pack.js';
import { assertOpenAIResponseCompleted } from './openai-failures.js';
import { DEFAULT_OPENAI_MAX_OUTPUT_TOKENS } from './openai-configuration.js';
import { parseEvaluationResult } from './serialization.js';
import { serializeEvaluationResult } from './serialization.js';
import { createOpenAIAssistedProvenance } from './openai-provenance.js';
import type {
  OpenAIJsonSchemaFormat,
  OpenAIResponsesClient,
  OpenAIResponsesRequest,
} from './openai-responses-client.js';
import type {
  AccessibilityEvaluator,
  EvaluationInput,
  EvaluationRequestContext,
  EvaluationResult,
  EvaluatorMetadata,
} from './types.js';

export const OPENAI_EVALUATOR_VERSION = '0.1' as const;

export const OPENAI_EVALUATION_RESPONSE_FORMAT: OpenAIJsonSchemaFormat = {
  type: 'json_schema',
  name: 'accessibility_evaluation_result_0_1',
  description: 'A bounded accessibility evaluation result.',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    required: [
      'schema_version',
      'result',
      'confidence',
      'finding',
      'evidence_ids',
      'requires_human_review',
    ],
    properties: {
      schema_version: { type: 'string', enum: ['0.1'] },
      result: { type: 'string', enum: ['pass', 'fail', 'inconclusive'] },
      confidence: { type: 'number', minimum: 0, maximum: 1 },
      finding: {
        anyOf: [
          {
            type: 'object',
            additionalProperties: false,
            required: ['title', 'summary', 'category', 'wcag'],
            properties: {
              title: { type: 'string' },
              summary: { type: 'string' },
              category: {
                type: 'string',
                enum: [
                  'keyboard_navigation',
                  'focus_visible',
                  'dynamic_content',
                  'color_contrast',
                  'semantic_labeling',
                ],
              },
              wcag: { type: 'array', items: { type: 'string' } },
            },
          },
          { type: 'null' },
        ],
      },
      evidence_ids: { type: 'array', items: { type: 'string' } },
      requires_human_review: { type: 'boolean' },
    },
  },
};

export interface OpenAIAccessibilityEvaluatorOptions {
  readonly client: OpenAIResponsesClient;
  readonly model: string;
  readonly maxOutputTokens?: number;
}

export class OpenAIEvaluatorResponseError extends Error {
  readonly code = 'openai_evaluator_response_invalid';

  constructor(message: string) {
    super(message);
    this.name = 'OpenAIEvaluatorResponseError';
  }
}

export class OpenAIAccessibilityEvaluator implements AccessibilityEvaluator {
  readonly metadata: EvaluatorMetadata = {
    id: 'openai-responses',
    version: OPENAI_EVALUATOR_VERSION,
  };
  readonly model: string;
  readonly maxOutputTokens: number;
  readonly #client: OpenAIResponsesClient;

  constructor(options: OpenAIAccessibilityEvaluatorOptions) {
    if (options.model.trim().length === 0) {
      throw new RangeError('OpenAI evaluator model must not be empty');
    }
    this.#client = options.client;
    this.model = options.model;
    this.maxOutputTokens =
      options.maxOutputTokens ?? DEFAULT_OPENAI_MAX_OUTPUT_TOKENS;
    if (
      !Number.isInteger(this.maxOutputTokens) ||
      this.maxOutputTokens < 64 ||
      this.maxOutputTokens > 16_384
    ) {
      throw new RangeError(
        'OpenAI evaluator max output tokens must be between 64 and 16384',
      );
    }
  }

  async evaluate(
    input: EvaluationInput,
    context?: EvaluationRequestContext,
  ): Promise<EvaluationResult> {
    const response = await this.#client.create(this.createRequest(input), {
      route: 'evaluation',
      ...(context?.signal === undefined ? {} : { signal: context.signal }),
    });
    assertOpenAIResponseCompleted(response);
    const output = extractOutputText(response);
    let parsed: unknown;
    try {
      parsed = JSON.parse(output);
    } catch {
      throw new OpenAIEvaluatorResponseError(
        'OpenAI evaluator output is not valid JSON',
      );
    }
    const result = parseEvaluationResult(
      normalizeStructuredEvaluationResult(parsed),
    );
    return {
      ...result,
      assistedProvenance: createOpenAIAssistedProvenance({
        response,
        model: this.model,
        prompt: {
          id: 'accessibility_evaluator',
          version: EVALUATOR_SYSTEM_PROMPT_VERSION,
        },
        input: { type: 'evidence_pack', id: input.id },
        evidenceIds: result.evidenceIds,
        validatedOutput: serializeEvaluationResult(result),
      }),
    };
  }

  createRequest(input: EvaluationInput): OpenAIResponsesRequest {
    const sanitized = sanitizeEvidencePackForExternalProvider(input);
    return {
      model: this.model,
      store: false,
      max_output_tokens: this.maxOutputTokens,
      text: { format: OPENAI_EVALUATION_RESPONSE_FORMAT },
      input: [
        {
          role: 'system',
          content: createEvaluatorSystemPrompt().content,
        },
        {
          role: 'user',
          content: JSON.stringify(serializeInput(sanitized)),
        },
      ],
    };
  }
}

function normalizeStructuredEvaluationResult(value: unknown): unknown {
  if (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    (value as Record<string, unknown>)['finding'] === null
  ) {
    const result = { ...(value as Record<string, unknown>) };
    delete result['finding'];
    return result;
  }
  return value;
}

function serializeInput(input: EvaluationInput): unknown {
  return {
    id: input.id,
    test: input.test,
    question: input.question,
    allowed_results: input.allowedResults,
    evidence: input.evidence.map((evidence) => ({
      id: evidence.id,
      kind: evidence.kind,
      page: evidence.page,
      action: evidence.action,
      ...(evidence.inlineData === undefined
        ? {}
        : { inline_data: evidence.inlineData }),
      artifacts: evidence.artifacts.map((artifact) => ({
        id: artifact.id,
        kind: artifact.kind,
        media_type: artifact.mediaType,
        encoding: typeof artifact.content === 'string' ? 'utf8' : 'base64',
        content:
          typeof artifact.content === 'string'
            ? artifact.content
            : Buffer.from(artifact.content).toString('base64'),
      })),
      truncated: evidence.truncated,
    })),
  };
}

function extractOutputText(value: unknown): string {
  if (typeof value !== 'object' || value === null) {
    throw new OpenAIEvaluatorResponseError(
      'OpenAI evaluator response must be an object',
    );
  }
  const response = value as Record<string, unknown>;
  if (
    typeof response['output_text'] === 'string' &&
    response['output_text'].trim().length > 0
  ) {
    return response['output_text'];
  }
  if (!Array.isArray(response['output'])) {
    throw new OpenAIEvaluatorResponseError(
      'OpenAI evaluator response has no output items',
    );
  }
  const parts: string[] = [];
  for (const item of response['output']) {
    if (typeof item !== 'object' || item === null) continue;
    const content = (item as Record<string, unknown>)['content'];
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      if (
        typeof part === 'object' &&
        part !== null &&
        (part as Record<string, unknown>)['type'] === 'output_text' &&
        typeof (part as Record<string, unknown>)['text'] === 'string'
      ) {
        parts.push((part as Record<string, unknown>)['text'] as string);
      }
    }
  }
  if (parts.length === 0) {
    throw new OpenAIEvaluatorResponseError(
      'OpenAI evaluator response contains no output text',
    );
  }
  return parts.join('');
}
