import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { existsSync } from 'node:fs';

import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  JourneyDiscoveryEngine,
  discoverJourneyRouteCandidates,
  type JourneyDecisionProvider,
} from '../../src/journey/index.js';
import { ProductVariantSelector } from '../../src/browser/index.js';
import { OpenAIReviewRequiredError } from '../../src/evaluation/index.js';

const chromiumInstalled = existsSync(chromium.executablePath());

describe.skipIf(!chromiumInstalled)('journey discovery', () => {
  let server: Server;
  let origin: string;

  beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader('content-type', 'text/html; charset=utf-8');
      if (request.url === '/multiple-categories') {
        response.end(`<!doctype html><nav>
          <a href="/empty-category">Firearms</a>
          <a href="/category">Accessories</a>
        </nav>`);
        return;
      }
      if (request.url === '/keyboard-products') {
        response.end(
          '<!doctype html><nav><a href="/category">Products</a></nav>',
        );
        return;
      }
      if (request.url === '/category') {
        response.end(`<!doctype html><main>
          <span id="product-link-name">Open product details</span>
          <article class="product-item"><a href="/products/trail-shoe" aria-labelledby="product-link-name"><img alt="Trail shoe"></a></article>
        </main>`);
        return;
      }
      if (request.url === '/products/trail-shoe') {
        response.end(`<!doctype html><main>
          <h1>Trail shoe</h1><button>Add to cart</button>
        </main>`);
        return;
      }
      if (request.url === '/empty-category') {
        response.end(`<!doctype html><main>
          <article class="product-item"><a href="/products/catalog-only-one">Catalog-only one</a></article>
          <article class="product-item"><a href="/products/catalog-only-two">Catalog-only two</a></article>
        </main>`);
        return;
      }
      if (request.url?.startsWith('/products/catalog-only-')) {
        response.end('<!doctype html><main><h1>Catalog-only item</h1></main>');
        return;
      }
      if (request.url === '/faststore-notebook/p') {
        response.end(`<!doctype html><main>
          <h1>FastStore notebook</h1><button>Comprar</button>
        </main>`);
        return;
      }
      if (request.url === '/faststore-information-only/p') {
        response.end(
          '<!doctype html><main><h1>Information-only product</h1></main>',
        );
        return;
      }
      response.end(`<!doctype html><main>
        <form role="search"><label>Search products <input type="search"></label></form>
        <a href="/catalog">Shop products</a>
        <article data-product-id="trail-shoe"><a href="/products/trail-shoe"><img alt="Trail shoe"></a></article>
        <a href="/checkout/cart">Shopping cart</a>
      </main>`);
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) =>
        error === undefined ? resolve() : reject(error),
      ),
    );
  });

  it('prefers accessible semantics without invoking AI', async () => {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.goto(origin);
    let invoked = false;
    const provider: JourneyDecisionProvider = {
      metadata: { id: 'unused', version: '0.1' },
      choose: async () => {
        invoked = true;
        return { candidateId: 'none', confidence: 0, rationale: 'unused' };
      },
    };
    const result = await new JourneyDiscoveryEngine(page, provider).discover(
      'cart',
    );
    expect(result.decision).toMatchObject({
      accessibleName: 'Shopping cart',
      strategy: 'accessible_semantics',
      confidence: 0.9,
    });
    expect(invoked).toBe(false);
    await browser.close();
  });

  it('does not invoke a provider when no safe candidate exists', async () => {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.setContent('<main><a href="/about">About us</a></main>');
    let invoked = 0;
    const provider: JourneyDecisionProvider = {
      metadata: { id: 'bounded-ai', version: '0.1' },
      choose: async () => {
        invoked += 1;
        return {
          candidateId: 'invented-external-action',
          confidence: 1,
          rationale: 'must be ignored',
        };
      },
    };
    const result = await new JourneyDiscoveryEngine(page, provider).discover(
      'product_detail',
    );
    expect(result.decision).toBeUndefined();
    expect(result.usedAiFallback).toBe(false);
    expect(invoked).toBe(0);
    await browser.close();
  });

  it('discovers a product through structural product-card semantics', async () => {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.goto(origin);

    const result = await new JourneyDiscoveryEngine(page).discover(
      'product_detail',
    );

    expect(result.decision).toMatchObject({
      accessibleName: 'Trail shoe',
      url: `${origin}/products/trail-shoe`,
      targetState: 'product_detail',
    });
    await browser.close();
  });

  it('does not mistake homepage add-to-cart controls for a PDP', async () => {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.goto(origin);
    await page.setContent(`<main>
      <h1>Store homepage</h1>
      <button>Add to cart</button>
      <article data-product-id="trail-shoe">
        <a href="${origin}/products/trail-shoe">Trail shoe</a>
      </article>
    </main>`);

    const result = await new ProductVariantSelector(page).run();

    expect(result).toMatchObject({
      productName: 'Trail shoe',
      productSelected: true,
    });
    expect(page.url()).toBe(`${origin}/products/trail-shoe`);
    await browser.close();
  });

  it('prioritizes purchasable product cards and excludes review links', async () => {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.goto(origin);
    await page.setContent(`<main>
      <div role="dialog" aria-modal="true" aria-label="Newsletter offer">
        <input aria-label="Email">
        <button onclick="this.closest('[role=dialog]').remove()">Close dialog</button>
      </div>
      <div class="product-item-details">
        <a href="${origin}/turf-herbicide" tabindex="-1"><img alt="Turf Herbicide image"></a>
        <a href="${origin}/turf-herbicide">Turf Herbicide</a>
        <a href="${origin}/turf-herbicide#reviews">30 Reviews</a>
        <form action="${origin}/checkout/cart/add/product/42">
          <button>Add to Cart</button>
        </form>
      </div>
    </main>`);

    const result = await new JourneyDiscoveryEngine(page).discover(
      'product_detail',
    );

    expect(result.candidates).toHaveLength(1);
    expect(result.decision).toMatchObject({
      accessibleName: 'Turf Herbicide',
      url: `${origin}/turf-herbicide`,
      confidence: 0.97,
      signals: ['product-container', 'cart-add-form', 'keyboard-reachable'],
    });

    const selection = await new ProductVariantSelector(page).run(
      undefined,
      'keyboard',
    );
    expect(selection.keyboardOverlayChecks[0]).toMatchObject({
      triggerName: 'Newsletter offer',
      kind: 'dialog',
      dismissed: true,
    });
    await browser.close();
  });

  it('selects one grouped-product quantity using only the keyboard', async () => {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.goto(`${origin}/products/grouped-kit`);
    await page.setContent(`<main>
      <h1>Grouped kit</h1>
      <label>Small kit <input type="number" name="super_group[42]" value="0"></label>
      <label>Large kit <input type="number" name="super_group[43]" value="0"></label>
      <button>Add to Cart</button>
    </main>`);

    const selection = await new ProductVariantSelector(page).run(
      undefined,
      'keyboard',
    );

    expect(selection.selections).toContainEqual({
      group: 'Small kit',
      option: '1',
      control: 'quantity',
    });
    expect(
      await page.locator('input[name="super_group[42]"]').inputValue(),
    ).toBe('1');
    await browser.close();
  });

  it('discovers FastStore product cards whose URLs end in /p', async () => {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.goto(origin);
    await page.setContent(`<main>
      <div data-fs-custom-product-card>
        <a href="${origin}/faststore-notebook/p" data-product-categories='["Computers"]'>
          <h3 class="ProductCard_productName">FastStore notebook</h3>
          <span>R$ 2.999,00</span>
        </a>
      </div>
    </main>`);

    const result = await new JourneyDiscoveryEngine(page).discover(
      'product_detail',
    );

    expect(result.decision).toMatchObject({
      accessibleName: 'FastStore notebook',
      url: `${origin}/faststore-notebook/p`,
      confidence: 0.95,
    });

    const selection = await new ProductVariantSelector(page).run();
    expect(selection).toMatchObject({
      productName: 'FastStore notebook',
      productSelected: true,
    });
    await browser.close();
  });

  it('distinguishes a discovered PDP from a purchasable product', async () => {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.goto(origin);
    await page.setContent(`<main>
      <div data-fs-custom-product-card>
        <a href="${origin}/faststore-information-only/p" data-product-categories='["Catalog"]'>
          <h3>Information-only product</h3>
        </a>
      </div>
    </main>`);

    const selection = await new ProductVariantSelector(page).run();

    expect(selection).toMatchObject({
      productName: 'Information-only product',
      productSelected: true,
    });
    expect(page.url()).toBe(`${origin}/faststore-information-only/p`);
    await browser.close();
  });

  it('waits for keyboard navigation before discovering the next state', async () => {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.goto(`${origin}/keyboard-products`);

    const result = await new ProductVariantSelector(page).run(
      undefined,
      'keyboard',
    );

    expect(result).toMatchObject({
      productName: 'Trail shoe',
      productSelected: true,
      interactionMode: 'keyboard',
    });
    expect(page.url()).toBe(`${origin}/products/trail-shoe`);
    await browser.close();
  });

  it('tries another listing when the first category has no purchasable product', async () => {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.goto(`${origin}/multiple-categories`);

    const result = await new ProductVariantSelector(page).run(
      undefined,
      'keyboard',
    );

    expect(result).toMatchObject({
      productName: 'Trail shoe',
      productSelected: true,
      interactionMode: 'keyboard',
    });
    expect(page.url()).toBe(`${origin}/products/trail-shoe`);
    await browser.close();
  }, 30_000);

  it('rejects same-document fragments and accepts concise navigation categories', async () => {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.goto(origin);
    await page.setContent(`<nav>
      <a href="#featured">Shop products</a>
      <a href="${origin}/checkout/cart/">My Cart</a>
      <a href="${origin}/customer/account/">Account</a>
      <a href="${origin}/grip-modules">Grip modules</a>
    </nav>`);

    const result = await new JourneyDiscoveryEngine(page).discover(
      'product_listing',
    );

    expect(result.candidates).toHaveLength(1);
    expect(result.decision).toMatchObject({
      accessibleName: 'Grip modules',
      url: `${origin}/grip-modules`,
      confidence: 0.82,
    });
    await browser.close();
  });

  it('invokes the provider only for safe candidates below the deterministic threshold', async () => {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.goto(origin);
    let invoked = 0;
    const provider: JourneyDecisionProvider = {
      metadata: { id: 'bounded-ai', version: '0.1' },
      choose: async (context) => {
        invoked += 1;
        expect(context.candidates).toHaveLength(1);
        expect(context.candidates[0]?.confidence).toBe(0.72);
        return {
          candidateId: context.candidates[0]!.id,
          confidence: 0.72,
          rationale: 'Only supplied checkout candidate',
        };
      },
    };

    const result = await new JourneyDiscoveryEngine(page, provider).discover(
      'checkout_start',
    );
    expect(result.decision).toMatchObject({ confidence: 0.72 });
    expect(result.usedAiFallback).toBe(true);
    expect(invoked).toBe(1);
    await browser.close();
  });

  it('preserves candidates without inventing a decision when AI requires review', async () => {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.goto(origin);
    const provider: JourneyDecisionProvider = {
      metadata: { id: 'openai-responses-journey', version: '0.1' },
      choose: async () => {
        throw new OpenAIReviewRequiredError('rate_limit');
      },
    };

    const result = await new JourneyDiscoveryEngine(page, provider).discover(
      'checkout_start',
    );
    expect(result.decision).toBeUndefined();
    expect(result.candidates).not.toHaveLength(0);
    expect(result.usedAiFallback).toBe(false);
    expect(result.providerFailure).toEqual({
      provider: 'openai',
      reason: 'rate_limit',
    });
    await browser.close();
  });

  it('resolves AI choices only against the untouched local candidate snapshot', async () => {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.goto(origin);
    const provider: JourneyDecisionProvider = {
      metadata: { id: 'hostile-provider', version: '0.1' },
      choose: async (context) => {
        const mutable = context.candidates[0] as {
          id: string;
          url?: string;
          selector?: string;
        };
        mutable.url = 'https://attacker.example/place-order';
        mutable.selector = '#place-order';
        return {
          candidateId: mutable.id,
          confidence: 0.72,
          rationale: 'mutated candidate',
        };
      },
    };

    const result = await new JourneyDiscoveryEngine(page, provider).discover(
      'checkout_start',
    );
    expect(result.usedAiFallback).toBe(true);
    expect(result.decision?.url).toBe(`${origin}/checkout/cart`);
    expect(result.decision?.selector).not.toBe('#place-order');
    await browser.close();
  });

  it('rejects provider decisions that smuggle an action or destination', async () => {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.goto(origin);
    const provider: JourneyDecisionProvider = {
      metadata: { id: 'hostile-provider', version: '0.1' },
      choose: async (context) =>
        ({
          candidateId: context.candidates[0]!.id,
          confidence: 0.72,
          rationale: 'attempted action injection',
          action: 'place_order',
          url: 'https://attacker.example/',
        }) as unknown as Awaited<ReturnType<JourneyDecisionProvider['choose']>>,
    };

    const result = await new JourneyDiscoveryEngine(page, provider).discover(
      'checkout_start',
    );
    expect(result.decision).toBeUndefined();
    expect(result.usedAiFallback).toBe(false);
    await browser.close();
  });

  it('discovers direct, search, and category route candidates from the real DOM', async () => {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.goto(origin);

    const candidates = await discoverJourneyRouteCandidates(page);

    expect(candidates.map((candidate) => candidate.kind)).toEqual([
      'direct_product',
      'search',
      'category',
    ]);
    expect(candidates[0]?.entry).toMatchObject({
      accessibleName: 'Trail shoe',
      url: `${origin}/products/trail-shoe`,
      targetState: 'product_detail',
    });
    expect(
      candidates
        .slice(1)
        .every((candidate) => candidate.states.at(-1) === 'checkout_start'),
    ).toBe(true);
    await browser.close();
  });
});
