import type { BrowserActionDefinition } from '../protocol/types.js';
import type { BrowserActionResult } from './browser-runner.js';
import type { PurchaseJourneyCapabilities } from './browser-action-capabilities.js';

export type PurchaseJourneyAction = Extract<
  BrowserActionDefinition,
  {
    type:
      | 'select_product_variants'
      | 'run_add_to_cart'
      | 'run_cart_test'
      | 'run_checkout_start_test';
  }
>;

export async function executePurchaseJourneyAction(
  action: PurchaseJourneyAction,
  capabilities: PurchaseJourneyCapabilities,
): Promise<BrowserActionResult> {
  switch (action.type) {
    case 'select_product_variants': {
      if (action.productInput !== undefined) {
        await capabilities.assertNotStopPoint(
          capabilities.productLink(
            capabilities.resolveInput(action.productInput),
          ),
          action.type,
        );
      }
      const productSelection = await capabilities.productVariantSelector.run(
        action.productInput === undefined
          ? undefined
          : capabilities.resolveInput(action.productInput),
        action.interactionMode ?? 'pointer',
      );
      capabilities.setSelectedProductName(
        productSelection.productSelected
          ? productSelection.productName
          : undefined,
      );
      return {
        type: action.type,
        results: productSelection,
        url: capabilities.currentUrl(),
      };
    }
    case 'run_add_to_cart': {
      const trigger = await capabilities.locator(
        action.trigger ?? 'add_to_cart',
      );
      await capabilities.assertNotStopPoint(trigger, action.type);
      return {
        type: action.type,
        results: await capabilities.addToCartTester.run({
          trigger,
          cart: await capabilities.locator(action.cart ?? 'cart'),
          feedback: await capabilities.locator(
            action.feedback ?? 'cart_feedback',
          ),
          ...(action.interactionMode === undefined
            ? {}
            : { interactionMode: action.interactionMode }),
        }),
        url: capabilities.currentUrl(),
      };
    }
    case 'run_cart_test':
      return {
        type: action.type,
        results: await capabilities.cartTester.run({
          cart: await capabilities.locator(action.cart ?? 'cart_content'),
          checkout: () => capabilities.locator(action.checkout ?? 'checkout'),
          productName:
            action.productInput === undefined
              ? (capabilities.getSelectedProductName() ?? '')
              : capabilities.resolveInput(action.productInput),
          ...(action.interactionMode === undefined
            ? {}
            : { interactionMode: action.interactionMode }),
        }),
        url: capabilities.currentUrl(),
      };
    case 'run_checkout_start_test': {
      const checkout = await capabilities.locator(
        action.checkout ?? 'checkout',
      );
      await capabilities.assertNotStopPoint(checkout, action.type);
      return {
        type: action.type,
        results: await capabilities.checkoutStartTester.run({
          checkout,
          content: () =>
            capabilities.locator(action.content ?? 'checkout_content'),
          ...(action.interactionMode === undefined
            ? {}
            : { interactionMode: action.interactionMode }),
        }),
        url: capabilities.currentUrl(),
      };
    }
  }
}
