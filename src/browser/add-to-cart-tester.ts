import type { Locator, Page } from 'playwright';

import { waitForObservableState } from './observable-state-wait.js';
import {
  KeyboardOnlyOperator,
  type KeyboardOperationResult,
} from './keyboard-only-operator.js';

export interface CartStateSnapshot {
  readonly present: boolean;
  readonly text: string;
  readonly ariaLabel?: string;
}

export interface AddToCartTestResult {
  readonly confirmed: boolean;
  readonly feedbackCommunicated: boolean;
  readonly beforeUrl?: string;
  readonly afterUrl?: string;
  readonly interactionMode: 'pointer' | 'keyboard';
  readonly keyboardOperation?: KeyboardOperationResult;
  readonly before: {
    readonly cart: CartStateSnapshot;
    readonly feedback: CartStateSnapshot;
  };
  readonly after: {
    readonly cart: CartStateSnapshot;
    readonly feedback: CartStateSnapshot;
  };
}

export class AddToCartTester {
  readonly #page: Page;
  readonly #timeoutMs: number;

  constructor(page: Page, timeoutMs: number) {
    this.#page = page;
    this.#timeoutMs = timeoutMs;
  }

  async run(input: {
    readonly trigger: Locator;
    readonly cart: Locator;
    readonly feedback: Locator;
    readonly interactionMode?: 'pointer' | 'keyboard';
  }): Promise<AddToCartTestResult> {
    const beforeUrl = this.#page.url();
    const before = {
      cart: await snapshot(input.cart),
      feedback: await snapshot(input.feedback),
    };
    const interactionMode = input.interactionMode ?? 'pointer';
    const keyboardOperation =
      interactionMode === 'keyboard'
        ? await new KeyboardOnlyOperator(this.#page).activate(input.trigger)
        : undefined;
    if (interactionMode === 'pointer') await input.trigger.click();
    await waitForObservableState(
      this.#page,
      async () => {
        const cartChanged = changed(before.cart, await snapshot(input.cart));
        const feedbackChanged = changed(
          before.feedback,
          await snapshot(input.feedback),
        );
        return before.feedback.present
          ? feedbackChanged
          : cartChanged || feedbackChanged;
      },
      this.#timeoutMs,
    );
    const after = {
      cart: await snapshot(input.cart),
      feedback: await snapshot(input.feedback),
    };
    const cartChanged = changed(before.cart, after.cart);
    const feedbackChanged = changed(before.feedback, after.feedback);
    const afterUrl = this.#page.url();
    const navigated = beforeUrl !== afterUrl;
    return {
      confirmed: navigated || cartChanged || feedbackChanged,
      feedbackCommunicated:
        navigated ||
        (feedbackChanged && (await exposesLiveSemantics(input.feedback))),
      beforeUrl,
      afterUrl,
      interactionMode,
      ...(keyboardOperation === undefined ? {} : { keyboardOperation }),
      before,
      after,
    };
  }
}

async function snapshot(locator: Locator): Promise<CartStateSnapshot> {
  if ((await locator.count()) === 0) return { present: false, text: '' };
  const target = locator.first();
  const ariaLabel = await target.getAttribute('aria-label');
  return {
    present: true,
    text: (await target.textContent())?.trim() ?? '',
    ...(ariaLabel === null ? {} : { ariaLabel }),
  };
}

function changed(before: CartStateSnapshot, after: CartStateSnapshot): boolean {
  return (
    before.present !== after.present ||
    before.text !== after.text ||
    before.ariaLabel !== after.ariaLabel
  );
}

async function exposesLiveSemantics(locator: Locator): Promise<boolean> {
  if ((await locator.count()) === 0) return false;
  return locator.first().evaluate((element) => {
    const live = element.closest(
      '[aria-live="polite"], [aria-live="assertive"], [role="status"], [role="alert"]',
    );
    return live !== null;
  });
}
