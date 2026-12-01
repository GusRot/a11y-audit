import { randomUUID } from 'node:crypto';

import { Ajv2020 } from 'ajv/dist/2020.js';

import findingSchema from './finding.schema.json' with { type: 'json' };
import { FindingValidationError } from './errors.js';
import type { SerializedFindingRecord } from './serialized-types.js';
import { FINDING_SCHEMA_VERSION, type FindingRecord } from './types.js';
import { assertStructuredReproduction } from './reproduction.js';
import { calculateFinalPriority } from '../priority/priority-engine.js';
import {
  normalizeScientificProvenance,
  serializeScientificProvenance,
} from '../research/provenance.js';
import {
  normalizeOpenAIAssistedProvenance,
  serializeOpenAIAssistedProvenance,
} from '../evaluation/openai-provenance.js';
import { formatAjvValidationErrors } from '../contracts/validation.js';

const ajv = new Ajv2020({ allErrors: true, strict: true });
const validateFinding = ajv.compile<SerializedFindingRecord>(findingSchema);

export function createFindingId(): string {
  return `finding_${randomUUID()}`;
}

export function parseFinding(value: unknown): FindingRecord {
  if (!validateFinding(value)) {
    throw new FindingValidationError(
      'Finding does not match schema version 0.1',
      formatAjvValidationErrors(validateFinding.errors ?? []),
    );
  }

  const finding = normalizeFinding(value);
  assertStructuredReproduction(finding);
  assertDeterministicPriority(finding);
  return finding;
}

export function serializeFinding(
  finding: FindingRecord,
): SerializedFindingRecord {
  assertStructuredReproduction(finding);
  assertDeterministicPriority(finding);
  const serialized: SerializedFindingRecord = {
    schema_version: finding.schemaVersion,
    id: finding.id,
    title: finding.title,
    scientific_provenance: serializeScientificProvenance(
      finding.scientificProvenance,
    ),
    ...(finding.assistedProvenance === undefined
      ? {}
      : {
          assisted_provenance: serializeOpenAIAssistedProvenance(
            finding.assistedProvenance,
          ),
        }),
    final_priority: finding.finalPriority,
    technical_impact: finding.technicalImpact,
    journey_impact: finding.journeyImpact,
    status: finding.status,
    confidence: finding.confidence,
    page: {
      id: finding.page.id,
      url: finding.page.url,
      journey_stage: finding.page.journeyStage,
      ...(finding.page.state === undefined
        ? {}
        : { state: finding.page.state }),
    },
    component: finding.component,
    ...(finding.occurrences === undefined
      ? {}
      : {
          occurrences: finding.occurrences.map((occurrence) => ({
            selector: occurrence.selector,
            html: occurrence.html,
            ...(occurrence.impact === undefined
              ? {}
              : { impact: occurrence.impact }),
            ...(occurrence.failureSummary === undefined
              ? {}
              : { failure_summary: occurrence.failureSummary }),
            ...(occurrence.page === undefined
              ? {}
              : {
                  page: {
                    id: occurrence.page.id,
                    url: occurrence.page.url,
                    journey_stage: occurrence.page.journeyStage,
                    ...(occurrence.page.state === undefined
                      ? {}
                      : { state: occurrence.page.state }),
                  },
                }),
            ...(occurrence.evidenceIds === undefined
              ? {}
              : { evidence_ids: occurrence.evidenceIds }),
          })),
        }),
    ...(finding.sourceFindingIds === undefined
      ? {}
      : { source_finding_ids: finding.sourceFindingIds }),
    description: finding.description,
    reproduction: {
      initial_state: finding.reproduction.initialState,
      steps: finding.reproduction.steps,
    },
    expected: finding.expected,
    observed: finding.observed,
    evidence_ids: finding.evidenceIds,
    recommendation: finding.recommendation,
    detectors: finding.detectors,
    ownership: finding.ownership,
  };

  if (!validateFinding(serialized)) {
    throw new FindingValidationError(
      'Finding cannot be serialized because it violates schema version 0.1',
      formatAjvValidationErrors(validateFinding.errors ?? []),
    );
  }

  return serialized;
}

function assertDeterministicPriority(finding: FindingRecord): void {
  const expected = calculateFinalPriority({
    researchPriority: finding.scientificProvenance.empiricalPriority,
    technicalImpact: finding.technicalImpact,
    journeyImpact: finding.journeyImpact,
  });
  if (finding.finalPriority !== expected) {
    throw new FindingValidationError(
      'Finding priority does not match the deterministic Priority Engine',
      [
        {
          path: '/final_priority',
          message: `must be ${expected} for the declared priority factors`,
        },
      ],
    );
  }
}

function normalizeFinding(finding: SerializedFindingRecord): FindingRecord {
  return {
    schemaVersion: FINDING_SCHEMA_VERSION,
    id: finding.id,
    title: finding.title,
    scientificProvenance: normalizeScientificProvenance(
      finding.scientific_provenance,
    ),
    ...(finding.assisted_provenance === undefined
      ? {}
      : {
          assistedProvenance: normalizeOpenAIAssistedProvenance(
            finding.assisted_provenance,
          ),
        }),
    finalPriority: finding.final_priority,
    technicalImpact: finding.technical_impact,
    journeyImpact: finding.journey_impact,
    status: finding.status,
    confidence: finding.confidence,
    page: {
      id: finding.page.id,
      url: finding.page.url,
      journeyStage: finding.page.journey_stage,
      ...(finding.page.state === undefined
        ? {}
        : { state: finding.page.state }),
    },
    component: finding.component,
    ...(finding.occurrences === undefined
      ? {}
      : {
          occurrences: finding.occurrences.map((occurrence) => ({
            selector: occurrence.selector,
            html: occurrence.html,
            ...(occurrence.impact === undefined
              ? {}
              : { impact: occurrence.impact }),
            ...(occurrence.failure_summary === undefined
              ? {}
              : { failureSummary: occurrence.failure_summary }),
            ...(occurrence.page === undefined
              ? {}
              : {
                  page: {
                    id: occurrence.page.id,
                    url: occurrence.page.url,
                    journeyStage: occurrence.page.journey_stage,
                    ...(occurrence.page.state === undefined
                      ? {}
                      : { state: occurrence.page.state }),
                  },
                }),
            ...(occurrence.evidence_ids === undefined
              ? {}
              : { evidenceIds: occurrence.evidence_ids }),
          })),
        }),
    ...(finding.source_finding_ids === undefined
      ? {}
      : { sourceFindingIds: finding.source_finding_ids }),
    description: finding.description,
    reproduction: {
      initialState: finding.reproduction.initial_state,
      steps: finding.reproduction.steps,
    },
    expected: finding.expected,
    observed: finding.observed,
    evidenceIds: finding.evidence_ids,
    recommendation: finding.recommendation,
    detectors: finding.detectors,
    ownership: finding.ownership,
  };
}
