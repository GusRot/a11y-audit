import { FindingValidationError } from './errors.js';
import type { FindingRecord } from './types.js';
import type { ContractValidationDetail } from '../contracts/index.js';

export type StructuredReproduction = Pick<
  FindingRecord,
  'page' | 'reproduction' | 'expected' | 'observed' | 'evidenceIds'
>;

export function assertStructuredReproduction(
  finding: StructuredReproduction,
): void {
  const details: ContractValidationDetail[] = [];
  validateUrl(finding.page.url, details);
  requireText(
    finding.reproduction.initialState,
    '/reproduction/initial_state',
    details,
  );
  if (finding.reproduction.steps.length === 0) {
    details.push({
      path: '/reproduction/steps',
      message: 'must contain at least one action',
    });
  }
  finding.reproduction.steps.forEach((step, index) => {
    if (step.sequence !== index + 1) {
      details.push({
        path: `/reproduction/steps/${index}/sequence`,
        message: `must be ${index + 1} to form a contiguous sequence`,
      });
    }
    requireText(
      step.instruction,
      `/reproduction/steps/${index}/instruction`,
      details,
    );
  });
  requireText(finding.expected, '/expected', details);
  requireText(finding.observed, '/observed', details);
  if (finding.evidenceIds.length === 0) {
    details.push({
      path: '/evidence_ids',
      message: 'must contain at least one evidence ID',
    });
  }
  if (new Set(finding.evidenceIds).size !== finding.evidenceIds.length) {
    details.push({ path: '/evidence_ids', message: 'must be unique' });
  }
  if (details.length > 0) {
    throw new FindingValidationError(
      'Finding reproduction is incomplete or invalid',
      details,
    );
  }
}

function validateUrl(value: string, details: ContractValidationDetail[]): void {
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:')
      throw new Error();
  } catch {
    details.push({
      path: '/page/url',
      message: 'must be an absolute HTTP(S) URL',
    });
  }
}

function requireText(
  value: string,
  path: string,
  details: ContractValidationDetail[],
): void {
  if (value.trim().length === 0) {
    details.push({ path, message: 'must contain non-whitespace text' });
  }
}
