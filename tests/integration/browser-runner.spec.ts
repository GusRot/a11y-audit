import { existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { BrowserRunner, BrowserRunnerError } from '../../src/browser/index.js';
import { collectOrientationMediaQueries } from '../../src/browser/browser-runner.js';
import { ConfigurableJourneyAdapter } from '../../src/journey/index.js';

const chromiumInstalled = existsSync(chromium.executablePath());

describe.skipIf(!chromiumInstalled)('Browser Runner', () => {
  let server: Server;
  let origin: string;

  beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader('content-type', 'text/html; charset=utf-8');
      if (request.url === '/external-frame') {
        response.end(`<!doctype html><main>
          <h1>Auditable page</h1>
          <iframe title="External media" src="https://outside.example/embed"></iframe>
        </main>`);
        return;
      }
      if (request.url === '/stop-identities') {
        response.end(`<!doctype html><main onclick="this.dataset.activated = 'true'">
          <button data-testid="aria-label" aria-label="CONFIRM PURCHASE">Continue</button>
          <button data-testid="name" name="place_order">Continue</button>
          <button data-testid="id" id="submit-payment">Continue</button>
          <button data-testid="data-action" data-action="pagar-agora">Continue</button>
          <button data-testid="text">Fazer pedido</button>
          <input data-testid="value" type="button" value="Confirmar compra">
        </main>`);
        return;
      }
      response.end(`
        <!doctype html>
        <html lang="en">
          <body>
            <span id="webdriver-status"></span>
            <script>document.querySelector('#webdriver-status').textContent = String(navigator.webdriver)</script>
            <label for="query">Search</label>
            <input id="query" aria-describedby="status">
            <button id="submit" aria-label="Submit search"
              aria-controls="missing-results"
              onclick="document.querySelector('#status').textContent = 'clicked'; document.querySelector('#search-live').textContent = 'Search completed'">
              Go
            </button>
            <main id="status">idle</main>
            <a href="#product" onclick="event.preventDefault(); document.querySelector('#product').hidden = false">Trail shoe</a>
            <section id="product" hidden>
              <label for="color">Color</label>
              <select id="color" required>
                <option value="">Choose</option>
                <option value="blue">Blue</option>
              </select>
              <div role="radiogroup" aria-label="Size" aria-required="true">
                <label><input type="radio" name="size" value="medium"> Medium</label>
              </div>
              <div role="listbox" aria-label="Material" aria-required="true">
                <div role="option" tabindex="0" aria-checked="false"
                  onclick="this.setAttribute('aria-checked', 'true')"
                  onkeydown="if (event.key === 'Enter' || event.key === ' ') this.setAttribute('aria-checked', 'true')">Steel</div>
              </div>
              <button onclick="setTimeout(() => { document.querySelector('#cart-link').textContent = 'Cart 1'; document.querySelector('#cart-link').setAttribute('aria-label', 'Cart, 1 item'); document.querySelector('#cart-status').textContent = 'Trail shoe added to cart'; document.querySelector('#cart-content').hidden = false; }, 250)">Add to cart</button>
            </section>
            <a id="cart-link" href="#cart" aria-label="Cart, 0 items">Cart 0</a>
            <div id="cart-status" role="status"></div>
            <div id="quiet-status" role="status"></div>
            <div id="search-live" role="status"></div>
            <section id="cart-content" aria-label="Cart" hidden>
              <h2>Trail shoe</h2>
              <label>Quantity <input type="number" value="1"></label>
              <span>R$ 299,90</span>
              <button>Remove item</button>
              <a href="#checkout" onclick="setTimeout(() => { document.querySelector('#checkout-content').hidden = false; }, 250)">Checkout</a>
            </section>
            <main id="checkout-content" aria-label="Checkout" hidden>
              <h1>Checkout</h1>
              <form aria-label="Checkout" onsubmit="event.preventDefault(); this.dataset.submitted = 'true'">
                <label>Email <input type="email"></label>
                <button type="submit">Place order</button>
                <button id="confirm-purchase" type="button" onclick="this.dataset.activated = 'true'">Confirm purchase</button>
                <button id="pay-now" type="button" onclick="this.dataset.activated = 'true'">Pay now</button>
              </form>
            </main>
            <iframe id="promotion" title="Promotion" srcdoc="<p>Sale</p>"></iframe>
          </body>
        </html>
      `);
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address() as AddressInfo;
    origin = `http://127.0.0.1:${address.port}`;
  });

  it('blocks a passive cross-origin iframe without failing the main-page audit', async () => {
    const runner = await BrowserRunner.launch({
      headless: true,
      timeoutMs: 5_000,
      viewport: { kind: 'desktop', width: 1280, height: 720 },
      authorizedUrl: origin,
      journeyInputs: {
        homepage: { source: 'static', value: `${origin}/external-frame` },
      },
    });

    try {
      await expect(
        runner.execute({
          type: 'goto',
          target: 'homepage',
          waitUntil: 'load',
          risk: 'safe',
        }),
      ).resolves.toMatchObject({ type: 'goto' });
      await expect(
        runner.execute({ type: 'run_axe', risk: 'safe' }),
      ).resolves.toMatchObject({ type: 'run_axe' });
    } finally {
      await runner.close();
    }
  });

  it('locates orientation media queries with their stylesheet source', async () => {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.setContent(`<style>
      @media screen and (orientation: landscape) { main { display: block; } }
    </style><main>Catalog</main>`);

    await expect(collectOrientationMediaQueries(page)).resolves.toEqual([
      expect.stringMatching(
        /^inline stylesheet 1 — @media screen and \(orientation: landscape\)$/,
      ),
    ]);
    await browser.close();
  });

  it('checks the resolved element identity before activating stop-point controls', async () => {
    const runner = await BrowserRunner.launch({
      headless: true,
      timeoutMs: 5_000,
      viewport: { kind: 'desktop', width: 1024, height: 768 },
      authorizedUrl: origin,
      journeyInputs: {},
    });
    try {
      await runner.execute({
        type: 'goto',
        target: `${origin}/stop-identities`,
        risk: 'safe',
      });
      for (const attribute of [
        'aria-label',
        'name',
        'id',
        'data-action',
        'text',
        'value',
      ]) {
        await expect(
          runner.execute({
            type: 'click',
            target: `[data-testid="${attribute}"]`,
            risk: 'safe',
          }),
        ).rejects.toMatchObject({
          code: 'browser_action_blocked',
        });
      }
      const result = await runner.execute({
        type: 'capture_dom',
        target: 'main',
        risk: 'safe',
      });
      expect(result.type).toBe('capture_dom');
      if (result.type === 'capture_dom')
        expect(result.html).not.toContain('data-activated');
    } finally {
      await runner.close();
    }
  });

  it('keeps webdriver detectable unless suppression is explicitly enabled', async () => {
    const defaultRunner = await BrowserRunner.launch({
      headless: true,
      timeoutMs: 5_000,
      viewport: { kind: 'desktop', width: 1280, height: 720 },
      authorizedUrl: origin,
      journeyInputs: { homepage: { source: 'static', value: origin } },
    });

    try {
      await defaultRunner.execute({
        type: 'goto',
        target: 'homepage',
        waitUntil: 'load',
        risk: 'safe',
      });
      const defaultStatus = await defaultRunner.execute({
        type: 'capture_dom',
        target: '#webdriver-status',
        risk: 'safe',
      });
      expect(defaultStatus).toMatchObject({
        type: 'capture_dom',
        html: '<span id="webdriver-status">true</span>',
      });
    } finally {
      await defaultRunner.close();
    }

    const suppressedRunner = await BrowserRunner.launch({
      headless: true,
      timeoutMs: 5_000,
      viewport: { kind: 'desktop', width: 1280, height: 720 },
      authorizedUrl: origin,
      journeyInputs: { homepage: { source: 'static', value: origin } },
      suppressWebdriver: true,
    });

    try {
      await suppressedRunner.execute({
        type: 'goto',
        target: 'homepage',
        waitUntil: 'load',
        risk: 'safe',
      });
      const suppressedStatus = await suppressedRunner.execute({
        type: 'capture_dom',
        target: '#webdriver-status',
        risk: 'safe',
      });
      expect(suppressedStatus).toMatchObject({
        type: 'capture_dom',
        html: '<span id="webdriver-status">undefined</span>',
      });

      await expect(
        suppressedRunner.execute({
          type: 'click',
          target: '#confirm-purchase',
          risk: 'safe',
        }),
      ).rejects.toMatchObject({ code: 'browser_action_blocked' });
    } finally {
      await suppressedRunner.close();
    }
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) =>
        error === undefined ? resolve() : reject(error),
      );
    });
  });

  it('launches Chromium and exposes only controlled primitives', async () => {
    const runner = await BrowserRunner.launch({
      headless: true,
      timeoutMs: 5_000,
      viewport: { kind: 'desktop', width: 1280, height: 720 },
      authorizedUrl: origin,
      journeyInputs: {
        homepage: { source: 'static', value: origin },
        query: { source: 'static', value: 'accessible shoes' },
      },
    });

    try {
      const navigation = await runner.execute({
        type: 'goto',
        target: 'homepage',
        waitUntil: 'load',
        risk: 'safe',
      });
      expect(navigation.type).toBe('goto');

      await runner.execute({
        type: 'type',
        target: '#query',
        valueFrom: 'query',
        risk: 'safe',
      });
      await runner.execute({
        type: 'focus',
        target: '#submit',
        risk: 'safe',
      });

      const focus = await runner.execute({
        type: 'capture_focus',
        risk: 'safe',
      });
      expect(focus).toMatchObject({
        type: 'capture_focus',
        url: `${origin}/`,
        activeElement: {
          selector: '#submit',
          tagName: 'button',
          id: 'submit',
          role: 'button',
          accessibleName: 'Submit search',
          accessibleNameSource: 'aria-label',
          text: 'Go',
          visible: true,
          tabIndex: 0,
        },
      });
      if (focus.type === 'capture_focus') {
        expect(focus.activeElement?.boundingBox.width).toBeGreaterThan(0);
        expect(focus.activeElement?.computedStyles).toHaveProperty(
          'outlineStyle',
        );
      }

      await runner.execute({
        type: 'focus',
        target: '#query',
        risk: 'safe',
      });
      const focusSequence = await runner.execute({
        type: 'press_repeatedly',
        key: 'Tab',
        max: 2,
        risk: 'safe',
      });
      expect(focusSequence).toMatchObject({
        type: 'press_repeatedly',
        url: `${origin}/`,
        focusSequence: [
          {
            sequence: 1,
            key: 'Tab',
            activeElement: {
              selector: '#submit',
              accessibleName: 'Submit search',
            },
          },
          { sequence: 2, key: 'Tab' },
        ],
      });

      await runner.execute({
        type: 'focus',
        target: '#submit',
        risk: 'safe',
      });
      await runner.execute({
        type: 'start_dom_observation',
        target: 'body',
        risk: 'safe',
      });

      await runner.execute({
        type: 'press',
        key: 'Enter',
        risk: 'safe',
      });
      await runner.execute({
        type: 'wait_for_selector',
        target: '#status',
        state: 'visible',
        risk: 'safe',
      });
      const changes = await runner.execute({
        type: 'capture_dom_changes',
        risk: 'safe',
      });
      expect(changes).toMatchObject({
        type: 'capture_dom_changes',
        url: `${origin}/`,
        observation: {
          target: 'body',
          truncated: false,
          mutatedLiveRegions: ['#search-live'],
          silentLiveRegions: expect.arrayContaining([
            expect.objectContaining({
              selector: '#quiet-status',
              role: 'status',
            }),
          ]),
          changes: expect.arrayContaining([
            expect.objectContaining({
              target: '#status',
              newValue: 'clicked',
            }),
          ]),
        },
      });

      const dom = await runner.execute({
        type: 'capture_dom',
        target: '#status',
        risk: 'safe',
      });
      expect(dom).toEqual({
        type: 'capture_dom',
        html: '<main id="status">clicked</main>',
        url: `${origin}/`,
      });

      const accessibility = await runner.execute({
        type: 'capture_accessibility_tree',
        target: 'body',
        risk: 'safe',
      });
      expect(accessibility.type).toBe('capture_accessibility_tree');
      if (accessibility.type === 'capture_accessibility_tree') {
        expect(accessibility.snapshot).toContain('Search');
      }

      const screenshot = await runner.execute({
        type: 'take_screenshot',
        target: '#status',
        risk: 'safe',
      });
      expect(screenshot.type).toBe('take_screenshot');
      if (screenshot.type === 'take_screenshot') {
        expect(screenshot.bytes.subarray(0, 8)).toEqual(
          Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        );
      }

      await expect(
        runner.execute({
          type: 'click',
          target: '#submit',
          risk: 'destructive',
        }),
      ).rejects.toMatchObject({ code: 'browser_action_blocked' });

      const axe = await runner.execute({ type: 'run_axe', risk: 'safe' });
      expect(axe.type).toBe('run_axe');
      if (axe.type === 'run_axe') {
        expect(axe.results.testEngine.name).toBe('axe-core');
        expect(axe.results.url).toBe(origin + '/');
        expect(axe.ownershipContexts).toContainEqual({
          selector: '#promotion',
          origin,
          relation: 'first_party',
        });
      }

      const domRules = await runner.execute({
        type: 'run_dom_rules',
        risk: 'safe',
      });
      expect(domRules.type).toBe('run_dom_rules');
      if (domRules.type === 'run_dom_rules') {
        expect(domRules.results.violations).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              id: 'aria-controls-reference-exists',
              nodes: [expect.objectContaining({ selector: '#submit' })],
            }),
          ]),
        );
        expect(
          domRules.results.violations.find(
            (violation) => violation.id === 'aria-describedby-reference-exists',
          ),
        ).toBeUndefined();
      }
    } finally {
      await runner.close();
    }

    await expect(
      runner.execute({ type: 'wait', milliseconds: 1, risk: 'safe' }),
    ).rejects.toBeInstanceOf(BrowserRunnerError);
  });

  it('resolves optional journey URLs and selectors without platform knowledge', async () => {
    const runner = await BrowserRunner.launch({
      headless: true,
      timeoutMs: 5_000,
      viewport: { kind: 'desktop', width: 1280, height: 720 },
      authorizedUrl: origin,
      journeyInputs: {},
      journeyAdapter: new ConfigurableJourneyAdapter({
        id: 'fixture',
        version: '1.0',
        baseUrl: origin,
        inputs: { product: 'Trail shoe' },
        urls: { homepage: '/' },
        selectors: {
          submit_control: '#submit',
          status_region: '#status',
          main_content: '#missing-configured-main',
        },
      }),
    });

    try {
      await runner.execute({
        type: 'goto',
        target: 'homepage',
        waitUntil: 'load',
        risk: 'safe',
      });
      await runner.execute({
        type: 'wait_for_selector',
        target: 'submit_control',
        state: 'visible',
        risk: 'safe',
      });
      await runner.execute({
        type: 'click',
        target: 'submit_control',
        risk: 'safe',
      });
      const dom = await runner.execute({
        type: 'capture_dom',
        target: 'status_region',
        risk: 'safe',
      });
      expect(dom).toMatchObject({ html: '<main id="status">clicked</main>' });
      const semanticMain = await runner.execute({
        type: 'capture_dom',
        target: 'main_content',
        risk: 'safe',
      });
      expect(semanticMain).toMatchObject({
        html: '<main id="status">clicked</main>',
      });
      const product = await runner.execute({
        type: 'select_product_variants',
        productInput: 'product',
        interactionMode: 'keyboard',
        risk: 'safe',
      });
      expect(product).toMatchObject({
        type: 'select_product_variants',
        results: {
          productName: 'Trail shoe',
          productSelected: true,
          unresolvedRequiredGroups: [],
          selections: [
            { group: 'Color', option: 'Blue', control: 'select' },
            { group: 'Material', option: 'Steel', control: 'listbox' },
            { group: 'Size', option: 'medium', control: 'radio' },
          ],
        },
      });
      const addToCart = await runner.execute({
        type: 'run_add_to_cart',
        risk: 'safe',
      });
      expect(addToCart).toMatchObject({
        type: 'run_add_to_cart',
        results: {
          confirmed: true,
          feedbackCommunicated: true,
          before: {
            cart: { text: 'Cart 0', ariaLabel: 'Cart, 0 items' },
            feedback: { text: '' },
          },
          after: {
            cart: { text: 'Cart 1', ariaLabel: 'Cart, 1 item' },
            feedback: { text: 'Trail shoe added to cart' },
          },
        },
      });
      const cart = await runner.execute({
        type: 'run_cart_test',
        productInput: 'product',
        risk: 'safe',
      });
      expect(cart).toMatchObject({
        type: 'run_cart_test',
        results: {
          productName: 'Trail shoe',
          itemPresent: true,
          quantity: { present: true, value: '1' },
          price: { present: true, value: 'R$ 299,90' },
          actions: ['Remove item'],
          checkout: { present: true, name: 'Checkout' },
          complete: true,
        },
      });
      const checkout = await runner.execute({
        type: 'run_checkout_start_test',
        risk: 'safe',
      });
      expect(checkout).toMatchObject({
        type: 'run_checkout_start_test',
        results: {
          reached: true,
          contentPresent: true,
          heading: 'Checkout',
          formPresent: true,
          interactiveControlCount: 4,
        },
      });
      await expect(
        runner.execute({
          type: 'run_checkout_start_test',
          checkout: '#checkout-content button[type="submit"]',
          risk: 'safe',
        }),
      ).rejects.toMatchObject({ code: 'browser_action_blocked' });
      for (const target of [
        '#checkout-content button[type="submit"]',
        '#confirm-purchase',
        '#pay-now',
      ]) {
        await expect(
          runner.execute({ type: 'click', target, risk: 'safe' }),
        ).rejects.toMatchObject({ code: 'browser_action_blocked' });
        for (const key of ['Enter', 'Space', ' ']) {
          await expect(
            runner.execute({ type: 'press', target, key, risk: 'safe' }),
          ).rejects.toMatchObject({ code: 'browser_action_blocked' });
          await runner.execute({ type: 'focus', target, risk: 'safe' });
          await expect(
            runner.execute({ type: 'press', key, risk: 'safe' }),
          ).rejects.toMatchObject({ code: 'browser_action_blocked' });
          await expect(
            runner.execute({
              type: 'press_repeatedly',
              key,
              max: 2,
              risk: 'safe',
            }),
          ).rejects.toMatchObject({ code: 'browser_action_blocked' });
        }
      }
      await runner.execute({
        type: 'focus',
        target: '#checkout-content button[type="submit"]',
        risk: 'safe',
      });
      await expect(
        runner.execute({ type: 'press', key: 'Enter', risk: 'safe' }),
      ).rejects.toMatchObject({ code: 'browser_action_blocked' });
      const checkoutDom = await runner.execute({
        type: 'capture_dom',
        target: '#checkout-content',
        risk: 'safe',
      });
      if (checkoutDom.type === 'capture_dom') {
        expect(checkoutDom.html).not.toContain('data-submitted');
        expect(checkoutDom.html).not.toContain('data-activated');
      }
      await expect(
        runner.execute({ type: 'focus', target: '#query', risk: 'safe' }),
      ).resolves.toMatchObject({ type: 'focus' });
      await expect(
        runner.execute({
          type: 'goto',
          target: 'category_url',
          risk: 'safe',
        }),
      ).rejects.toMatchObject({ code: 'browser_input_missing' });
    } finally {
      await runner.close();
    }
  });
});
