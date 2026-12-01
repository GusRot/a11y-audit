import type { KeyboardNavigationTestResult } from '../browser/index.js';
import type { EvidenceRecord } from '../evidence/index.js';
import type {
  AccessibilityEvaluator,
  RoutedEvaluation,
} from '../evaluation/index.js';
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

export function convertContextualNavigationEvaluationToFinding(input: {
  readonly protocol: ProtocolDefinition;
  readonly test: AuditTestDefinition;
  readonly results: KeyboardNavigationTestResult;
  readonly evidence: EvidenceRecord;
  readonly evaluation: RoutedEvaluation;
  readonly evaluator: AccessibilityEvaluator;
  readonly createId?: () => string;
}): FindingRecord | undefined {
  const evaluated = input.evaluation.result;
  const draft = evaluated.finding;
  if (
    input.evaluation.route !== 'evaluator' ||
    evaluated.result !== 'fail' ||
    draft === undefined
  ) {
    return undefined;
  }
  const technicalImpact = 'serious' as const;
  const finding: FindingRecord = {
    schemaVersion: '0.1',
    id: (input.createId ?? createFindingId)(),
    title: draft.title,
    scientificProvenance: createRuleScientificProvenance(
      input.protocol,
      input.test,
      ['2.1.1', '2.4.3'],
    ),
    ...(evaluated.assistedProvenance === undefined
      ? {}
      : { assistedProvenance: evaluated.assistedProvenance }),
    finalPriority: calculateFinalPriority({
      technicalImpact,
      researchPriority: input.test.researchPriority,
      journeyImpact: 'none',
    }),
    technicalImpact,
    journeyImpact: 'none',
    status: deriveFindingStatus({ kind: 'confirmed', evidence: 'ai' }),
    confidence: evaluated.confidence,
    page: input.evidence.page,
    component: {
      name: 'main_navigation_keyboard_context',
      selector: redact(input.results.navigation),
      role: 'navigation',
    },
    description: draft.summary,
    reproduction: {
      initialState: `Open ${input.evidence.page.url} and move focus to ${redact(input.results.start)}.`,
      steps: [
        {
          sequence: 1,
          instruction: `Navigate with Tab through ${redact(input.results.navigation)}.`,
        },
        {
          sequence: 2,
          instruction:
            'Compare the recorded focus order with the visual and semantic menu hierarchy.',
        },
      ],
    },
    expected:
      'Keyboard focus progresses through the mega-menu in a logical order that preserves its hierarchy and context.',
    observed: draft.summary,
    evidenceIds: evaluated.evidenceIds,
    recommendation: formatTechnicalRecommendation(
      createTechnicalRecommendation('keyboard_navigation'),
    ),
    detectors: [
      {
        type: 'ai',
        name: input.evaluator.metadata.id,
        version: input.evaluator.metadata.version,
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
