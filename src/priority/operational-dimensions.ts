import type { FindingRecord } from '../findings/index.js';
import type { ResearchPriority } from '../protocol/index.js';

export const OPERATIONAL_SEVERITIES = [
  'critical',
  'high',
  'medium',
  'low',
] as const;
export type OperationalSeverity = (typeof OPERATIONAL_SEVERITIES)[number];

export const JOURNEY_CRITICALITIES = [
  'essential',
  'important',
  'supporting',
  'unknown',
] as const;
export type JourneyCriticality = (typeof JOURNEY_CRITICALITIES)[number];

export const AFFECTED_SCOPES = [
  'isolated',
  'repeated',
  'multi_page',
  'global',
  'unknown',
] as const;
export type AffectedScope = (typeof AFFECTED_SCOPES)[number];

export const EXPOSURE_LEVELS = [
  'low',
  'medium',
  'high',
  'ubiquitous',
  'unknown',
] as const;
export type ExposureLevel = (typeof EXPOSURE_LEVELS)[number];

export const PERSISTENCE_LEVELS = [
  'first_observation',
  'intermittent',
  'persistent',
  'unknown',
] as const;
export type PersistenceLevel = (typeof PERSISTENCE_LEVELS)[number];

export const REGRESSION_STATES = ['yes', 'no', 'unknown'] as const;
export type RegressionState = (typeof REGRESSION_STATES)[number];

export type PriorityDimensionBasis =
  'observed' | 'configured' | 'inferred' | 'scientific_provenance' | 'unknown';

export interface PriorityDimension<T extends string> {
  readonly value: T;
  readonly basis: PriorityDimensionBasis;
  readonly reason: string;
}

export interface OperationalPriorityDimensions {
  readonly severity: PriorityDimension<OperationalSeverity>;
  readonly journeyCriticality: PriorityDimension<JourneyCriticality>;
  readonly affectedScope: PriorityDimension<AffectedScope>;
  readonly exposure: PriorityDimension<ExposureLevel>;
  readonly persistence: PriorityDimension<PersistenceLevel>;
  readonly regression: PriorityDimension<RegressionState>;
  readonly researchRecurrence: PriorityDimension<ResearchPriority>;
}

export interface FindingDimensionContext {
  readonly journeyCriticality?: Exclude<JourneyCriticality, 'unknown'>;
  readonly exposure?: Exclude<ExposureLevel, 'unknown'>;
  readonly exposureReason?: string;
  readonly affectedScope?: Extract<AffectedScope, 'global'>;
  readonly affectedScopeReason?: string;
  readonly persistence?: Exclude<PersistenceLevel, 'unknown'>;
  readonly persistenceReason?: string;
  readonly regression?: Exclude<RegressionState, 'unknown'>;
  readonly regressionReason?: string;
}

export function deriveFindingPriorityDimensions(
  finding: FindingRecord,
  context: FindingDimensionContext = {},
): OperationalPriorityDimensions {
  return {
    severity: deriveSeverity(finding),
    journeyCriticality:
      context.journeyCriticality === undefined
        ? unknown('Journey criticality requires project configuration')
        : {
            value: context.journeyCriticality,
            basis: 'configured',
            reason: `Journey stage ${finding.page.journeyStage} is configured as ${context.journeyCriticality}`,
          },
    affectedScope:
      context.affectedScope === 'global'
        ? {
            value: 'global',
            basis: 'configured',
            reason:
              context.affectedScopeReason ??
              'The project identifies this as a shared global component',
          }
        : deriveAffectedScope(finding),
    exposure:
      context.exposure === undefined
        ? unknown('Exposure requires analytics or an explicit observed signal')
        : {
            value: context.exposure,
            basis: 'observed',
            reason:
              context.exposureReason ??
              `Observed exposure was classified as ${context.exposure}`,
          },
    persistence:
      context.persistence === undefined
        ? unknown('Persistence requires comparable longitudinal runs')
        : {
            value: context.persistence,
            basis: 'observed',
            reason:
              context.persistenceReason ??
              `Longitudinal evidence classifies persistence as ${context.persistence}`,
          },
    regression:
      context.regression === undefined
        ? unknown('Regression requires longitudinal issue history')
        : {
            value: context.regression,
            basis: 'observed',
            reason:
              context.regressionReason ??
              `Longitudinal history classifies regression as ${context.regression}`,
          },
    researchRecurrence: {
      value: finding.scientificProvenance.empiricalPriority,
      basis: 'scientific_provenance',
      reason: `Research guide ${finding.scientificProvenance.guide.id}@${finding.scientificProvenance.guide.version} classifies ${finding.scientificProvenance.category} as ${finding.scientificProvenance.empiricalPriority}`,
    },
  };
}

function deriveSeverity(
  finding: FindingRecord,
): PriorityDimension<OperationalSeverity> {
  if (finding.journeyImpact === 'blocking') {
    return observed(
      'critical',
      'The observed barrier blocks completion of the evaluated journey',
    );
  }
  if (
    finding.technicalImpact === 'critical' ||
    finding.journeyImpact === 'major'
  ) {
    return observed(
      'high',
      'The observed technical or journey impact is severe but not a confirmed blocker',
    );
  }
  if (
    finding.technicalImpact === 'serious' ||
    finding.technicalImpact === 'moderate' ||
    finding.journeyImpact === 'moderate'
  ) {
    return observed(
      'medium',
      'The observed barrier has material local or journey impact',
    );
  }
  return observed('low', 'The observed impact is limited and non-blocking');
}

function deriveAffectedScope(
  finding: FindingRecord,
): PriorityDimension<AffectedScope> {
  const occurrences = finding.occurrences ?? [];
  if (occurrences.length <= 1) {
    return observed(
      'isolated',
      'Only one occurrence is represented by the finding evidence',
    );
  }
  const pages = new Set(
    occurrences.map((occurrence) => occurrence.page?.url ?? finding.page.url),
  );
  return pages.size > 1
    ? observed(
        'multi_page',
        `${occurrences.length} occurrences were observed across ${pages.size} pages`,
      )
    : observed(
        'repeated',
        `${occurrences.length} occurrences were observed on the same page`,
      );
}

function observed<T extends string>(
  value: T,
  reason: string,
): PriorityDimension<T> {
  return { value, basis: 'observed', reason };
}

function unknown(reason: string): PriorityDimension<'unknown'> {
  return { value: 'unknown', basis: 'unknown', reason };
}
