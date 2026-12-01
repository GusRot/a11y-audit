import type { Locator } from 'playwright';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  BrowserActionCapabilities,
  NavigationInteractionCapabilities,
  AuditCapabilities,
  ObservationCapabilities,
  PurchaseJourneyCapabilities,
} from '../../src/browser/browser-action-capabilities.js';
import { dispatchBrowserAction } from '../../src/browser/browser-action-dispatcher.js';
import { BrowserRunnerError as facadeError } from '../../src/browser/browser-runner.js';
import { BrowserRunnerError } from '../../src/browser/browser-runner-error.js';
import * as interaction from '../../src/browser/navigation-interaction-handler.js';
import * as observation from '../../src/browser/observation-action-handler.js';
import * as audit from '../../src/browser/audit-action-handler.js';
import * as purchase from '../../src/browser/purchase-journey-handler.js';
import { ACTION_PRIMITIVE_CATALOG } from '../../src/protocol/action-primitives.js';
import type { BrowserActionDefinition } from '../../src/protocol/types.js';

afterEach(() => vi.restoreAllMocks());

const cases = {
  goto: {
    action: { type: 'goto', risk: 'safe', target: 'homepage' },
    group: 'interaction',
  },
  focus: {
    action: { type: 'focus', risk: 'safe', target: '#target' },
    group: 'interaction',
  },
  press: {
    action: { type: 'press', risk: 'safe', key: 'Tab' },
    group: 'interaction',
  },
  press_repeatedly: {
    action: { type: 'press_repeatedly', risk: 'safe', key: 'Tab', max: 3 },
    group: 'interaction',
  },
  click: {
    action: { type: 'click', risk: 'safe', target: '#target' },
    group: 'interaction',
  },
  type: {
    action: {
      type: 'type',
      risk: 'safe',
      target: '#target',
      valueFrom: 'search',
    },
    group: 'interaction',
  },
  wait: {
    action: { type: 'wait', risk: 'safe', milliseconds: 10 },
    group: 'interaction',
  },
  wait_for_selector: {
    action: {
      type: 'wait_for_selector',
      risk: 'safe',
      target: '#target',
      state: 'visible',
    },
    group: 'interaction',
  },
  capture: {
    action: { type: 'capture', risk: 'safe', evidence: ['dom_snippet'] },
    group: 'observation',
  },
  capture_focus: {
    action: { type: 'capture_focus', risk: 'safe' },
    group: 'observation',
  },
  capture_screen_reader_announcement: {
    action: { type: 'capture_screen_reader_announcement', risk: 'safe' },
    group: 'observation',
  },
  capture_dom: {
    action: { type: 'capture_dom', risk: 'safe', target: '#target' },
    group: 'observation',
  },
  capture_accessibility_tree: {
    action: { type: 'capture_accessibility_tree', risk: 'safe' },
    group: 'observation',
  },
  take_screenshot: {
    action: { type: 'take_screenshot', risk: 'safe' },
    group: 'observation',
  },
  start_dom_observation: {
    action: { type: 'start_dom_observation', risk: 'safe' },
    group: 'observation',
  },
  capture_dom_changes: {
    action: { type: 'capture_dom_changes', risk: 'safe' },
    group: 'observation',
  },
  run_axe: { action: { type: 'run_axe', risk: 'safe' }, group: 'audit' },
  run_dom_rules: {
    action: { type: 'run_dom_rules', risk: 'safe' },
    group: 'audit',
  },
  run_modal_focus_test: {
    action: {
      type: 'run_modal_focus_test',
      risk: 'safe',
      trigger: '#open',
      modal: '#modal',
      close: '#close',
      maxTabSteps: 3,
    },
    group: 'audit',
  },
  run_keyboard_navigation_test: {
    action: {
      type: 'run_keyboard_navigation_test',
      risk: 'safe',
      start: '#start',
      navigation: '#nav',
      requiredTargets: ['#link'],
      maxTabSteps: 3,
    },
    group: 'audit',
  },
  run_visible_focus_test: {
    action: { type: 'run_visible_focus_test', risk: 'safe', target: '#target' },
    group: 'audit',
  },
  run_dynamic_content_test: {
    action: {
      type: 'run_dynamic_content_test',
      risk: 'safe',
      trigger: '#trigger',
      content: '#content',
    },
    group: 'audit',
  },
  run_transactional_components_test: {
    action: { type: 'run_transactional_components_test', risk: 'safe' },
    group: 'audit',
  },
  select_product_variants: {
    action: { type: 'select_product_variants', risk: 'safe' },
    group: 'purchase',
  },
  run_add_to_cart: {
    action: { type: 'run_add_to_cart', risk: 'safe' },
    group: 'purchase',
  },
  run_cart_test: {
    action: { type: 'run_cart_test', risk: 'safe' },
    group: 'purchase',
  },
  run_checkout_start_test: {
    action: { type: 'run_checkout_start_test', risk: 'safe' },
    group: 'purchase',
  },
} satisfies Record<
  BrowserActionDefinition['type'],
  { action: BrowserActionDefinition; group: keyof BrowserActionCapabilities }
