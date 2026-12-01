export class LighthouseResultError extends Error {
  readonly code = 'lighthouse_result_invalid';
  readonly details: readonly string[];

  constructor(message: string, details: readonly string[]) {
    super(message);
    this.name = 'LighthouseResultError';
    this.details = details;
  }
}
