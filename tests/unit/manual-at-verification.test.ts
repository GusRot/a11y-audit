import { describe, expect, it } from 'vitest';

import {
  createManualAtVerificationMarkdown,
  createManualAtVerificationPackage,
  type SerializedJsonReport,
} from '../../src/report/index.js';

describe('manual AT verification package', () => {
  it('creates bounded unexecuted cases from virtual evidence and human review', () => {
    const verificationPackage = createManualAtVerificationPackage(
      report(),
      () => new Date('2026-08-25T12:00:00.000Z'),
    );

    expect(verificationPackage).toMatchObject({
      run_id: 'run_at',
      status: 'not_executed',
      generated_at: '2026-08-25T12:00:00.000Z',
      assistive_technology: { recommended: 'NVDA' },
    });
    expect(verificationPackage.cases).toHaveLength(2);
    expect(verificationPackage.cases[0]).toMatchObject({
      source: 'virtual_screen_reader',
      source_evidence_ids: ['evidence_sr'],
      manual_record: {
        status: 'not_executed',
        tester: null,
        result: null,
        evidence_paths: [],
      },
    });
    expect(verificationPackage.cases[1]).toMatchObject({
      source: 'human_review_finding',
      source_finding_ids: ['finding_review'],
    });

    const markdown = createManualAtVerificationMarkdown(verificationPackage);
    expect(markdown).toContain('Status: **NOT EXECUTED**');
    expect(markdown).toContain('Exact announcements:');
    expect(markdown).toContain('pass / fail / inconclusive');
  });
});

function report(): SerializedJsonReport {
  return {
    run_manifest: { run_id: 'run_at' },
    evidence: [
      {
        id: 'evidence_sr',
        kind: 'screen_reader_announcement',
        page: {
          id: 'page_product',
          url: 'https://shop.example/product',
          journey_stage: 'product_detail',
        },
      },
      {
        id: 'evidence_focus',
        kind: 'computed_styles',
        page: {
          id: 'page_cart',
          url: 'https://shop.example/cart',
          journey_stage: 'cart',
        },
      },
    ],
    findings: [
      {
        id: 'finding_review',
        status: 'requires_human_review',
        page: {
          id: 'page_cart',
          url: 'https://shop.example/cart',
          journey_stage: 'cart',
        },
        reproduction: { initial_state: 'Open the cart.', steps: [] },
        expected: 'The update is announced clearly.',
        evidence_ids: ['evidence_focus'],
      },
    ],
  } as unknown as SerializedJsonReport;
}
