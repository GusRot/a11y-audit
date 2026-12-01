import { createHash } from 'node:crypto';

import { readSanitizedResponseTelemetry } from './openai-telemetry.js';

export const OPENAI_PROVENANCE_VERSION = '0.1' as const;

export interface OpenAIAssistedProvenance {
  readonly version: typeof OPENAI_PROVENANCE_VERSION;
  readonly provider: 'openai';
  readonly model: string;
  readonly responseId?: string;
  readonly prompt: {
    readonly id: 'accessibility_evaluator' | 'journey_decision';
    readonly version: string;
  };
  readonly input: {
    readonly type: 'evidence_pack' | 'journey_candidate_set';
    readonly id: string;
  };
  readonly evidenceIds: readonly string[];
  readonly validatedOutputSha256: string;
}

export interface SerializedOpenAIAssistedProvenance {
  readonly version: '0.1';
  readonly provider: 'openai';
  readonly model: string;
  readonly response_id?: string;
  readonly prompt: OpenAIAssistedProvenance['prompt'];
  readonly input: OpenAIAssistedProvenance['input'];
  readonly evidence_ids: readonly string[];
  readonly validated_output_sha256: string;
}

export function serializeOpenAIAssistedProvenance(
  value: OpenAIAssistedProvenance,
): SerializedOpenAIAssistedProvenance {
  return {
    version: value.version,
    provider: value.provider,
    model: value.model,
    ...(value.responseId === undefined
      ? {}
      : { response_id: value.responseId }),
    prompt: value.prompt,
    input: value.input,
    evidence_ids: value.evidenceIds,
    validated_output_sha256: value.validatedOutputSha256,
  };
}

export function normalizeOpenAIAssistedProvenance(
  value: SerializedOpenAIAssistedProvenance,
): OpenAIAssistedProvenance {
  return {
    version: value.version,
    provider: value.provider,
    model: value.model,
    ...(value.response_id === undefined
      ? {}
      : { responseId: value.response_id }),
    prompt: value.prompt,
    input: value.input,
    evidenceIds: value.evidence_ids,
    validatedOutputSha256: value.validated_output_sha256,
  };
}

export function createOpenAIAssistedProvenance(input: {
  readonly response: unknown;
  readonly model: string;
  readonly prompt: OpenAIAssistedProvenance['prompt'];
  readonly input: OpenAIAssistedProvenance['input'];
  readonly evidenceIds: readonly string[];
  readonly validatedOutput: unknown;
}): OpenAIAssistedProvenance {
  const responseId = readSanitizedResponseTelemetry(input.response).responseId;
  return {
    version: OPENAI_PROVENANCE_VERSION,
    provider: 'openai',
    model: input.model,
    ...(responseId === undefined ? {} : { responseId }),
    prompt: input.prompt,
    input: input.input,
    evidenceIds: [...new Set(input.evidenceIds)].sort(),
    validatedOutputSha256: sha256(stableJson(input.validatedOutput)),
  };
}

export function createJourneyCandidateSetId(value: unknown): string {
  return `sha256:${sha256(stableJson(value))}`;
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function stableJson(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, child]) => [key, sortValue(child)]),
  );
}
