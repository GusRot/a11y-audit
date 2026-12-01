import type { JourneyStage } from '../protocol/types.js';
import type { ScientificProvenance } from '../research/provenance.js';
import type { OpenAIAssistedProvenance } from '../evaluation/openai-provenance.js';

export const FINDING_SCHEMA_VERSION = '0.1' as const;

export const FINAL_PRIORITIES = ['critical', 'high', 'medium', 'low'] as const;
export type FinalPriority = (typeof FINAL_PRIORITIES)[number];

export const TECHNICAL_IMPACTS = [
  'critical',
  'serious',
  'moderate',
  'minor',
] as const;
export type TechnicalImpact = (typeof TECHNICAL_IMPACTS)[number];

export const JOURNEY_IMPACTS = [
  'blocking',
  'major',
  'moderate',
  'minor',
  'none',
] as const;
export type JourneyImpact = (typeof JOURNEY_IMPACTS)[number];

export const FINDING_STATUSES = [
  'confirmed_automated',
  'confirmed_behavioral',
  'ai_supported',
  'requires_human_review',
  'environment_blocked',
  'out_of_scope',
  'not_reproduced',
] as const;
export type FindingStatus = (typeof FINDING_STATUSES)[number];

export const OWNERSHIP_TYPES = [
  'first_party',
  'third_party',
  'unknown',
] as const;
export type OwnershipType = (typeof OWNERSHIP_TYPES)[number];

export const DETECTOR_TYPES = [
  'axe',
  'deterministic_rule',
  'ai',
  'human',
] as const;
export type DetectorType = (typeof DETECTOR_TYPES)[number];

export interface FindingRecord {
  readonly schemaVersion: typeof FINDING_SCHEMA_VERSION;
  readonly id: string;
  readonly title: string;
  readonly scientificProvenance: ScientificProvenance;
  readonly assistedProvenance?: OpenAIAssistedProvenance;
  readonly finalPriority: FinalPriority;
  readonly technicalImpact: TechnicalImpact;
  readonly journeyImpact: JourneyImpact;
  readonly status: FindingStatus;
  readonly confidence: number;
  readonly page: FindingPageReference;
  readonly component: FindingComponentReference;
  readonly occurrences?: readonly FindingOccurrence[];
  readonly sourceFindingIds?: readonly string[];
  readonly description: string;
  readonly reproduction: FindingReproduction;
  readonly expected: string;
  readonly observed: string;
  readonly evidenceIds: readonly string[];
  readonly recommendation: string;
  readonly detectors: readonly FindingDetector[];
  readonly ownership: FindingOwnership;
}

export interface FindingPageReference {
  readonly id: string;
  readonly url: string;
  readonly journeyStage: JourneyStage;
  readonly state?: string;
}

export interface FindingComponentReference {
  readonly name: string;
  readonly selector?: string;
  readonly role?: string;
}

export interface FindingOccurrence {
  readonly selector: string;
  readonly html: string;
  readonly impact?: TechnicalImpact;
  readonly failureSummary?: string;
  readonly page?: FindingPageReference;
  readonly evidenceIds?: readonly string[];
}

export interface FindingReproduction {
  readonly initialState: string;
  readonly steps: readonly FindingReproductionStep[];
}

export interface FindingReproductionStep {
  readonly sequence: number;
  readonly instruction: string;
}

export interface FindingDetector {
  readonly type: DetectorType;
  readonly name: string;
  readonly version?: string;
}

export interface FindingOwnership {
  readonly type: OwnershipType;
  readonly detail?: string;
}
