import {
  ContractValidationError,
  type ContractValidationDetail,
} from '../contracts/validation.js';

export type EvidenceValidationDetail = ContractValidationDetail;

export class EvidenceValidationError extends ContractValidationError {
  readonly code = 'evidence_invalid';

  constructor(
    message: string,
    details: readonly EvidenceValidationDetail[],
    options?: { readonly cause?: unknown },
  ) {
    super(message, details, options);
    this.name = 'EvidenceValidationError';
  }
}
