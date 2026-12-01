import type { Locator, Page } from 'playwright';

import type { AxeResults } from 'axe-core';
import type { DomRuleResults } from '../audit/dom-aria-rules.js';
import type { FrameOwnershipContext } from '../audit/ownership.js';
import type { BrowserActionDefinition } from '../protocol/types.js';
import type { AddToCartTester } from './add-to-cart-tester.js';
import type { CartTester } from './cart-tester.js';
import type { CheckoutStartTester } from './checkout-start-tester.js';
import type { DomObserver } from './dom-observer.js';
import type { DynamicContentTester } from './dynamic-content-tester.js';
import type { FocusSequenceStep, FocusSnapshot } from './focus-tracker.js';
import type { KeyboardNavigationTester } from './keyboard-navigation-tester.js';
import type { ModalFocusTester } from './modal-focus-tester.js';
import type { ProductVariantSelector } from './product-variant-selector.js';
import type { BrowserStateWaiter } from './state-waiter.js';
import type { TransactionalComponentTester } from './transactional-component-tester.js';
import type { VirtualScreenReaderSnapshot } from './virtual-screen-reader-engine.js';
import type { VisibleFocusTester } from './visible-focus-tester.js';

interface TargetCapabilities {
  readonly locator: (target: string) => Promise<Locator>;
  readonly resolveSelector: (target: string) => string;
  readonly assertNotStopPoint: (
    target: Locator,
    action: string,
  ) => Promise<void>;
  readonly currentUrl: () => string;
}

export interface NavigationInteractionCapabilities extends TargetCapabilities {
  readonly resolveTarget: (target: string) => string;
  readonly assertDestinationAllowed: (url: string) => void;
  readonly goto: Page['goto'];
  readonly afterNavigation: () => Promise<void>;
  readonly activeTarget: () => Locator;
  readonly keyboardPress: (key: string) => Promise<void>;
  readonly captureFocus: () => Promise<FocusSnapshot | null>;
  readonly recordFocus: (focus: FocusSnapshot | null) => void;
  readonly pressRepeatedly: (
    key: string,
    max: number,
    stopWhen?: string,
  ) => Promise<readonly FocusSequenceStep[]>;
  readonly resolveInput: (name: string) => string;
  readonly waitMilliseconds: (milliseconds: number) => Promise<void>;
  readonly stateWaiter: Pick<BrowserStateWaiter, 'waitFor'>;
}

export interface ObservationCapabilities extends Pick<
  TargetCapabilities,
  'locator' | 'resolveSelector' | 'currentUrl'
> {
  readonly captureFocus: () => Promise<FocusSnapshot | null>;
  readonly screenReader:
    | { readonly snapshot: () => Promise<VirtualScreenReaderSnapshot> }
    | undefined;
  readonly screenshot: Page['screenshot'];
  readonly domObserver: Pick<DomObserver, 'start' | 'capture'>;
}

export interface AuditCapabilities extends TargetCapabilities {
  readonly runAxe: (
    action: Extract<BrowserActionDefinition, { type: 'run_axe' }>,
  ) => Promise<AxeResults>;
  readonly ownershipContexts: () => Promise<readonly FrameOwnershipContext[]>;
  readonly runDomRules: () => Promise<DomRuleResults>;
  readonly modalFocusTester: Pick<ModalFocusTester, 'run'>;
  readonly keyboardNavigationTester: Pick<KeyboardNavigationTester, 'run'>;
  readonly recordFocus: (focus: FocusSnapshot | null) => void;
  readonly getFocusVisibleSupport: () => boolean | undefined;
  readonly setFocusVisibleSupport: (supported: boolean) => void;
  readonly validateFocusVisible: () => Promise<boolean>;
  readonly visibleFocusTester: Pick<VisibleFocusTester, 'run'>;
  readonly dynamicContentTester: Pick<DynamicContentTester, 'run'>;
  readonly transactionalComponentTester: Pick<
    TransactionalComponentTester,
    'run'
  >;
}

export interface PurchaseJourneyCapabilities extends Pick<
  TargetCapabilities,
  'locator' | 'assertNotStopPoint' | 'currentUrl'
> {
  readonly productLink: (name: string) => Locator;
  readonly resolveInput: (name: string) => string;
  readonly getSelectedProductName: () => string | undefined;
  readonly setSelectedProductName: (name: string | undefined) => void;
  readonly productVariantSelector: Pick<ProductVariantSelector, 'run'>;
  readonly addToCartTester: Pick<AddToCartTester, 'run'>;
  readonly cartTester: Pick<CartTester, 'run'>;
  readonly checkoutStartTester: Pick<CheckoutStartTester, 'run'>;
}

export interface BrowserActionCapabilities {
  readonly interaction: NavigationInteractionCapabilities;
  readonly observation: ObservationCapabilities;
  readonly audit: AuditCapabilities;
  readonly purchase: PurchaseJourneyCapabilities;
}
