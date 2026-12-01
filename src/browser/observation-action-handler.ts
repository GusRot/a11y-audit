import type { Locator } from 'playwright';

import type { BrowserActionDefinition } from '../protocol/types.js';
import type { BrowserActionResult } from './browser-runner.js';
import type { ObservationCapabilities } from './browser-action-capabilities.js';
import { BrowserRunnerError } from './browser-runner-error.js';

export type ObservationAction = Extract<
  BrowserActionDefinition,
  {
    type:
      | 'capture'
      | 'capture_focus'
      | 'capture_screen_reader_announcement'
      | 'capture_dom'
      | 'capture_accessibility_tree'
      | 'take_screenshot'
      | 'start_dom_observation'
      | 'capture_dom_changes';
  }
>;

export async function executeObservationAction(
  action: ObservationAction,
  capabilities: ObservationCapabilities,
): Promise<BrowserActionResult> {
  switch (action.type) {
    case 'capture':
      return { type: action.type, requestedEvidence: action.evidence };
    case 'capture_focus':
      return {
        type: action.type,
        activeElement: await capabilities.captureFocus(),
        url: capabilities.currentUrl(),
      };
    case 'capture_screen_reader_announcement':
      if (capabilities.screenReader === undefined) {
        throw new BrowserRunnerError(
          'browser_action_unsupported',
          'Virtual screen reader was not enabled for this run',
        );
      }
      return {
        type: action.type,
        snapshot: await capabilities.screenReader.snapshot(),
        url: capabilities.currentUrl(),
      };
    case 'capture_dom':
      return {
        type: action.type,
        html: await (
          await observationTarget(capabilities, action.target)
        ).evaluate((element) => element.outerHTML),
        url: capabilities.currentUrl(),
      };
    case 'capture_accessibility_tree':
      return {
        type: action.type,
        snapshot: await (
          await observationTarget(capabilities, action.target ?? 'body')
        ).ariaSnapshot(),
        url: capabilities.currentUrl(),
      };
    case 'take_screenshot':
      return {
        type: action.type,
        bytes:
          action.target === undefined
            ? await capabilities.screenshot({
                fullPage: action.fullPage ?? false,
              })
            : await (
                await observationTarget(capabilities, action.target)
              ).screenshot(),
        mediaType: 'image/png',
        url: capabilities.currentUrl(),
      };
    case 'start_dom_observation':
      await capabilities.domObserver.start(
        action.target === undefined
          ? undefined
          : capabilities.resolveSelector(action.target),
      );
      return { type: action.type };
    case 'capture_dom_changes':
      return {
        type: action.type,
        observation: await capabilities.domObserver.capture(),
        url: capabilities.currentUrl(),
      };
  }
}

/**
 * Read-only observations tolerate selectors that match several elements
 * (e.g. a visible `main` plus hidden ones, which HTML allows). The first
 * visible match is observed; interactions keep Playwright's strict mode.
 */
async function observationTarget(
  capabilities: ObservationCapabilities,
  target: string,
): Promise<Locator> {
  const locator = await capabilities.locator(target);
  if ((await locator.count()) <= 1) return locator;
  const visible = locator.filter({ visible: true });
  return (await visible.count()) > 0 ? visible.first() : locator.first();
}
