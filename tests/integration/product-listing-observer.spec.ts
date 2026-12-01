import { existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { chromium, type Browser, type Page } from 'playwright';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';

import { observeProductListing } from '../../src/browser/product-listing-observer.js';
import { testPhases } from '../support/observability/browser-diagnostics.js';

describe.skipIf(!existsSync(chromium.executablePath()))(
  'product-listing observation',
  () => {
    let server: Server;
    let browser: Browser;
    let page: Page;
    let origin: string;

    beforeAll(async () => {
      server = createServer((_request, response) => {
        response.setHeader('content-type', 'text/html');
        response.end('<!doctype html><main><h1>Store</h1></main>');
      });
      await new Promise<void>((resolve) =>
        server.listen(0, '127.0.0.1', resolve),
      );
      origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      browser = await chromium.launch({ headless: true });
    });
    beforeEach(async (context) => {
      const phases = testPhases(context);
      page = await phases.run('page.create', () => browser.newPage());
      await phases.run('page.goto', () => page.goto(`${origin}/catalog`));
    });
    afterEach(async (context) => {
      await testPhases(context).run('page.close', () => page.close());
    });
    afterAll(async () => {
      server.closeAllConnections();
      await browser.close();
      await new Promise<void>((resolve, reject) =>
        server.close((error) =>
          error === undefined ? resolve() : reject(error),
        ),
      );
    }, 30_000);

    it.each([
      `<main aria-label="Products"><h1>Shoes</h1>${card('shoe')}</main>`,
      `<main><h1>Results</h1><ul>${card('shoe', 'li')}</ul></main>`,
      `<main><div class="products-grid">${card('shoe')}</div></main>`,
      `<main>${card('shoe')}${card('poster')}</main>`,
      `<div class="productGrid">${card('shoe')}</div>`,
      '<main><ul><li><a href="/products/shoe"><img alt="Shoe"></a></li></ul></main>',
      '<main><div itemtype="https://schema.org/ItemList"><article itemtype="https://schema.org/Product"><a href="/shoe.html">Shoe</a></article></div></main>',
    ])(
      'recognizes rendered listing content without requiring a particular URL or heading: %#',
      async (html) => {
        await page.setContent(html);
        const observation = await observeProductListing(page, 500);
        expect(observation.reached).toBe(true);
        expect(observation.productCount).toBeGreaterThan(0);
        expect(observation.signature).toMatch(/^[a-f0-9]{64}$/);
      },
    );

    it.each([
      '<main><h1>Search results</h1><p>No products found</p></main>',
      '<main aria-label="Products"><a href="/products/shoe">Shoe</a></main>',
      `<main aria-label="Products"><div hidden>${card('shoe')}</div></main>`,
      `<main aria-label="Products"><div style="display:none">${card('shoe')}</div></main>`,
      `<main aria-label="Products"><div style="visibility:hidden">${card('shoe')}</div></main>`,
      `<main aria-label="Products"><div aria-hidden="true">${card('shoe')}</div></main>`,
      `<main aria-label="Products"><nav>${card('shoe')}</nav></main>`,
      `<main aria-label="Products"><footer>${card('shoe')}</footer></main>`,
      `<main aria-label="Products"><aside>${card('shoe')}</aside></main>`,
      `<main><h1>Store</h1>${card('shoe')}</main>`,
      `<main aria-label="Products"><section class="recommendations">${card('shoe')}</section></main>`,
      `<main aria-label="Products" aria-busy="true">${card('shoe')}</main>`,
      `<main><h1>Cart</h1><ul>${card('shoe')}</ul></main>`,
      `<main><h1>Page not found</h1><ul>${card('shoe')}</ul></main>`,
      `<main><h1>Shoe</h1><button>Add to cart</button><ul>${card('poster')}</ul></main>`,
      `<main itemtype="https://schema.org/Product"><h1>Shoe</h1><input type="submit" value="Add to cart"><ul>${card('poster')}</ul></main>`,
      `<main><article itemtype="https://schema.org/Product"><h1>Shoe</h1><button>Add to cart</button><ul>${card('poster')}</ul></article></main>`,
      `<main><h1>Shoe</h1><div itemtype="https://schema.org/Product"><button>Add to cart</button><ul>${card('poster')}</ul></div></main>`,
      '<main aria-label="Products"><article data-product-id="shoe"><a href="https://outside.example/products/shoe">Shoe</a></article></main>',
      '<main aria-label="Products"><article data-product-id="shoe"><a href="/catalog#shoe">Shoe</a></article></main>',
      '<main aria-label="Products"><article data-product-id="shoe"><a href="/products/shoe#reviews">Reviews</a></article></main>',
    ])(
      'does not mistake non-listing, hidden, peripheral, or unsafe content for coverage: %#',
      async (html) => {
        await page.setContent(html);
        expect(await observeProductListing(page, 500)).toMatchObject({
          reached: false,
          productCount: 0,
        });
      },
    );

    it('counts duplicate product links once and bounds the observation', async () => {
      await page.setContent(
        `<main aria-label="Products">${card('shoe')}${card('shoe')}${Array.from({ length: 40 }, (_, index) => card(`product-${index}`)).join('')}</main>`,
      );
      expect(await observeProductListing(page, 500)).toMatchObject({
        reached: true,
        productCount: 24,
      });
    });

    it('keeps listing-level add-to-cart controls inside their own product cards', async () => {
      await page.setContent(
        `<main aria-label="Products">${Array.from({ length: 30 }, (_, index) => card(`shoe-${index}`).replace('</article>', '<button>Add to cart</button></article>')).join('')}</main>`,
      );
      expect(await observeProductListing(page, 500)).toMatchObject({
        reached: true,
        productCount: 24,
      });
    });

    it('waits for asynchronously rendered SPA results without navigating or activating controls', async () => {
      const baseline = await observeProductListing(page, 500);
      await page.evaluate(
        (html) => {
          setTimeout(() => {
            document.querySelector('main')!.innerHTML = html;
          }, 150);
        },
        `<h1>Search results</h1><ul>${card('shoe')}</ul>`,
      );
      const observation = await observeProductListing(page, 1_000, baseline);
      expect(observation).toMatchObject({ reached: true, productCount: 1 });
      expect(observation.signature).not.toBe(baseline.signature);
      expect(page.url()).toBe(`${origin}/catalog`);
    });

    it('does not treat a URL-only change or input typing as changed listing content', async () => {
      await page.setContent(
        `<main aria-label="Products"><h1>Store</h1><input type="search"><ul>${card('shoe')}</ul></main>`,
      );
      const baseline = await observeProductListing(page, 500);
      await page.locator('input').fill('new query');
      await page.evaluate(() => history.pushState({}, '', '?q=new-query'));
      const observation = await observeProductListing(page, 150, baseline);
      expect(observation.reached).toBe(true);
      expect(observation.signature).toBe(baseline.signature);
    });

    it('propagates browser failures rather than inventing a listing', async () => {
      await page.close();
      await expect(observeProductListing(page, 500)).rejects.toThrow();
    });
  },
);

function card(id: string, tag = 'article') {
  return `<${tag} data-product-id="${id}"><a href="/products/${id}"><img alt="${id}"></a></${tag}>`;
}
