import {
  DestinationGuard,
  configureNetwork,
  destinationBlockedError,
} from './browser-destination-guard.js';
import { dispatchBrowserAction } from './browser-action-dispatcher.js';
import type { BrowserActionCapabilities } from './browser-action-capabilities.js';
import { BrowserRunnerError } from './browser-runner-error.js';
import { isActivationKey } from './navigation-interaction-handler.js';
import {
  chromium,
  type Browser,
  type BrowserContextOptions,
  type BrowserContext,
  type CDPSession,
  type Locator,
  type Page,
} from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';
import type { AxeResults } from 'axe-core';

import {
  DestinationPolicy,
  DestinationPolicyError,
} from './destination-policy.js';
import {
  BrowserStateWaiter,
  type BrowserWaitRequest,
  type BrowserWaitResult,
} from './state-waiter.js';
import type {
  BrowserActionDefinition,
  CaptureAction,
  JourneyInput,
  DestructiveStopPoint,
  ViewportDefinition,
} from '../protocol/types.js';
import {
  discoverJourneyRouteCandidates,
  type JourneyDecisionProvider,
  SemanticTargetResolver,
  type JourneyAdapter,
} from '../journey/index.js';
import type { MultipleRouteJourneyResult } from './multiple-route-journey.js';
import { orchestrateMultipleRouteJourney } from './multiple-route-orchestrator.js';
import {
  observeProductListing,
  type ProductListingObservation,
} from './product-listing-observer.js';
import {
  runDomAriaRules,
  type DomRuleResults,
} from '../audit/dom-aria-rules.js';
import {
  collectFrameOwnershipContexts,
  type FrameOwnershipContext,
} from '../audit/ownership.js';
import {
  FocusTracker,
  type FocusSequenceStep,
  type FocusSnapshot,
} from './focus-tracker.js';
import { DomObserver, type DomObservationResult } from './dom-observer.js';
import {
  ModalFocusTester,
  type ModalFocusTestResult,
} from './modal-focus-tester.js';
import {
  KeyboardNavigationTester,
  type KeyboardNavigationTestResult,
} from './keyboard-navigation-tester.js';
import {
  VisibleFocusTester,
  type VisibleFocusTestResult,
} from './visible-focus-tester.js';
import {
  DynamicContentTester,
  type DynamicContentTestResult,
} from './dynamic-content-tester.js';
import {
  ProductVariantSelector,
  type ProductVariantSelectionResult,
} from './product-variant-selector.js';
import {
  AddToCartTester,
  type AddToCartTestResult,
} from './add-to-cart-tester.js';
import { CartTester, type CartTestResult } from './cart-tester.js';
import { StopPointGuard } from './stop-point-guard.js';
import { EnvironmentBlockDetector } from './environment-block-detector.js';
import {
  CheckoutStartTester,
  type CheckoutStartTestResult,
} from './checkout-start-tester.js';
import {
  VirtualScreenReaderEngine,
  type VirtualScreenReaderSnapshot,
} from './virtual-screen-reader-engine.js';
import { validateSyntheticFocusVisible } from './focus-visible-capability.js';
import {
  TransactionalComponentTester,
  type TransactionalComponentsTestResult,
} from './transactional-component-tester.js';

export interface BrowserRunnerOptions {
  readonly headless: boolean;
  readonly timeoutMs: number;
  readonly viewport: ViewportDefinition;
  readonly journeyInputs: Readonly<Record<string, JourneyInput>>;
  readonly authorizedUrl: string;
  readonly additionalAllowedOrigins?: readonly string[];
  readonly authentication?: BrowserAuthentication;
  readonly cacheEnabled?: boolean;
  readonly locale?: string;
  readonly timezoneId?: string;
  readonly conditionEvaluator?: BrowserConditionEvaluator;
  readonly journeyAdapter?: JourneyAdapter;
  readonly stopBefore?: readonly DestructiveStopPoint[];
  readonly virtualScreenReaderEnabled?: boolean;
  readonly visibleFocusTestingEnabled?: boolean;
  readonly suppressWebdriver?: boolean;
  readonly trustedCertificateSpki?: string;
  readonly journeyDecisionProvider?: JourneyDecisionProvider;
}

