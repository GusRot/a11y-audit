import type { DomRuleResults } from './dom-aria-rules.js';
import type { EvidenceRecord } from '../evidence/index.js';
import {
  createFindingId,
  assertActionableGuidance,
  deriveFindingStatus,
  formatCount,
  resolveFindingGuidance,
  serializeFinding,
  type FindingRecord,
} from '../findings/index.js';
import { redactSensitiveText } from '../privacy/index.js';
import type {
  AuditTestDefinition,
  ProtocolDefinition,
} from '../protocol/types.js';
import { calculateFinalPriority } from '../priority/index.js';
import { createRuleScientificProvenance } from './finding-provenance.js';

export function convertDomRuleViolationsToFindings(input: {
  readonly protocol: ProtocolDefinition;
  readonly test: AuditTestDefinition;
  readonly results: DomRuleResults;
  readonly evidence: EvidenceRecord;
  readonly createId?: () => string;
}): readonly FindingRecord[] {
  const createId = input.createId ?? createFindingId;
  return input.results.violations
    .filter((violation) =>
      violation.wcag.some((criterion) => input.test.wcag.includes(criterion)),
    )
    .map((violation) => {
      const scientificProvenance = createRuleScientificProvenance(
        input.protocol,
        input.test,
        violation.wcag,
      );
      const occurrences = violation.nodes.map((node) => ({
        selector: redact(node.selector),
        html: redact(node.html),
        impact: violation.impact,
        failureSummary: redact(node.failureSummary),
        page: input.evidence.page,
        evidenceIds: [input.evidence.id],
      }));
      const guidance = resolveFindingGuidance({
        detector: 'dom',
        ruleId: violation.id,
        title: violation.title,
        description: violation.description,
        category: scientificProvenance.category,
        wcag: scientificProvenance.wcagCriteria,
        occurrenceCount: occurrences.length,
        ...(occurrences[0] === undefined
          ? {}
          : {
              selector: occurrences[0].selector,
              html: occurrences[0].html,
            }),
        failureSummaries: occurrences.map(
          (occurrence) => occurrence.failureSummary,
        ),
        detectorRecommendation: violation.recommendation,
      });
      assertActionableGuidance(guidance);
      const finding: FindingRecord = {
        schemaVersion: '0.1',
        id: createId(),
        title: violation.title,
        scientificProvenance,
        finalPriority: calculateFinalPriority({
          technicalImpact: violation.impact,
          researchPriority: input.test.researchPriority,
          journeyImpact: 'none',
        }),
        technicalImpact: violation.impact,
        journeyImpact: 'none',
        status: deriveFindingStatus({
          kind: 'confirmed',
          evidence: 'automated',
        }),
        confidence: 1,
        page: input.evidence.page,
        component: {
          name: violation.id,
          ...(occurrences[0] === undefined
            ? {}
            : { selector: occurrences[0].selector }),
        },
        occurrences,
        description: `${violation.description} (${formatCount(occurrences.length, 'occurrence', 'occurrences')}).`,
        reproduction: {
          initialState: `Open ${input.evidence.page.url}.`,
          steps: [
            {
              sequence: 1,
              instruction: `Inspect ${occurrences[0]?.selector ?? 'the recorded elements'} in the recorded page state and reproduce deterministic rule ${violation.id}.`,
            },
          ],
        },
        expected: guidance.expected,
        observed: guidance.observed,
        evidenceIds: [input.evidence.id],
        recommendation: guidance.recommendation,
        detectors: [
          {
            type: 'deterministic_rule',
            name: input.results.engine.name,
            version: input.results.engine.version,
          },
        ],
        ownership: { type: 'unknown' },
      };
      serializeFinding(finding);
      return finding;
    });
}

function redact(value: string): string {
  return redactSensitiveText(value).value;
}