>;

describe('closed browser action dispatch', () => {
  it('covers exactly the scripted-browser catalog', () => {
    expect(Object.keys(cases).sort()).toEqual(
      Object.entries(ACTION_PRIMITIVE_CATALOG)
        .filter(([, definition]) =>
          definition.executors.some(
            (executor) => executor === 'scripted_browser',
          ),
        )
        .map(([name]) => name)
        .sort(),
    );
  });

  it.each(Object.values(cases))(
    'routes $action.type only to $group with the same action and capabilities',
    async ({ action, group }) => {
      const spies = {
        interaction: vi.spyOn(interaction, 'executeNavigationInteraction'),
        observation: vi.spyOn(observation, 'executeObservationAction'),
        audit: vi.spyOn(audit, 'executeAuditAction'),
        purchase: vi.spyOn(purchase, 'executePurchaseJourneyAction'),
      };
      const result = { type: 'capture' as const, requestedEvidence: [] };
      Object.values(spies).forEach((spy) => spy.mockResolvedValue(result));
      const capabilities = createCapabilities().capabilities;
      expect(await dispatchBrowserAction(action, capabilities)).toBe(result);
      expect(spies[group]).toHaveBeenCalledExactlyOnceWith(
        action,
        capabilities[group],
      );
      for (const [name, spy] of Object.entries(spies))
        if (name !== group) expect(spy).not.toHaveBeenCalled();
    },
  );

  it('preserves the public error constructor identity and operational fields', () => {
    expect(facadeError).toBe(BrowserRunnerError);
    const cause = new Error('original');
    expect(
      new facadeError('browser_environment_blocked', 'blocked', {
        cause,
        environmentReason: 'focus_visible_unsupported',
      }),
    ).toMatchObject({
      name: 'BrowserRunnerError',
      code: 'browser_environment_blocked',
      cause,
      environmentReason: 'focus_visible_unsupported',
    });
  });
});

