import type { Locator, Page } from 'playwright';

import {
  JourneyDiscoveryEngine,
  type JourneyDecisionProvider,
} from '../journey/index.js';
import {
  KeyboardOnlyOperator,
  type KeyboardOperationResult,
} from './keyboard-only-operator.js';
import {
  locateJourneyCandidateLink,
  waitForJourneyCandidateNavigation,
} from './journey-candidate-link.js';
import { waitForObservableState } from './observable-state-wait.js';

export interface CartControlObservation {
  readonly present: boolean;
  readonly name?: string;
  readonly value?: string;
}

export interface CartTestResult {
  readonly productName: string;
  readonly itemPresent: boolean;
  readonly quantity: CartControlObservation;
  readonly price: CartControlObservation;
  readonly actions: readonly string[];
  readonly checkout: CartControlObservation;
  readonly complete: boolean;
  readonly interactionMode: 'pointer' | 'keyboard';
  readonly keyboardOperation?: KeyboardOperationResult;
  /**
   * A safe navigation fallback keeps downstream states auditable after a
   * keyboard defect. The failed keyboard operation remains recorded and is
   * still converted into a behavioral finding.
   */
  readonly navigationFallbackUsed?: boolean;
}

export class CartTester {
  readonly #page: Page;
  readonly #decisionProvider: JourneyDecisionProvider | undefined;

  constructor(page: Page, decisionProvider?: JourneyDecisionProvider) {
    this.#page = page;
    this.#decisionProvider = decisionProvider;
  }

  async run(input: {
    readonly cart: Locator;
    readonly checkout: () => Promise<Locator>;
    readonly productName: string;
    readonly interactionMode?: 'pointer' | 'keyboard';
  }): Promise<CartTestResult> {
    const interactionMode = input.interactionMode ?? 'pointer';
    const discovered = await new JourneyDiscoveryEngine(
      this.#page,
      this.#decisionProvider,
    ).discover('cart');
    let keyboardOperation: KeyboardOperationResult | undefined;
    let navigationFallbackUsed = false;
    if (
      discovered.decision?.url !== undefined &&
      discovered.decision.url !== this.#page.url()
    ) {
      if (interactionMode === 'keyboard') {
        const startingUrl = this.#page.url();
        const link = await locateJourneyCandidateLink(
          this.#page,
          discovered.decision,
        );
        keyboardOperation =
          link === undefined
            ? { reached: false, activated: false, keys: [] }
            : await new KeyboardOnlyOperator(this.#page).activate(link);
        if (keyboardOperation.activated) {
          const destination = discovered.decision.url;
          const reachedCartState = await Promise.race([
            waitForJourneyCandidateNavigation(
              this.#page,
              destination,
              startingUrl,
              5_000,
            ).then(
              () => true,
              () => false,
            ),
            waitForObservableState(
              this.#page,
              async () => {
                const checkout = await input.checkout();
                return (
                  (await checkout.count()) > 0 &&
                  (await checkout.first().isVisible())
                );
              },
              5_000,
            ),
          ]);
          if (!reachedCartState) {
            await this.#page.goto(destination, {
              waitUntil: 'domcontentloaded',
            });
            navigationFallbackUsed = true;
          }
        } else {
          await this.#page.goto(discovered.decision.url, {
            waitUntil: 'domcontentloaded',
          });
          navigationFallbackUsed = true;
        }
      } else {
        await this.#page.goto(discovered.decision.url, {
          waitUntil: 'domcontentloaded',
        });
      }
    }
    await waitForObservableState(
      this.#page,
      async () => {
        const checkout = await input.checkout();
        return (
          (await input.cart.count()) > 0 &&
          (await input.cart.first().isVisible()) &&
          (await checkout.count()) > 0 &&
          (await checkout.first().isVisible())
        );
      },
      5_000,
    );
    const cartPresent = (await input.cart.count()) > 0;
    const cart = input.cart.first();
    const itemPresent =
      cartPresent &&
      (await cart.getByText(input.productName, { exact: false }).count()) > 0;
    const quantity = cartPresent
      ? await observeQuantity(cart)
      : { present: false };
    const price = cartPresent ? await observePrice(cart) : { present: false };
    const actions = cartPresent ? await observeActions(cart) : [];
    const checkout = await observeCheckout(await input.checkout());
    return {
      productName: input.productName,
      itemPresent,
      quantity,
      price,
      actions,
      checkout,
      complete:
        itemPresent && quantity.present && price.present && checkout.present,
      interactionMode,
      ...(keyboardOperation === undefined ? {} : { keyboardOperation }),
      ...(navigationFallbackUsed ? { navigationFallbackUsed: true } : {}),
    };
  }
}

async function observeQuantity(cart: Locator): Promise<CartControlObservation> {
  const quantity = cart
    .getByRole('spinbutton', { name: QUANTITY_NAME })
    .filter({ visible: true })
    .first();
  if ((await quantity.count()) === 0) return { present: false };
  return {
    present: true,
    name: (await quantity.getAttribute('aria-label')) ?? 'quantity',
    value: await quantity.inputValue(),
  };
}

async function observePrice(cart: Locator): Promise<CartControlObservation> {
  const text = await cart.evaluate((element) => element.textContent ?? '');
  const match = text.match(
    /(?:R\$|US\$|USD|EUR|GBP|\$|€|£)\s*\d[\d.,]*|\d[\d.,]*\s*(?:USD|EUR|GBP|€|£)/i,
  );
  return match === null
    ? { present: false }
    : { present: true, value: match[0].trim() };
}

async function observeActions(cart: Locator): Promise<readonly string[]> {
  const controls = cart
    .getByRole('button', { name: CART_ACTION_NAME })
    .filter({ visible: true });
  const names: string[] = [];
  for (let index = 0; index < (await controls.count()); index += 1) {
    const control = controls.nth(index);
    names.push(
      (await control.getAttribute('aria-label')) ??
        (await control.textContent())?.trim() ??
        `action_${index + 1}`,
    );
  }
  return names;
}

async function observeCheckout(
  locator: Locator,
): Promise<CartControlObservation> {
  if ((await locator.count()) === 0) return { present: false };
  const checkout = locator.first();
  return {
    present: true,
    name:
      (await checkout.getAttribute('aria-label')) ??
      (await checkout.textContent())?.trim() ??
      'checkout',
  };
}

const QUANTITY_NAME = /quantity|quantidade|qty/i;
const CART_ACTION_NAME = /remove|delete|update|remover|excluir|atualizar/i;
