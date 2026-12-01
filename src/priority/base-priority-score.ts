import type {
  OperationalPriorityDimensions,
  PriorityDimension,
} from './operational-dimensions.js';

export const BASE_PRIORITY_POLICY_VERSION = '0.1' as const;

export type BasePriorityDimensionName =
  | 'user_impact'
  | 'journey_criticality'
  | 'observed_exposure'
  | 'affected_scope'
  | 'research_recurrence'
  | 'persistence_across_runs'
  | 'regression_bonus';

export interface BasePriorityPolicy {
  readonly version: typeof BASE_PRIORITY_POLICY_VERSION;
  readonly weights: Readonly<Record<BasePriorityDimensionName, number>>;
  readonly scales: Readonly<
    Record<BasePriorityDimensionName, Readonly<Record<string, number>>>
  >;
}

export interface BasePriorityContribution {
  readonly dimension: BasePriorityDimensionName;
  readonly value: string;
  readonly basis: PriorityDimension<string>['basis'];
  readonly reason: string;
  readonly weight: number;
  readonly normalizedValue: number | null;
  readonly weightedPoints: number | null;
  readonly available: boolean;
}

export interface BasePriorityDecision {
  readonly policyVersion: typeof BASE_PRIORITY_POLICY_VERSION;
  readonly score: number;
  readonly availableWeight: number;
  readonly totalWeight: number;
  readonly dataCoverage: number;
  readonly contributions: readonly BasePriorityContribution[];
  readonly reasons: readonly string[];
}

export const DEFAULT_BASE_PRIORITY_POLICY: BasePriorityPolicy = {
  version: BASE_PRIORITY_POLICY_VERSION,
  weights: {
    user_impact: 30,
    journey_criticality: 20,
    observed_exposure: 15,
    affected_scope: 15,
    research_recurrence: 5,
    persistence_across_runs: 10,
    regression_bonus: 5,
  },
  scales: {
    user_impact: { low: 0.25, medium: 0.5, high: 0.75, critical: 1 },
    journey_criticality: { supporting: 0.33, important: 0.67, essential: 1 },
    observed_exposure: { low: 0.25, medium: 0.5, high: 0.75, ubiquitous: 1 },
    affected_scope: {
      isolated: 0.25,
      repeated: 0.5,
      multi_page: 0.75,
      global: 1,
    },
    research_recurrence: { medium: 0.5, high: 1 },
    persistence_across_runs: {
      first_observation: 0.25,
      intermittent: 0.5,
      persistent: 1,
    },
    regression_bonus: { no: 0, yes: 1 },
  },
};

export function calculateBasePriorityScore(
  dimensions: OperationalPriorityDimensions,
  policy: BasePriorityPolicy = DEFAULT_BASE_PRIORITY_POLICY,
): BasePriorityDecision {
  validatePolicy(policy);
  const inputs: readonly [
    BasePriorityDimensionName,
    PriorityDimension<string>,
    Readonly<Record<string, number>>,
  ][] = [
    ['user_impact', dimensions.severity, policy.scales.user_impact],
    [
      'journey_criticality',
      dimensions.journeyCriticality,
      policy.scales.journey_criticality,
    ],
    ['observed_exposure', dimensions.exposure, policy.scales.observed_exposure],
    ['affected_scope', dimensions.affectedScope, policy.scales.affected_scope],
    [
      'research_recurrence',
      dimensions.researchRecurrence,
      policy.scales.research_recurrence,
    ],
    [
      'persistence_across_runs',
      dimensions.persistence,
      policy.scales.persistence_across_runs,
    ],
    ['regression_bonus', dimensions.regression, policy.scales.regression_bonus],
  ];
  const contributions = inputs.map(
    ([dimension, input, scale]): BasePriorityContribution => {
      const weight = policy.weights[dimension];
      const normalizedValue = scale[input.value];
      if (input.value === 'unknown' || normalizedValue === undefined) {
        return {
          dimension,
          value: input.value,
          basis: input.basis,
          reason: input.reason,
          weight,
          normalizedValue: null,
          weightedPoints: null,
          available: false,
        };
      }
      return {
        dimension,
        value: input.value,
        basis: input.basis,
        reason: input.reason,
        weight,
        normalizedValue,
        weightedPoints: round(weight * normalizedValue),
        available: true,
      };
    },
  );
  const totalWeight = sum(contributions.map((item) => item.weight));
  const available = contributions.filter((item) => item.available);
  const availableWeight = sum(available.map((item) => item.weight));
  const earned = sum(
    available.map((item) => item.weight * item.normalizedValue!),
  );
  const score =
    availableWeight === 0 ? 0 : round((earned / availableWeight) * 100);
  return {
    policyVersion: policy.version,
    score,
    availableWeight,
    totalWeight,
    dataCoverage: round(availableWeight / totalWeight),
    contributions,
    reasons: contributions.map((item) =>
      item.available
        ? `${item.dimension}: ${item.value} (${item.basis}) contributed ${item.weightedPoints}/${item.weight}`
        : `${item.dimension}: unknown; excluded from score normalization`,
    ),
  };
}

function validatePolicy(policy: BasePriorityPolicy): void {
  if (policy.version !== BASE_PRIORITY_POLICY_VERSION) {
    throw new RangeError('Unsupported base priority policy version');
  }
  const weights = Object.values(policy.weights);
  if (
    weights.length !== 7 ||
    weights.some((weight) => !Number.isFinite(weight) || weight <= 0)
  ) {
    throw new RangeError('Base priority weights must be finite and positive');
  }
  for (const [dimension, expectedValues] of Object.entries({
    user_impact: ['low', 'medium', 'high', 'critical'],
    journey_criticality: ['supporting', 'important', 'essential'],
    observed_exposure: ['low', 'medium', 'high', 'ubiquitous'],
    affected_scope: ['isolated', 'repeated', 'multi_page', 'global'],
    research_recurrence: ['medium', 'high'],
    persistence_across_runs: [
      'first_observation',
      'intermittent',
      'persistent',
    ],
    regression_bonus: ['no', 'yes'],
  } satisfies Readonly<Record<BasePriorityDimensionName, readonly string[]>>)) {
    const scale = policy.scales[dimension as BasePriorityDimensionName];
    if (
      scale === undefined ||
      Object.keys(scale).length !== expectedValues.length ||
      expectedValues.some(
        (value) =>
          !Number.isFinite(scale[value]) ||
          scale[value]! < 0 ||
          scale[value]! > 1,
      )
    ) {
      throw new RangeError(
        `Base priority scale ${dimension} must define normalized values from 0 to 1`,
      );
    }
  }
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
