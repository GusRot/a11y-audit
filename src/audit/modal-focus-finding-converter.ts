import type { ModalFocusTestResult } from '../browser/modal-focus-tester.js';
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

export function convertModalFocusFailureToFinding(input: {
  readonly protocol: ProtocolDefinition;
  readonly test: AuditTestDefinition;
  readonly results: ModalFocusTestResult;
  readonly evidence: EvidenceRecord;
  readonly createId?: () => string;
}): FindingRecord | undefined {
  const failedChecks = modalFocusFailures(input.results);
  if (failedChecks.length === 0) return undefined;
  const technicalImpact = 'serious' as const;
  const finding: FindingRecord = {
    schemaVersion: '0.1',
    id: (input.createId ?? createFindingId)(),
    title: `Modal focus management failed: ${failedChecks.join(', ')}`,
    scientificProvenance: createRuleScientificProvenance(
      input.protocol,
      input.test,
      ['2.1.1', '2.4.3'],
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
      name: 'modal_focus_management',
      selector: redact(input.results.modal),
      ...(input.results.modalSnapshot.role === undefined
        ? {}
        : { role: input.results.modalSnapshot.role }),
    },
    description:
      'The declared modal did not preserve the expected keyboard focus lifecycle.',
    reproduction: {
      initialState: `Open ${input.evidence.page.url} with the modal closed.`,
      steps: [
        {
          sequence: 1,
          instruction: `Activate ${redact(input.results.trigger)}.`,
        },
        {
          sequence: 2,
          instruction:
            'Observe initial focus and navigate through the modal with Tab.',
        },
        {
          sequence: 3,
          instruction: `Activate ${redact(input.results.close)}.`,
        },
      ],
    },
    expected:
      'Focus moves inside the modal, remains contained while it is open, and returns to its trigger after closing.',
    observed: `Failed deterministic checks: ${failedChecks.join(', ')}. Reproduced in ${(input.results.reproductionRate * 100).toFixed(0)}% of ${input.results.repetitions} attempt(s).`,
    evidenceIds: [input.evidence.id],
    recommendation: formatTechnicalRecommendation(
      createTechnicalRecommendation('keyboard_navigation'),
    ),
    detectors: [
      {
        type: 'deterministic_rule',
        name: 'modal-focus-management',
        version: '0.1.0',
      },
    ],
    ownership: { type: 'unknown' },
  };
  serializeFinding(finding);
  return finding;
}

function modalFocusFailures(results: ModalFocusTestResult): readonly string[] {
  const failures: string[] = [];
  if (!results.assertions.initialFocusInside) failures.push('initial_focus');
  if (!results.assertions.focusContained) failures.push('focus_containment');
  if (!results.assertions.focusRestored) failures.push('focus_restoration');
  return failures;
}

function redact(value: string): string {
  return redactSensitiveText(value).value;
}
