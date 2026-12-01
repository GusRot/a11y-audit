import type { SerializedEvidenceRecord } from '../evidence/serialized-types.js';
import type { JourneyStage } from '../protocol/index.js';
import type { SerializedRunManifest } from '../run/index.js';

export type ComparableInstrument =
  'browser' | 'axe' | 'lighthouse' | 'journey_adapters' | 'ai_evaluator';

export type ComparabilityReasonCode =
  | 'target_changed'
  | 'protocol_changed'
  | 'viewport_changed'
  | 'browser_changed'
  | 'instrument_changed'
  | 'session_conditions_changed'
  | 'test_not_completed'
  | 'state_not_covered';

export interface RunSessionConditions {
  readonly authenticationMode: 'none' | 'external_storage_state' | 'unknown';
  readonly locale: string;
  readonly timezoneId: string;
  readonly cacheEnabled: boolean;
  readonly configuredJourneyInputNames: readonly string[];
  readonly stopBefore: readonly string[];
  readonly trustedCertificateSpkiCount: number;
}

export interface RunCoverageProfile {
  readonly runId: string;
  readonly targetOrigin: string;
  readonly protocolSignature: string;
  readonly viewportSignature: string;
  readonly browserSignature: string;
  readonly instrumentSignatures: Readonly<Record<ComparableInstrument, string>>;
  readonly sessionConditions: RunSessionConditions;
  readonly tests: Readonly<
    Record<
      string,
      {
        readonly status: SerializedRunManifest['tests'][number]['status'];
        readonly coveredStates: readonly string[];
      }
    >
  >;
}

export interface CoverageRequirement {
  readonly testId: string;
  readonly journeyStage: JourneyStage;
  readonly state?: string;
  readonly instruments: readonly ComparableInstrument[];
}

export interface CoverageComparabilityResult {
  readonly comparable: boolean;
  readonly reasons: readonly {
    readonly code: ComparabilityReasonCode;
    readonly detail: string;
  }[];
}

export function createRunCoverageProfile(input: {
  readonly manifest: SerializedRunManifest;
  readonly evidence: readonly SerializedEvidenceRecord[];
  readonly sessionConditions?: Partial<RunSessionConditions>;
}): RunCoverageProfile {
  const conditions: RunSessionConditions = {
    authenticationMode: input.sessionConditions?.authenticationMode ?? 'none',
    locale: input.sessionConditions?.locale ?? 'en-US',
    timezoneId: input.sessionConditions?.timezoneId ?? 'UTC',
    cacheEnabled: input.sessionConditions?.cacheEnabled ?? false,
    configuredJourneyInputNames: [
      ...(input.sessionConditions?.configuredJourneyInputNames ??
        input.manifest.configuration.configured_journey_inputs),
    ].sort(),
    stopBefore: [
      ...(input.sessionConditions?.stopBefore ??
        input.manifest.configuration.stop_before),
    ].sort(),
    trustedCertificateSpkiCount:
      input.sessionConditions?.trustedCertificateSpkiCount ??
      input.manifest.configuration.trusted_certificate_spki_count ??
      0,
  };
  const tests = Object.fromEntries(
    input.manifest.tests.map((test) => [
      test.test_id,
      {
        status: test.status,
        coveredStates: uniqueSorted(
          input.evidence
            .filter(
              (item) =>
                item.test_id === test.test_id &&
                item.source.type !== 'lighthouse',
            )
            .map((item) =>
              stateSignature(item.page.journey_stage, item.page.state),
            ),
        ),
      },
    ]),
  );
  return {
    runId: input.manifest.run_id,
    targetOrigin: input.manifest.configuration.target_origin,
    protocolSignature: stable({
      protocol: input.manifest.versions.protocol,
      research: input.manifest.versions.research_guide,
      evidence: input.manifest.versions.evidence_schema_version,
      finding: input.manifest.versions.finding_schema_version,
    }),
    viewportSignature: stable({
      viewport: input.manifest.configuration.viewport,
      headless: input.manifest.configuration.headless,
    }),
    browserSignature: stable(input.manifest.instruments.browser),
    instrumentSignatures: {
      browser: stable(input.manifest.instruments.browser),
      axe: stable(input.manifest.instruments.axe),
      lighthouse: stable(input.manifest.instruments.lighthouse),
      journey_adapters: stable(input.manifest.instruments.journey_adapters),
      ai_evaluator: stable(input.manifest.instruments.ai_evaluator),
    },
    sessionConditions: conditions,
    tests,
  };
}

