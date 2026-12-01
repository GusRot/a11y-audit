import type { DynamicContentTestResult } from '../browser/index.js';
import type { EvidenceRecord } from '../evidence/index.js';
import {
  createFindingId,
  createTechnicalRecommendation,
  deriveFindingStatus,
  formatTechnicalRecommendation,
  serializeFinding,
  type FindingRecord,
} from '../findings/index.js';
import { redactSensitiveText } from '../privacy/index.js';
import type {
  AuditTestDefinition,
  ProtocolDefinition,
} from '../protocol/index.js';
import { calculateFinalPriority } from '../priority/index.js';
import { createRuleScientificProvenance } from './finding-provenance.js';

export function convertDynamicContentFailureToFinding(input: {
  readonly protocol: ProtocolDefinition;
  readonly test: AuditTestDefinition;
  readonly results: DynamicContentTestResult;
  readonly evidence: EvidenceRecord;
  readonly createId?: () => string;
}): FindingRecord | undefined {
  if (!input.results.changed || input.results.communicated) return undefined;
  const technicalImpact = 'serious' as const;
  const finding: FindingRecord = {
    schemaVersion: '0.1',
    id: (input.createId ?? createFindingId)(),
    title: 'Dynamic content changed without semantic communication',
    scientificProvenance: createRuleScientificProvenance(
      input.protocol,
      input.test,
      ['4.1.3'],
    ),
    finalPriority: calculateFinalPriority({
      technicalImpact,
      researchPriority: input.test.researchPriority,
      journeyImpact: 'none',
    }),
    technicalImpact,
    journeyImpact: 'none',
    status: deriveFindingStatus({
      kind: 'confirmed',
      evidence: 'behavioral',
    }),
    confidence: 1,
    page: input.evidence.page,
    component: {
      name: 'dynamic_content_communication',
      selector: redact(input.results.content),
    },
    description:
      'Observed content changed without a live region or deliberate focus transfer.',
    reproduction: {
      initialState: `Open ${input.evidence.page.url}.`,
      steps: [
        {
          sequence: 1,
          instruction: `Activate ${redact(input.results.trigger)}.`,
        },
      ],
    },
    expected:
      'Important dynamic content is communicated through a live region or deliberate focus transfer.',
    observed: `Content changed from "${redact(input.results.before.text)}" to "${redact(input.results.after.text)}" without semantic communication.`,
    evidenceIds: [input.evidence.id],
    recommendation: formatTechnicalRecommendation(
      createTechnicalRecommendation('dynamic_content'),
    ),
    detectors: [
      {
        type: 'deterministic_rule',
        name: 'dynamic-content-communication',
        version: '0.1.0',
      },
    ],
    ownership: { type: 'unknown' },
  };
  serializeFinding(finding);
  return finding;
}

function redact(value: string): string {
  return redactSensitiveText(value).value;
}
