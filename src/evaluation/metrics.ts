import type { EvaluationResult as ResultValue } from '../protocol/index.js';

export type EvaluationLayer = 'rule' | 'ai' | 'pipeline';

export interface EvaluationMetricObservation {
  readonly layer: EvaluationLayer;
  readonly expected: ResultValue;
  readonly actual?: ResultValue;
  readonly error?: unknown;
}

export interface EvaluationLayerMetrics {
  readonly layer: EvaluationLayer;
  readonly total: number;
  readonly conclusive: number;
  readonly inconclusive: number;
  readonly errors: number;
  readonly excludedExpectedInconclusive: number;
  readonly truePositives: number;
  readonly falsePositives: number;
  readonly trueNegatives: number;
  readonly falseNegatives: number;
  readonly precision: number | null;
  readonly recall: number | null;
  readonly accuracy: number | null;
}

export function calculateEvaluationMetrics(
  observations: readonly EvaluationMetricObservation[],
): Readonly<Record<EvaluationLayer, EvaluationLayerMetrics>> {
  return {
    rule: calculateLayer('rule', observations),
    ai: calculateLayer('ai', observations),
    pipeline: calculateLayer('pipeline', observations),
  };
}

function calculateLayer(
  layer: EvaluationLayer,
  observations: readonly EvaluationMetricObservation[],
): EvaluationLayerMetrics {
  const relevant = observations.filter(
    (observation) => observation.layer === layer,
  );
  let inconclusive = 0;
  let errors = 0;
  let excludedExpectedInconclusive = 0;
  let truePositives = 0;
  let falsePositives = 0;
  let trueNegatives = 0;
  let falseNegatives = 0;

  for (const observation of relevant) {
    if (observation.error !== undefined || observation.actual === undefined) {
      errors += 1;
      continue;
    }
    if (observation.actual === 'inconclusive') {
      inconclusive += 1;
      continue;
    }
    if (observation.expected === 'inconclusive') {
      excludedExpectedInconclusive += 1;
      continue;
    }
    if (observation.expected === 'fail' && observation.actual === 'fail') {
      truePositives += 1;
    } else if (
      observation.expected === 'pass' &&
      observation.actual === 'fail'
    ) {
      falsePositives += 1;
    } else if (
      observation.expected === 'pass' &&
      observation.actual === 'pass'
    ) {
      trueNegatives += 1;
    } else {
      falseNegatives += 1;
    }
  }

  const conclusive =
    truePositives + falsePositives + trueNegatives + falseNegatives;
  return {
    layer,
    total: relevant.length,
    conclusive,
    inconclusive,
    errors,
    excludedExpectedInconclusive,
    truePositives,
    falsePositives,
    trueNegatives,
    falseNegatives,
    precision: ratio(truePositives, truePositives + falsePositives),
    recall: ratio(truePositives, truePositives + falseNegatives),
    accuracy: ratio(truePositives + trueNegatives, conclusive),
  };
}

function ratio(numerator: number, denominator: number): number | null {
  return denominator === 0 ? null : numerator / denominator;
}