export type InMemoryStorageState = Exclude<
  NonNullable<BrowserContextOptions['storageState']>,
  string
>;

export type BrowserAuthentication =
  | { readonly type: 'none' }
  | {
      readonly type: 'storage_state';
      readonly state: InMemoryStorageState;
    };

export interface BrowserConditionEvaluator {
  evaluate(condition: string, page: Page): Promise<boolean>;
}

export type BrowserActionResult =
  | { readonly type: 'goto'; readonly url: string }
  | { readonly type: 'focus' | 'press' | 'click' | 'type' }
  | {
      readonly type: 'press_repeatedly';
      readonly focusSequence: readonly FocusSequenceStep[];
      readonly url: string;
    }
  | { readonly type: 'wait' | 'wait_for_selector' }
  | { readonly type: 'start_dom_observation' }
  | {
      readonly type: 'capture_dom_changes';
      readonly observation: DomObservationResult;
      readonly url: string;
    }
  | {
      readonly type: 'run_modal_focus_test';
      readonly results: ModalFocusTestResult;
      readonly url: string;
    }
  | {
      readonly type: 'run_keyboard_navigation_test';
      readonly results: KeyboardNavigationTestResult;
      readonly url: string;
    }
  | {
      readonly type: 'run_visible_focus_test';
      readonly results: VisibleFocusTestResult;
      readonly url: string;
    }
  | {
      readonly type: 'run_dynamic_content_test';
      readonly results: DynamicContentTestResult;
      readonly url: string;
    }
  | {
      readonly type: 'select_product_variants';
      readonly results: ProductVariantSelectionResult;
      readonly url: string;
    }
  | {
      readonly type: 'run_add_to_cart';
      readonly results: AddToCartTestResult;
      readonly url: string;
    }
  | {
      readonly type: 'run_cart_test';
      readonly results: CartTestResult;
      readonly url: string;
    }
  | {
      readonly type: 'run_checkout_start_test';
      readonly results: CheckoutStartTestResult;
      readonly url: string;
    }
  | {
      readonly type: 'run_transactional_components_test';
      readonly results: TransactionalComponentsTestResult;
      readonly url: string;
    }
  | {
      readonly type: 'run_axe';
      readonly results: AxeResults;
      readonly ownershipContexts: readonly FrameOwnershipContext[];
    }
  | { readonly type: 'run_dom_rules'; readonly results: DomRuleResults }
  | {
      readonly type: 'capture';
      readonly requestedEvidence: CaptureAction['evidence'];
    }
  | {
      readonly type: 'capture_focus';
      readonly activeElement: FocusSnapshot | null;
      readonly url: string;
    }
  | {
      readonly type: 'capture_screen_reader_announcement';
      readonly snapshot: VirtualScreenReaderSnapshot;
      readonly url: string;
    }
  | {
      readonly type: 'capture_dom';
      readonly html: string;
      readonly url: string;
    }
  | {
      readonly type: 'capture_accessibility_tree';
      readonly snapshot: string;
      readonly url: string;
    }
  | {
      readonly type: 'take_screenshot';
      readonly bytes: Buffer;
      readonly mediaType: 'image/png';
      readonly url: string;
    };

export {
  BrowserRunnerError,
  type BrowserRunnerErrorCode,
} from './browser-runner-error.js';

