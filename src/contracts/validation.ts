import type { ErrorObject } from 'ajv';

export interface ContractValidationDetail {
  readonly path: string;
  readonly message: string;
}

export class ContractValidationError extends Error {
  readonly details: readonly ContractValidationDetail[];

  constructor(
    message: string,
    details: readonly ContractValidationDetail[],
    options?: { readonly cause?: unknown },
  ) {
    super(message, { cause: options?.cause });
    this.name = 'ContractValidationError';
    this.details = details;
  }
}

export function formatAjvValidationErrors(
  errors: readonly ErrorObject[],
): readonly ContractValidationDetail[] {
  return errors.map((error) => ({
    path: error.instancePath.length > 0 ? error.instancePath : '/',
    message: error.message ?? error.keyword,
  }));
}
