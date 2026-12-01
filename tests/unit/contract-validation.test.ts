import { describe, expect, it } from 'vitest';

import { ContractValidationError } from '../../src/contracts/index.js';
import { EvidenceValidationError } from '../../src/evidence/index.js';
import { FindingValidationError } from '../../src/findings/index.js';

describe('contract validation errors', () => {
  it.each([
    new EvidenceValidationError('Invalid evidence', []),
    new FindingValidationError('Invalid finding', []),
  ])('provides a shared validation error boundary', (error) => {
    expect(error).toBeInstanceOf(ContractValidationError);
    expect(error.details).toEqual([]);
  });
});
