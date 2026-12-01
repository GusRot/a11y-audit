import type { Locator, Page } from 'playwright';

import { waitForObservableState } from './observable-state-wait.js';
import {
  KeyboardOnlyOperator,
  type KeyboardOperationResult,
} from './keyboard-only-operator.js';

export interface CheckoutStartTestResult {
  readonly beforeUrl: string;
  readonly afterUrl: string;
  readonly reached: boolean;
  readonly contentPresent: boolean;
  readonly heading?: string;
  readonly formPresent: boolean;
  readonly interactiveControlCount: number;
  readonly communicated: boolean;
  readonly communicationMethod: 'navigation' | 'live_region' | 'focus' | 'none';
  readonly interactionMode: 'pointer' | 'keyboard';
  readonly keyboardOperation?: KeyboardOperationResult;
}

export class CheckoutStartTester {
  readonly #page: Page;
  readonly #timeoutMs: number;

  constructor(page: Page, timeoutMs: number) {
    this.#page = page;
    this.#timeoutMs = timeoutMs;
  }

  async run(input: {
    readonly checkout: Locator;
    readonly content: () => Promise<Locator>;
    readonly interactionMode?: 'pointer' | 'keyboard';
  }): Promise<CheckoutStartTestResult> {
    const beforeUrl = this.#page.url();
    if (await isSubmissionControl(input.checkout)) {
      throw new Error(
        'Checkout start control must not submit a form or place an order',
      );
    }
    const interactionMode = input.interactionMode ?? 'pointer';
    const keyboardOperation =
      interactionMode === 'keyboard'
        ? await new KeyboardOnlyOperator(this.#page).activate(input.checkout)
        : undefined;
    if (interactionMode === 'pointer') await input.checkout.click();
    await this.#page
      .waitForLoadState('domcontentloaded')
      .catch(() => undefined);
    await waitForObservableState(
      this.#page,
      async () => (await (await input.content()).count()) > 0,
      this.#timeoutMs,
    );

    const content = await input.content();
    const contentPresent = (await content.count()) > 0;
    const root = contentPresent ? content.first() : this.#page.locator('body');
    const heading = root
      .getByRole('heading', { level: 1 })
      .filter({ visible: true })
      .first();
    const headingText =
      (await heading.count()) === 0
        ? undefined
        : ((await heading.textContent())?.trim() ?? undefined);
    const formPresent = (await root.locator('form:visible').count()) > 0;
    const interactiveControlCount = await root
      .locator(
        'input:visible, select:visible, textarea:visible, button:visible',
      )
      .count();
    const afterUrl = this.#page.url();
    const liveRegion = contentPresent
      ? await root.evaluate(
          (element) =>
            element.matches(
              '[aria-live="polite"], [aria-live="assertive"], [role="status"], [role="alert"]',
            ) ||
            element.closest(
              '[aria-live="polite"], [aria-live="assertive"], [role="status"], [role="alert"]',
            ) !== null,
        )
      : false;
    const focusedWithin = contentPresent
      ? await root.evaluate(
          (element) =>
            document.activeElement !== null &&
            element.contains(document.activeElement),
        )
      : false;
    const communicationMethod =
      afterUrl !== beforeUrl
        ? 'navigation'
        : liveRegion
          ? 'live_region'
          : focusedWithin
            ? 'focus'
            : 'none';
    return {
      beforeUrl,
      afterUrl,
      reached: afterUrl !== beforeUrl || contentPresent,
      contentPresent,
      ...(headingText === undefined ? {} : { heading: headingText }),
      formPresent,
      interactiveControlCount,
      communicated: communicationMethod !== 'none',
      communicationMethod,
      interactionMode,
      ...(keyboardOperation === undefined ? {} : { keyboardOperation }),
    };
  }
}

async function isSubmissionControl(locator: Locator): Promise<boolean> {
  return locator.first().evaluate((element) => {
    if (element instanceof HTMLInputElement) {
      return element.type === 'submit' || element.type === 'image';
    }
    if (element instanceof HTMLButtonElement) {
      return element.type === 'submit' && element.form !== null;
    }
    return false;
  });
}
