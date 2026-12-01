import type { BrowserActionDefinition } from '../protocol/types.js';
import type { BrowserActionResult } from './browser-runner.js';
import type { NavigationInteractionCapabilities } from './browser-action-capabilities.js';

export type NavigationInteractionAction = Extract<
  BrowserActionDefinition,
  {
    type:
      | 'goto'
      | 'focus'
      | 'press'
      | 'press_repeatedly'
      | 'click'
      | 'type'
      | 'wait'
      | 'wait_for_selector';
  }
>;

export async function executeNavigationInteraction(
  action: NavigationInteractionAction,
  capabilities: NavigationInteractionCapabilities,
): Promise<BrowserActionResult> {
  switch (action.type) {
    case 'goto': {
      const target = capabilities.resolveTarget(action.target);
      capabilities.assertDestinationAllowed(target);
      const waitUntil = mapWaitUntil(action.waitUntil);
      await capabilities.goto(target, {
        ...(waitUntil === undefined ? {} : { waitUntil }),
      });
      capabilities.assertDestinationAllowed(capabilities.currentUrl());
      await capabilities.afterNavigation();
      return { type: action.type, url: capabilities.currentUrl() };
    }
    case 'focus':
      await (await capabilities.locator(action.target)).focus();
      capabilities.recordFocus(await capabilities.captureFocus());
      return { type: action.type };
    case 'press':
      if (action.target === undefined) {
        if (isActivationKey(action.key)) {
          await capabilities.assertNotStopPoint(
            capabilities.activeTarget(),
            action.type,
          );
        }
        await capabilities.keyboardPress(action.key);
      } else {
        const target = await capabilities.locator(action.target);
        if (isActivationKey(action.key)) {
          await capabilities.assertNotStopPoint(target, action.type);
        }
        await target.press(action.key);
      }
      capabilities.recordFocus(await capabilities.captureFocus());
      return { type: action.type };
    case 'press_repeatedly': {
      const focusSequence = await capabilities.pressRepeatedly(
        action.key,
        action.max,
        action.stopWhen,
      );
      focusSequence.forEach((step) =>
        capabilities.recordFocus(step.activeElement),
      );
      return {
        type: action.type,
        focusSequence,
        url: capabilities.currentUrl(),
      };
    }
    case 'click':
      {
        const target = await capabilities.locator(action.target);
        await capabilities.assertNotStopPoint(target, action.type);
        await target.click();
      }
      return { type: action.type };
    case 'type':
      await (
        await capabilities.locator(action.target)
      ).fill(capabilities.resolveInput(action.valueFrom));
      return { type: action.type };
    case 'wait':
      await capabilities.waitMilliseconds(action.milliseconds);
      return { type: action.type };
    case 'wait_for_selector':
      await capabilities.stateWaiter.waitFor({
        kind: 'selector',
        target: capabilities.resolveSelector(action.target),
        state: action.state,
        ...(action.timeoutMs === undefined
          ? {}
          : { timeoutMs: action.timeoutMs }),
      });
      return { type: action.type };
  }
}

function mapWaitUntil(
  waitUntil: Extract<BrowserActionDefinition, { type: 'goto' }>['waitUntil'],
): 'commit' | 'domcontentloaded' | 'load' | 'networkidle' | undefined {
  if (waitUntil === 'dom_content_loaded') return 'domcontentloaded';
  if (waitUntil === 'network_idle') return 'networkidle';
  return waitUntil;
}

export function isActivationKey(key: string): boolean {
  return key === 'Enter' || key === 'Space' || key === ' ';
}
