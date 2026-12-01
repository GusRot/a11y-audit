export const ENVIRONMENT_BLOCK_REASONS = [
  'timeout',
  'captcha',
  'inventory_unavailable',
  'authentication_required',
  'external_service_unavailable',
  'focus_visible_unsupported',
] as const;

export type EnvironmentBlockReason = (typeof ENVIRONMENT_BLOCK_REASONS)[number];

/** Explicit signal for adapters and integrations; never represents an a11y finding. */
export class EnvironmentBlockedError extends Error {
  readonly code = 'environment_blocked';
  readonly reason: EnvironmentBlockReason;

  constructor(
    reason: EnvironmentBlockReason,
    options?: { readonly cause?: unknown },
  ) {
    super(
      `Execution could not continue because the environment was blocked (${reason})`,
      {
        cause: options?.cause,
      },
    );
    this.name = 'EnvironmentBlockedError';
    this.reason = reason;
  }
}
