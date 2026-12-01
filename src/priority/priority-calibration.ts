import {
  calculateBasePriorityScore,
  type BasePriorityDecision,
  type BasePriorityDimensionName,
  type BasePriorityPolicy,
} from './base-priority-score.js';
import {
  rankOperationalBacklog,
  type BacklogRankingView,
  type RankedBacklogItem,
} from './backlog-ranking.js';
import type {
  OperationalPriorityDimensions,
  OperationalSeverity,
} from './operational-dimensions.js';

export interface PriorityCalibrationCase {
  readonly id: string;
  readonly label: string;
  readonly dimensions: OperationalPriorityDimensions;
  readonly engineeringEffort?: 1 | 2 | 3 | 5 | 8 | 13 | 21;
  readonly expected?: {
    readonly minimumScore?: number;
    readonly maximumScore?: number;
    readonly minimumDataCoverage?: number;
    readonly maximumDataCoverage?: number;
  };
}

export interface PriorityOrderExpectation {
  readonly label: string;
  readonly higherPriorityCaseId: string;
  readonly lowerPriorityCaseId: string;
  readonly view: BacklogRankingView;
}

export interface PriorityCalibrationSuite {
  readonly id: string;
  readonly cases: readonly PriorityCalibrationCase[];
  readonly orderExpectations: readonly PriorityOrderExpectation[];
  readonly sensitivity?: {
    readonly weightVariationFraction?: number;
    readonly maximumRankDisplacement?: number;
  };
}

export interface PriorityCalibrationReport {
  readonly suiteId: string;
  readonly policyVersion: BasePriorityPolicy['version'];
  readonly passed: boolean;
  readonly deterministic: boolean;
  readonly cases: readonly {
    readonly id: string;
    readonly label: string;
    readonly decision: BasePriorityDecision;
    readonly expectationPassed: boolean;
    readonly failures: readonly string[];
  }[];
  readonly rankings: Readonly<
    Record<BacklogRankingView, readonly RankedBacklogItem[]>
  >;
  readonly orderExpectations: readonly (PriorityOrderExpectation & {
    readonly passed: boolean;
    readonly actualRanks: readonly [number, number];
  })[];
  readonly sensitivity: {
    readonly weightVariationFraction: number;
    readonly maximumAllowedRankDisplacement: number;
    readonly maximumObservedRankDisplacement: number;
    readonly stable: boolean;
    readonly byDimension: Readonly<Record<BasePriorityDimensionName, number>>;
  };
}

export function calibratePriorityPolicy(
  suite: PriorityCalibrationSuite,
  policy: BasePriorityPolicy,
): PriorityCalibrationReport {
  validateSuite(suite);
  const evaluatedCases = suite.cases.map((calibrationCase) => {
    const decision = calculateBasePriorityScore(
      calibrationCase.dimensions,
      policy,
    );
    const failures = scoreExpectationFailures(calibrationCase, decision);
    return {
      id: calibrationCase.id,
      label: calibrationCase.label,
      decision,
      expectationPassed: failures.length === 0,
      failures,
    };
  });
  const rankings = rankBothViews(suite.cases, evaluatedCases);
  const deterministic = (['impact-first', 'delivery'] as const).every((view) =>
    sameOrder(
      rankings[view],
      rankView([...suite.cases].reverse(), evaluatedCases, view),
    ),
  );
  const orderExpectations = suite.orderExpectations.map((expectation) => {
    const ranking = rankings[expectation.view];
    const higherRank = rankOf(ranking, expectation.higherPriorityCaseId);
    const lowerRank = rankOf(ranking, expectation.lowerPriorityCaseId);
    return {
      ...expectation,
      passed: higherRank < lowerRank,
      actualRanks: [higherRank, lowerRank] as const,
    };
  });
  const sensitivity = evaluateSensitivity(suite, policy, rankings);
  return {
    suiteId: suite.id,
    policyVersion: policy.version,
    passed:
      deterministic &&
      sensitivity.stable &&
      evaluatedCases.every((item) => item.expectationPassed) &&
      orderExpectations.every((item) => item.passed),
    deterministic,
    cases: evaluatedCases,
    rankings,
    orderExpectations,
    sensitivity,
  };
}

function rankBothViews(
  cases: readonly PriorityCalibrationCase[],
  evaluated: readonly {
    readonly id: string;
    readonly decision: BasePriorityDecision;
  }[],
): PriorityCalibrationReport['rankings'] {
  return {
    'impact-first': rankView(cases, evaluated, 'impact-first'),
    delivery: rankView(cases, evaluated, 'delivery'),
  };
}

function rankView(
  cases: readonly PriorityCalibrationCase[],
  evaluated: readonly {
    readonly id: string;
    readonly decision: BasePriorityDecision;
  }[],
  view: BacklogRankingView,
): readonly RankedBacklogItem[] {
  const decisions = new Map(evaluated.map((item) => [item.id, item.decision]));
  return rankOperationalBacklog(
    cases.map((item) => ({
      issueId: item.id,
      severity: item.dimensions.severity.value as OperationalSeverity,
      basePriority: decisions.get(item.id)!,
      ...(item.engineeringEffort === undefined
        ? {}
        : { engineeringEffort: item.engineeringEffort }),
    })),
    { view },
  );
}

