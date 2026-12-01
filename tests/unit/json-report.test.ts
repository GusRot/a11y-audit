import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  createJsonReport,
  createHtmlReport,
  createMarkdownReport,
  JsonReportError,
  persistJsonReport,
  SCIENTIFIC_REPORT_LIMITATIONS,
} from '../../src/report/index.js';
import type { SerializedRunManifest } from '../../src/run/index.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('JSON report', () => {
  it('creates a versioned and schema-validated source of truth', () => {
    const report = createJsonReport(manifest(), {
      id: 'run_report',
      evidence: [],
      findings: [],
    });

    expect(report).toMatchObject({
      schema_version: '0.1',
      run_manifest: manifest(),
      summary: {
        pages: [],
        tests: { total: 0, completed: 0, failed: 0 },
        environment_blocks: { total: 0 },
        findings: { total: 0 },
      },
      evidence: [],
      findings: [],
    });
    expect(report.coverage.limitations).toEqual(SCIENTIFIC_REPORT_LIMITATIONS);
    expect(report.coverage.limitations).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/not an accessibility certification/i),
        expect.stringMatching(/does not replace testing with disabled users/i),
        expect.stringMatching(/must not be generalized/i),
      ]),
    );
  });

  it('counts environmental block reasons with stable zero values', () => {
    const base = manifest();
    const report = createJsonReport(
      {
        ...base,
        status: 'completed_with_blocks',
        tests: [
          {
            test_id: 'checkout',
            sequence: 1,
            status: 'environment_blocked',
            started_at: '2026-08-23T12:00:00.000Z',
            finished_at: '2026-08-23T12:00:01.000Z',
            reason: 'captcha',
          },
        ],
        counts: {
          ...base.counts,
          tests: 1,
          environment_blocked: 1,
        },
      },
      { id: 'run_report', evidence: [], findings: [] },
    );

    expect(report.summary.environment_blocks).toEqual({
      total: 1,
      by_reason: {
        timeout: 0,
        captcha: 1,
        inventory_unavailable: 0,
        authentication_required: 0,
        external_service_unavailable: 0,
        focus_visible_unsupported: 0,
      },
    });
  });

  it('rejects mismatched run identity and counts', () => {
    expect(() =>
      createJsonReport(manifest(), {
        id: 'run_other',
        evidence: [],
        findings: [],
      }),
    ).toThrowError(JsonReportError);
    expect(() =>
      createJsonReport(
        { ...manifest(), counts: { ...manifest().counts, findings: 1 } },
        { id: 'run_report', evidence: [], findings: [] },
      ),
    ).toThrowError(JsonReportError);
  });

  it('persists report.json atomically with owner-only permissions', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'a11y-json-report-'));
    temporaryDirectories.push(directory);
    const report = createJsonReport(manifest(), {
      id: 'run_report',
      evidence: [],
      findings: [],
    });

    const path = await persistJsonReport(join(directory, 'run'), report);

    expect(path).toBe(join(directory, 'run', 'report.json'));
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(report);
    expect((await stat(path)).mode & 0o777).toBe(0o600);
  });

  it('projects Lighthouse score, audits, version, and LHR by state', () => {
    const base = manifest();
    const report = createJsonReport(
      {
        ...base,
        instruments: {
          ...base.instruments,
          lighthouse: { status: 'used', version: '12.6.1' },
        },
        tests: [
          {
            test_id: 'journey',
            sequence: 1,
            status: 'completed',
            started_at: base.started_at,
            finished_at: base.finished_at,
            evidence_ids: ['evidence_lighthouse_product_detail'],
            finding_ids: [],
          },
        ],
        counts: {
          ...base.counts,
          tests: 1,
          completed: 1,
          evidence: 1,
        },
      },
      {
        id: 'run_report',
        findings: [],
        evidence: [
          {
            schemaVersion: '0.1',
            id: 'evidence_lighthouse_product_detail',
            kind: 'action',
            source: {
              type: 'lighthouse',
              tool: 'lighthouse-local',
              version: '12.6.1',
            },
            capturedAt: base.finished_at,
            runId: 'run_report',
            testId: 'journey',
            page: {
              id: 'page_lighthouse_product_detail',
              url: 'https://shop.example/products/shoe',
              journeyStage: 'product_detail',
            },
            action: { sequence: 1, type: 'capture' },
            artifacts: [
              {
                id: 'artifact_lighthouse_product_detail',
                kind: 'json',
                path: 'tests/journey/product-detail.lighthouse.json',
                mediaType: 'application/json',
              },
            ],
            inlineData: {
              accessibility_score: 0.91,
              audits: [
                {
                  id: 'button-name',
                  title: 'Buttons have an accessible name',
                  score: 0,
                  score_display_mode: 'binary',
                },
              ],
            },
            redaction: { status: 'not_required' },
          },
        ],
      },
    );

    expect(report.summary.lighthouse.states[0]).toMatchObject({
      journey_stage: 'product_detail',
      version: '12.6.1',
      accessibility_score: 0.91,
      lhr_path: 'tests/journey/product-detail.lighthouse.json',
      audits: [{ id: 'button-name', score: 0 }],
    });
    expect(createMarkdownReport(report)).toContain(
      'Accessibility score: 91/100',
    );
    const html = createHtmlReport(report);
    expect(html).toContain('Lighthouse by state');
    expect(html).toContain('Audits (1)');
    expect(html).toContain('product-detail.lighthouse.json');
    expect(html).toContain('not WCAG approval or certification');
    expect(html).toContain('class="gauge-ring-value"');
    expect(html).toContain('stroke-dasharray="194.40 213.63"');
  });
});

function manifest(): SerializedRunManifest {
  return {
    schema_version: '0.1',
    run_id: 'run_report',
    status: 'completed',
    started_at: '2026-08-23T12:00:00.000Z',
    finished_at: '2026-08-23T12:00:01.000Z',
    configuration: {
      target_origin: 'https://shop.example',
      headless: true,
      timeout_ms: 30_000,
      viewport: { kind: 'desktop', width: 1440, height: 900 },
      configured_journey_inputs: [],
      stop_before: ['place_order', 'confirm_purchase', 'submit_payment'],
      ai: { version: '0.1', provider: 'none' },
    },
    versions: {
      protocol: {
        id: 'ecommerce-priority-a11y',
        definition_version: '0.1',
        schema_version: '0.1',
      },
      research_guide: {
        id: 'priority_accessibility_verification_guide',
        version: '0.1',
      },
      evidence_schema_version: '0.1',
      finding_schema_version: '0.1',
      report_format_version: '0.1',
    },
    instruments: {
      runtime: { name: 'node', version: '22.0.0' },
      browser: {
        automation: { name: 'playwright', version: '1.62.1' },
        engine: { name: 'chromium', version: '140.0.0.0' },
      },
      axe: { status: 'available_not_used', version: '4.13.0' },
      lighthouse: { status: 'not_configured' },
      journey_adapters: [],
      ai_evaluator: { status: 'not_configured' },
    },
    tests: [],
    counts: {
      tests: 0,
      completed: 0,
      failed: 0,
      environment_blocked: 0,
      skipped: 0,
      evidence: 0,
      findings: 0,
    },
  };
}