describe('capability action handlers', () => {
  it.each([
    { requested: undefined, mapped: undefined },
    { requested: 'dom_content_loaded', mapped: 'domcontentloaded' },
    { requested: 'network_idle', mapped: 'networkidle' },
    { requested: 'load', mapped: 'load' },
  ] as const)(
    'preserves navigation mapping for $requested and validates both destinations',
    async ({ requested, mapped }) => {
      const {
        capabilities: { interaction: cap },
      } = createCapabilities();
      await interaction.executeNavigationInteraction(
        {
          ...cases.goto.action,
          ...(requested === undefined ? {} : { waitUntil: requested }),
        },
        cap,
      );
      expect(cap.goto).toHaveBeenCalledWith(
        'https://store.example/',
        mapped === undefined ? {} : { waitUntil: mapped },
      );
      expect(cap.assertDestinationAllowed.mock.calls).toEqual([
        ['https://store.example/'],
        ['https://store.example/'],
      ]);
      expect(
        cap.assertDestinationAllowed.mock.invocationCallOrder[0],
      ).toBeLessThan(cap.goto.mock.invocationCallOrder[0]!);
      expect(cap.goto.mock.invocationCallOrder[0]).toBeLessThan(
        cap.afterNavigation.mock.invocationCallOrder[0]!,
      );
    },
  );

  it('rejects navigation before any browser action when the target is not authorized', async () => {
    const {
      capabilities: { interaction: cap },
    } = createCapabilities();
    const cause = new Error('destination blocked');
    cap.assertDestinationAllowed.mockImplementationOnce(() => {
      throw cause;
    });
    await expect(
      interaction.executeNavigationInteraction(cases.goto.action, cap),
    ).rejects.toBe(cause);
    expect(cap.goto).not.toHaveBeenCalled();
    expect(cap.afterNavigation).not.toHaveBeenCalled();
  });

  it.each(['Enter', 'Space', ' '])(
    'checks the mandatory guard before pressing activation key %j',
    async (key) => {
      for (const target of [undefined, '#target']) {
        const fixture = createCapabilities();
        const cap = fixture.capabilities.interaction;
        const cause = new BrowserRunnerError(
          'browser_action_blocked',
          'stop point',
        );
        cap.assertNotStopPoint.mockRejectedValueOnce(cause);
        await expect(
          interaction.executeNavigationInteraction(
            {
              type: 'press',
              risk: 'safe',
              key,
              ...(target === undefined ? {} : { target }),
            },
            cap,
          ),
        ).rejects.toBe(cause);
        expect(cap.assertNotStopPoint).toHaveBeenCalledWith(
          fixture.target,
          'press',
        );
        expect(cap.keyboardPress).not.toHaveBeenCalled();
        expect(fixture.targetMethods.press).not.toHaveBeenCalled();
        expect(cap.captureFocus).not.toHaveBeenCalled();
      }
    },
  );

  it('allows ordinary navigation keys and records focus after the key press', async () => {
    const fixture = createCapabilities();
    const cap = fixture.capabilities.interaction;
    await interaction.executeNavigationInteraction(cases.press.action, cap);
    expect(cap.assertNotStopPoint).not.toHaveBeenCalled();
    expect(cap.keyboardPress).toHaveBeenCalledWith('Tab');
    expect(cap.recordFocus).toHaveBeenCalledWith(null);
    expect(cap.keyboardPress.mock.invocationCallOrder[0]).toBeLessThan(
      cap.captureFocus.mock.invocationCallOrder[0]!,
    );
  });

  it('retains bounded repeated presses, stop condition and focus sequence', async () => {
    const {
      capabilities: { interaction: cap },
    } = createCapabilities();
    const steps = [{ sequence: 1, key: 'Tab', activeElement: null }];
    cap.pressRepeatedly.mockResolvedValueOnce(steps);
    expect(
      await interaction.executeNavigationInteraction(
        { ...cases.press_repeatedly.action, stopWhen: 'main_content_reached' },
        cap,
      ),
    ).toEqual({
      type: 'press_repeatedly',
      focusSequence: steps,
      url: 'https://store.example/',
    });
    expect(cap.pressRepeatedly).toHaveBeenCalledWith(
      'Tab',
      3,
      'main_content_reached',
    );
    expect(cap.recordFocus).toHaveBeenCalledWith(null);
  });

  it('does not click before the stop-point check succeeds', async () => {
    const fixture = createCapabilities();
    fixture.capabilities.interaction.assertNotStopPoint.mockRejectedValueOnce(
      new Error('blocked'),
    );
    await expect(
      interaction.executeNavigationInteraction(
        cases.click.action,
        fixture.capabilities.interaction,
      ),
    ).rejects.toThrow('blocked');
    expect(fixture.targetMethods.click).not.toHaveBeenCalled();
  });

  it('retains selector resolution and omission of an unspecified wait timeout', async () => {
    const {
      capabilities: { interaction: cap },
    } = createCapabilities();
    await interaction.executeNavigationInteraction(
      cases.wait_for_selector.action,
      cap,
    );
    expect(cap.stateWaiter.waitFor).toHaveBeenCalledWith({
      kind: 'selector',
      target: 'resolved:#target',
      state: 'visible',
    });
  });

  it('keeps disabled virtual screen-reader capture unsupported', async () => {
    const cap = createCapabilities().capabilities.observation;
    await expect(
      observation.executeObservationAction(
        cases.capture_screen_reader_announcement.action,
        { ...cap, screenReader: undefined },
      ),
    ).rejects.toMatchObject({
      code: 'browser_action_unsupported',
      message: 'Virtual screen reader was not enabled for this run',
    });
  });

  it('keeps whole-page and element screenshot behavior distinct', async () => {
    const fixture = createCapabilities();
    const cap = fixture.capabilities.observation;
    await observation.executeObservationAction(
      cases.take_screenshot.action,
      cap,
    );
    expect(cap.screenshot).toHaveBeenCalledWith({ fullPage: false });
    await observation.executeObservationAction(
      { ...cases.take_screenshot.action, target: '#target', fullPage: true },
      cap,
    );
    expect(fixture.targetMethods.screenshot).toHaveBeenCalledExactlyOnceWith();
    expect(cap.screenshot).toHaveBeenCalledOnce();
  });

  it('preserves default accessibility-tree scope and observation target omission', async () => {
    const fixture = createCapabilities();
    const cap = fixture.capabilities.observation;
    await observation.executeObservationAction(
      cases.capture_accessibility_tree.action,
      cap,
    );
    expect(cap.locator).toHaveBeenCalledWith('body');
    await observation.executeObservationAction(
      cases.start_dom_observation.action,
      cap,
    );
    expect(cap.domObserver.start).toHaveBeenCalledWith(undefined);
  });

  it.each([undefined, true, false])(
    'preserves lazy focus-visible support caching for initial %s',
    async (initial) => {
      const {
        capabilities: { audit: cap },
      } = createCapabilities();
      let cached = initial;
      cap.getFocusVisibleSupport.mockImplementation(() => cached);
      cap.setFocusVisibleSupport.mockImplementation((value) => {
        cached = value;
      });
      cap.validateFocusVisible.mockResolvedValue(true);
      if (initial === false) {
        await expect(
          audit.executeAuditAction(cases.run_visible_focus_test.action, cap),
        ).rejects.toMatchObject({
          code: 'browser_environment_blocked',
          environmentReason: 'focus_visible_unsupported',
        });
        expect(cap.visibleFocusTester.run).not.toHaveBeenCalled();
      } else {
        await audit.executeAuditAction(
          cases.run_visible_focus_test.action,
          cap,
        );
        await audit.executeAuditAction(
          cases.run_visible_focus_test.action,
          cap,
        );
        expect(cap.visibleFocusTester.run).toHaveBeenCalledTimes(2);
      }
      expect(cap.validateFocusVisible).toHaveBeenCalledTimes(
        initial === undefined ? 1 : 0,
      );
    },
  );

  it('retains an unsupported focus-visible probe and does not retry or run the audit', async () => {
    const {
      capabilities: { audit: cap },
    } = createCapabilities();
    cap.validateFocusVisible.mockResolvedValue(false);
    await expect(
      audit.executeAuditAction(cases.run_visible_focus_test.action, cap),
    ).rejects.toMatchObject({
      code: 'browser_environment_blocked',
      environmentReason: 'focus_visible_unsupported',
    });
    expect(cap.setFocusVisibleSupport).toHaveBeenCalledWith(false);
    expect(cap.visibleFocusTester.run).not.toHaveBeenCalled();
  });

  it.each([
    cases.run_modal_focus_test.action,
    cases.run_dynamic_content_test.action,
  ])('checks stop points before running $type', async (action) => {
    const {
      capabilities: { audit: cap },
    } = createCapabilities();
    cap.assertNotStopPoint.mockRejectedValueOnce(new Error('blocked'));
    await expect(audit.executeAuditAction(action, cap)).rejects.toThrow(
      'blocked',
    );
    expect(cap.modalFocusTester.run).not.toHaveBeenCalled();
    expect(cap.dynamicContentTester.run).not.toHaveBeenCalled();
  });

  it.each([cases.run_add_to_cart.action, cases.run_checkout_start_test.action])(
    'checks stop points before executing $type',
    async (action) => {
      const {
        capabilities: { purchase: cap },
      } = createCapabilities();
      cap.assertNotStopPoint.mockRejectedValueOnce(new Error('blocked'));
      await expect(
        purchase.executePurchaseJourneyAction(action, cap),
      ).rejects.toThrow('blocked');
      expect(cap.addToCartTester.run).not.toHaveBeenCalled();
      expect(cap.checkoutStartTester.run).not.toHaveBeenCalled();
    },
  );

  it('preserves selected-product state and clears it after failed selection', async () => {
    const {
      capabilities: { purchase: cap },
    } = createCapabilities();
    const result = {
      productName: 'Poster',
      productSelected: true,
      selections: [],
      unresolvedRequiredGroups: [],
      interactionMode: 'pointer' as const,
      keyboardOperations: [],
      keyboardOverlayChecks: [],
    };
    let selected: string | undefined;
    cap.setSelectedProductName.mockImplementation((name) => {
      selected = name;
    });
    cap.getSelectedProductName.mockImplementation(() => selected);
    cap.productVariantSelector.run
      .mockResolvedValueOnce(result)
      .mockResolvedValueOnce({ ...result, productSelected: false });
    await purchase.executePurchaseJourneyAction(
      cases.select_product_variants.action,
      cap,
    );
    await purchase.executePurchaseJourneyAction(
      cases.run_cart_test.action,
      cap,
    );
    expect(cap.cartTester.run.mock.calls[0]?.[0].productName).toBe('Poster');
    expect(cap.productVariantSelector.run).toHaveBeenCalledWith(
      undefined,
      'pointer',
    );
    await purchase.executePurchaseJourneyAction(
      cases.select_product_variants.action,
      cap,
    );
    await purchase.executePurchaseJourneyAction(
      cases.run_cart_test.action,
      cap,
    );
    expect(cap.cartTester.run.mock.calls[1]?.[0].productName).toBe('');
  });

  it('retains configured product guard, exact input resolution and keyboard mode', async () => {
    const fixture = createCapabilities();
    const cap = fixture.capabilities.purchase;
    cap.assertNotStopPoint.mockRejectedValueOnce(
      new Error('blocked product link'),
    );
    await expect(
      purchase.executePurchaseJourneyAction(
        {
          ...cases.select_product_variants.action,
          productInput: 'product',
          interactionMode: 'keyboard',
        },
        cap,
      ),
    ).rejects.toThrow('blocked product link');
    expect(cap.productLink).toHaveBeenCalledWith('resolved:product');
    expect(cap.productVariantSelector.run).not.toHaveBeenCalled();
  });
});