function scoreExpectationFailures(
  calibrationCase: PriorityCalibrationCase,
  decision: BasePriorityDecision,
): readonly string[] {
  const expected = calibrationCase.expected;
  if (expected === undefined) return [];
  const failures: string[] = [];
  checkRange(
    'score',
    decision.score,
    expected.minimumScore,
    expected.maximumScore,
    failures,
  );
  checkRange(
    'data coverage',
    decision.dataCoverage,
    expected.minimumDataCoverage,
    expected.maximumDataCoverage,
    failures,
  );
  return failures;
}

function checkRange(
  label: string,
  actual: number,
  minimum: number | undefined,
  maximum: number | undefined,
  failures: string[],
): void {
  if (minimum !== undefined && actual < minimum) {
    failures.push(`${label} ${actual} is below expected minimum ${minimum}`);
  }
  if (maximum !== undefined && actual > maximum) {
    failures.push(`${label} ${actual} is above expected maximum ${maximum}`);
  }
}

function evaluateSensitivity(
  suite: PriorityCalibrationSuite,
  policy: BasePriorityPolicy,
  baselineRankings: PriorityCalibrationReport['rankings'],
): PriorityCalibrationReport['sensitivity'] {
  const fraction = suite.sensitivity?.weightVariationFraction ?? 0.1;
  const maximumAllowed = suite.sensitivity?.maximumRankDisplacement ?? 1;
  const dimensions = Object.keys(policy.weights) as BasePriorityDimensionName[];
  const byDimension = Object.fromEntries(
    dimensions.map((dimension) => {
      let maximumObserved = 0;
      for (const multiplier of [1 - fraction, 1 + fraction]) {
        const variedPolicy: BasePriorityPolicy = {
          ...policy,
          weights: {
            ...policy.weights,
            [dimension]: policy.weights[dimension] * multiplier,
          },
        };
        const variedCases = suite.cases.map((item) => ({
          id: item.id,
          decision: calculateBasePriorityScore(item.dimensions, variedPolicy),
        }));
        for (const view of ['impact-first', 'delivery'] as const) {
          maximumObserved = Math.max(
            maximumObserved,
            maximumDisplacement(
              baselineRankings[view],
              rankView(suite.cases, variedCases, view),
            ),
          );
        }
      }
      return [dimension, maximumObserved];
    }),
  ) as Record<BasePriorityDimensionName, number>;
  const maximumObserved = Math.max(...Object.values(byDimension));
  return {
    weightVariationFraction: fraction,
    maximumAllowedRankDisplacement: maximumAllowed,
    maximumObservedRankDisplacement: maximumObserved,
    stable: maximumObserved <= maximumAllowed,
    byDimension,
  };
}

function maximumDisplacement(
  baseline: readonly RankedBacklogItem[],
  candidate: readonly RankedBacklogItem[],
): number {
  const candidateRanks = new Map(
    candidate.map((item) => [item.issueId, item.rank]),
  );
  return Math.max(
    0,
    ...baseline.map((item) =>
      Math.abs(item.rank - candidateRanks.get(item.issueId)!),
    ),
  );
}

function rankOf(ranking: readonly RankedBacklogItem[], id: string): number {
  return ranking.find((item) => item.issueId === id)!.rank;
}

function sameOrder(
  left: readonly RankedBacklogItem[],
  right: readonly RankedBacklogItem[],
): boolean {
  return left.every((item, index) => item.issueId === right[index]?.issueId);
}

function validateSuite(suite: PriorityCalibrationSuite): void {
  if (suite.id.trim().length === 0 || suite.cases.length === 0) {
    throw new RangeError('Priority calibration suite requires an id and cases');
  }
  const ids = new Set(suite.cases.map((item) => item.id));
  if (
    ids.size !== suite.cases.length ||
    [...ids].some((id) => id.trim().length === 0)
  ) {
    throw new RangeError(
      'Priority calibration case ids must be unique and non-empty',
    );
  }
  for (const expectation of suite.orderExpectations) {
    if (
      expectation.higherPriorityCaseId === expectation.lowerPriorityCaseId ||
      !ids.has(expectation.higherPriorityCaseId) ||
      !ids.has(expectation.lowerPriorityCaseId)
    ) {
      throw new RangeError(
        'Priority calibration expectation references invalid cases',
      );
    }
  }
  const fraction = suite.sensitivity?.weightVariationFraction ?? 0.1;
  const displacement = suite.sensitivity?.maximumRankDisplacement ?? 1;
  if (
    !Number.isFinite(fraction) ||
    fraction <= 0 ||
    fraction >= 1 ||
    !Number.isInteger(displacement) ||
    displacement < 0
  ) {
    throw new RangeError('Priority calibration sensitivity limits are invalid');
  }
}
