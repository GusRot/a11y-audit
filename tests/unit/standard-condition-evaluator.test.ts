import { describe, expect, it, vi } from 'vitest';
import type { Page } from 'playwright';

import { StandardBrowserConditionEvaluator } from '../../src/browser/index.js';

describe('StandardBrowserConditionEvaluator', () => {
  it('evaluates the closed main-content condition', async () => {
    const evaluateAll = vi.fn().mockResolvedValue(true);
    const locator = vi.fn(() => ({ evaluateAll }));
    const evaluator = new StandardBrowserConditionEvaluator();

    await expect(
      evaluator.evaluate('main_content_reached', {
        locator,
      } as unknown as Page),
    ).resolves.toBe(true);
    expect(locator).toHaveBeenCalledWith('main, [role="main"]');
    expect(evaluateAll).toHaveBeenCalledOnce();
  });

  it('rejects conditions outside the closed vocabulary', async () => {
    const evaluator = new StandardBrowserConditionEvaluator();

    await expect(
      evaluator.evaluate('arbitrary_page_code', {} as Page),
    ).rejects.toThrow('Unsupported browser condition');
  });
});
