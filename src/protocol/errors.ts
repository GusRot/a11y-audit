export type ProtocolErrorCode =
  | 'protocol_read_failed'
  | 'protocol_yaml_invalid'
  | 'protocol_schema_invalid'
  | 'protocol_environment_forbidden'
  | 'protocol_environment_missing'
  | 'protocol_action_blocked';

export interface ProtocolErrorDetail {
  readonly path: string;
  readonly message: string;
}

export class ProtocolError extends Error {
  readonly code: ProtocolErrorCode;
  readonly details: readonly ProtocolErrorDetail[];

  constructor(
    code: ProtocolErrorCode,
    message: string,
    options?: {
      readonly cause?: unknown;
      readonly details?: readonly ProtocolErrorDetail[];
    },
  ) {
    super(message, { cause: options?.cause });
    this.name = 'ProtocolError';
    this.code = code;
    this.details = options?.details ?? [];
  }
}
