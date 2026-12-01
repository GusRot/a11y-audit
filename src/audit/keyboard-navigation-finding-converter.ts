import type { KeyboardNavigationTestResult } from '../browser/index.js';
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

export function convertKeyboardNavigationFailureToFinding(input: {
  readonly protocol: ProtocolDefinition;
  readonly test: AuditTestDefinition;
  readonly results: KeyboardNavigationTestResult;
  readonly evidence: EvidenceRecord;
  readonly createId?: () => string;
}): FindingRecord | undefined {
  const failures: string[] = [];
  if (input.results.missingTargets.length > 0)
    failures.push('unreachable_targets');
  if (input.results.submenuOperations.some((item) => !item.operated)) {
    failures.push('submenu_not_keyboard_operable');
  }
  if (input.results.cycleDetected)
    failures.push('focus_cycle_without_progress');
  if (failures.length === 0) return undefined;
  const technicalImpact = 'serious' as const;
  const finding: FindingRecord = {
    schemaVersion: '0.1',
    id: (input.createId ?? createFindingId)(),
    title: `Main navigation keyboard test failed: ${failures.join(', ')}`,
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
      name: 'main_navigation_keyboard',
      selector: redact(input.results.navigation),
      role: 'navigation',
    },
    description:
      'The declared main navigation did not provide complete keyboard reachability and progress.',
    reproduction: {
      initialState: `Open ${input.evidence.page.url} and move focus to ${redact(input.results.start)}.`,
      steps: [
        {
          sequence: 1,
          instruction: `Navigate with Tab for at most ${input.results.steps.length} recorded steps.`,
        },
        {
          sequence: 2,
          instruction:
            'Activate declared submenu controls with Enter when encountered.',
        },
      ],
    },
    expected:
      'All declared navigation targets are reachable, submenu controls operate by keyboard, and focus continues making progress.',
    observed: `Failed deterministic checks: ${failures.join(', ')}. Missing targets: ${input.results.missingTargets.map(redact).join(', ') || 'none'}.`,
    evidenceIds: [input.evidence.id],
    recommendation: formatTechnicalRecommendation(
      createTechnicalRecommendation('keyboard_navigation'),
    ),
    detectors: [
      {
        type: 'deterministic_rule',
        name: 'main-navigation-keyboard',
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
