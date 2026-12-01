import { describe, expect, it } from 'vitest';

import type { AddToCartTestResult } from '../../src/browser/add-to-cart-tester.js';
import type { CartTestResult } from '../../src/browser/cart-tester.js';
import type { CheckoutStartTestResult } from '../../src/browser/checkout-start-tester.js';
import type { ProductVariantSelectionResult } from '../../src/browser/product-variant-selector.js';
import type { BrowserActionDefinition } from '../../src/protocol/types.js';
import { cartKeyboardTransitionFailures as facadeCartFailures } from '../../src/run/browser-audit-executor.js';
import {
  assessKeyboardJourney,
  cartKeyboardTransitionFailures,
  journeyTransitionObserved,
} from '../../src/run/keyboard-journey-assessment.js';

const actions = {
  product: {
    type: 'select_product_variants',
    interactionMode: 'keyboard',
    risk: 'safe',
  },
  addition: {
    type: 'run_add_to_cart',
    interactionMode: 'keyboard',
    risk: 'safe',
  },
  cart: { type: 'run_cart_test', interactionMode: 'keyboard', risk: 'safe' },
  checkout: {
    type: 'run_checkout_start_test',
    interactionMode: 'keyboard',
    risk: 'safe',
  },
} satisfies Record<string, BrowserActionDefinition>;

const operation = { reached: true, activated: true, keys: ['Tab', 'Enter'] };
const failedOperation = { reached: false, activated: false, keys: ['Tab'] };
const exhaustedOperation = {
  ...failedOperation,
  terminationReason: 'maximum_steps_exhausted' as const,
};

describe('keyboard journey assessment', () => {
  it.each([
    {
      action: actions.product,
      result: product(),
      stage: 'homepage',
      transition: 'product_and_variants',
    },
    {
      action: actions.addition,
      result: addition(),
      stage: 'product_detail',
      transition: 'add_to_cart',
    },
    {
      action: actions.cart,
      result: cart(),
      stage: 'add_to_cart',
      transition: 'cart',
    },
    {
      action: actions.checkout,
      result: checkout(),
      stage: 'cart',
      transition: 'checkout_start',
    },
  ] as const)(
    'preserves successful $transition checks',
    ({ action, result, stage, transition }) => {
      expect(assessKeyboardJourney(action, result, stage)).toEqual({
        transition,
        disposition: 'confirmed_behavioral',
        failures: [],
      });
    },
  );

  it.each([
    { action: actions.product, result: product() },
    { action: actions.addition, result: addition() },
    { action: actions.cart, result: cart() },
    { action: actions.checkout, result: checkout() },
  ])(
    'does not assess pointer actions or mismatched observations for $action.type',
    ({ action, result }) => {
      expect(
        assessKeyboardJourney(
          { ...action, interactionMode: 'pointer' },
          result,
          'homepage',
        ),
      ).toBeUndefined();
      expect(
        assessKeyboardJourney(
          action,
          { type: 'capture', requestedEvidence: [] },
          'homepage',
        ),
      ).toBeUndefined();
    },
  );

  it.each([
    { action: actions.addition, result: addition(), transition: 'add_to_cart' },
    { action: actions.cart, result: cart(), transition: 'cart' },
    {
      action: actions.checkout,
      result: checkout(),
      transition: 'checkout_start',
    },
  ])(
    'keeps a missing prerequisite for $transition as coverage blocked',
    ({ action, result, transition }) => {
      expect(assessKeyboardJourney(action, result, 'homepage')).toEqual({
        transition,
        disposition: 'environment_blocked',
        failures: ['prerequisite_stage_not_observed:homepage'],
      });
    },
  );

  it('retains the configured-cart fix without claiming keyboard traversal', () => {
    expect(assessKeyboardJourney(actions.cart, cart(), 'cart')).toBeUndefined();
    expect(facadeCartFailures).toBe(cartKeyboardTransitionFailures);
  });

  it('keeps product and variant failures distinct and ordered', () => {
    expect(
      assessKeyboardJourney(
        actions.product,
        product({
          productSelected: false,
          unresolvedRequiredGroups: ['size', 'color'],
          keyboardOperations: [failedOperation],
        }),
        'homepage',
      ),
    ).toEqual({
      transition: 'product_and_variants',
      disposition: 'confirmed_behavioral',
      failures: [
        'product_not_opened',
        'variant_not_operated:size',
        'variant_not_operated:color',
        'keyboard_target_unreachable',
      ],
    });
  });

  it('retains menu operation and focus-restoration evidence', () => {
    const result = product({
      keyboardOverlayChecks: [
        {
          triggerName: 'Menu',
          kind: 'menu',
          opened: false,
          arrowOperated: false,
          dismissed: false,
          focusReturned: false,
          keys: [],
        },
      ],
    });
    expect(
      assessKeyboardJourney(actions.product, result, 'homepage')?.failures,
    ).toEqual([
      'menu_not_opened',
      'menu_arrow_not_operated',
      'menu_not_dismissed',
      'menu_focus_not_returned',
    ]);
  });

  it('does not require focus restoration for a dialog already open before the test', () => {
    const result = product({
      keyboardOverlayChecks: [
        {
          triggerName: 'Existing dialog',
          kind: 'dialog',
          triggered: false,
          opened: true,
          arrowOperated: false,
          dismissed: true,
          focusReturned: false,
          keys: ['Escape'],
        },
      ],
    });
    expect(
      assessKeyboardJourney(actions.product, result, 'homepage')?.failures,
    ).toEqual([]);
  });

  it.each([
    {
      action: actions.product,
      result: product({
        productSelected: false,
        keyboardOperations: [exhaustedOperation],
      }),
      stage: 'homepage',
    },
    {
      action: actions.cart,
      result: cart({ keyboardOperation: exhaustedOperation }),
      stage: 'add_to_cart',
    },
  ] as const)(
    'keeps an exhausted $action.type traversal as human review',
    ({ action, result, stage }) => {
      expect(assessKeyboardJourney(action, result, stage)?.disposition).toBe(
        'requires_human_review',
      );
    },
  );

  it('does not infer successful activation when addition has no keyboard operation', () => {
    const observed = addition();
    const { keyboardOperation: omitted, ...withoutOperation } =
      observed.results;
    expect(omitted).toBeDefined();
    expect(
      assessKeyboardJourney(
        actions.addition,
        { ...observed, results: withoutOperation },
        'product_detail',
      )?.failures,
    ).toEqual(['control_unreachable', 'control_not_activated']);
  });

  it('preserves a failed keyboard entry even when fallback navigation reached the cart', () => {
    const result = cart({
      keyboardOperation: failedOperation,
      navigationFallbackUsed: true,
    });
    expect(assessKeyboardJourney(actions.cart, result, 'add_to_cart')).toEqual({
      transition: 'cart',
      disposition: 'confirmed_behavioral',
      failures: ['cart_link_unreachable', 'cart_link_not_activated'],
    });
  });

  it('does not turn missing optional minicart fields into a keyboard defect', () => {
    const result = cart({
      complete: false,
      quantity: { present: false },
      price: { present: false },
    });
    expect(
      assessKeyboardJourney(actions.cart, result, 'add_to_cart')?.failures,
    ).toEqual([]);
  });

  it('preserves checkout reachability, activation and navigation failures separately', () => {
    expect(
      assessKeyboardJourney(
        actions.checkout,
        checkout({ reached: false, keyboardOperation: failedOperation }),
        'cart',
      )?.failures,
    ).toEqual([
      'checkout_control_unreachable',
      'checkout_control_not_activated',
      'checkout_not_reached',
    ]);
  });

  it('does not mutate recorded evidence', () => {
    const result = product({
      unresolvedRequiredGroups: ['size'],
      keyboardOperations: [failedOperation],
    });
    const before = structuredClone(result);
    freezeRecursively(result);
    assessKeyboardJourney(actions.product, result, 'homepage');
    journeyTransitionObserved(actions.product, result);
    expect(result).toEqual(before);
  });
});