export class BrowserRunner {
  readonly #actionCapabilities: BrowserActionCapabilities;
  readonly #browser: Browser;
  readonly #context: BrowserContext;
  readonly #page: Page;
  readonly #cdpSession: CDPSession | undefined;
  readonly #options: BrowserRunnerOptions;
  readonly #stopPointGuard: StopPointGuard;
  readonly #destinationGuard: DestinationGuard;
  readonly #stateWaiter: BrowserStateWaiter;
  readonly #focusTracker: FocusTracker;
  readonly #semanticTargetResolver: SemanticTargetResolver;
  readonly #environmentBlockDetector: EnvironmentBlockDetector;
  readonly #virtualScreenReader: VirtualScreenReaderEngine | undefined;
  readonly #focusHistory: FocusSnapshot[] = [];
  #focusVisibleSupported: boolean | undefined;
  #selectedProductName: string | undefined;
  #closed = false;

  private constructor(
    browser: Browser,
    context: BrowserContext,
    page: Page,
    options: BrowserRunnerOptions,
    destinationGuard: DestinationGuard,
    cdpSession?: CDPSession,
    virtualScreenReader?: VirtualScreenReaderEngine,
    focusVisibleSupported?: boolean,
  ) {
    this.#browser = browser;
    this.#context = context;
    this.#page = page;
    this.#options = options;
    this.#stopPointGuard = new StopPointGuard(options.stopBefore);
    this.#destinationGuard = destinationGuard;
    this.#stateWaiter = new BrowserStateWaiter(page, options.timeoutMs);
    this.#focusTracker = new FocusTracker(page);
    const domObserver = new DomObserver(page);
    const modalFocusTester = new ModalFocusTester(page, this.#focusTracker);
    const keyboardNavigationTester = new KeyboardNavigationTester(
      page,
      this.#focusTracker,
    );
    const visibleFocusTester = new VisibleFocusTester(page);
    const dynamicContentTester = new DynamicContentTester(page);
    this.#semanticTargetResolver = new SemanticTargetResolver(page);
    const productVariantSelector = new ProductVariantSelector(page);
    const addToCartTester = new AddToCartTester(page, options.timeoutMs);
    const cartTester = new CartTester(page, options.journeyDecisionProvider);
    const checkoutStartTester = new CheckoutStartTester(
      page,
      options.timeoutMs,
    );
    const transactionalComponentTester = new TransactionalComponentTester(
      page,
      options.timeoutMs,
    );
    this.#environmentBlockDetector = new EnvironmentBlockDetector(page);
    this.#virtualScreenReader = virtualScreenReader;
    this.#focusVisibleSupported = focusVisibleSupported;
    this.#cdpSession = cdpSession;
    const targetCapabilities = {
      locator: (target: string) => this.#locator(target),
      resolveSelector: (target: string) => this.#resolveSelector(target),
      assertNotStopPoint: (target: Locator, action: string) =>
        this.#stopPointGuard.assertAllowed(target, action),
      currentUrl: () => this.#page.url(),
    };
    this.#actionCapabilities = {
      interaction: {
        ...targetCapabilities,
        resolveTarget: (target) => this.#resolveTarget(target),
        assertDestinationAllowed: (url) =>
          this.#destinationGuard.assertAllowed(url),
        goto: this.#page.goto.bind(this.#page),
        afterNavigation: async () => {
          this.#focusHistory.length = 0;
          await this.#virtualScreenReader?.start(this.#page);
        },
        activeTarget: () => this.#page.locator(':focus'),
        keyboardPress: (key) => this.#page.keyboard.press(key),
        captureFocus: () => this.#focusTracker.capture(),
        recordFocus: (focus) => this.#recordFocus(focus),
        pressRepeatedly: (key, max, stopWhen) =>
          this.#pressRepeatedly(key, max, stopWhen),
        resolveInput: (name) => this.#resolveInput(name),
        waitMilliseconds: (milliseconds) =>
          this.#page.waitForTimeout(milliseconds),
        stateWaiter: this.#stateWaiter,
      },
      observation: {
        locator: targetCapabilities.locator,
        resolveSelector: targetCapabilities.resolveSelector,
        currentUrl: targetCapabilities.currentUrl,
        captureFocus: () => this.#focusTracker.capture(),
        screenReader:
          this.#virtualScreenReader === undefined
            ? undefined
            : {
                snapshot: () =>
                  this.#virtualScreenReader!.snapshot(
                    this.#page,
                    this.#focusHistory,
                  ),
              },
        screenshot: this.#page.screenshot.bind(this.#page),
        domObserver,
      },
      audit: {
        ...targetCapabilities,
        runAxe: (action) => this.#runAxe(action),
        ownershipContexts: () => collectFrameOwnershipContexts(this.#page),
        runDomRules: () => runDomAriaRules(this.#page),
        modalFocusTester,
        keyboardNavigationTester,
        recordFocus: (focus) => this.#recordFocus(focus),
        getFocusVisibleSupport: () => this.#focusVisibleSupported,
        setFocusVisibleSupport: (supported) => {
          this.#focusVisibleSupported = supported;
        },
        validateFocusVisible: async () =>
          (await validateSyntheticFocusVisible(this.#page)).supported,
        visibleFocusTester,
        dynamicContentTester,
        transactionalComponentTester,
      },
      purchase: {
        locator: targetCapabilities.locator,
        assertNotStopPoint: targetCapabilities.assertNotStopPoint,
        currentUrl: targetCapabilities.currentUrl,
        productLink: (name) =>
          this.#page.getByRole('link', { name, exact: true }),
        resolveInput: (name) => this.#resolveInput(name),
        getSelectedProductName: () => this.#selectedProductName,
        setSelectedProductName: (name) => {
          this.#selectedProductName = name;
        },
        productVariantSelector,
        addToCartTester,
        cartTester,
        checkoutStartTester,
      },
    };
  }

  static async launch(options: BrowserRunnerOptions): Promise<BrowserRunner> {
    let browser: Browser | undefined;
    let destinationPolicy: DestinationPolicy;

    try {
      destinationPolicy = new DestinationPolicy({
        authorizedUrl: options.authorizedUrl,
        ...(options.additionalAllowedOrigins === undefined
          ? {}
          : { additionalAllowedOrigins: options.additionalAllowedOrigins }),
      });
    } catch (cause) {
      throw destinationBlockedError(cause);
    }

    try {
      browser = await chromium.launch({
        headless: options.headless,
        ...(options.trustedCertificateSpki === undefined
          ? {}
          : {
              args: [
                `--ignore-certificate-errors-spki-list=${options.trustedCertificateSpki}`,
              ],
            }),
      });
      const authentication = options.authentication ?? { type: 'none' };
      const context = await browser.newContext({
        acceptDownloads: false,
        bypassCSP: false,
        ignoreHTTPSErrors: false,
        serviceWorkers: 'block',
        locale: options.locale ?? 'en-US',
        timezoneId: options.timezoneId ?? 'UTC',
        viewport: {
          width: options.viewport.width,
          height: options.viewport.height,
        },
        ...(authentication.type === 'storage_state'
          ? { storageState: authentication.state }
          : {}),
      });
      context.setDefaultTimeout(options.timeoutMs);
      context.setDefaultNavigationTimeout(options.timeoutMs);
      if (options.suppressWebdriver === true) {
        await context.addInitScript(() => {
          Reflect.deleteProperty(Navigator.prototype, 'webdriver');
        });
      }
      const virtualScreenReader = options.virtualScreenReaderEnabled
        ? new VirtualScreenReaderEngine()
        : undefined;
      await virtualScreenReader?.install(context);
      const page = await context.newPage();
      const focusVisibleSupported = options.visibleFocusTestingEnabled
        ? (await validateSyntheticFocusVisible(page)).supported
        : undefined;
      const destinationGuard = new DestinationGuard(destinationPolicy);
      const cdpSession = await configureNetwork(
        context,
        page,
        options.cacheEnabled ?? false,
        destinationGuard,
      );
      return new BrowserRunner(
        browser,
        context,
        page,
        options,
        destinationGuard,
        cdpSession,
        virtualScreenReader,
        focusVisibleSupported,
      );
    } catch (cause) {
      await browser?.close().catch(() => undefined);
      throw new BrowserRunnerError(
        'browser_launch_failed',
        'Unable to launch Chromium',
        { cause },
      );
    }
  }

  async captureFindingScreenshot(
    selector: string,
  ): Promise<Buffer | undefined> {
    if (this.#closed) return undefined;
    this.#destinationGuard.assertAllowed(this.#page.url());
    this.#destinationGuard.assertNotBlocked();
    const target = this.#page.locator(selector).first();
    try {
      // Crop to the affected element and mask form values. Screenshots are
      // optional evidence; an invisible or detached target must not fail a run.
      const image = await target.screenshot({
        timeout: 2_000,
        mask: [this.#page.locator('input, textarea, [contenteditable]')],
      });
      this.#destinationGuard.assertNotBlocked();
      return image;
    } catch {
      this.#destinationGuard.assertNotBlocked();
      return undefined;
    }
  }

  async execute(action: BrowserActionDefinition): Promise<BrowserActionResult> {
    if (this.#closed) {
      throw new BrowserRunnerError(
        'browser_closed',
        'Browser runner is already closed',
      );
    }

    if (action.risk !== 'safe') {
      throw new BrowserRunnerError(
        'browser_action_blocked',
        `Action ${action.type} is blocked by the browser risk policy`,
      );
    }

    this.#destinationGuard.reset();
    try {
      const result = await dispatchBrowserAction(
        action,
        this.#actionCapabilities,
      );
      this.#destinationGuard.assertNotBlocked();
      const environmentReason = await this.#environmentBlockDetector.detect();
      if (environmentReason !== undefined) {
        throw new BrowserRunnerError(
          'browser_environment_blocked',
          `Execution could not continue because the environment was blocked (${environmentReason})`,
          { environmentReason },
        );
      }
      return result;
    } catch (cause) {
      this.#destinationGuard.assertNotBlocked();
      if (cause instanceof BrowserRunnerError) throw cause;
      if (cause instanceof DestinationPolicyError) {
        throw destinationBlockedError(cause);
      }
      throw new BrowserRunnerError(
        'browser_action_failed',
        `Browser action ${action.type} failed`,
        { cause },
      );
    }
  }

  async waitFor(request: BrowserWaitRequest): Promise<BrowserWaitResult> {
    if (this.#closed) {
      throw new BrowserRunnerError(
        'browser_closed',
        'Browser runner is already closed',
      );
    }
    try {
      if (request.kind === 'navigation') {
        this.#destinationGuard.assertAllowed(request.url);
      }
      return await this.#stateWaiter.waitFor(request);
    } catch (cause) {
      if (cause instanceof DestinationPolicyError) {
        throw destinationBlockedError(cause);
      }
      throw cause;
    }
  }

  /**
   * Starts a route scenario from the configured baseline, never from the
   * current page state. Authentication, when configured, is reapplied from
   * the original storage-state snapshot; mutations made by this runner are
   * not copied to the isolated scenario.
   */
  async createIsolatedScenarioRunner(): Promise<BrowserRunner> {
    if (this.#closed) {
      throw new BrowserRunnerError(
        'browser_closed',
        'Browser runner is already closed',
      );
    }
    return BrowserRunner.launch(this.#options);
  }

  async runMultipleRouteJourney(input?: {
    readonly searchQuery?: string;
  }): Promise<MultipleRouteJourneyResult> {
    return orchestrateMultipleRouteJourney(
      {
        authorizedUrl: this.#options.authorizedUrl,
        ...input,
      },
      {
        createDiscoverySession: async () => {
          const runner = await this.createIsolatedScenarioRunner();
          return {
            execute: (action) => runner.execute(action),
            discoverRoutes: () => discoverJourneyRouteCandidates(runner.#page),
            close: () => runner.close(),
          };
        },
        createScenarioSession: async () => {
          const runner = await this.createIsolatedScenarioRunner();
          return {
            execute: (action) => runner.execute(action),
            currentUrl: () => runner.#page.url(),
            submitSearch: (query) => runner.#submitRouteSearch(query),
            observeProductListing: (previous) =>
              runner.#observeProductListing(previous),
            close: () => runner.close(),
          };
        },
      },
    );
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    await this.#cdpSession?.detach().catch(() => undefined);
    await this.#context.close().catch(() => undefined);
    await this.#browser.close().catch(() => undefined);
  }

  async #submitRouteSearch(query: string): Promise<boolean> {
    const searchbox = this.#page.getByRole('searchbox').first();
    if ((await searchbox.count()) === 0) return false;
    await searchbox.fill(query);
    await searchbox.press('Enter');
    await this.#stateWaiter
      .waitFor({ kind: 'stability', quietWindowMs: 100 })
      .catch(() => undefined);
    this.#destinationGuard.assertNotBlocked();
    return true;
  }

  async #observeProductListing(
    previous?: ProductListingObservation,
  ): Promise<ProductListingObservation> {
    try {
      this.#destinationGuard.assertAllowed(this.#page.url());
      this.#destinationGuard.assertNotBlocked();
      const observation = await observeProductListing(
        this.#page,
        this.#options.timeoutMs,
        previous,
      );
      this.#destinationGuard.assertAllowed(this.#page.url());
      this.#destinationGuard.assertNotBlocked();
      return observation;
    } catch (cause) {
      this.#destinationGuard.assertNotBlocked();
      if (cause instanceof DestinationPolicyError)
        throw destinationBlockedError(cause);
      throw cause;
    }
  }

  async #locator(target: string): Promise<Locator> {
    const semantic = await this.#semanticTargetResolver.resolve(target);
    return (
      semantic?.locator ?? this.#page.locator(this.#resolveSelector(target))
    );
  }

  #resolveSelector(target: string): string {
    return target === 'document_start'
      ? 'body'
      : (this.#options.journeyAdapter?.resolveSelector(target) ?? target);
  }

  #resolveTarget(target: string): string {
    const input = this.#options.journeyInputs[target];
    if (input?.source === 'static') return input.value;
    const adapted = this.#options.journeyAdapter?.resolveUrl(target);
    if (adapted !== undefined) return adapted;
    if (/^[a-z][a-z0-9_]*$/.test(target)) {
      throw new BrowserRunnerError(
        'browser_input_missing',
        `Journey URL ${target} is not configured`,
      );
    }
    return target;
  }

  #resolveInput(name: string): string {
    const input = this.#options.journeyInputs[name];
    if (input?.source === 'static') return input.value;
    const adapted = this.#options.journeyAdapter?.resolveInput?.(
      name as 'product' | 'category' | 'search',
    );
    if (adapted === undefined) {
      throw new BrowserRunnerError(
        'browser_input_missing',
        `Resolved journey input is missing for type action`,
      );
    }
    return adapted;
  }

  async #pressRepeatedly(
    key: string,
    max: number,
    stopWhen?: string,
  ): Promise<readonly FocusSequenceStep[]> {
    if (
      stopWhen !== undefined &&
      this.#options.conditionEvaluator === undefined
    ) {
      throw new BrowserRunnerError(
        'browser_action_unsupported',
        'press_repeatedly condition requires a configured condition evaluator',
      );
    }

    const focusSequence: FocusSequenceStep[] = [];
    for (let attempt = 0; attempt < max; attempt += 1) {
      if (isActivationKey(key)) {
        await this.#stopPointGuard.assertAllowed(
          this.#page.locator(':focus'),
          'press_repeatedly',
        );
      }
      await this.#page.keyboard.press(key);
      focusSequence.push({
        sequence: attempt + 1,
        key,
        activeElement: await this.#focusTracker.capture(),
      });
      if (
        stopWhen !== undefined &&
        (await this.#options.conditionEvaluator!.evaluate(stopWhen, this.#page))
      ) {
        break;
      }
    }
    return focusSequence;
  }

