import type { BrowserActionDefinition } from '../protocol/types.js';
import type { BrowserActionResult } from './browser-runner.js';
import type { AuditCapabilities } from './browser-action-capabilities.js';
import { BrowserRunnerError } from './browser-runner-error.js';

export type AuditAction = Extract<
  BrowserActionDefinition,
  {
    type:
      | 'run_axe'
      | 'run_dom_rules'
      | 'run_modal_focus_test'
      | 'run_keyboard_navigation_test'
      | 'run_visible_focus_test'
      | 'run_dynamic_content_test'
      | 'run_transactional_components_test';
  }
>;

export async function executeAuditAction(
  action: AuditAction,
  capabilities: AuditCapabilities,
): Promise<BrowserActionResult> {
  switch (action.type) {
    case 'run_axe':
      return {
        type: action.type,
        results: await capabilities.runAxe(action),
        ownershipContexts: await capabilities.ownershipContexts(),
      };
    case 'run_dom_rules':
      return {
        type: action.type,
        results: await capabilities.runDomRules(),
      };
    case 'run_modal_focus_test':
      await capabilities.assertNotStopPoint(
        await capabilities.locator(action.trigger),
        action.type,
      );
      await capabilities.assertNotStopPoint(
        await capabilities.locator(action.close),
        action.type,
      );
      return {
        type: action.type,
        results: await capabilities.modalFocusTester.run({
          trigger: capabilities.resolveSelector(action.trigger),
          modal: capabilities.resolveSelector(action.modal),
          close: capabilities.resolveSelector(action.close),
          maxTabSteps: action.maxTabSteps,
          ...(action.repetitions === undefined
            ? {}
            : { repetitions: action.repetitions }),
        }),
        url: capabilities.currentUrl(),
      };
    case 'run_keyboard_navigation_test': {
      const results = await capabilities.keyboardNavigationTester.run({
        start: capabilities.resolveSelector(action.start),
        navigation: capabilities.resolveSelector(action.navigation),
        requiredTargets: action.requiredTargets.map((target) =>
          capabilities.resolveSelector(target),
        ),
        maxTabSteps: action.maxTabSteps,
      });
      results.steps.forEach((step) =>
        capabilities.recordFocus(step.activeElement),
      );
      return {
        type: action.type,
        results,
        url: capabilities.currentUrl(),
      };
    }
    case 'run_visible_focus_test': {
      let focusVisibleSupported = capabilities.getFocusVisibleSupport();
      if (focusVisibleSupported === undefined) {
        focusVisibleSupported = await capabilities.validateFocusVisible();
        capabilities.setFocusVisibleSupport(focusVisibleSupported);
      }
      if (focusVisibleSupported === false) {
        throw new BrowserRunnerError(
          'browser_environment_blocked',
          'Synthetic Tab did not activate :focus-visible in this browser environment',
          { environmentReason: 'focus_visible_unsupported' },
        );
      }
      return {
        type: action.type,
        results: await capabilities.visibleFocusTester.run(
          await capabilities.locator(action.target),
          action.target,
        ),
        url: capabilities.currentUrl(),
      };
    }
    case 'run_dynamic_content_test': {
      const trigger = await capabilities.locator(action.trigger);
      await capabilities.assertNotStopPoint(trigger, action.type);
      return {
        type: action.type,
        results: await capabilities.dynamicContentTester.run(
          capabilities.resolveSelector(action.trigger),
          capabilities.resolveSelector(action.content),
        ),
        url: capabilities.currentUrl(),
      };
    }
    case 'run_transactional_components_test':
      return {
        type: action.type,
        results: await capabilities.transactionalComponentTester.run(
          action.maxComponents,
        ),
        url: capabilities.currentUrl(),
      };
  }
}
