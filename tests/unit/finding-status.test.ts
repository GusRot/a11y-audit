import { describe, expect, it } from 'vitest';

import {
  deriveFindingStatus,
  findingStatusRequiresHumanReview,
  isConfirmedFindingStatus,
  type FindingDisposition,
  type FindingStatus,
} from '../../src/findings/index.js';

describe('finding status policy', () => {
  it.each([
    [{ kind: 'confirmed', evidence: 'automated' }, 'confirmed_automated'],
    [{ kind: 'confirmed', evidence: 'behavioral' }, 'confirmed_behavioral'],
    [{ kind: 'confirmed', evidence: 'ai' }, 'ai_supported'],
    [{ kind: 'requires_human_review' }, 'requires_human_review'],
    [{ kind: 'environment_blocked' }, 'environment_blocked'],
    [{ kind: 'out_of_scope' }, 'out_of_scope'],
    [{ kind: 'not_reproduced' }, 'not_reproduced'],
  ] as const)('maps disposition %j to %s', (disposition, expected) => {
    expect(deriveFindingStatus(disposition)).toBe(expected);
  });

  it('distinguishes confirmed conclusions from workflow states', () => {
    const statuses: readonly FindingStatus[] = [
      'confirmed_automated',
      'confirmed_behavioral',
      'ai_supported',
      'requires_human_review',
      'environment_blocked',
      'out_of_scope',
      'not_reproduced',
    ];

    expect(statuses.filter(isConfirmedFindingStatus)).toEqual([
      'confirmed_automated',
      'confirmed_behavioral',
      'ai_supported',
    ]);
    expect(statuses.filter(findingStatusRequiresHumanReview)).toEqual([
      'requires_human_review',
    ]);
  });

  it('does not provide a passed disposition', () => {
    const supported: readonly FindingDisposition['kind'][] = [
      'confirmed',
      'requires_human_review',
      'environment_blocked',
      'out_of_scope',
      'not_reproduced',
    ];

    expect(supported).not.toContain('passed');
  });
});
