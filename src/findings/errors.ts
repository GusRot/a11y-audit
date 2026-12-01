import {
  ContractValidationError,
  type ContractValidationDetail,
} from '../contracts/validation.js';

export type FindingValidationDetail = ContractValidationDetail;

export class FindingValidationError extends ContractValidationError {
  readonly code = 'finding_invalid';

  constructor(
    message: string,
    details: readonly FindingValidationDetail[],
    options?: { readonly cause?: unknown },
  ) {
    super(message, details, options);
    this.name = 'FindingValidationError';
  }
}
