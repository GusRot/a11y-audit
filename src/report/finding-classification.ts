import type { SerializedFindingRecord } from '../findings/serialized-types.js';

export function isBacklogFinding(finding: SerializedFindingRecord): boolean {
  return (
    finding.status === 'confirmed_automated' ||
    finding.status === 'confirmed_behavioral' ||
    finding.status === 'ai_supported'
  );
}

export function isCoverageFinding(finding: SerializedFindingRecord): boolean {
  return !isBacklogFinding(finding);
}
