import { existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { chromium } from 'playwright';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { BrowserRunner } from '../../src/browser/index.js';
import { observeTestBrowsers } from '../support/observability/browser-diagnostics.js';

const chromiumInstalled = existsSync(chromium.executablePath());

describe.skipIf(!chromiumInstalled)('multiple-route journey', () => {
  beforeEach((context) => observeTestBrowsers(context));
  let server: Server;
  let origin: string;
  const scenarioCookies: string[] = [];
  let externalLandingRequests = 0;
  const journeyRequests: string[] = [];

  beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader('content-type', 'text/html; charset=utf-8');
      const requestUrl = new URL(request.url ?? '/', 'http://fixture.test');
      if (
        ['/products/trail-shoe', '/cart', '/checkout'].includes(
          requestUrl.pathname,
        )
      )
        journeyRequests.push(requestUrl.pathname);
      if (requestUrl.pathname.startsWith('/observed-home/')) {
        const kind = requestUrl.pathname.split('/').at(-1)!;
        const search = kind === 'unchanged' || kind === 'delayed-search';
        response.end(
          page(`<main ${kind === 'unchanged' ? 'aria-label="Products"' : ''}><h1>Store</h1>
          ${
            search
              ? `<form action="/observed-listing" ${kind === 'unchanged' ? 'onsubmit="event.preventDefault()"' : ''}><input type="hidden" name="kind" value="${kind}"><label>Search products <input type="search" name="q"></label></form>`
              : `<a href="/observed-listing?kind=${kind}">Shop products</a>`
          }
          ${kind === 'unchanged' ? '<ul><li data-product-id="trail-shoe"><a href="/products/trail-shoe"><img alt="Trail shoe"></a></li></ul>' : ''}
        </main>`),
        );
        return;
      }
      if (requestUrl.pathname === '/observed-listing') {
        const kind = requestUrl.searchParams.get('kind');
        const products =
          '<ul><li data-product-id="trail-shoe"><a href="/products/trail-shoe"><img alt="Trail shoe"></a></li></ul>';
        if (kind === 'blocked') {
          response.end(
            page(
              `<main aria-label="Products"><h1>Loading products</h1><script>setTimeout(() => { location.href = 'http://localhost:${new URL(origin).port}/external-landing'; }, 250)</script></main>`,
            ),
          );
        } else if (kind === 'pdp') {
          response.writeHead(302, { location: '/products/trail-shoe' });
          response.end();
        } else if (kind?.startsWith('delayed')) {
          response.end(
            page(`<main aria-label="Products"><h1>Search results</h1><div id="results" aria-busy="true">Loading</div>
            <script>setTimeout(() => { const results = document.querySelector('#results'); results.innerHTML = ${JSON.stringify(products)}; results.setAttribute('aria-busy', 'false'); }, 250)</script></main>`),
          );
        } else {
          response.end(
            page(
              `<main aria-label="Products"><h1>Search results</h1>${kind === 'hidden' ? `<div hidden>${products}</div>` : '<p>No products found</p>'}</main><footer class="recommendations">${products}</footer>`,
            ),
          );
        }
        return;
      }
      if (request.url === '/isolated-home') {
        scenarioCookies.push(request.headers.cookie ?? '');
        response.end(
          page(`<main><h1>Store</h1>
          <a href="/isolation-catalog">Shop products</a>
          <article data-product-id="trail-shoe">
            <a href="/products/isolation-poster"><img alt="Trail shoe"></a>
          </article></main>`),
        );
        return;
      }
      if (request.url === '/isolation-catalog') {
        response.end(
          page(`<main aria-label="Products"><h1>Products</h1>
          <article data-product-id="trail-shoe"><a href="/products/isolation-poster"><img alt="Trail shoe"></a></article></main>`),
        );
        return;
      }
      if (request.url === '/products/isolation-poster') {
        response.setHeader(
          'set-cookie',
          'route_marker=product; Path=/; SameSite=Lax',
        );
        response.end(
          page(`<main aria-label="Product"><h1>Trail shoe</h1>
          <button onclick="localStorage.setItem('cart-product', 'Trail shoe'); document.querySelector('#feedback').textContent = 'Added';">Add to cart</button>
          <div id="feedback" role="status"></div><a href="/cart">Cart</a></main>`),
        );
        return;
      }
      if (request.url === '/seed-parent') {
        response.setHeader(
          'set-cookie',
          'route_marker=parent; Path=/; SameSite=Lax',
        );
        response.end(page('<main>Parent state</main>'));
        return;
      }
      if (request.url === '/isolation-parent-state') {
        response.end(page(`<main>${request.headers.cookie ?? ''}</main>`));
        return;
      }
      if (request.url === '/blocked-search-home') {
        response.end(
          page(`<main><h1>Search</h1><form action="http://localhost:${new URL(origin).port}/external-landing">
          <label>Search products <input type="search" name="q"></label></form></main>`),
        );
        return;
      }
      if (request.url?.startsWith('/external-landing')) {
        externalLandingRequests++;
        response.end(page('<main>Unauthorized destination</main>'));
        return;
      }
      if (request.url?.startsWith('/catalog')) {
        response.end(
          page(`<main aria-label="Products">
          <h1>Shoes</h1>
          <article data-product-id="trail-shoe">
            <a href="/products/trail-shoe"><img alt="Trail shoe"></a>
          </article>
        </main>`),
        );
        return;
      }
      if (request.url === '/products/trail-shoe') {
        response.end(
          page(`<main aria-label="Product">
          <h1>Trail shoe</h1>
          <button onclick="
            localStorage.setItem('cart-product', 'Trail shoe');
            document.querySelector('#feedback').textContent = 'Trail shoe added';
          ">Add to cart</button>
          <div id="feedback" role="status"></div>
          <a href="/cart">Cart</a>
        </main>`),
        );
        return;
      }
      if (request.url === '/cart') {
        response.end(
          page(`<main aria-label="Cart">
          <h1>Cart</h1>
          <span id="product"></span>
          <label>Quantity <input type="number" value="1"></label>
          <span>$99.00</span>
          <a href="/checkout">Checkout</a>
          <script>document.querySelector('#product').textContent = localStorage.getItem('cart-product') || '';</script>
        </main>`),
        );
        return;
      }
      if (request.url === '/checkout') {
        response.end(
          page(`<main aria-label="Checkout">
          <h1>Checkout</h1>
          <form aria-label="Checkout"><label>Email <input type="email"></label></form>
        </main>`),
        );
        return;
      }
      if (request.url === '/search-home') {
        response.end(
          page(`<main>
          <h1>Store</h1>
          <form action="/catalog"><label>Search products <input type="search" name="q"></label></form>
          <article data-product-id="trail-shoe">
            <a href="/products/trail-shoe"><img alt="Trail shoe"></a>
          </article>
        </main>`),
        );
        return;
      }
      response.end(
        page(`<main>
        <h1>Store</h1>
        <a href="/catalog">Shop products</a>
        <article data-product-id="trail-shoe">
          <a href="/products/trail-shoe"><img alt="Trail shoe"></a>
        </article>
      </main>`),
      );
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) =>
        error === undefined ? resolve() : reject(error),
      ),
    );
  });

  it('executes the direct probe and a clean long category route through checkout start', async () => {
    const runner = await BrowserRunner.launch({
      headless: true,
      timeoutMs: 5_000,
      viewport: { kind: 'desktop', width: 1024, height: 768 },
      authorizedUrl: origin,
      journeyInputs: {},
    });

    try {
      const result = await runner.runMultipleRouteJourney();

      expect(result.scenarios).toHaveLength(2);
      expect(
        result.scenarios[0],
        JSON.stringify(result, null, 2),
      ).toMatchObject({
        purpose: 'direct_probe',
        routeKind: 'direct_product',
        completed: true,
      });
      expect(
        result.scenarios[0]?.transitions.map((item) => item.state),
      ).toEqual(['homepage', 'product_detail']);
      expect(
        result.scenarios[1],
        JSON.stringify(result, null, 2),
      ).toMatchObject({
        purpose: 'long_route',
        routeKind: 'category',
        completed: true,
      });
      expect(result.scenarios[1]?.transitions).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ state: 'product_listing', reached: true }),
          expect.objectContaining({ state: 'product_detail', reached: true }),
          expect.objectContaining({ state: 'cart', reached: true }),
          expect.objectContaining({ state: 'checkout_start', reached: true }),
        ]),
      );
    } finally {
      await runner.close();
    }
  }, 30_000);

  it('executes a discovered search route without manual selectors', async () => {
    const runner = await BrowserRunner.launch({
      headless: true,
      timeoutMs: 5_000,
      viewport: { kind: 'desktop', width: 1024, height: 768 },
      authorizedUrl: `${origin}/search-home`,
      journeyInputs: {},
    });

    try {
      const result = await runner.runMultipleRouteJourney();
      const longRoute = result.scenarios.find(
        (scenario) => scenario.purpose === 'long_route',
      );

      expect(longRoute, JSON.stringify(result, null, 2)).toMatchObject({
        routeKind: 'search',
        completed: true,
      });
      expect(longRoute?.transitions).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            state: 'navigation_or_search',
            reached: true,
            detail: 'query:Trail shoe',
          }),
          expect.objectContaining({ state: 'checkout_start', reached: true }),
        ]),
      );
    } finally {
      await runner.close();
    }
  }, 30_000);

  it('reapplies baseline authentication without parent or previous-scenario mutations', async () => {
    scenarioCookies.length = 0;
    const runner = await BrowserRunner.launch({
      headless: true,
      timeoutMs: 5_000,
      viewport: { kind: 'desktop', width: 1024, height: 768 },
      authorizedUrl: `${origin}/isolated-home`,
      journeyInputs: {},
      authentication: {
        type: 'storage_state',
        state: {
          cookies: [
            {
              name: 'baseline_auth',
              value: 'allowed',
              domain: '127.0.0.1',
              path: '/',
              expires: -1,
              httpOnly: false,
              secure: false,
              sameSite: 'Lax',
            },
          ],
          origins: [],
        },
      },
    });
    try {
      await runner.execute({
        type: 'goto',
        target: `${origin}/seed-parent`,
        risk: 'safe',
      });
      const result = await runner.runMultipleRouteJourney();
      expect(
        result.scenarios.map((s) => [s.purpose, s.completed]),
        JSON.stringify(result),
      ).toEqual([
        ['direct_probe', true],
        ['long_route', true],
      ]);
      expect(scenarioCookies).toHaveLength(3);
      for (const cookie of scenarioCookies) {
        expect(cookie).toContain('baseline_auth=allowed');
        expect(cookie).not.toContain('route_marker');
      }
      await runner.execute({
        type: 'goto',
        target: `${origin}/isolation-parent-state`,
        risk: 'safe',
      });
      const parent = await runner.execute({
        type: 'capture_dom',
        target: 'main',
        risk: 'safe',
      });
      expect(parent.type).toBe('capture_dom');
      if (parent.type === 'capture_dom') {
        expect(parent.html).toContain('route_marker=parent');
        expect(parent.html).not.toContain('route_marker=product');
      }
    } finally {
      await runner.close();
    }
  }, 30_000);

  it('retains destination blocking when a discovered search submits to another origin', async () => {
    externalLandingRequests = 0;
    const runner = await BrowserRunner.launch({
      headless: true,
      timeoutMs: 5_000,
      viewport: { kind: 'desktop', width: 1024, height: 768 },
      authorizedUrl: `${origin}/blocked-search-home`,
      journeyInputs: {},
    });
    try {
      const result = await runner.runMultipleRouteJourney({
        searchQuery: 'Poster',
      });
      expect(result.scenarios).toHaveLength(1);
      expect(result.scenarios[0]).toMatchObject({
        routeKind: 'search',
        completed: false,
        failure: expect.stringContaining('destination policy'),
      });
      expect(result.scenarios[0]?.transitions.map((t) => t.state)).toEqual([
        'homepage',
      ]);
      expect(externalLandingRequests).toBe(0);
    } finally {
      await runner.close();
    }
  }, 30_000);

  it.each(['empty', 'hidden', 'pdp', 'unchanged'])(
    'stops before product selection when the route lands on %s content',
    async (kind) => {
      journeyRequests.length = 0;
      const runner = await BrowserRunner.launch({
        headless: true,
        timeoutMs: 5_000,
        viewport: { kind: 'desktop', width: 1024, height: 768 },
        authorizedUrl: `${origin}/observed-home/${kind}`,
        journeyInputs: {},
      });
      try {
        const result = await runner.runMultipleRouteJourney({
          searchQuery: 'Trail shoe',
        });
        const route = result.scenarios.find(
          (scenario) => scenario.purpose === 'long_route',
        );
        const failure =
          kind === 'unchanged'
            ? 'product_listing_unchanged'
            : 'product_listing_not_observed';
        expect(route, JSON.stringify(result)).toMatchObject({
          completed: false,
          failure,
        });
        expect(
          route?.transitions.map((transition) => [
            transition.state,
            transition.reached,
          ]),
        ).toEqual([
          ['homepage', true],
          ['navigation_or_search', true],
          ['product_listing', false],
        ]);
        // Only a redirect to PDP or the independent direct probe may visit it.
        expect(journeyRequests).toEqual(
          kind === 'pdp' || kind === 'unchanged'
            ? ['/products/trail-shoe']
            : [],
        );
      } finally {
        await runner.close();
      }
    },
    30_000,
  );

  it('keeps destination enforcement active while waiting for listing content', async () => {
    externalLandingRequests = 0;
    const runner = await BrowserRunner.launch({
      headless: true,
      timeoutMs: 5_000,
      viewport: { kind: 'desktop', width: 1024, height: 768 },
      authorizedUrl: `${origin}/observed-home/blocked`,
      journeyInputs: {},
    });
    try {
      const result = await runner.runMultipleRouteJourney();
      expect(result.scenarios).toHaveLength(1);
      expect(result.scenarios[0]).toMatchObject({
        completed: false,
        failure: expect.stringContaining('destination policy'),
      });
      expect(
        result.scenarios[0]?.transitions.some(
          (transition) =>
            transition.state === 'product_listing' && transition.reached,
        ),
      ).toBe(false);
      expect(externalLandingRequests).toBe(0);
    } finally {
      await runner.close();
    }
  }, 30_000);

  it.each(['delayed-category', 'delayed-search'])(
    'confirms %s content before continuing to the same-session cart and checkout',
    async (kind) => {
      const runner = await BrowserRunner.launch({
        headless: true,
        timeoutMs: 5_000,
        viewport: { kind: 'desktop', width: 1024, height: 768 },
        authorizedUrl: `${origin}/observed-home/${kind}`,
        journeyInputs: {},
      });
      try {
        const result = await runner.runMultipleRouteJourney({
          searchQuery: 'Trail shoe',
        });
        expect(result.scenarios, JSON.stringify(result)).toEqual([
          expect.objectContaining({
            completed: true,
            transitions: expect.arrayContaining([
              expect.objectContaining({
                state: 'product_listing',
                reached: true,
                detail: 'visible_product_links:1',
              }),
              expect.objectContaining({
                state: 'checkout_start',
                reached: true,
              }),
            ]),
          }),
        ]);
      } finally {
        await runner.close();
      }
    },
    30_000,
  );
});

function page(content: string): string {
  return `<!doctype html><html lang="en"><title>Store</title><body>${content}</body></html>`;
}
