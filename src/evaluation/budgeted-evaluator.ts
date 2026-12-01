import type {
  AccessibilityEvaluator,
  EvaluationInput,
  EvaluationRequestContext,
  EvaluationResult,
  EvaluatorMetadata,
} from './types.js';

export const DEFAULT_EVALUATOR_LIMITS = {
  maximumCalls: 100,
  timeoutMs: 15_000,
  maximumAttempts: 1,
} as const;

export interface EvaluatorLimits {
  readonly maximumCalls?: number;
  readonly timeoutMs?: number;
  readonly maximumAttempts?: number;
}

export type EvaluatorExecutionErrorCode =
  'evaluator_budget_exhausted' | 'evaluator_timeout' | 'evaluator_failed';

export class EvaluatorExecutionError extends Error {
  readonly code: EvaluatorExecutionErrorCode;

  constructor(
    code: EvaluatorExecutionErrorCode,
    message: string,
    options?: { readonly cause?: unknown },
  ) {
    super(message, options);
    this.name = 'EvaluatorExecutionError';
    this.code = code;
  }
}

export class BudgetedEvaluator implements AccessibilityEvaluator {
  readonly metadata: EvaluatorMetadata;
  readonly #delegate: AccessibilityEvaluator;
  readonly #limits: Required<EvaluatorLimits>;
  #calls = 0;

  constructor(delegate: AccessibilityEvaluator, limits: EvaluatorLimits = {}) {
    this.#delegate = delegate;
    this.metadata = delegate.metadata;
    this.#limits = { ...DEFAULT_EVALUATOR_LIMITS, ...limits };
    validateLimits(this.#limits);
  }

  get calls(): number {
    return this.#calls;
  }

  get remainingCalls(): number {
    return this.#limits.maximumCalls - this.#calls;
  }

  async evaluate(
    input: EvaluationInput,
    context?: EvaluationRequestContext,
  ): Promise<EvaluationResult> {
    let lastFailure: unknown;
    for (
      let attempt = 1;
      attempt <= this.#limits.maximumAttempts;
      attempt += 1
    ) {
      if (this.#calls >= this.#limits.maximumCalls) {
        throw new EvaluatorExecutionError(
          'evaluator_budget_exhausted',
          `Evaluator call budget of ${this.#limits.maximumCalls} was exhausted`,
          lastFailure === undefined ? undefined : { cause: lastFailure },
        );
      }
      this.#calls += 1;
      try {
        return await callWithTimeout(
          this.#delegate,
          input,
          this.#limits.timeoutMs,
          context?.signal,
        );
      } catch (error) {
        lastFailure = error;
      }
    }

    if (lastFailure instanceof EvaluatorExecutionError) throw lastFailure;
    throw new EvaluatorExecutionError(
      'evaluator_failed',
      `Evaluator failed after ${this.#limits.maximumAttempts} attempt(s)`,
      { cause: lastFailure },
    );
  }
}

async function callWithTimeout(
  evaluator: AccessibilityEvaluator,
  input: EvaluationInput,
  timeoutMs: number,
  parentSignal?: AbortSignal,
): Promise<EvaluationResult> {
  const controller = new AbortController();
  const abort = () => controller.abort(parentSignal?.reason);
  parentSignal?.addEventListener('abort', abort, { once: true });
  if (parentSignal?.aborted === true) abort();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      evaluator.evaluate(input, { signal: controller.signal }),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(
            new EvaluatorExecutionError(
              'evaluator_timeout',
              `Evaluator exceeded timeout of ${timeoutMs}ms`,
            ),
          );
          controller.abort();
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    parentSignal?.removeEventListener('abort', abort);
  }
}

function validateLimits(limits: Required<EvaluatorLimits>): void {
  for (const [name, value] of Object.entries(limits)) {
    if (!Number.isSafeInteger(value) || value < 1) {
      throw new RangeError(`${name} must be a positive integer`);
    }
  }
}
