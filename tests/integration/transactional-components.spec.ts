import { existsSync } from 'node:fs';

import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TransactionalComponentTester } from '../../src/browser/index.js';

const chromiumInstalled = existsSync(chromium.executablePath());

describe.skipIf(!chromiumInstalled)('transactional components', () => {
  let browser: Browser;
  let page: Page;

  beforeAll(async () => {
    browser = await chromium.launch({ headless: true });
    page = await browser.newPage();
  });

  afterAll(async () => browser.close());

  it('operates intermediate ecommerce controls and preserves behavioral signals', async () => {
    await page.setContent(`<!doctype html>
      <style>:focus-visible { outline: 3px solid #005fcc; }</style>
      <button aria-label="Filter products" aria-expanded="false"
        onclick="this.setAttribute('aria-expanded', 'true'); document.querySelector('#status').textContent='Filters opened'">Filter</button>
      <label>Sort products<select onchange="document.querySelector('#status').textContent='Sorted'">
        <option value="">Choose</option><option value="price">Price</option>
      </select></label>
      <button aria-label="Next slide" aria-pressed="false"
        onclick="this.setAttribute('aria-pressed', 'true'); document.querySelector('#status').textContent='Slide changed'">Next</button>
      <label>Size<select required onchange="document.querySelector('#status').textContent='Size selected'"><option value="">Choose</option><option value="m">M</option></select></label>
      <label>Quantity<input type="number" value="1" aria-label="Quantity"
        oninput="document.querySelector('#status').textContent='Quantity changed'"></label>
      <a href="#page-2" aria-label="Next page">Next page</a>
      <p id="status" role="status"></p>`);

    const result = await new TransactionalComponentTester(page, 500).run();

    expect(result.discoveredKinds).toEqual([
      'filter',
      'sort',
      'carousel',
      'product_selector',
      'quantity',
      'pagination',
    ]);
    expect(result.failedKinds).toEqual([]);
    expect(result.notObservedKinds).toEqual([]);
    expect(result.components).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'filter',
          reached: true,
          focusVisible: true,
          operated: true,
          accessibleStatePresent: true,
          dynamicallyAnnounced: true,
        }),
        expect.objectContaining({
          kind: 'quantity',
          keys: expect.arrayContaining(['ArrowUp']),
          stateChanged: true,
        }),
        expect.objectContaining({
          kind: 'pagination',
          keys: expect.arrayContaining(['Enter']),
          stateChanged: true,
        }),
      ]),
    );
  });
});
