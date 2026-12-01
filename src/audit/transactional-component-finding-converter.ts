import type { TransactionalComponentsTestResult } from '../browser/index.js';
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

export function convertTransactionalComponentFailuresToFindings(input: {
  readonly protocol: ProtocolDefinition;
  readonly test: AuditTestDefinition;
  readonly results: TransactionalComponentsTestResult;
  readonly evidence: EvidenceRecord;
  readonly createId?: () => string;
}): readonly FindingRecord[] {
  return input.results.components
    .filter(
      (component) =>
        !component.reached ||
        !component.focusVisible ||
        !component.operated ||
        !component.accessibleStatePresent,
    )
    .map((component) => {
      const inconclusive = component.inconclusive === true;
      const failures = [
        ...(component.reached ? [] : ['not_keyboard_reachable']),
        ...(component.focusVisible ? [] : ['focus_not_visible']),
        ...(component.operated ? [] : ['not_keyboard_operable']),
        ...(component.accessibleStatePresent
          ? []
          : ['accessible_state_missing']),
      ];
      const technicalImpact = inconclusive
        ? ('moderate' as const)
        : ('serious' as const);
      const criteria =
        !component.reached || !component.operated
          ? ['2.1.1', '2.4.3']
          : !component.focusVisible
            ? ['2.4.7']
            : ['4.1.2'];
      const journeyImpact =
        component.kind === 'product_selector' || component.kind === 'quantity'
          ? ('major' as const)
          : ('moderate' as const);
      const finding: FindingRecord = {
        schemaVersion: '0.1',
        id: (input.createId ?? createFindingId)(),
        title: inconclusive
          ? `${component.kind} control reachability requires review`
          : `${component.kind} control failed transactional accessibility checks`,
        scientificProvenance: createRuleScientificProvenance(
          input.protocol,
          input.test,
          criteria,
        ),
        finalPriority: calculateFinalPriority({
          technicalImpact,
          researchPriority: input.test.researchPriority,
          journeyImpact,
        }),
        technicalImpact,
        journeyImpact,
        status: deriveFindingStatus(
          inconclusive
            ? { kind: 'requires_human_review' }
            : { kind: 'confirmed', evidence: 'behavioral' },
        ),
        confidence: inconclusive ? 0.5 : 1,
        page: input.evidence.page,
        component: { name: component.name },
        description: inconclusive
          ? 'The keyboard traversal budget ended before the transactional control was reached; this evidence does not establish a violation.'
          : 'A transactional control failed one or more keyboard, focus, or accessible-state checks.',
        reproduction: {
          initialState: `Open ${input.evidence.page.url}.`,
          steps: [
            {
              sequence: 1,
              instruction: inconclusive
                ? `In a stable page state, attempt to reach ${component.name} using Tab and Shift+Tab, recording the focus sequence and any cycle or DOM replacement.`
                : `Reach and operate ${component.name} using ${component.keys.join(', ') || 'the keyboard'}.`,
            },
          ],
        },
        expected:
          'The control is keyboard reachable and operable, exposes accessible state, and retains a visible focus indicator.',
        observed: inconclusive
          ? `The target was not reached before the traversal budget ended (${component.keys.length} recorded keys). Reachability requires an independent manual check in a stable page state.`
          : `Failed checks: ${failures.join(', ')}. Dynamic announcement observed: ${component.dynamicallyAnnounced}.`,
        evidenceIds: [input.evidence.id],
        recommendation: inconclusive
          ? 'Repeat the check manually in a stable state. Confirm that the same control remains visible and attached, record whether focus cycles, and classify a violation only if the control is present but cannot be reached or operated.'
          : formatTechnicalRecommendation(
              createTechnicalRecommendation('keyboard_navigation'),
            ),
        detectors: [
          {
            type: 'deterministic_rule',
            name: 'transactional-component-behavior',
            version: '0.1.0',
          },
        ],
        ownership: { type: 'unknown' },
      };
      serializeFinding(finding);
      return finding;
    });
}
