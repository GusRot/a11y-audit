import { existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { PreparedRunConfiguration } from '../../src/cli/run-command.js';
import type { ProtocolDefinition } from '../../src/protocol/index.js';
import { executePreparedBrowserAudit } from '../../src/run/index.js';
import { createHtmlReport, createJsonReport } from '../../src/report/index.js';
import { createRunManifest } from '../../src/run/run-manifest.js';
import { collectRunInstrumentVersions } from '../../src/run/instrument-versions.js';

const chromiumInstalled = existsSync(chromium.executablePath());

describe.skipIf(!chromiumInstalled)('automatic audit regressions', () => {
  let server: Server;
  let origin: string;
  const temporaryDirectories: string[] = [];

  beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.end(
        request.url === '/broken'
          ? `<!doctype html><html lang="en"><head><title>Broken</title></head><body>
              <button aria-controls="missing"></button>
              <button class="hidden-reference" aria-controls="also-missing" style="display:none">Hidden</button>
              <p style="color:#777;background:#888">Low contrast text</p>
              <img src="product.png">
              <img class="empty-template" loading="lazy">
              <h1>Store</h1><a href="/featured"><h3>Featured products</h3></a>
              <section style="display:none"><h6>Hidden implementation heading</h6></section>
              <nav><a href="#one">One</a></nav><nav><a href="#two">Two</a></nav>
              <aside role="dialog">First dialog</aside><aside role="dialog">Second dialog</aside>
              <span role="button"></span>
            </body></html>`
          : `<!doctype html><html lang="en"><head><title>Accessible</title></head><body>
              <button aria-controls="panel" style="color:#000;background:#fff">Open panel</button>
              <section id="panel">Panel</section>
              <img src="decoration.png" alt="">
              <h1>Store</h1><h2>Featured products</h2>
              <nav aria-label="Products"><a href="#one">One</a></nav><nav aria-label="Account"><a href="#two">Two</a></nav>
              <span role="button" aria-label="Open filters"></span>
            </body></html>`,
      );
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) =>
        error === undefined ? resolve() : reject(error),
      );
    });
    await Promise.all(
      temporaryDirectories.map((directory) =>
        rm(directory, { recursive: true, force: true }),
      ),
    );
  });

  it('reports broken labels, contrast and ARIA references', async () => {
    const result = await execute('/broken');
    const rules = result.findings.map((finding) => finding.component.name);
    const unnamedControl = result.findings.find(
      (finding) => finding.component.name === 'button-name',
    );

    expect(rules).toEqual(
      expect.arrayContaining([
        'button-name',
        'color-contrast',
        'aria-controls-reference-exists',
        'image-alt',
        'heading-order',
        'duplicate-landmark-name-navigation',
        'role-control-name',
      ]),
    );
    expect(unnamedControl).toMatchObject({
      status: 'confirmed_automated',
      finalPriority: 'high',
      scientificProvenance: {
        category: 'semantic_labeling',
        wcagCriteria: ['4.1.2'],
      },
      detectors: [expect.objectContaining({ type: 'axe', name: 'axe-core' })],
    });
    expect(unnamedControl?.occurrences).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          selector: 'button[aria-controls="missing"]',
          html: expect.stringContaining('<button'),
        }),
      ]),
    );
    expect(unnamedControl?.evidenceIds).toHaveLength(1);
    const headingOrder = result.findings.find(
      (finding) => finding.component.name === 'heading-order',
    );
    expect(headingOrder?.occurrences).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ selector: 'a[href="/featured"] > h3' }),
      ]),
    );
    const ariaReference = result.findings.find(
      (finding) => finding.component.name === 'aria-controls-reference-exists',
    );
    expect(ariaReference?.occurrences).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ selector: '.hidden-reference' }),
      ]),
    );
    const imageAlt = result.findings.find(
      (finding) => finding.component.name === 'image-alt',
    );
    expect(imageAlt?.occurrences).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ selector: '.empty-template' }),
      ]),
    );
    expect(headingOrder?.occurrences).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ html: expect.stringContaining('<h6') }),
      ]),
    );
    expect(rules).not.toContain('duplicate-landmark-name-dialog');
    expect(
      result.evidence.find(
        (evidence) => evidence.id === unnamedControl?.evidenceIds[0],
      ),
    ).toMatchObject({
      kind: 'axe_results',
      source: { type: 'axe' },
      runId: result.id,
    });
  });

  it('does not create those findings for the accessible fixture', async () => {
    const result = await execute('/accessible');
    const rules = result.findings.map((finding) => finding.component.name);

    expect(rules).not.toContain('button-name');
    expect(rules).not.toContain('color-contrast');
    expect(rules).not.toContain('aria-controls-reference-exists');
    expect(rules).not.toContain('image-alt');
    expect(rules).not.toContain('heading-order');
    expect(rules).not.toContain('duplicate-landmark-name-navigation');
    expect(rules).not.toContain('role-control-name');
  });

  it('persists cropped automatic-finding screenshots and scoring metadata', async () => {
    const outputDirectory = await mkdtemp(
      join(tmpdir(), 'a11y-auto-screenshots-'),
    );
    temporaryDirectories.push(outputDirectory);
    const prepared = configuration(`${origin}/broken`, outputDirectory);
    const configured = {
      ...prepared,
      protocol: {
        ...prepared.protocol,
        tests: prepared.protocol.tests.map((test) => ({
          ...test,
          evidence: {
            ...test.evidence,
            screenshotPolicy: 'on_failure' as const,
          },
        })),
      },
    };
    const result = await executePreparedBrowserAudit(configured);
    expect(result.status).toBe('completed');
    for (const action of ['run_axe', 'run_dom_rules']) {
      const evidence = result.evidence.find(
        (item) => item.action.type === action,
      )!;
      const images = evidence.artifacts.filter(
        (artifact) => artifact.kind === 'image',
      );
      expect(images.length).toBeGreaterThan(0);
      const image = await readFile(join(outputDirectory, images[0]!.path));
      expect(image.subarray(0, 8)).toEqual(
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      );
      expect(images[0]!.sha256).toMatch(/^[a-f0-9]{64}$/);
    }
    const manifest = createRunManifest(
      configured,
      result,
      await collectRunInstrumentVersions(),
    );
    const report = createJsonReport(manifest, result);
    expect(report.summary.accessibility_score?.value).not.toBeNull();
    expect(report.summary.accessibility_score?.failed).toBeGreaterThan(0);
    const html = createHtmlReport(report);
    expect(html).toContain('Automated accessibility score');
    expect(html).toContain('Affected elements');
    expect(html).toContain('.issue-1.png');
  }, 30_000);

  async function execute(path: string) {
    const outputDirectory = await mkdtemp(
      join(tmpdir(), 'a11y-automatic-regression-'),
    );
    temporaryDirectories.push(outputDirectory);
    const targetUrl = `${origin}${path}`;
    return executePreparedBrowserAudit(
      configuration(targetUrl, outputDirectory),
    );
  }
});

