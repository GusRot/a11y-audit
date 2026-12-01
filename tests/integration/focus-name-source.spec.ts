import { existsSync } from 'node:fs';

import { chromium } from 'playwright';
import { describe, expect, it } from 'vitest';

import { FocusTracker } from '../../src/browser/index.js';

const chromiumInstalled = existsSync(chromium.executablePath());

describe.skipIf(!chromiumInstalled)('focus accessible name source', () => {
  it('records the winning source and marks cross-origin iframe heuristics', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      await page.route('https://vendor.invalid/**', (route) => route.abort());
      await page.setContent(`
        <span id="labelled-text">Labelled control</span>
        <button id="labelled" aria-labelledby="labelled-text" aria-label="Ignored label"></button>
        <button id="aria-label" aria-label="ARIA label"></button>
        <label for="field">Field label</label><input id="field">
        <img id="image" tabindex="0" alt="Product image">
        <button id="title" title="Title name"></button>
        <button id="text">Text name</button>
        <span id="none" role="button" tabindex="0"></span>
        <iframe id="same-origin" tabindex="0" title="Embedded help" srcdoc="<p>Help</p>"></iframe>
        <iframe id="external" tabindex="0" title="Payment provider" src="https://vendor.invalid/payment"></iframe>
      `);
      const tracker = new FocusTracker(page);
      const cases = [
        ['#labelled', 'Labelled control', 'aria-labelledby'],
        ['#aria-label', 'ARIA label', 'aria-label'],
        ['#field', 'Field label', 'label'],
        ['#image', 'Product image', 'alt'],
        ['#title', 'Title name', 'title'],
        ['#text', 'Text name', 'text'],
        ['#none', '', 'none'],
        ['#same-origin', 'Embedded help', 'title'],
        ['#external', 'Payment provider', 'heuristic_iframe_cross_origin'],
      ] as const;

      for (const [selector, accessibleName, accessibleNameSource] of cases) {
        await page.locator(selector).focus();
        expect(await tracker.capture()).toMatchObject({
          selector,
          accessibleName,
          accessibleNameSource,
        });
      }
    } finally {
      await browser.close();
    }
  });
});
