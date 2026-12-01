export type DestinationBlockReason =
  | 'invalid_url'
  | 'unsupported_protocol'
  | 'embedded_credentials'
  | 'origin_not_allowed';

export interface DestinationDecision {
  readonly allowed: boolean;
  readonly reason?: DestinationBlockReason;
}

export interface DestinationPolicyOptions {
  readonly authorizedUrl: string;
  readonly additionalAllowedOrigins?: readonly string[];
}

export class DestinationPolicyError extends Error {
  readonly code = 'destination_blocked';
  readonly reason: DestinationBlockReason;

  constructor(reason: DestinationBlockReason, message: string) {
    super(message);
    this.name = 'DestinationPolicyError';
    this.reason = reason;
  }
}

export class DestinationPolicy {
  readonly #allowedOrigins: ReadonlySet<string>;

  constructor(options: DestinationPolicyOptions) {
    const origins = [
      parseAllowedOrigin(options.authorizedUrl),
      ...(options.additionalAllowedOrigins ?? []).map(parseAllowedOrigin),
    ];
    this.#allowedOrigins = new Set(origins);
  }

  evaluate(value: string): DestinationDecision {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return { allowed: false, reason: 'invalid_url' };
    }

    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return { allowed: false, reason: 'unsupported_protocol' };
    }
    if (url.username.length > 0 || url.password.length > 0) {
      return { allowed: false, reason: 'embedded_credentials' };
    }
    if (!this.#allowedOrigins.has(url.origin)) {
      return { allowed: false, reason: 'origin_not_allowed' };
    }

    return { allowed: true };
  }

  assertAllowed(value: string): void {
    const decision = this.evaluate(value);
    if (!decision.allowed) {
      throw new DestinationPolicyError(
        decision.reason ?? 'invalid_url',
        'Navigation destination is not allowed by the run policy',
      );
    }
  }
}

function parseAllowedOrigin(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new DestinationPolicyError(
      'invalid_url',
      'Authorized destination must be an absolute URL',
    );
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new DestinationPolicyError(
      'unsupported_protocol',
      'Authorized destination must use HTTP or HTTPS',
    );
  }
  if (url.username.length > 0 || url.password.length > 0) {
    throw new DestinationPolicyError(
      'embedded_credentials',
      'Authorized destination must not contain credentials',
    );
  }

  return url.origin;
}
