import type { FindingStatus } from './types.js';

export type FindingDisposition =
  | {
      readonly kind: 'confirmed';
      readonly evidence: 'automated' | 'behavioral' | 'ai';
    }
  | { readonly kind: 'requires_human_review' }
  | { readonly kind: 'environment_blocked' }
  | { readonly kind: 'out_of_scope' }
  | { readonly kind: 'not_reproduced' };

const CONFIRMED_STATUS_BY_EVIDENCE = {
  automated: 'confirmed_automated',
  behavioral: 'confirmed_behavioral',
  ai: 'ai_supported',
} as const satisfies Readonly<
  Record<
    Extract<FindingDisposition, { kind: 'confirmed' }>['evidence'],
    FindingStatus
  >
>;

export function deriveFindingStatus(
  disposition: FindingDisposition,
): FindingStatus {
  if (disposition.kind === 'confirmed') {
    return CONFIRMED_STATUS_BY_EVIDENCE[disposition.evidence];
  }
  return disposition.kind;
}

export function isConfirmedFindingStatus(status: FindingStatus): boolean {
  return (
    status === 'confirmed_automated' ||
    status === 'confirmed_behavioral' ||
    status === 'ai_supported'
  );
}

export function findingStatusRequiresHumanReview(
  status: FindingStatus,
): boolean {
  return status === 'requires_human_review';
}
