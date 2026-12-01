import type { JourneyStage } from '../protocol/index.js';
import type { AuditRunResult } from '../run/index.js';

export interface LighthouseStateTarget {
  readonly id: string;
  readonly url: string;
  readonly journeyStage: Extract<
    JourneyStage,
    'homepage' | 'product_listing' | 'product_detail'
  >;
  readonly testId: string;
  readonly provenanceEvidenceId?: string;
}

export interface LighthouseStateSelection {
  readonly targets: readonly LighthouseStateTarget[];
  readonly excludedStages: readonly {
    readonly journeyStage: JourneyStage;
    readonly reason: 'session_dependent' | 'unsupported_independent_navigation';
  }[];
}

const INDEPENDENT_STAGES = [
  'homepage',
  'product_listing',
  'product_detail',
] as const;

export function selectIndependentLighthouseStates(input: {
  readonly targetUrl: string;
  readonly result: AuditRunResult;
}): LighthouseStateSelection {
  const targetOrigin = new URL(input.targetUrl).origin;
  const completedTests = new Set(
    input.result.tests
      .filter((test) => test.status === 'completed')
      .map((test) => test.testId),
  );
  const firstTestId = completedTests.values().next().value as
    string | undefined;
  if (firstTestId === undefined) return { targets: [], excludedStages: [] };

  const targets: LighthouseStateTarget[] = [
    {
      id: 'homepage',
      url: input.targetUrl,
      journeyStage: 'homepage',
      testId: firstTestId,
    },
  ];
  const selectedStages = new Set<JourneyStage>(['homepage']);
  const selectedUrls = new Set([canonicalUrl(input.targetUrl)]);
  const excluded = new Map<
    JourneyStage,
    LighthouseStateSelection['excludedStages'][number]
  >();

  for (const evidence of input.result.evidence) {
    const stage = evidence.page.journeyStage;
    if (stage === 'cart' || stage === 'checkout_start') {
      excluded.set(stage, { journeyStage: stage, reason: 'session_dependent' });
      continue;
    }
    if (!isIndependentStage(stage) || selectedStages.has(stage)) continue;
    if (!completedTests.has(evidence.testId)) continue;
    const url = safeHttpUrl(evidence.page.url);
    if (url === undefined || url.origin !== targetOrigin) {
      excluded.set(stage, {
        journeyStage: stage,
        reason: 'unsupported_independent_navigation',
      });
      continue;
    }
    const canonical = canonicalUrl(url.href);
    if (selectedUrls.has(canonical)) continue;
    targets.push({
      id: stage,
      url: url.href,
      journeyStage: stage,
      testId: evidence.testId,
      provenanceEvidenceId: evidence.id,
    });
    selectedStages.add(stage);
    selectedUrls.add(canonical);
  }

  return { targets, excludedStages: [...excluded.values()] };
}

function isIndependentStage(
  stage: JourneyStage,
): stage is LighthouseStateTarget['journeyStage'] {
  return (INDEPENDENT_STAGES as readonly JourneyStage[]).includes(stage);
}

function safeHttpUrl(value: string): URL | undefined {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:'
      ? url
      : undefined;
  } catch {
    return undefined;
  }
}

function canonicalUrl(value: string): string {
  const url = new URL(value);
  url.hash = '';
  return url.href;
}
