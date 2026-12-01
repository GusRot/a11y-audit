export type FailureKind =
  | 'test_timeout'
  | 'hook_timeout'
  | 'browser_timeout'
  | 'policy_blocked'
  | 'environment_blocked'
  | 'assertion'
  | 'other';

/** Classify errors without serializing messages, causes, URLs or assertion data. */
export function classifyFailure(error: unknown): FailureKind {
  const seen = new Set<unknown>();
  let current = error;
  while (
    typeof current === 'object' &&
    current !== null &&
    !seen.has(current)
  ) {
    seen.add(current);
    const value = current as {
      name?: unknown;
      message?: unknown;
      code?: unknown;
      cause?: unknown;
    };
    const message = typeof value.message === 'string' ? value.message : '';
    if (/Hook timed out/i.test(message)) return 'hook_timeout';
    if (/Test timed out/i.test(message)) return 'test_timeout';
    if (
      value.code === 'browser_destination_blocked' ||
      value.code === 'browser_action_blocked' ||
      value.code === 'policy_blocked'
    )
      return 'policy_blocked';
    if (
      value.code === 'environment_blocked' ||
      value.code === 'browser_environment_blocked' ||
      value.code === 'openai_environment_blocked'
    )
      return 'environment_blocked';
    if (value.name === 'TimeoutError' || value.code === 'wait_timeout')
      return 'browser_timeout';
    if (value.name === 'AssertionError') return 'assertion';
    current = value.cause;
  }
  return 'other';
}

export type TestPhase =
  | 'browser.launch'
  | 'browser.execute'
  | 'browser.close'
  | 'journey.run'
  | 'page.create'
  | 'page.goto'
  | 'page.close';
export interface PhaseEvent {
  readonly phase_id: number;
  readonly phase: TestPhase;
  readonly event: 'start' | 'end';
  readonly elapsed_ms: number;
  readonly duration_ms?: number;
  readonly outcome?: 'passed' | 'failed';
  readonly failure?: FailureKind;
  readonly runner_id?: number;
  readonly action?: string;
}

export class PhaseRecorder {
  readonly #emit: (event: PhaseEvent) => void;
  readonly #now: () => number;
  readonly #started: number;
  #sequence = 0;
  writeErrors = 0;

  constructor(
    emit: (event: PhaseEvent) => void,
    now = () => performance.now(),
  ) {
    this.#emit = emit;
    this.#now = now;
    this.#started = now();
  }

  async run<T>(
    phase: TestPhase,
    operation: () => Promise<T>,
    details: Pick<PhaseEvent, 'runner_id' | 'action'> = {},
  ): Promise<T> {
    const start = this.#now();
    const common = { phase_id: ++this.#sequence, phase, ...details };
    this.#record({
      ...common,
      event: 'start',
      elapsed_ms: start - this.#started,
    });
    try {
      const result = await operation();
      this.#record({
        ...common,
        event: 'end',
        elapsed_ms: this.#now() - this.#started,
        duration_ms: this.#now() - start,
        outcome: 'passed',
      });
      return result;
    } catch (cause) {
      this.#record({
        ...common,
        event: 'end',
        elapsed_ms: this.#now() - this.#started,
        duration_ms: this.#now() - start,
        outcome: 'failed',
        failure: classifyFailure(cause),
      });
      throw cause;
    }
  }

  #record(event: PhaseEvent): void {
    try {
      this.#emit(event);
    } catch {
      this.writeErrors += 1;
    }
  }
}
