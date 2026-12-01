import { randomUUID } from 'node:crypto';

import { Ajv2020 } from 'ajv/dist/2020.js';

import evidenceSchema from './evidence.schema.json' with { type: 'json' };
import { EvidenceValidationError } from './errors.js';
import type { SerializedEvidenceRecord } from './serialized-types.js';
import { EVIDENCE_SCHEMA_VERSION, type EvidenceRecord } from './types.js';
import { formatAjvValidationErrors } from '../contracts/validation.js';

const ajv = new Ajv2020({ allErrors: true, strict: true });
ajv.addFormat('date-time-utc', {
  type: 'string',
  validate: isIsoUtcTimestamp,
});
const validateEvidence = ajv.compile<SerializedEvidenceRecord>(evidenceSchema);

export function createEvidenceId(): string {
  return `evidence_${randomUUID()}`;
}

export function parseEvidence(value: unknown): EvidenceRecord {
  if (!validateEvidence(value)) {
    throw new EvidenceValidationError(
      'Evidence does not match schema version 0.1',
      formatAjvValidationErrors(validateEvidence.errors ?? []),
    );
  }

  return normalizeEvidence(value);
}

export function serializeEvidence(
  evidence: EvidenceRecord,
): SerializedEvidenceRecord {
  const serialized: SerializedEvidenceRecord = {
    schema_version: evidence.schemaVersion,
    id: evidence.id,
    kind: evidence.kind,
    source: evidence.source,
    captured_at: evidence.capturedAt,
    run_id: evidence.runId,
    test_id: evidence.testId,
    page: {
      id: evidence.page.id,
      url: evidence.page.url,
      journey_stage: evidence.page.journeyStage,
      ...(evidence.page.state === undefined
        ? {}
        : { state: evidence.page.state }),
    },
    action: evidence.action,
    ...(evidence.transition === undefined
      ? {}
      : {
          transition: {
            id: evidence.transition.id,
            sequence: evidence.transition.sequence,
            from_stage: evidence.transition.fromStage,
            to_stage: evidence.transition.toStage,
          },
        }),
    ...(evidence.categories === undefined
      ? {}
      : { categories: evidence.categories }),
    artifacts: evidence.artifacts.map((artifact) => ({
      id: artifact.id,
      kind: artifact.kind,
      path: artifact.path,
      media_type: artifact.mediaType,
      ...(artifact.sha256 === undefined ? {} : { sha256: artifact.sha256 }),
      ...(artifact.bytes === undefined ? {} : { bytes: artifact.bytes }),
    })),
    ...(evidence.inlineData === undefined
      ? {}
      : { inline_data: evidence.inlineData }),
    redaction:
      evidence.redaction.status === 'not_required'
        ? evidence.redaction
        : {
            status: evidence.redaction.status,
            removed_fields: evidence.redaction.removedFields,
          },
  };

  if (!validateEvidence(serialized)) {
    throw new EvidenceValidationError(
      'Evidence cannot be serialized because it violates schema version 0.1',
      formatAjvValidationErrors(validateEvidence.errors ?? []),
    );
  }

  return serialized;
}

function normalizeEvidence(evidence: SerializedEvidenceRecord): EvidenceRecord {
  return {
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    id: evidence.id,
    kind: evidence.kind,
    source: evidence.source,
    capturedAt: evidence.captured_at,
    runId: evidence.run_id,
    testId: evidence.test_id,
    page: {
      id: evidence.page.id,
      url: evidence.page.url,
      journeyStage: evidence.page.journey_stage,
      ...(evidence.page.state === undefined
        ? {}
        : { state: evidence.page.state }),
    },
    action: evidence.action,
    ...(evidence.transition === undefined
      ? {}
      : {
          transition: {
            id: evidence.transition.id,
            sequence: evidence.transition.sequence,
            fromStage: evidence.transition.from_stage,
            toStage: evidence.transition.to_stage,
          },
        }),
    ...(evidence.categories === undefined
      ? {}
      : { categories: evidence.categories }),
    artifacts: evidence.artifacts.map((artifact) => ({
      id: artifact.id,
      kind: artifact.kind,
      path: artifact.path,
      mediaType: artifact.media_type,
      ...(artifact.sha256 === undefined ? {} : { sha256: artifact.sha256 }),
      ...(artifact.bytes === undefined ? {} : { bytes: artifact.bytes }),
    })),
    ...(evidence.inline_data === undefined
      ? {}
      : { inlineData: evidence.inline_data }),
    redaction:
      evidence.redaction.status === 'not_required'
        ? evidence.redaction
        : {
            status: evidence.redaction.status,
            removedFields: evidence.redaction.removed_fields,
          },
  };
}

function isIsoUtcTimestamp(value: string): boolean {
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?Z$/.exec(
      value,
    );
  if (match === null) return false;

  const [, year, month, day, hour, minute, second] = match;
  const date = new Date(0);
  date.setUTCFullYear(Number(year), Number(month) - 1, Number(day));
  date.setUTCHours(Number(hour), Number(minute), Number(second), 0);

  return (
    date.getUTCFullYear() === Number(year) &&
    date.getUTCMonth() === Number(month) - 1 &&
    date.getUTCDate() === Number(day) &&
    date.getUTCHours() === Number(hour) &&
    date.getUTCMinutes() === Number(minute) &&
    date.getUTCSeconds() === Number(second)
  );
}
