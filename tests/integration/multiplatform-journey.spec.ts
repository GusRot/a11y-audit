import { existsSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { BrowserRunner } from '../../src/browser/index.js';
import { ConfigurableJourneyAdapter } from '../../src/journey/index.js';

const chromiumInstalled = existsSync(chromium.executablePath());
const fixtures = new Map([
  ['/native', readFixture('store-native.html')],
  ['/aria', readFixture('store-aria.html')],
]);

describe.skipIf(!chromiumInstalled)('multiplatform ecommerce journey', () => {
  let server: Server;
  let origin: string;

  beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.end(fixtures.get(request.url ?? '') ?? 'not found');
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
  });

  it.each(['/native', '/aria'])(
    'runs the same journey against %s',
    async (path) => {
      const runner = await BrowserRunner.launch({
        headless: true,
        timeoutMs: 5_000,
        viewport: { kind: 'desktop', width: 1280, height: 720 },
        authorizedUrl: origin,
        journeyInputs: {},
        journeyAdapter: new ConfigurableJourneyAdapter({
          id: 'portable_fixture',
          version: '1.0',
          baseUrl: origin,
          urls: { homepage: path },
          inputs: { product: 'Trail shoe' },
        }),
      });
      try {
        await runner.execute({
          type: 'goto',
          target: 'homepage',
          risk: 'safe',
        });
        const product = await runner.execute({
          type: 'select_product_variants',
          productInput: 'product',
          risk: 'safe',
        });
        const addition = await runner.execute({
          type: 'run_add_to_cart',
          risk: 'safe',
        });
        const cart = await runner.execute({
          type: 'run_cart_test',
          productInput: 'product',
          risk: 'safe',
        });
        const checkout = await runner.execute({
          type: 'run_checkout_start_test',
          risk: 'safe',
        });

        expect(
          product.type === 'select_product_variants' &&
            product.results.productSelected &&
            product.results.unresolvedRequiredGroups.length === 0 &&
            product.results.selections.some(
              (selection) => selection.control === 'select',
            ) &&
            product.results.selections.some(
              (selection) => selection.control === 'radio',
            ),
        ).toBe(true);
        expect(
          addition.type === 'run_add_to_cart' && addition.results.confirmed,
        ).toBe(true);
        expect(cart.type === 'run_cart_test' && cart.results.complete).toBe(
          true,
        );
        expect(
          checkout.type === 'run_checkout_start_test' &&
            checkout.results.reached &&
            checkout.results.contentPresent &&
            checkout.results.formPresent &&
            checkout.results.interactiveControlCount >= 2,
        ).toBe(true);
        if (
          addition.type === 'run_add_to_cart' &&
          cart.type === 'run_cart_test'
        ) {
          expect(addition.results.feedbackCommunicated).toBe(true);
          expect(cart.results.itemPresent).toBe(true);
          expect(cart.results.quantity.present).toBe(true);
          expect(cart.results.price.present).toBe(true);
          expect(cart.results.checkout.present).toBe(true);
          expect(
            path === '/native'
              ? cart.results.actions.includes('Remove item')
              : cart.results.actions.includes('Update quantity'),
          ).toBe(true);
        }
      } finally {
        await runner.close();
      }
    },
  );
});

function readFixture(name: string): string {
  return readFileSync(
    fileURLToPath(new URL(`../fixtures/journey/${name}`, import.meta.url)),
    'utf8',
  );
}
