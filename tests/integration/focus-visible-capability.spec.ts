import { existsSync } from 'node:fs';

import { chromium } from 'playwright';
import { describe, expect, it } from 'vitest';

import { validateSyntheticFocusVisible } from '../../src/browser/index.js';

const chromiumInstalled = existsSync(chromium.executablePath());

describe.skipIf(!chromiumInstalled)('focus-visible capability', () => {
  it('confirms that synthetic Tab moves focus and activates :focus-visible', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      const result = await validateSyntheticFocusVisible(page);

      expect(result).toEqual({
        focusMoved: true,
        focusVisibleMatched: true,
        supported: true,
      });
      expect(await page.locator('#__a11y_focus_visible_probe').count()).toBe(0);
    } finally {
      await browser.close();
    }
  });
});
