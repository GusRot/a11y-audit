import { describe, expect, it } from 'vitest';

import { selectIndependentLighthouseStates } from '../../src/lighthouse/index.js';
import type { AuditRunResult } from '../../src/run/index.js';

describe('Lighthouse state selection', () => {
  it('selects one same-origin URL per independently reproducible state', () => {
    const selection = selectIndependentLighthouseStates({
      targetUrl: 'https://shop.example/',
      result: run([
        evidence('plp', 'product_listing', 'https://shop.example/products'),
        evidence(
          'plp-repeat',
          'product_listing',
          'https://shop.example/products#page-2',
        ),
        evidence('pdp', 'product_detail', 'https://shop.example/products/shoe'),
        evidence('cart', 'cart', 'https://shop.example/cart'),
        evidence('checkout', 'checkout_start', 'https://shop.example/checkout'),
      ]),
    });

    expect(selection.targets.map((target) => target.journeyStage)).toEqual([
      'homepage',
      'product_listing',
      'product_detail',
    ]);
    expect(selection.targets[1]).toMatchObject({
      provenanceEvidenceId: 'evidence_plp',
      testId: 'journey',
    });
    expect(selection.excludedStages).toEqual([
      { journeyStage: 'cart', reason: 'session_dependent' },
      { journeyStage: 'checkout_start', reason: 'session_dependent' },
    ]);
  });

  it('rejects cross-origin observed states', () => {
    const selection = selectIndependentLighthouseStates({
      targetUrl: 'https://shop.example/',
      result: run([
        evidence('pdp', 'product_detail', 'https://checkout.example/product'),
      ]),
    });

    expect(selection.targets).toHaveLength(1);
    expect(selection.excludedStages).toContainEqual({
      journeyStage: 'product_detail',
      reason: 'unsupported_independent_navigation',
    });
  });
});

function run(evidenceItems: AuditRunResult['evidence']): AuditRunResult {
  return {
    id: 'run_states',
    status: 'completed',
    targetUrl: 'https://shop.example/',
    protocolId: 'protocol',
    startedAt: '2026-08-25T00:00:00.000Z',
    finishedAt: '2026-08-25T00:00:01.000Z',
    tests: [
      {
        testId: 'journey',
        sequence: 1,
        status: 'completed',
        startedAt: '2026-08-25T00:00:00.000Z',
        finishedAt: '2026-08-25T00:00:01.000Z',
        evidenceIds: evidenceItems.map((item) => item.id),
        findingIds: [],
      },
    ],
    evidence: evidenceItems,
    findings: [],
  };
}

function evidence(
  id: string,
  journeyStage: AuditRunResult['evidence'][number]['page']['journeyStage'],
  url: string,
): AuditRunResult['evidence'][number] {
  return {
    schemaVersion: '0.1',
    id: `evidence_${id}`,
    kind: 'url',
    source: { type: 'browser' },
    capturedAt: '2026-08-25T00:00:00.000Z',
    runId: 'run_states',
    testId: 'journey',
    page: { id: `page_${id}`, url, journeyStage },
    action: { sequence: 1, type: 'capture' },
    artifacts: [],
    inlineData: { url },
    redaction: { status: 'not_required' },
  };
}
