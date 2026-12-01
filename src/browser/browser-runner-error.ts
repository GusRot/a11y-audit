import type { BrowserEnvironmentBlockReason } from './environment-block-detector.js';

export type BrowserRunnerErrorCode =
  | 'browser_launch_failed'
  | 'browser_closed'
  | 'browser_action_blocked'
  | 'browser_action_unsupported'
  | 'browser_action_failed'
  | 'browser_input_missing'
  | 'browser_environment_blocked'
  | 'browser_destination_blocked';

export class BrowserRunnerError extends Error {
  readonly code: BrowserRunnerErrorCode;
  readonly environmentReason: BrowserEnvironmentBlockReason | undefined;

  constructor(
    code: BrowserRunnerErrorCode,
    message: string,
    options?: {
      readonly cause?: unknown;
      readonly environmentReason?: BrowserEnvironmentBlockReason;
    },
  ) {
    super(message, { cause: options?.cause });
    this.name = 'BrowserRunnerError';
    this.code = code;
    this.environmentReason = options?.environmentReason;
  }
}
