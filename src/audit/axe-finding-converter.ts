import type { AxeResults, NodeResult, Result } from 'axe-core';

import type { EvidenceRecord } from '../evidence/index.js';
import {
  createFindingId,
  assertActionableGuidance,
  deriveFindingStatus,
  formatCount,
  resolveFindingGuidance,
  serializeFinding,
  type FindingOccurrence,
  type FindingRecord,
  type TechnicalImpact,
} from '../findings/index.js';
import { redactSensitiveText } from '../privacy/index.js';
import type {
  AuditTestDefinition,
  ProtocolDefinition,
} from '../protocol/types.js';
import { calculateFinalPriority } from '../priority/index.js';
import {
  createRuleScientificProvenance,
  extractAxeWcagCriteria,
} from './finding-provenance.js';
import {
  classifyAxeNodeOwnership,
  type FrameOwnershipContext,
} from './ownership.js';

export interface AxeFindingConversionInput {
  readonly protocol: ProtocolDefinition;
  readonly test: AuditTestDefinition;
  readonly results: AxeResults;
  readonly evidence: EvidenceRecord;
  readonly ownershipContexts?: readonly FrameOwnershipContext[];
  readonly createId?: () => string;
}

export function convertAxeViolationsToFindings(
  input: AxeFindingConversionInput,
): readonly FindingRecord[] {
  const createId = input.createId ?? createFindingId;
  return input.results.violations.flatMap((violation) => {
    const technicalImpact = normalizeImpact(violation.impact);
    const scientificProvenance = createRuleScientificProvenance(
      input.protocol,
      input.test,
      extractAxeWcagCriteria(violation.tags),
    );
    const groups = groupNodesByOwnership(
      violation.nodes,
      input.ownershipContexts ?? [],
    );
    return [...groups.entries()].map(([ownershipKey, nodes]) => {
      const ownership = JSON.parse(ownershipKey) as FindingRecord['ownership'];
      const occurrences = nodes.map((node) =>
        normalizeOccurrence(node, input.evidence),
      );
      const primarySelector = occurrences[0]?.selector;
      const guidance = resolveFindingGuidance({
        detector: 'axe',
        ruleId: violation.id,
        title: redact(violation.help),
        description: redact(violation.description),
        category: scientificProvenance.category,
        wcag: scientificProvenance.wcagCriteria,
        occurrenceCount: occurrences.length,
        ...(primarySelector === undefined ? {} : { selector: primarySelector }),
        ...(occurrences[0]?.html === undefined
          ? {}
          : { html: occurrences[0].html }),
        failureSummaries: occurrences.flatMap((occurrence) =>
          occurrence.failureSummary === undefined
            ? []
            : [occurrence.failureSummary],
        ),
        reference: violation.helpUrl,
      });
      assertActionableGuidance(guidance);
      const finding: FindingRecord = {
        schemaVersion: '0.1',
        id: createId(),
        title: redact(violation.help),
        scientificProvenance,
        finalPriority: calculateFinalPriority({
          technicalImpact,
          researchPriority: input.test.researchPriority,
          journeyImpact: 'none',
        }),
        technicalImpact,
        journeyImpact: 'none',
        status: deriveFindingStatus({
          kind: 'confirmed',
          evidence: 'automated',
        }),
        confidence: 1,
        page: input.evidence.page,
        component: {
          name: violation.id,
          ...(primarySelector === undefined
            ? {}
            : { selector: primarySelector }),
        },
        ...(occurrences.length === 0 ? {} : { occurrences }),
        description: `${redact(violation.description)} (${formatCount(occurrences.length, 'occurrence', 'occurrences')}).`,
        reproduction: {
          initialState: `Open ${input.evidence.page.url}.`,
          steps: [
            {
              sequence: 1,
              instruction: `Inspect ${primarySelector ?? 'the recorded elements'} in the recorded page state and reproduce axe rule ${violation.id}.`,
            },
          ],
        },
        expected: guidance.expected,
        observed: guidance.observed,
        evidenceIds: [input.evidence.id],
        recommendation: guidance.recommendation,
        detectors: [
          {
            type: 'axe',
            name: input.results.testEngine.name,
            version: input.results.testEngine.version,
          },
        ],
        ownership,
      };

      // Keep programmatic construction aligned with the public finding contract.
      serializeFinding(finding);
      return finding;
    });
  });
}

function groupNodesByOwnership(
  nodes: readonly NodeResult[],
  contexts: readonly FrameOwnershipContext[],
): ReadonlyMap<string, readonly NodeResult[]> {
  const groups = new Map<string, NodeResult[]>();
  for (const node of nodes) {
    const key = JSON.stringify(classifyAxeNodeOwnership(node, contexts));
    const group = groups.get(key) ?? [];
    group.push(node);
    groups.set(key, group);
  }
  return groups;
}

function normalizeOccurrence(
  node: NodeResult,
  evidence: EvidenceRecord,
): FindingOccurrence {
  return {
    selector: redact(formatTarget(node.target)),
    html: redact(node.html),
    ...(node.impact === null || node.impact === undefined
      ? {}
      : { impact: normalizeImpact(node.impact) }),
    ...(node.failureSummary === undefined
      ? {}
      : { failureSummary: redact(node.failureSummary) }),
    page: evidence.page,
    evidenceIds: [evidence.id],
  };
}

function formatTarget(target: NodeResult['target']): string {
  return target
    .map((segment) =>
      Array.isArray(segment) ? segment.join(' ') : String(segment),
    )
    .join(' -> ');
}

function normalizeImpact(impact: Result['impact']): TechnicalImpact {
  switch (impact) {
    case 'critical':
    case 'serious':
    case 'moderate':
    case 'minor':
      return impact;
    default:
      return 'moderate';
  }
}

function redact(value: string): string {
  return redactSensitiveText(value).value;
}