describe('observed journey transitions', () => {
  it.each([
    {
      action: actions.product,
      result: product({ productSelected: false }),
      observed: false,
    },
    { action: actions.product, result: product(), observed: true },
    {
      action: actions.addition,
      result: addition({
        confirmed: false,
        keyboardOperation: failedOperation,
      }),
      observed: false,
    },
    {
      action: actions.addition,
      result: addition({ confirmed: false }),
      observed: true,
    },
    {
      action: actions.cart,
      result: cart({ complete: false, keyboardOperation: failedOperation }),
      observed: false,
    },
    { action: actions.cart, result: cart({ complete: false }), observed: true },
    {
      action: actions.checkout,
      result: checkout({ reached: false }),
      observed: false,
    },
    { action: actions.checkout, result: checkout(), observed: true },
  ])(
    'uses observations for $action.type (observed=$observed)',
    ({ action, result, observed }) => {
      expect(journeyTransitionObserved(action, result)).toBe(observed);
    },
  );

  it('preserves trace handling for ordinary actions', () => {
    expect(
      journeyTransitionObserved(
        { type: 'goto', target: 'homepage', risk: 'safe' },
        { type: 'goto', url: 'https://store.example/' },
      ),
    ).toBe(true);
  });
});

function product(overrides: Partial<ProductVariantSelectionResult> = {}) {
  return {
    type: 'select_product_variants' as const,
    url: 'https://store.example/product',
    results: {
      productName: 'Poster',
      productSelected: true,
      selections: [],
      unresolvedRequiredGroups: [],
      interactionMode: 'keyboard' as const,
      keyboardOperations: [operation],
      keyboardOverlayChecks: [],
      ...overrides,
    },
  };
}

function addition(overrides: Partial<AddToCartTestResult> = {}) {
  const state = {
    cart: { present: true, text: 'Cart' },
    feedback: { present: true, text: '' },
  };
  return {
    type: 'run_add_to_cart' as const,
    url: 'https://store.example/product',
    results: {
      confirmed: true,
      feedbackCommunicated: true,
      interactionMode: 'keyboard' as const,
      keyboardOperation: operation,
      before: state,
      after: state,
      ...overrides,
    },
  };
}

function cart(overrides: Partial<CartTestResult> = {}) {
  return {
    type: 'run_cart_test' as const,
    url: 'https://store.example/cart',
    results: {
      productName: 'Poster',
      itemPresent: true,
      quantity: { present: true, value: '1' },
      price: { present: true, value: '$60' },
      actions: [],
      checkout: { present: true },
      complete: true,
      interactionMode: 'keyboard' as const,
      keyboardOperation: operation,
      ...overrides,
    },
  };
}

function checkout(overrides: Partial<CheckoutStartTestResult> = {}) {
  return {
    type: 'run_checkout_start_test' as const,
    url: 'https://store.example/checkout',
    results: {
      beforeUrl: 'https://store.example/cart',
      afterUrl: 'https://store.example/checkout',
      reached: true,
      contentPresent: true,
      formPresent: true,
      interactiveControlCount: 1,
      communicated: true,
      communicationMethod: 'navigation' as const,
      interactionMode: 'keyboard' as const,
      keyboardOperation: operation,
      ...overrides,
    },
  };
}

function freezeRecursively(value: unknown): void {
  if (value === null || typeof value !== 'object') return;
  Object.freeze(value);
  for (const child of Object.values(value)) freezeRecursively(child);
}
