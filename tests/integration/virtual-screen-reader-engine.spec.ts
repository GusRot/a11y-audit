import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  loadVirtualScreenReaderClassicScript,
  VirtualScreenReaderEngine,
} from '../../src/browser/index.js';
import type { PreparedRunConfiguration } from '../../src/cli/run-command.js';
import type { ProtocolDefinition } from '../../src/protocol/index.js';
import { executePreparedBrowserAudit } from '../../src/run/index.js';

const chromiumInstalled = existsSync(chromium.executablePath());

describe.skipIf(!chromiumInstalled)('virtual screen reader engine', () => {
  let server: Server;
  let externalServer: Server;
  let origin: string;
  let externalOrigin: string;
  const directories: string[] = [];

  beforeAll(async () => {
    externalServer = createServer((_request, response) => {
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.end('<main>Third-party payment content</main>');
    });
    await new Promise<void>((resolve, reject) => {
      externalServer.once('error', reject);
      externalServer.listen(0, '127.0.0.1', resolve);
    });
    externalOrigin = `http://127.0.0.1:${(externalServer.address() as AddressInfo).port}`;
    server = createServer((request, response) => {
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.setHeader('content-security-policy', "script-src 'none'");
      const frames =
        request.url === '/frames'
          ? `<span id="payment-label">Secure payment</span><iframe id="payment" aria-labelledby="payment-label" title="Ignored title" src="${externalOrigin}/payment"></iframe><iframe id="chat" aria-label="Customer chat" src="${externalOrigin}/chat"></iframe><label for="survey">Customer survey</label><iframe id="survey" src="${externalOrigin}/survey"></iframe><iframe id="support" alt="Support chat" src="${externalOrigin}/support"></iframe><iframe id="video" title="Product video" src="${externalOrigin}/video"></iframe><iframe id="fallback" src="${externalOrigin}/fallback">Legacy frame text</iframe><iframe id="unnamed" src="${externalOrigin}/unnamed"></iframe><iframe id="same-origin" src="/same"></iframe>`
          : '';
      response.end(
        `<!doctype html><html lang="en"><title>Fixture</title><body><main><h1>Products</h1><button>Open cart</button></main>${frames}</body></html>`,
      );
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await Promise.all(
      [server, externalServer].map(
        (current) =>
          new Promise<void>((resolve, reject) => {
            current.close((error) =>
              error === undefined ? resolve() : reject(error),
            );
          }),
      ),
    );
    await Promise.all(
      directories.map((directory) =>
        rm(directory, { recursive: true, force: true }),
      ),
    );
  });

  it('injects a classic bundle before navigation even under strict CSP', async () => {
    const script = await loadVirtualScreenReaderClassicScript();
    expect(script).not.toMatch(/\bimport\s*\(/u);
    expect(script).not.toMatch(/blob:/iu);
    expect(script).not.toMatch(/\bexport\s*\{/u);

    const browser = await chromium.launch({ headless: true });
    try {
      const context = await browser.newContext();
      const engine = new VirtualScreenReaderEngine();
      await engine.install(context);
      const page = await context.newPage();
      await page.goto(`${origin}/frames`);
      await engine.start(page);

      await page.keyboard.press('Tab');

      const snapshot = await engine.snapshot(page);
      expect(snapshot.spokenPhraseLog.length).toBeGreaterThan(0);
      expect(snapshot.itemText).toMatch(/Open cart/i);
      expect(snapshot.spokenPhrase).toMatch(/Open cart/i);
      expect(snapshot.spokenPhraseLog.join(' ')).toMatch(/Open cart/i);
      expect(snapshot.readingOrder).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            accessibleName: expect.stringMatching(/Open cart/i),
            role: 'button',
            spokenPhrase: expect.stringMatching(/Open cart/i),
          }),
        ]),
      );
      expect(snapshot.readingOrder.map((entry) => entry.sequence)).toEqual(
        snapshot.readingOrder.map((_entry, index) => index + 1),
      );
      expect(snapshot.focusOrderComparison).toEqual({
        focusOrder: [],
        matchedCount: 0,
        divergences: [],
        consistent: true,
      });
      expect(snapshot.crossOriginIframes).toEqual([
        {
          selector: '#payment',
          frameOrigin: externalOrigin,
          relation: 'cross_origin',
          accessibleName: 'Secure payment',
          nameSource: 'aria-labelledby',
          resolution: 'heuristic',
        },
        {
          selector: '#chat',
          frameOrigin: externalOrigin,
          relation: 'cross_origin',
          accessibleName: 'Customer chat',
          nameSource: 'aria-label',
          resolution: 'heuristic',
        },
        {
          selector: '#survey',
          frameOrigin: externalOrigin,
          relation: 'cross_origin',
          accessibleName: 'Customer survey',
          nameSource: 'label',
          resolution: 'heuristic',
        },
        {
          selector: '#support',
          frameOrigin: externalOrigin,
          relation: 'cross_origin',
          accessibleName: 'Support chat',
          nameSource: 'alt',
          resolution: 'heuristic',
        },
        {
          selector: '#video',
          frameOrigin: externalOrigin,
          relation: 'cross_origin',
          accessibleName: 'Product video',
          nameSource: 'title',
          resolution: 'heuristic',
        },
        {
          selector: '#fallback',
          frameOrigin: externalOrigin,
          relation: 'cross_origin',
          accessibleName: 'Legacy frame text',
          nameSource: 'text',
          resolution: 'heuristic',
        },
        {
          selector: '#unnamed',
          frameOrigin: externalOrigin,
          relation: 'cross_origin',
          accessibleName: null,
          nameSource: 'none',
          resolution: 'heuristic',
        },
      ]);
      const divergent = await engine.snapshot(page, [
        {
          selector: '#missing',
          accessibleName: 'Missing control',
          role: 'button',
        },
      ]);
      expect(divergent.focusOrderComparison).toMatchObject({
        matchedCount: 0,
        consistent: false,
        divergences: [
          {
            focusSequence: 1,
            selector: '#missing',
            reason: 'not_visited_or_out_of_order',
          },
        ],
      });
      await engine.stop(page);
    } finally {
      await browser.close();
    }
  });

  it('persists the current announcement with run, test, page and action provenance', async () => {
    const outputDirectory = await mkdtemp(
      join(tmpdir(), 'a11y-screen-reader-evidence-'),
    );
    directories.push(outputDirectory);
    const result = await executePreparedBrowserAudit(
      configuration(origin, outputDirectory),
    );

    expect(result.status).toBe('completed');
    expect(result.evidence).toHaveLength(1);
    expect(result.evidence[0]).toMatchObject({
      kind: 'screen_reader_announcement',
      source: { type: 'browser', tool: 'playwright' },
      runId: result.id,
      testId: 'screen-reader-announcement',
      action: {
        sequence: 3,
        type: 'capture_screen_reader_announcement',
      },
      inlineData: { scope: 'virtual_cursor' },
    });
    const artifact = JSON.parse(
      await readFile(
        join(outputDirectory, result.evidence[0]!.artifacts[0]!.path),
        'utf8',
      ),
    ) as {
      itemText: string;
      spokenPhrase: string;
      readingOrder: Array<{
        accessibleName: string | null;
        role: string | null;
        sequence: number;
      }>;
      focusOrderComparison: {
        focusOrder: Array<{
          accessibleName: string;
          role: string;
          selector: string;
        }>;
        matchedCount: number;
        divergences: unknown[];
        consistent: boolean;
      };
    };
    expect(artifact.itemText).toMatch(/Open cart/i);
    expect(artifact.spokenPhrase).toMatch(/Open cart/i);
    expect(artifact.readingOrder).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accessibleName: expect.stringMatching(/Open cart/i),
          role: 'button',
        }),
      ]),
    );
    expect(artifact.focusOrderComparison).toMatchObject({
      focusOrder: [
        {
          selector: 'main > button',
          accessibleName: 'Open cart',
          role: 'button',
        },
      ],
      matchedCount: 1,
      divergences: [],
      consistent: true,
    });
  });
});

function configuration(
  targetUrl: string,
  outputDirectory: string,
): PreparedRunConfiguration {
  return {
    targetUrl,
    protocolPath: 'inline-screen-reader-evidence',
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
      id: 'screen-reader-evidence',
      version: '0.1',
      name: 'Screen reader evidence',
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
        id: 'screen-reader-announcement',
        category: 'semantic_labeling',
        researchPriority: 'high',
        wcag: ['1.3.1', '4.1.2'],
        objective: 'Capture the announcement produced for keyboard focus.',
        executor: {
          type: 'scripted_browser',
          actions: [
            { type: 'goto', target: 'homepage', risk: 'safe' },
            { type: 'press', key: 'Tab', risk: 'safe' },
            {
              type: 'capture_screen_reader_announcement',
              risk: 'safe',
            },
          ],
        },
        evidence: { collect: ['screen_reader_announcement'] },
        evaluator: {
          type: 'rule',
          assertion: { type: 'announcement_captured' },
        },
      },
    ],
  };
}