function configuration(
  targetUrl: string,
  outputDirectory: string,
): PreparedRunConfiguration {
  return {
    targetUrl,
    protocolPath: 'inline-regression-protocol',
    outputDirectory,
    headless: true,
    browserTimeoutMs: 5_000,
    protocol: protocol(targetUrl),
  };
}

function protocol(targetUrl: string): ProtocolDefinition {
  return {
    schemaVersion: '0.1',
    metadata: {
      id: 'automatic-regression',
      version: '0.1',
      name: 'Automatic regression fixtures',
    },
    scope: {
      platform: 'web',
      viewport: { kind: 'desktop', width: 1280, height: 720 },
      domain: 'ecommerce',
    },
    standard: { name: 'WCAG', version: '2.1', targetLevel: 'AA' },
    researchBasis: {
      artifact: 'priority_accessibility_verification_guide',
      version: '0.1',
    },
    journey: {
      id: 'fixture',
      inputs: { homepage: { source: 'static', value: targetUrl } },
      stages: ['homepage'],
      stopBefore: ['place_order', 'confirm_purchase', 'submit_payment'],
    },
    tests: [
      {
        id: 'automatic-accessibility',
        category: 'semantic_labeling',
        researchPriority: 'high',
        wcag: ['1.1.1', '1.3.1', '1.4.3', '4.1.2'],
        objective: 'Check labels, contrast and ARIA references.',
        executor: {
          type: 'scripted_browser',
          actions: [
            { type: 'goto', target: 'homepage', risk: 'safe' },
            {
              type: 'run_axe',
              rules: ['button-name', 'color-contrast'],
              risk: 'safe',
            },
            { type: 'run_dom_rules', risk: 'safe' },
          ],
        },
        evidence: { collect: ['axe_results'] },
        evaluator: {
          type: 'rule',
          assertion: { type: 'automatic_results_evaluated' },
        },
      },
    ],
  };
}
