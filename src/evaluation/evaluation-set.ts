import { serializeEvaluationResult } from './serialization.js';
import type {
  AccessibilityEvaluator,
  EvaluationInput,
  EvaluationResult,
} from './types.js';
import type { EvaluationResult as ResultValue } from '../protocol/index.js';
import {
  calculateEvaluationMetrics,
  type EvaluationLayer,
  type EvaluationLayerMetrics,
} from './metrics.js';

export interface ExpertClassification {
  readonly source: 'expert_review';
  readonly reviewerId: string;
  readonly rationale: string;
}

export interface ClassifiedEvaluationCase {
  readonly id: string;
  readonly input: EvaluationInput;
  readonly expectedResult: ResultValue;
  readonly expectedHumanReview: boolean;
  readonly classification: ExpertClassification;
}

export interface EvaluationBenchmarkReport {
  readonly layer: EvaluationLayer;
  readonly cases: readonly EvaluationCaseOutcome[];
  readonly metrics: EvaluationLayerMetrics;
}

export async function runEvaluationBenchmark(
  evaluator: AccessibilityEvaluator,
  cases: readonly ClassifiedEvaluationCase[],
  layer: EvaluationLayer = 'ai',
): Promise<EvaluationBenchmarkReport> {
  const outcomes = await runEvaluationSet(evaluator, cases);
  const metrics = calculateEvaluationMetrics(
    outcomes.map((outcome) => ({
      layer,
      expected: outcome.expectedResult,
      ...(outcome.actual === undefined
        ? {}
        : { actual: outcome.actual.result }),
      ...(outcome.error === undefined ? {} : { error: outcome.error }),
    })),
  )[layer];
  return { layer, cases: outcomes, metrics };
}

export interface EvaluationCaseOutcome {
  readonly id: string;
  readonly expectedResult: ResultValue;
  readonly expectedHumanReview: boolean;
  readonly status: 'matched' | 'mismatched' | 'error';
  readonly actual?: EvaluationResult;
  readonly error?: unknown;
}

export async function runEvaluationSet(
  evaluator: AccessibilityEvaluator,
  cases: readonly ClassifiedEvaluationCase[],
): Promise<readonly EvaluationCaseOutcome[]> {
  validateCases(cases);
  const outcomes: EvaluationCaseOutcome[] = [];
  for (const scenario of cases) {
    try {
      const actual = await evaluator.evaluate(scenario.input);
      serializeEvaluationResult(actual);
      outcomes.push({
        id: scenario.id,
        expectedResult: scenario.expectedResult,
        expectedHumanReview: scenario.expectedHumanReview,
        status:
          actual.result === scenario.expectedResult &&
          actual.requiresHumanReview === scenario.expectedHumanReview
            ? 'matched'
            : 'mismatched',
        actual,
      });
    } catch (error) {
      outcomes.push({
        id: scenario.id,
        expectedResult: scenario.expectedResult,
        expectedHumanReview: scenario.expectedHumanReview,
        status: 'error',
        error,
      });
    }
  }
  return outcomes;
}

function validateCases(cases: readonly ClassifiedEvaluationCase[]): void {
  if (cases.length === 0) {
    throw new RangeError('Evaluation set must contain at least one case');
  }
  const ids = new Set<string>();
  for (const scenario of cases) {
    if (
      scenario.id.trim().length === 0 ||
      ids.has(scenario.id) ||
      scenario.classification.reviewerId.trim().length === 0 ||
      scenario.classification.rationale.trim().length === 0
    ) {
      throw new RangeError('Evaluation case IDs must be non-empty and unique');
    }
    ids.add(scenario.id);
  }
}
