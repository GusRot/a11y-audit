import type { VisibleFocusTestResult } from '../browser/index.js';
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

export function convertContextualVisibleFocusEvaluationToFinding(input: {
  readonly protocol: ProtocolDefinition;
  readonly test: AuditTestDefinition;
  readonly results: VisibleFocusTestResult;
  readonly evidence: EvidenceRecord;
  readonly evaluation: RoutedEvaluation;
  readonly evaluator?: AccessibilityEvaluator;
  readonly createId?: () => string;
}): FindingRecord | undefined {
  const evaluated = input.evaluation.result;
  const draft = evaluated.finding;
  const requiresReview =
    input.evaluation.route === 'human_review' ||
    evaluated.result === 'inconclusive' ||
    evaluated.requiresHumanReview;
  const confirmedFailure =
    input.evaluation.route === 'evaluator' &&
    evaluated.result === 'fail' &&
    draft !== undefined;
  if (!requiresReview && !confirmedFailure) {
    return undefined;
  }
  const technicalImpact = requiresReview
    ? ('minor' as const)
    : ('serious' as const);
  const summary = requiresReview
    ? 'A visual change was detected after focus, but its perceptibility cannot be concluded deterministically from the available evidence.'
    : draft!.summary;
  const finding: FindingRecord = {
    schemaVersion: '0.1',
    id: (input.createId ?? createFindingId)(),
    title: requiresReview
      ? 'Focus indicator perceptibility requires review'
      : draft!.title,
    scientificProvenance: createRuleScientificProvenance(
      input.protocol,
      input.test,
      ['2.4.7'],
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
    status: deriveFindingStatus(
      requiresReview
        ? { kind: 'requires_human_review' }
        : { kind: 'confirmed', evidence: 'ai' },
    ),
    confidence: requiresReview ? 0 : evaluated.confidence,
    page: input.evidence.page,
    component: {
      name: 'visible_focus_perceptibility',
      selector: redact(input.results.target),
    },
    description: summary,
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
            'Move keyboard focus to the target and compare the before and after screenshots.',
        },
      ],
    },
    expected:
      'The focus indicator is visually perceptible, not merely different in computed styles.',
    observed: summary,
    evidenceIds:
      evaluated.evidenceIds.length > 0
        ? evaluated.evidenceIds
        : [input.evidence.id],
    recommendation: formatTechnicalRecommendation(
      createTechnicalRecommendation('focus_visible'),
    ),
    detectors:
      confirmedFailure && input.evaluator !== undefined
        ? [
            {
              type: 'ai' as const,
              name: input.evaluator.metadata.id,
              version: input.evaluator.metadata.version,
            },
          ]
        : [
            {
              type: 'deterministic_rule' as const,
              name: 'visible-focus-context-review',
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
