import { Ajv2020 } from 'ajv/dist/2020.js';

import { formatAjvValidationErrors } from '../contracts/index.js';
import evaluationResultSchema from './evaluation-result.schema.json' with { type: 'json' };
import { EvaluationValidationError } from './errors.js';
import type { SerializedEvaluationResult } from './serialized-types.js';
import { EVALUATION_SCHEMA_VERSION, type EvaluationResult } from './types.js';

const ajv = new Ajv2020({ allErrors: true, strict: true });
const validateResult = ajv.compile<SerializedEvaluationResult>(
  evaluationResultSchema,
);

export function parseEvaluationResult(value: unknown): EvaluationResult {
  if (!validateResult(value)) {
    throw new EvaluationValidationError(
      'Evaluator response does not match schema version 0.1',
      formatAjvValidationErrors(validateResult.errors ?? []),
    );
  }
  return normalize(value);
}

export function serializeEvaluationResult(
  result: EvaluationResult,
): SerializedEvaluationResult {
  const serialized: SerializedEvaluationResult = {
    schema_version: result.schemaVersion,
    result: result.result,
    confidence: result.confidence,
    ...(result.finding === undefined ? {} : { finding: result.finding }),
    evidence_ids: result.evidenceIds,
    requires_human_review: result.requiresHumanReview,
  };
  if (!validateResult(serialized)) {
    throw new EvaluationValidationError(
      'Evaluation result cannot be serialized because it violates schema version 0.1',
      formatAjvValidationErrors(validateResult.errors ?? []),
    );
  }
  return serialized;
}

function normalize(value: SerializedEvaluationResult): EvaluationResult {
  return {
    schemaVersion: EVALUATION_SCHEMA_VERSION,
    result: value.result,
    confidence: value.confidence,
    ...(value.finding === undefined ? {} : { finding: value.finding }),
    evidenceIds: value.evidence_ids,
    requiresHumanReview: value.requires_human_review,
  };
}