export function assessCoverageComparability(input: {
  readonly reference: RunCoverageProfile;
  readonly candidate: RunCoverageProfile;
  readonly requirement: CoverageRequirement;
}): CoverageComparabilityResult {
  const reasons: CoverageComparabilityResult['reasons'][number][] = [];
  compare(
    reasons,
    'target_changed',
    input.reference.targetOrigin,
    input.candidate.targetOrigin,
    'target origin',
  );
  compare(
    reasons,
    'protocol_changed',
    input.reference.protocolSignature,
    input.candidate.protocolSignature,
    'protocol or contract version',
  );
  compare(
    reasons,
    'viewport_changed',
    input.reference.viewportSignature,
    input.candidate.viewportSignature,
    'viewport or browser mode',
  );
  compare(
    reasons,
    'browser_changed',
    input.reference.browserSignature,
    input.candidate.browserSignature,
    'browser automation or engine version',
  );
  compare(
    reasons,
    'session_conditions_changed',
    stable(input.reference.sessionConditions),
    stable(input.candidate.sessionConditions),
    'authentication, locale, timezone, cache, inputs, stop points, or trust pins',
  );
  for (const instrument of [...new Set(input.requirement.instruments)]) {
    compare(
      reasons,
      'instrument_changed',
      input.reference.instrumentSignatures[instrument],
      input.candidate.instrumentSignatures[instrument],
      instrument,
    );
  }

  const referenceTest = input.reference.tests[input.requirement.testId];
  const candidateTest = input.candidate.tests[input.requirement.testId];
  if (referenceTest?.status !== 'completed') {
    reasons.push({
      code: 'test_not_completed',
      detail: `reference:${input.requirement.testId}:${referenceTest?.status ?? 'missing'}`,
    });
  }
  if (candidateTest?.status !== 'completed') {
    reasons.push({
      code: 'test_not_completed',
      detail: `candidate:${input.requirement.testId}:${candidateTest?.status ?? 'missing'}`,
    });
  }
  const requiredState = stateSignature(
    input.requirement.journeyStage,
    input.requirement.state,
  );
  if (!covers(referenceTest?.coveredStates ?? [], requiredState)) {
    reasons.push({
      code: 'state_not_covered',
      detail: `reference:${requiredState}`,
    });
  }
  if (!covers(candidateTest?.coveredStates ?? [], requiredState)) {
    reasons.push({
      code: 'state_not_covered',
      detail: `candidate:${requiredState}`,
    });
  }
  return { comparable: reasons.length === 0, reasons };
}

function compare(
  reasons: { code: ComparabilityReasonCode; detail: string }[],
  code: ComparabilityReasonCode,
  reference: string,
  candidate: string,
  detail: string,
): void {
  if (reference !== candidate) reasons.push({ code, detail });
}

function covers(states: readonly string[], requirement: string): boolean {
  if (states.includes(requirement)) return true;
  const [stage] = requirement.split('::');
  return (
    requirement.endsWith('::*') &&
    states.some((item) => item.startsWith(`${stage}::`))
  );
}

function stateSignature(stage: JourneyStage, state?: string): string {
  return `${stage}::${state?.trim() === '' || state === undefined ? '*' : state.trim().toLowerCase()}`;
}

function uniqueSorted(values: readonly string[]): readonly string[] {
  return [...new Set(values)].sort();
}

function stable(value: unknown): string {
  return JSON.stringify(value);
}
