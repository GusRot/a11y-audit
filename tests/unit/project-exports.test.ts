import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  createProjectHtmlExport,
  createProjectMarkdownExport,
  createProjectSarifExport,
  persistProjectExports,
  type ProjectExportData,
} from '../../src/project/index.js';

describe('project backlog exports', () => {
  it('uses the stable issue ID while preserving snapshot finding identity', () => {
    const markdown = createProjectMarkdownExport(data());
    const html = createProjectHtmlExport(data());
    const sarif = createProjectSarifExport(data());
    const result = (sarif.runs[0]!['results'] as Record<string, unknown>[])[0]!;

    expect(markdown).toContain('STORE-A11Y-0001');
    expect(markdown).toContain('finding\\_snapshot\\_one');
    expect(markdown).toContain('runs/run_one/report.html');
    expect(markdown).toContain('8 pontos');
    expect(html).toContain('<code>STORE-A11Y-0001</code>');
    expect(html).toContain('<code>finding_snapshot_one</code>');
    expect(result).toMatchObject({
      ruleId: 'STORE-A11Y-0001',
      partialFingerprints: {
        'a11yAuditIssueId/v1': 'STORE-A11Y-0001',
        'a11yAuditFindingId/v1': 'finding_snapshot_one',
      },
      properties: {
        issueId: 'STORE-A11Y-0001',
        findingId: 'finding_snapshot_one',
        runId: 'run_one',
        engineeringEffort: 8,
      },
    });
  });

  it('escapes active HTML and rejects non-HTTP finding links', () => {
    const unsafe = data('javascript:alert(1)');
    const html = createProjectHtmlExport(unsafe);
    const markdown = createProjectMarkdownExport(unsafe);
    const sarif = createProjectSarifExport(unsafe);
    const result = (sarif.runs[0]!['results'] as Record<string, unknown>[])[0]!;

    expect(html).not.toContain('href="javascript:');
    expect(html).toContain('href="#"');
    expect(html).toContain('&lt;strong&gt;Unsafe&lt;/strong&gt;');
    expect(markdown).not.toContain('javascript:');
    expect(result['locations']).toEqual([]);
  });

  it('persists all three project formats', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'a11y-exports-'));
    const paths = await persistProjectExports(directory, data());

    expect(await readFile(paths.markdown, 'utf8')).toContain('STORE-A11Y-0001');
    expect(await readFile(paths.html, 'utf8')).toContain(
      'Backlog de acessibilidade',
    );
    expect(JSON.parse(await readFile(paths.sarif, 'utf8'))).toMatchObject({
      version: '2.1.0',
    });
  });
});

function data(pageUrl = 'https://shop.example/product/one'): ProjectExportData {
  return {
    project: {
      id: 'store',
      name: 'Store',
      origin: 'https://shop.example',
    },
    generatedAt: '2026-08-26T10:00:00.000Z',
    items: [
      {
        issueId: 'STORE-A11Y-0001',
        workflowStatus: 'open',
        highestPriority: 'high',
        firstSeenAt: '2026-08-25T10:00:00.000Z',
        lastSeenAt: '2026-08-26T10:00:00.000Z',
        observationCount: 2,
        latestRunId: 'run_one',
        latestFindingId: 'finding_snapshot_one',
        engineeringEffort: 8,
        finding: {
          schema_version: '0.1',
          id: 'finding_snapshot_one',
          title: '<strong>Unsafe</strong>',
          scientific_provenance: {
            guide: { id: 'guide', version: '0.1' },
            category: 'semantic_labeling',
            empirical_priority: 'high',
            wcag_criteria: ['4.1.2'],
          },
          final_priority: 'high',
          technical_impact: 'serious',
          journey_impact: 'none',
          status: 'confirmed_automated',
          confidence: 1,
          page: {
            id: 'page_one',
            url: pageUrl,
            journey_stage: 'product_detail',
          },
          component: { name: 'button-name', selector: '#buy', role: 'button' },
          description: 'Button has no accessible name.',
          reproduction: {
            initial_state: 'product',
            steps: [{ sequence: 1, instruction: 'Inspect the button' }],
          },
          expected: 'Named button',
          observed: 'Unnamed button',
          evidence_ids: ['evidence_one'],
          recommendation: 'Add an accessible name.',
          detectors: [{ type: 'axe', name: 'button-name' }],
          ownership: { type: 'first_party' },
        },
      },
    ],
  };
}