  #recordFocus(focus: FocusSnapshot | null): void {
    if (focus === null) return;
    const previous = this.#focusHistory.at(-1);
    if (previous?.selector === focus.selector) return;
    this.#focusHistory.push(focus);
  }

  async #runAxe(
    action: Extract<BrowserActionDefinition, { type: 'run_axe' }>,
  ): Promise<AxeResults> {
    let builder = new AxeBuilder({ page: this.#page });
    if (action.tags !== undefined) builder = builder.withTags([...action.tags]);
    if (action.rules !== undefined) {
      builder = builder.withRules([...action.rules]);
    }
    for (const target of action.excludedTargets ?? []) {
      builder = builder.exclude(target);
    }
    const results = await filterNonRenderedAxeNodes(
      this.#page,
      await builder.analyze(),
    );
    const orientationViolation = results.violations.find(
      (violation) => violation.id === 'css-orientation-lock',
    );
    if (orientationViolation === undefined) return results;
    const mediaQueries = await collectOrientationMediaQueries(this.#page);
    if (mediaQueries.length === 0) return results;
    const detail = `Observed orientation media queries: ${mediaQueries.join('; ')}`;
    for (const node of orientationViolation.nodes) {
      node.failureSummary = `${node.failureSummary ?? 'CSS orientation lock detected.'}\n  ${detail}`;
    }
    return results;
  }
}

async function filterNonRenderedAxeNodes(
  page: Page,
  results: AxeResults,
): Promise<AxeResults> {
  const visibilitySensitiveRules = new Set([
    'area-alt',
    'image-alt',
    'input-image-alt',
    'object-alt',
    'svg-img-alt',
  ]);
  const violations = [];
  for (const violation of results.violations) {
    if (!visibilitySensitiveRules.has(violation.id)) {
      violations.push(violation);
      continue;
    }
    const nodes = [];
    for (const node of violation.nodes) {
      const selector =
        node.target.length === 1 && typeof node.target[0] === 'string'
          ? node.target[0]
          : undefined;
      if (selector === undefined) {
        nodes.push(node);
        continue;
      }
      const rendered = await page
        .locator(selector)
        .first()
        .evaluate((element) => {
          if (element.closest('[hidden], [aria-hidden="true"]') !== null) {
            return false;
          }
          let current: Element | null = element;
          while (current !== null) {
            const style = getComputedStyle(current);
            if (
              style.display === 'none' ||
              style.visibility === 'hidden' ||
              style.visibility === 'collapse'
            ) {
              return false;
            }
            current = current.parentElement;
          }
          const rectangle = element.getBoundingClientRect();
          return rectangle.width > 0 && rectangle.height > 0;
        })
        .catch(() => undefined);
      if (rendered !== false) nodes.push(node);
    }
    if (nodes.length > 0) violations.push({ ...violation, nodes });
  }
  return { ...results, violations };
}

export async function collectOrientationMediaQueries(
  page: Page,
): Promise<readonly string[]> {
  return page.evaluate(() => {
    const matches: string[] = [];
    const visit = (rules: CSSRuleList, source: string) => {
      for (const rule of [...rules]) {
        if (
          rule instanceof CSSMediaRule &&
          /orientation\s*:/i.test(rule.conditionText)
        ) {
          matches.push(`${source} — @media ${rule.conditionText}`);
        }
        if ('cssRules' in rule) {
          try {
            visit((rule as CSSGroupingRule).cssRules, source);
          } catch {
            // Cross-origin and unsupported nested rules remain unavailable.
          }
        }
      }
    };
    [...document.styleSheets].forEach((sheet, index) => {
      const source = sheet.href ?? `inline stylesheet ${index + 1}`;
      try {
        visit(sheet.cssRules, source);
      } catch {
        // CSSOM intentionally blocks cross-origin stylesheets.
      }
    });
    return [...new Set(matches)].slice(0, 12);
  });
}
