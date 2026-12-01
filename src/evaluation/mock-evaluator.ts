import { parseEvaluationResult } from './serialization.js';
import type {
  AccessibilityEvaluator,
  EvaluationInput,
  EvaluationRequestContext,
  EvaluationResult,
  EvaluatorMetadata,
} from './types.js';

export type MockEvaluatorResponse =
  | unknown
  | Error
  | ((
      input: EvaluationInput,
      context?: EvaluationRequestContext,
    ) => unknown | Promise<unknown>);

export interface MockEvaluatorCall {
  readonly input: EvaluationInput;
  readonly signal?: AbortSignal;
}

export class MockEvaluatorExhaustedError extends Error {
  readonly code = 'mock_evaluator_exhausted';

  constructor() {
    super('Mock evaluator has no response remaining');
    this.name = 'MockEvaluatorExhaustedError';
  }
}

export class MockAccessibilityEvaluator implements AccessibilityEvaluator {
  readonly metadata: EvaluatorMetadata;
  readonly calls: MockEvaluatorCall[] = [];
  readonly #responses: MockEvaluatorResponse[];

  constructor(
    responses: readonly MockEvaluatorResponse[],
    metadata: EvaluatorMetadata = { id: 'mock', version: '0.1' },
  ) {
    this.#responses = [...responses];
    this.metadata = metadata;
  }

  async evaluate(
    input: EvaluationInput,
    context?: EvaluationRequestContext,
  ): Promise<EvaluationResult> {
    this.calls.push({
      input,
      ...(context === undefined ? {} : { signal: context.signal }),
    });
    if (this.#responses.length === 0) throw new MockEvaluatorExhaustedError();
    const response = this.#responses.shift();
    if (response instanceof Error) throw response;
    const value =
      typeof response === 'function'
        ? await response(input, context)
        : response;
    return parseEvaluationResult(value);
  }
}