function createCapabilities() {
  const targetMethods = {
    focus: vi.fn(async () => {}),
    press: vi.fn<Locator['press']>(async () => {}),
    click: vi.fn(async () => {}),
    fill: vi.fn<Locator['fill']>(async () => {}),
    evaluate: vi.fn(async () => '<button>Target</button>'),
    ariaSnapshot: vi.fn(async () => '- button "Target"'),
    screenshot: vi.fn(async () => Buffer.from('element image')),
    count: vi.fn(async () => 1),
  };
  // Partial Playwright test double; never used to validate protocol input.
  const target = targetMethods as unknown as Locator;
  const base = {
    locator: vi.fn<NavigationInteractionCapabilities['locator']>(
      async () => target,
    ),
    resolveSelector: vi.fn((value: string) => `resolved:${value}`),
    assertNotStopPoint: vi.fn<
      NavigationInteractionCapabilities['assertNotStopPoint']
    >(async () => {}),
    currentUrl: () => 'https://store.example/',
  };
  const capabilities = {
    interaction: {
      ...base,
      resolveTarget: vi.fn<NavigationInteractionCapabilities['resolveTarget']>(
        () => 'https://store.example/',
      ),
      assertDestinationAllowed:
        vi.fn<NavigationInteractionCapabilities['assertDestinationAllowed']>(),
      goto: vi.fn<NavigationInteractionCapabilities['goto']>(async () => null),
      afterNavigation: vi.fn(async () => {}),
      activeTarget: () => target,
      keyboardPress: vi.fn<NavigationInteractionCapabilities['keyboardPress']>(
        async () => {},
      ),
      captureFocus: vi.fn(async () => null),
      recordFocus: vi.fn<NavigationInteractionCapabilities['recordFocus']>(),
      pressRepeatedly:
        vi.fn<NavigationInteractionCapabilities['pressRepeatedly']>(),
      resolveInput: (name: string) => `resolved:${name}`,
      waitMilliseconds: vi.fn<
        NavigationInteractionCapabilities['waitMilliseconds']
      >(async () => {}),
      stateWaiter: {
        waitFor:
          vi.fn<NavigationInteractionCapabilities['stateWaiter']['waitFor']>(),
      },
    },
    observation: {
      locator: base.locator,
      resolveSelector: base.resolveSelector,
      currentUrl: base.currentUrl,
      captureFocus: vi.fn(async () => null),
      screenReader: {
        snapshot:
          vi.fn<
            NonNullable<ObservationCapabilities['screenReader']>['snapshot']
          >(),
      },
      screenshot: vi.fn<ObservationCapabilities['screenshot']>(async () =>
        Buffer.from('page image'),
      ),
      domObserver: {
        start: vi.fn<ObservationCapabilities['domObserver']['start']>(),
        capture: vi.fn<ObservationCapabilities['domObserver']['capture']>(),
      },
    },
    audit: {
      ...base,
      runAxe: vi.fn<AuditCapabilities['runAxe']>(),
      ownershipContexts: vi.fn<AuditCapabilities['ownershipContexts']>(),
      runDomRules: vi.fn<AuditCapabilities['runDomRules']>(),
      modalFocusTester: {
        run: vi.fn<AuditCapabilities['modalFocusTester']['run']>(),
      },
      keyboardNavigationTester: {
        run: vi.fn<AuditCapabilities['keyboardNavigationTester']['run']>(),
      },
      recordFocus: vi.fn<AuditCapabilities['recordFocus']>(),
      getFocusVisibleSupport:
        vi.fn<AuditCapabilities['getFocusVisibleSupport']>(),
      setFocusVisibleSupport:
        vi.fn<AuditCapabilities['setFocusVisibleSupport']>(),
      validateFocusVisible: vi.fn<AuditCapabilities['validateFocusVisible']>(),
      visibleFocusTester: {
        run: vi.fn<AuditCapabilities['visibleFocusTester']['run']>(),
      },
      dynamicContentTester: {
        run: vi.fn<AuditCapabilities['dynamicContentTester']['run']>(),
      },
      transactionalComponentTester: {
        run: vi.fn<AuditCapabilities['transactionalComponentTester']['run']>(),
      },
    },
    purchase: {
      locator: base.locator,
      assertNotStopPoint: base.assertNotStopPoint,
      currentUrl: base.currentUrl,
      productLink: vi.fn<PurchaseJourneyCapabilities['productLink']>(
        () => target,
      ),
      resolveInput: (name: string) => `resolved:${name}`,
      getSelectedProductName:
        vi.fn<PurchaseJourneyCapabilities['getSelectedProductName']>(),
      setSelectedProductName:
        vi.fn<PurchaseJourneyCapabilities['setSelectedProductName']>(),
      productVariantSelector: {
        run: vi.fn<
          PurchaseJourneyCapabilities['productVariantSelector']['run']
        >(),
      },
      addToCartTester: {
        run: vi.fn<PurchaseJourneyCapabilities['addToCartTester']['run']>(),
      },
      cartTester: {
        run: vi.fn<PurchaseJourneyCapabilities['cartTester']['run']>(),
      },
      checkoutStartTester: {
        run: vi.fn<PurchaseJourneyCapabilities['checkoutStartTester']['run']>(),
      },
    },
  } satisfies BrowserActionCapabilities;
  return { capabilities, target, targetMethods };
}
