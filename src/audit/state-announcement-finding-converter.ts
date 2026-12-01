import type {
  AddToCartTestResult,
  CheckoutStartTestResult,
} from '../browser/index.js';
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

interface FindingInput {
  readonly protocol: ProtocolDefinition;
  readonly test: AuditTestDefinition;
  readonly evidence: EvidenceRecord;
  readonly createId?: () => string;
}

export function convertAddToCartAnnouncementFailureToFinding(
  input: FindingInput & { readonly results: AddToCartTestResult },
): FindingRecord | undefined {
  if (
    !input.results.confirmed ||
    input.results.feedbackCommunicated ||
    (input.results.beforeUrl !== undefined &&
      input.results.afterUrl !== undefined &&
      input.results.beforeUrl !== input.results.afterUrl)
  ) {
    return undefined;
  }
  return createStateAnnouncementFinding(input, {
    title: 'Cart changed without an announced confirmation',
    component: 'add_to_cart_feedback',
    observed:
      'The cart state changed, but no changed feedback exposed live-region semantics.',
    instruction: 'Activate the configured add-to-cart control.',
  });
}

export function convertCheckoutStartAnnouncementFailureToFinding(
  input: FindingInput & { readonly results: CheckoutStartTestResult },
): FindingRecord | undefined {
  if (!input.results.reached || input.results.communicated) return undefined;
  return createStateAnnouncementFinding(input, {
    title: 'Checkout step appeared without semantic communication',
    component: 'checkout_step_communication',
    observed:
      'Checkout content became available without navigation, a live region, or focus moving into the new step.',
    instruction: 'Activate the configured checkout-start control.',
  });
}

function createStateAnnouncementFinding(
  input: FindingInput,
  detail: {
    readonly title: string;
    readonly component: string;
    readonly observed: string;
    readonly instruction: string;
  },
): FindingRecord {
  const technicalImpact = 'serious' as const;
  const finding: FindingRecord = {
    schemaVersion: '0.1',
    id: (input.createId ?? createFindingId)(),
    title: detail.title,
    scientificProvenance: createRuleScientificProvenance(
      input.protocol,
      input.test,
      ['4.1.3'],
    ),
    finalPriority: calculateFinalPriority({
      technicalImpact,
      researchPriority: input.test.researchPriority,
      journeyImpact: 'major',
    }),
    technicalImpact,
    journeyImpact: 'major',
    status: deriveFindingStatus({ kind: 'confirmed', evidence: 'behavioral' }),
    confidence: 1,
    page: input.evidence.page,
    component: { name: detail.component },
    description:
      'A relevant journey state changed without an observable announcement mechanism.',
    reproduction: {
      initialState: `Open ${input.evidence.page.url}.`,
      steps: [{ sequence: 1, instruction: detail.instruction }],
    },
    expected:
      'Relevant state changes are communicated by navigation, focus management, or an updated live region.',
    observed: detail.observed,
    evidenceIds: [input.evidence.id],
    recommendation: formatTechnicalRecommendation(
      createTechnicalRecommendation('dynamic_content'),
    ),
    detectors: [
      {
        type: 'deterministic_rule',
        name: 'relevant-state-announcement',
        version: '0.1.0',
      },
    ],
    ownership: { type: 'unknown' },
  };
  serializeFinding(finding);
  return finding;
}
