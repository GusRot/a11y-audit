import type { Page } from 'playwright';

import type { BrowserConditionEvaluator } from './browser-runner.js';

export class StandardBrowserConditionEvaluator implements BrowserConditionEvaluator {
  async evaluate(condition: string, page: Page): Promise<boolean> {
    if (condition !== 'main_content_reached') {
      throw new Error(`Unsupported browser condition: ${condition}`);
    }
    return page.locator('main, [role="main"]').evaluateAll((landmarks) => {
      const activeElement = document.activeElement;
      if (activeElement === null) return false;
      for (const landmark of landmarks) {
        if (landmark === activeElement || landmark.contains(activeElement)) {
          return true;
        }
      }
      return false;
    });
  }
}
