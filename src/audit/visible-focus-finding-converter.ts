import type { VisibleFocusTestResult } from '../browser/index.js';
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

export function convertVisibleFocusFailureToFinding(input: {
  readonly protocol: ProtocolDefinition;
  readonly test: AuditTestDefinition;
  readonly results: VisibleFocusTestResult;
  readonly evidence: EvidenceRecord;
  readonly createId?: () => string;
}): FindingRecord | undefined {
  if (input.results.indicatorDetected) return undefined;
  const insufficientColorContrast =
    input.results.colorOnlyContrast.applicable &&
    input.results.colorOnlyContrast.passes === false;
  const technicalImpact = 'serious' as const;
  const finding: FindingRecord = {
    schemaVersion: '0.1',
    id: (input.createId ?? createFindingId)(),
    title: insufficientColorContrast
      ? 'Focus indicator has insufficient state contrast'
      : 'Focused element has no observable visual indicator',
    scientificProvenance: createRuleScientificProvenance(
      input.protocol,
      input.test,
      ['2.4.7'],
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
      name: 'visible_focus_indicator',
      selector: redact(input.results.target),
    },
    description: insufficientColorContrast
      ? 'The only observed focus change was color-based and did not reach 3:1 contrast between states.'
      : 'Neither tracked computed styles nor the element screenshot changed when the declared element received focus.',
    reproduction: {
      initialState: `Open ${input.evidence.page.url} with focus away from the target.`,
      steps: [
        {
          sequence: 1,
          instruction: `Observe ${redact(input.results.target)} before focus.`,
        },
        {
          sequence: 2,
          instruction:
            'Move keyboard focus to the target and compare its visual state.',
        },
      ],
    },
    expected: 'The focused element exposes an observable visual style change.',
    observed: insufficientColorContrast
      ? `Maximum measured state contrast was ${input.results.colorOnlyContrast.maximumRatio?.toFixed(2) ?? 'unavailable'}:1.`
      : 'Outline, box shadow, border, foreground, background and rendered pixels remained unchanged.',
    evidenceIds: [input.evidence.id],
    recommendation: formatTechnicalRecommendation(
      createTechnicalRecommendation(input.test.category),
    ),
    detectors: [
      {
        type: 'deterministic_rule',
        name: 'visible-focus-style-change',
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
