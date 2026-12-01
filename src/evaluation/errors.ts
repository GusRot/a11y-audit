import {
  ContractValidationError,
  type ContractValidationDetail,
} from '../contracts/index.js';

export class EvaluationValidationError extends ContractValidationError {
  readonly code = 'evaluation_result_invalid';

  constructor(message: string, details: readonly ContractValidationDetail[]) {
    super(message, details);
    this.name = 'EvaluationValidationError';
  }
}
