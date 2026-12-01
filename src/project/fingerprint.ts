import { createHash } from 'node:crypto';

import type { FindingRecord } from '../findings/index.js';
import { FINGERPRINT_VERSION } from './project-contract.js';

export interface FindingFingerprintSignals {
  readonly detector_rules: readonly string[];
  readonly origin: string;
  readonly normalized_route: string;
  readonly journey_stage: FindingRecord['page']['journeyStage'];
  readonly journey_state: string;
  readonly component_name: string;
  readonly component_role: string;
  readonly structural_selector: string;
  readonly ownership: string;
}

export interface FindingFingerprint {
  readonly version: typeof FINGERPRINT_VERSION;
  readonly value: `sha256:${string}`;
  readonly signals: FindingFingerprintSignals;
}

export function createFindingFingerprint(
  finding: FindingRecord,
): FindingFingerprint {
  const page = new URL(finding.page.url);
  const signals: FindingFingerprintSignals = {
    detector_rules: detectorRules(finding),
    origin: page.origin.toLowerCase(),
    normalized_route: normalizeRoute(page.pathname),
    journey_stage: finding.page.journeyStage,
    journey_state: normalizeText(finding.page.state ?? 'unknown'),
    component_name: normalizeText(finding.component.name),
    component_role: normalizeText(finding.component.role ?? 'unknown'),
    structural_selector: normalizeSelector(
      finding.component.selector ?? finding.occurrences?.[0]?.selector ?? '',
    ),
    ownership: normalizeOwnership(finding),
  };
  const digest = createHash('sha256')
    .update(JSON.stringify(signals))
    .digest('hex');
  return {
    version: FINGERPRINT_VERSION,
    value: `sha256:${digest}`,
    signals,
  };
}

export function createFindingFingerprintAliases(
  finding: FindingRecord,
): readonly FindingFingerprint[] {
  return [createFindingFingerprint(finding)];
}

function detectorRules(finding: FindingRecord): readonly string[] {
  return [
    normalizeText(finding.component.name),
    ...finding.detectors.map(
      (detector) =>
        `${normalizeText(detector.type)}:${normalizeText(detector.name)}`,
    ),
  ]
    .filter((value) => value !== '')
    .sort();
}

function normalizeRoute(pathname: string): string {
  const segments = pathname
    .split('/')
    .filter((segment) => segment !== '')
    .map((segment) => {
      let decoded = segment;
      try {
        decoded = decodeURIComponent(segment);
      } catch {
        // Preserve malformed-but-observed path segments deterministically.
      }
      const lower = decoded.toLowerCase();
      return isVolatileIdentifier(lower) ? ':id' : lower;
    });
  return segments.length === 0 ? '/' : `/${segments.join('/')}`;
}

function normalizeSelector(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/:nth-(child|of-type)\(\d+\)/g, ':nth-$1(*)')
    .replace(/#(?:[a-f0-9]{8,}|[a-z_-]*\d{4,}[a-z0-9_-]*)/g, '#:id')
    .replace(
      /\[(id|data-[\w-]*id)=(['"]?)(?:[a-f0-9]{8,}|[\w-]*\d{4,}[\w-]*)\2\]/g,
      '[$1=:id]',
    );
}

function isVolatileIdentifier(value: string): boolean {
  return (
    /^\d+$/.test(value) ||
    /^[a-f0-9]{8}-[a-f0-9-]{27,}$/.test(value) ||
    /^[a-f0-9]{16,}$/.test(value)
  );
}

function normalizeOwnership(finding: FindingRecord): string {
  const detail = finding.ownership.detail;
  if (detail === undefined) return finding.ownership.type;
  try {
    return `${finding.ownership.type}:${new URL(detail).origin.toLowerCase()}`;
  } catch {
    return `${finding.ownership.type}:${normalizeText(detail)}`;
  }
}

function normalizeText(value: string): string {
  return value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
}
