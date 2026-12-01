import type { EvidenceRecord } from '../evidence/index.js';
import {
  createFindingId,
  createTechnicalRecommendation,
  deriveFindingStatus,
  formatTechnicalRecommendation,
  serializeFinding,
  type FindingRecord,
} from '../findings/index.js';
import type {
  AuditTestDefinition,
  ProtocolDefinition,
} from '../protocol/index.js';
import { calculateFinalPriority } from '../priority/index.js';
import { createRuleScientificProvenance } from './finding-provenance.js';

export function convertKeyboardJourneyFailureToFinding(input: {
  readonly protocol: ProtocolDefinition;
  readonly test: AuditTestDefinition;
  readonly evidence: EvidenceRecord;
  readonly transition: string;
  readonly failures: readonly string[];
  readonly disposition?:
    'confirmed_behavioral' | 'environment_blocked' | 'requires_human_review';
  readonly createId?: () => string;
}): FindingRecord | undefined {
  if (input.failures.length === 0) return undefined;
  const environmentBlocked = input.disposition === 'environment_blocked';
  const requiresReview = input.disposition === 'requires_human_review';
  const technicalImpact = environmentBlocked
    ? ('minor' as const)
    : requiresReview
      ? ('moderate' as const)
      : ('serious' as const);
  const journeyImpact =
    environmentBlocked || requiresReview
      ? ('none' as const)
      : ('blocking' as const);
  const finding: FindingRecord = {
    schemaVersion: '0.1',
    id: (input.createId ?? createFindingId)(),
    title: environmentBlocked
      ? `Purchase journey transition could not be evaluated at ${input.transition}`
      : requiresReview
        ? `Purchase journey keyboard reachability requires review at ${input.transition}`
        : `Purchase journey is not keyboard operable at ${input.transition}`,
    scientificProvenance: createRuleScientificProvenance(
      input.protocol,
      input.test,
      ['2.1.1', '2.4.3'],
    ),
    finalPriority: calculateFinalPriority({
      technicalImpact,
      researchPriority: input.test.researchPriority,
      journeyImpact,
    }),
    technicalImpact,
    journeyImpact,
    status: requiresReview
      ? 'requires_human_review'
      : deriveFindingStatus(
          environmentBlocked
            ? { kind: 'environment_blocked' }
            : { kind: 'confirmed', evidence: 'behavioral' },
        ),
    confidence: environmentBlocked ? 0 : requiresReview ? 0.5 : 1,
    page: input.evidence.page,
    component: { name: `keyboard_journey_${input.transition}` },
    description: environmentBlocked
      ? 'The prerequisite journey state was not observed, so keyboard operability could not be evaluated.'
      : requiresReview
        ? 'The traversal budget ended before the target was reached, so keyboard operability needs an independent check in a stable page state.'
        : 'A required purchase transition could not be reached or completed using only keyboard input.',
    reproduction: {
      initialState: `Open ${input.evidence.page.url} with pointer input disabled.`,
      steps: [
        {
          sequence: 1,
          instruction: `Reach and operate ${input.transition} using only the recorded keyboard sequence.`,
        },
      ],
    },
    expected: environmentBlocked
      ? 'The prerequisite journey state is observed before evaluating keyboard operability.'
      : requiresReview
        ? 'The target remains stable long enough to determine keyboard reachability without inferring failure from a traversal limit.'
        : 'The required transition is reachable and operable with keyboard input alone.',
    observed: requiresReview
      ? `The keyboard traversal budget ended before a conclusion could be made. Checks requiring review: ${input.failures.join(', ')}.`
      : `Failed checks: ${input.failures.join(', ')}.`,
    evidenceIds: [input.evidence.id],
    recommendation: environmentBlocked
      ? 'Resolve or configure journey discovery, repeat the transition, and only classify keyboard operability after the target state is observed.'
      : requiresReview
        ? 'Repeat the transition in a stable state, record the focus cycle and DOM replacements, and only confirm a barrier when the target remains available but cannot be reached or operated.'
        : formatTechnicalRecommendation(
            createTechnicalRecommendation('keyboard_navigation'),
          ),
    detectors: [
      {
        type: 'deterministic_rule',
        name: 'keyboard-only-purchase-journey',
        version: '0.1.0',
      },
    ],
    ownership: { type: 'unknown' },
  };
  serializeFinding(finding);
  return finding;
}
