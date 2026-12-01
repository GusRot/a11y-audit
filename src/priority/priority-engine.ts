import {
  type FinalPriority,
  type FindingStatus,
  type JourneyImpact,
  type TechnicalImpact,
} from '../findings/types.js';
import { findingStatusRequiresHumanReview } from '../findings/status.js';
import type { ResearchPriority } from '../protocol/index.js';

export interface PriorityFactors {
  readonly researchPriority: ResearchPriority;
  readonly technicalImpact: TechnicalImpact;
  readonly journeyImpact: JourneyImpact;
}

export interface FindingPriorityFactors extends PriorityFactors {
  readonly confidence: number;
  readonly status: FindingStatus;
}

export interface FindingPriorityDecision {
  readonly finalPriority: FinalPriority;
  readonly status: FindingStatus;
  readonly requiresHumanReview: boolean;
}

export const DEFAULT_MINIMUM_FINDING_CONFIDENCE = 0.7;

export function calculateFinalPriority(
  factors: PriorityFactors,
): FinalPriority {
  if (factors.journeyImpact === 'blocking') return 'critical';
  if (
    factors.technicalImpact === 'critical' ||
    factors.journeyImpact === 'major' ||
    (factors.researchPriority === 'high' &&
      factors.technicalImpact === 'serious')
  ) {
    return 'high';
  }
  if (
    factors.technicalImpact === 'moderate' ||
    factors.journeyImpact === 'moderate' ||
    factors.researchPriority === 'medium'
  ) {
    return 'medium';
  }
  return 'low';
}

export function decideFindingPriority(
  factors: FindingPriorityFactors,
  options: { readonly minimumConfidence?: number } = {},
): FindingPriorityDecision {
  const minimumConfidence =
    options.minimumConfidence ?? DEFAULT_MINIMUM_FINDING_CONFIDENCE;
  validateConfidence('confidence', factors.confidence);
  validateConfidence('minimumConfidence', minimumConfidence);
  const requiresHumanReview =
    findingStatusRequiresHumanReview(factors.status) ||
    factors.confidence < minimumConfidence;
  return {
    finalPriority: calculateFinalPriority(factors),
    status: requiresHumanReview ? 'requires_human_review' : factors.status,
    requiresHumanReview,
  };
}

function validateConfidence(name: string, value: number): void {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new RangeError(`${name} must be between zero and one`);
  }
}
