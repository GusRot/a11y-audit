import { serializeEvaluationResult } from './serialization.js';
import {
  classifyOpenAIFailure,
  OpenAIEnvironmentBlockedError,
} from './openai-failures.js';
import type {
  AccessibilityEvaluator,
  EvaluationInput,
  EvaluationResult,
} from './types.js';

export type EvaluationRoute = 'deterministic' | 'evaluator' | 'human_review';

export interface RoutedEvaluation {
  readonly route: EvaluationRoute;
  readonly result: EvaluationResult;
  readonly failure?: {
    readonly provider: 'openai';
    readonly reason: import('./openai-failures.js').OpenAIFailureReason;
  };
}

export interface EvaluationRouterOptions {
  readonly minimumConfidence?: number;
}

export interface EvaluatorUseDeclaration {
  readonly type: 'declared_contextual_ambiguity';
  readonly reason: string;
}

export const DEFAULT_MINIMUM_EVALUATOR_CONFIDENCE = 0.7;

export class EvaluationRoutingError extends Error {
  readonly code = 'evaluation_routing_invalid';

  constructor(message: string) {
    super(message);
    this.name = 'EvaluationRoutingError';
  }
}

export class EvaluationRouter {
  readonly #evaluator: AccessibilityEvaluator | undefined;
  readonly #minimumConfidence: number;

  constructor(
    evaluator?: AccessibilityEvaluator,
    options: EvaluationRouterOptions = {},
  ) {
    this.#evaluator = evaluator;
    this.#minimumConfidence =
      options.minimumConfidence ?? DEFAULT_MINIMUM_EVALUATOR_CONFIDENCE;
    if (
      !Number.isFinite(this.#minimumConfidence) ||
      this.#minimumConfidence < 0 ||
      this.#minimumConfidence > 1
    ) {
      throw new RangeError('minimumConfidence must be between zero and one');
    }
  }

  async route(input: {
    readonly evaluation: EvaluationInput;
    readonly deterministic?: EvaluationResult;
    readonly evaluatorUse?: EvaluatorUseDeclaration;
  }): Promise<RoutedEvaluation> {
    if (input.deterministic !== undefined) {
      assertValidForInput(input.deterministic, input.evaluation);
      if (input.deterministic.result !== 'inconclusive') {
        return { route: 'deterministic', result: input.deterministic };
      }
    }

    if (
      this.#evaluator === undefined ||
      input.evaluatorUse?.type !== 'declared_contextual_ambiguity'
    ) {
      return {
        route: 'human_review',
        result: input.deterministic ?? inconclusiveResult(),
      };
    }
    if (input.evaluatorUse.reason.trim().length === 0) {
      throw new EvaluationRoutingError(
        'Contextual evaluator use requires a non-empty ambiguity reason',
      );
    }

    if (!hasSufficientEvidence(input.evaluation)) {
      return {
        route: 'human_review',
        result: uncertaintyResult(
          input.evaluation,
          input.evaluation.evidence.map((item) => item.id),
        ),
      };
    }

    let evaluated: EvaluationResult;
    try {
      evaluated = await this.#evaluator.evaluate(input.evaluation);
    } catch (cause) {
      const failure = classifyOpenAIFailure(cause);
      if (failure.disposition === 'environment_blocked') {
        throw new OpenAIEnvironmentBlockedError(
          failure.reason === 'authentication'
            ? 'authentication_required'
            : 'external_service_unavailable',
          { cause },
        );
      }
      return {
        route: 'human_review',
        result: uncertaintyResult(
          input.evaluation,
          input.evaluation.evidence.map((item) => item.id),
        ),
        failure: { provider: 'openai', reason: failure.reason },
      };
    }
    assertValidForInput(evaluated, input.evaluation);
    if (
      evaluated.result === 'inconclusive' ||
      evaluated.requiresHumanReview ||
      evaluated.confidence < this.#minimumConfidence
    ) {
      return {
        route: 'human_review',
        result: uncertaintyResult(
          input.evaluation,
          evaluated.evidenceIds,
          evaluated.assistedProvenance,
        ),
      };
    }
    return { route: 'evaluator', result: evaluated };
  }
}

function hasSufficientEvidence(input: EvaluationInput): boolean {
  return (
    input.evidence.length > 0 &&
    input.evidence.every(
      (evidence) =>
        !evidence.truncated &&
        (evidence.inlineData !== undefined ||
          evidence.artifacts.some((artifact) => artifact.content.length > 0)),
    )
  );
}

function uncertaintyResult(
  input: EvaluationInput,
  evidenceIds: readonly string[],
  assistedProvenance?: EvaluationResult['assistedProvenance'],
): EvaluationResult {
  if (!input.allowedResults.includes('inconclusive')) {
    throw new EvaluationRoutingError(
      `Test ${input.test.id} must allow inconclusive results for uncertain evaluations`,
    );
  }
  return {
    schemaVersion: '0.1',
    result: 'inconclusive',
    confidence: 0,
    evidenceIds,
    requiresHumanReview: true,
    ...(assistedProvenance === undefined ? {} : { assistedProvenance }),
  };
}

function assertValidForInput(
  result: EvaluationResult,
  input: EvaluationInput,
): void {
  serializeEvaluationResult(result);
  if (!input.allowedResults.includes(result.result)) {
    throw new EvaluationRoutingError(
      `Evaluation result ${result.result} is not allowed for test ${input.test.id}`,
    );
  }
  const availableEvidence = new Set(input.evidence.map((item) => item.id));
  if (result.evidenceIds.some((id) => !availableEvidence.has(id))) {
    throw new EvaluationRoutingError(
      `Evaluation cited evidence outside the pack for test ${input.test.id}`,
    );
  }
}

function inconclusiveResult(): EvaluationResult {
  return {
    schemaVersion: '0.1',
    result: 'inconclusive',
    confidence: 0,
    evidenceIds: [],
    requiresHumanReview: true,
  };
}
