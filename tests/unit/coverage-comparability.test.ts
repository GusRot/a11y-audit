import { describe, expect, it } from 'vitest';

import type { SerializedEvidenceRecord } from '../../src/evidence/serialized-types.js';
import {
  assessCoverageComparability,
  createRunCoverageProfile,
} from '../../src/project/index.js';
import type { SerializedRunManifest } from '../../src/run/index.js';

describe('run coverage comparability', () => {
  it('accepts equivalent completed coverage for the required state', () => {
    const reference = profile('run_reference');
    const candidate = profile('run_candidate');

    expect(
      assessCoverageComparability({
        reference,
        candidate,
        requirement: {
          testId: 'product-test',
          journeyStage: 'product_detail',
          state: 'configured',
          instruments: ['browser', 'axe'],
        },
      }),
    ).toEqual({ comparable: true, reasons: [] });
  });

  it('rejects blocked tests and states not observed in the candidate', () => {
    const result = assessCoverageComparability({
      reference: profile('run_reference'),
      candidate: createRunCoverageProfile({
        manifest: manifest('run_candidate', {
          testStatus: 'environment_blocked',
        }),
        evidence: [],
      }),
      requirement: {
        testId: 'product-test',
        journeyStage: 'product_detail',
        state: 'configured',
        instruments: ['browser', 'axe'],
      },
    });

    expect(result.comparable).toBe(false);
    expect(result.reasons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'test_not_completed',
          detail: 'candidate:product-test:environment_blocked',
        }),
        expect.objectContaining({
          code: 'state_not_covered',
          detail: 'candidate:product_detail::configured',
        }),
      ]),
    );
  });

  it('explains relevant configuration and instrument changes', () => {
    const reference = profile('run_reference');
    const candidate = createRunCoverageProfile({
      manifest: manifest('run_candidate', {
        origin: 'https://other.example',
        protocolVersion: '0.2',
        width: 1280,
        browserVersion: '151.0.0.0',
        axeVersion: '4.14.0',
      }),
      evidence: [evidence('run_candidate')],
      sessionConditions: { locale: 'pt-BR' },
    });
    const result = assessCoverageComparability({
      reference,
      candidate,
      requirement: {
        testId: 'product-test',
        journeyStage: 'product_detail',
        state: 'configured',
        instruments: ['browser', 'axe'],
      },
    });

    expect(result.comparable).toBe(false);
    expect(result.reasons.map((reason) => reason.code)).toEqual(
      expect.arrayContaining([
        'target_changed',
        'protocol_changed',
        'viewport_changed',
        'browser_changed',
        'instrument_changed',
        'session_conditions_changed',
      ]),
    );
  });

  it('does not treat an independent Lighthouse navigation as journey coverage', () => {
    const candidate = createRunCoverageProfile({
      manifest: manifest('run_candidate'),
      evidence: [
        {
          ...evidence('run_candidate'),
          id: 'evidence_lighthouse_product',
          source: {
            type: 'lighthouse',
            tool: 'lighthouse-local',
            version: '12.6.1',
          },
        },
      ],
    });
    const result = assessCoverageComparability({
      reference: profile('run_reference'),
      candidate,
      requirement: {
        testId: 'product-test',
        journeyStage: 'product_detail',
        instruments: ['browser'],
      },
    });

    expect(result.reasons).toContainEqual({
      code: 'state_not_covered',
      detail: 'candidate:product_detail::*',
    });
  });
});

function profile(runId: string) {
  return createRunCoverageProfile({
    manifest: manifest(runId),
    evidence: [evidence(runId)],
  });
}

function manifest(
  runId: string,
  options: {
    readonly testStatus?: 'completed' | 'environment_blocked';
    readonly origin?: string;
    readonly protocolVersion?: string;
    readonly width?: number;
    readonly browserVersion?: string;
    readonly axeVersion?: string;
  } = {},
): SerializedRunManifest {
  const test =
    options.testStatus === 'environment_blocked'
      ? {
          test_id: 'product-test',
          sequence: 1,
          status: 'environment_blocked' as const,
          started_at: '2026-08-25T10:00:00.000Z',
          finished_at: '2026-08-25T10:00:01.000Z',
          reason: 'captcha' as const,
        }
      : {
          test_id: 'product-test',
          sequence: 1,
          status: 'completed' as const,
          started_at: '2026-08-25T10:00:00.000Z',
          finished_at: '2026-08-25T10:00:01.000Z',
          evidence_ids: [`evidence_${runId}`],
          finding_ids: [],
        };
  return {
    schema_version: '0.1',
    run_id: runId,
    status:
      options.testStatus === 'environment_blocked'
        ? 'completed_with_blocks'
        : 'completed',
    started_at: '2026-08-25T10:00:00.000Z',
    finished_at: '2026-08-25T10:00:01.000Z',
    configuration: {
      target_origin: options.origin ?? 'https://shop.example',
      headless: true,
      timeout_ms: 30000,
      viewport: {
        kind: 'desktop',
        width: options.width ?? 1440,
        height: 900,
      },
      configured_journey_inputs: ['homepage'],
      stop_before: ['place_order', 'confirm_purchase', 'submit_payment'],
      trusted_certificate_spki_count: 0,
      ai: { version: '0.1', provider: 'none' },
    },
    versions: {
      protocol: {
        id: 'full-flow',
        definition_version: options.protocolVersion ?? '0.1',
        schema_version: '0.1',
      },
      research_guide: { id: 'guide', version: '0.1' },
      evidence_schema_version: '0.1',
      finding_schema_version: '0.1',
      report_format_version: '0.1',
    },
    instruments: {
      runtime: { name: 'node', version: '22.16.0' },
      browser: {
        automation: { name: 'playwright', version: '1.62.1' },
        engine: {
          name: 'chromium',
          version: options.browserVersion ?? '150.0.0.0',
        },
      },
      axe: {
        status: 'used',
        version: options.axeVersion ?? '4.13.0',
      },
      lighthouse: { status: 'not_configured' },
      journey_adapters: [],
      ai_evaluator: { status: 'not_configured' },
    },
    tests: [test],
    counts: {
      tests: 1,
      completed: test.status === 'completed' ? 1 : 0,
      failed: 0,
      environment_blocked: test.status === 'environment_blocked' ? 1 : 0,
      skipped: 0,
      evidence: test.status === 'completed' ? 1 : 0,
      findings: 0,
    },
  };
}

function evidence(runId: string): SerializedEvidenceRecord {
  return {
    schema_version: '0.1',
    id: `evidence_${runId}`,
    kind: 'url',
    source: { type: 'browser' },
    captured_at: '2026-08-25T10:00:00.000Z',
    run_id: runId,
    test_id: 'product-test',
    page: {
      id: `page_${runId}`,
      url: 'https://shop.example/products/shoe',
      journey_stage: 'product_detail',
      state: 'configured',
    },
    action: { sequence: 1, type: 'capture' },
    artifacts: [],
    inline_data: { url: 'https://shop.example/products/shoe' },
    redaction: { status: 'not_required' },
  };
}
