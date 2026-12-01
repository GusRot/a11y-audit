import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { PreparedRunConfiguration } from '../../src/cli/run-command.js';
import type { EvidenceRecord } from '../../src/evidence/index.js';
import {
  loadProtocol,
  type ProtocolDefinition,
} from '../../src/protocol/index.js';
import { executePreparedBrowserAudit } from '../../src/run/index.js';

const chromiumInstalled = existsSync(chromium.executablePath());
const fixture = readFileSync(
  fileURLToPath(
    new URL('../fixtures/journey/store-native.html', import.meta.url),
  ),
  'utf8',
);

describe.skipIf(!chromiumInstalled)('safe complete ecommerce journey', () => {
  let server: Server;
  let origin: string;
  const directories: string[] = [];

  beforeAll(async () => {
    server = createServer((_request, response) => {
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.end(fixture);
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
      directories.map((directory) =>
        rm(directory, { recursive: true, force: true }),
      ),
    );
  });

  it('runs home through checkout start with evidence and without submitting purchase', async () => {
    const outputDirectory = await mkdtemp(join(tmpdir(), 'a11y-safe-journey-'));
    directories.push(outputDirectory);
    const result = await executePreparedBrowserAudit(
      configuration(origin, outputDirectory),
    );

    expect(result.status).toBe('completed');
    expect(result.tests).toEqual([
      expect.objectContaining({
        testId: 'complete-safe-journey',
        status: 'completed',
      }),
    ]);
    expect(result.findings).toEqual([]);
    expect(result.evidence.map((item) => item.kind)).toEqual([
      'visible_interactive_elements',
      'dom_changes',
      'visible_interactive_elements',
      'visible_interactive_elements',
      'dom_snippet',
    ]);

    const [product, addition, cart, checkout, finalDom] = await Promise.all(
      result.evidence.map((evidence) =>
        readArtifact(outputDirectory, evidence),
      ),
    );
    expect(product).toMatchObject({
      productSelected: true,
      interactionMode: 'keyboard',
      unresolvedRequiredGroups: [],
      keyboardOperations: expect.arrayContaining([
        expect.objectContaining({ reached: true, activated: true }),
      ]),
      keyboardOverlayChecks: [
        expect.objectContaining({
          kind: 'menu',
          opened: true,
          arrowOperated: true,
          dismissed: true,
          focusReturned: true,
          keys: expect.arrayContaining(['ArrowDown', 'Escape']),
        }),
      ],
    });
    expect(addition).toMatchObject({
      confirmed: true,
      feedbackCommunicated: true,
      interactionMode: 'keyboard',
      keyboardOperation: {
        reached: true,
        activated: true,
        activationKey: 'Enter',
      },
    });
    expect(cart).toMatchObject({
      complete: true,
      itemPresent: true,
      interactionMode: 'keyboard',
      keyboardOperation: {
        reached: true,
        activated: true,
        activationKey: 'Enter',
      },
      quantity: { present: true, value: '1' },
      price: { present: true },
      checkout: { present: true },
    });
    expect(checkout).toMatchObject({
      reached: true,
      contentPresent: true,
      formPresent: true,
      interactionMode: 'keyboard',
      keyboardOperation: {
        reached: true,
        activated: true,
        activationKey: 'Enter',
      },
    });
    expect(finalDom).toContain('id="checkout"');
    expect(finalDom).toContain('Place order');
    expect(finalDom).not.toContain('data-purchase-submitted');
  });
  it('runs the shipped full-flow protocol to the end on the native fixture', async () => {
    const outputDirectory = await mkdtemp(join(tmpdir(), 'a11y-full-flow-'));
    directories.push(outputDirectory);
    const shipped = await loadProtocol(
      fileURLToPath(
        new URL('../../protocols/ecommerce-full-flow.yaml', import.meta.url),
      ),
      { environment: { AUDIT_BASE_URL: origin } },
    );
    const result = await executePreparedBrowserAudit({
      ...configuration(origin, outputDirectory),
      protocolPath: 'protocols/ecommerce-full-flow.yaml',
      protocol: shipped,
    });

    // Two visible <main> elements at checkout used to abort capture_dom, and
    // a native select already on its last option was reported as inoperable.
    expect(result.tests.map((test) => test.status)).toEqual([
      'completed',
      'completed',
    ]);
    expect(
      result.findings.filter((finding) =>
        finding.title.includes('product_selector'),
      ),
    ).toEqual([]);
  }, 60_000);
});

async function readArtifact(
  outputDirectory: string,
  evidence: EvidenceRecord,
): Promise<unknown> {
  const content = await readFile(
    join(outputDirectory, evidence.artifacts[0]!.path),
    'utf8',
  );
  return evidence.kind === 'dom_snippet' ? content : JSON.parse(content);
}

function configuration(
  targetUrl: string,
  outputDirectory: string,
): PreparedRunConfiguration {
  return {
    targetUrl,
    protocolPath: 'inline-safe-complete-journey',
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
      id: 'safe-complete-journey',
      version: '0.1',
      name: 'Safe complete ecommerce journey',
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
      id: 'safe-storefront',
      inputs: {
        homepage: { source: 'static', value: targetUrl },
        product: { source: 'static', value: 'Trail shoe' },
      },
      stages: [
        'homepage',
        'product_listing',
        'product_detail',
        'cart',
        'checkout_start',
      ],
      stopBefore: ['place_order', 'confirm_purchase', 'submit_payment'],
    },
    tests: [
      {
        id: 'complete-safe-journey',
        category: 'dynamic_content',
        researchPriority: 'high',
        wcag: ['2.1.1', '2.4.3', '3.3.2'],
        objective:
          'Exercise the configured ecommerce journey without submitting a purchase.',
        executor: {
          type: 'scripted_browser',
          actions: [
            { type: 'goto', target: 'homepage', risk: 'safe' },
            {
              type: 'select_product_variants',
              interactionMode: 'keyboard',
              risk: 'safe',
            },
            {
              type: 'run_add_to_cart',
              interactionMode: 'keyboard',
              risk: 'safe',
            },
            {
              type: 'run_cart_test',
              productInput: 'product',
              interactionMode: 'keyboard',
              risk: 'safe',
            },
            {
              type: 'run_checkout_start_test',
              interactionMode: 'keyboard',
              risk: 'safe',
            },
            { type: 'capture_dom', target: 'body', risk: 'safe' },
          ],
        },
        evidence: {
          collect: [
            'dom_changes',
            'visible_interactive_elements',
            'dom_snippet',
          ],
        },
        evaluator: {
          type: 'rule',
          assertion: { type: 'safe_journey_completed' },
        },
      },
    ],
  };
}
