import type { Page } from 'playwright';

import { FocusTracker, type FocusSnapshot } from './focus-tracker.js';

export interface KeyboardNavigationTestResult {
  readonly start: string;
  readonly navigation: string;
  readonly requiredTargets: readonly string[];
  readonly steps: readonly {
    readonly sequence: number;
    readonly activeElement: FocusSnapshot | null;
    readonly insideNavigation: boolean;
    readonly matchedTargets: readonly string[];
  }[];
  readonly submenuOperations: readonly {
    readonly trigger: string;
    readonly controlledId?: string;
    readonly expandedBefore?: string;
    readonly expandedAfter?: string;
    readonly panelVisible: boolean;
    readonly operated: boolean;
  }[];
  readonly reachedTargets: readonly string[];
  readonly missingTargets: readonly string[];
  readonly cycleDetected: boolean;
  readonly terminationReason:
    'targets_reached' | 'cycle_detected' | 'max_steps_reached';
}

export class KeyboardNavigationTester {
  readonly #page: Page;
  readonly #focusTracker: FocusTracker;

  constructor(page: Page, focusTracker: FocusTracker) {
    this.#page = page;
    this.#focusTracker = focusTracker;
  }

  async run(input: {
    readonly start: string;
    readonly navigation: string;
    readonly requiredTargets: readonly string[];
    readonly maxTabSteps: number;
  }): Promise<KeyboardNavigationTestResult> {
    await this.#page.locator(input.start).focus();
    const seen = new Set<string>();
    const reached = new Set<string>();
    const steps: Array<KeyboardNavigationTestResult['steps'][number]> = [];
    const submenuOperations: Array<
      KeyboardNavigationTestResult['submenuOperations'][number]
    > = [];
    let cycleDetected = false;
    let terminationReason: KeyboardNavigationTestResult['terminationReason'] =
      'max_steps_reached';

    for (let sequence = 1; sequence <= input.maxTabSteps; sequence += 1) {
      await this.#page.keyboard.press('Tab');
      const activeElement = await this.#focusTracker.capture();
      const state = await this.#page.evaluate(
        ({ navigation, requiredTargets }) => {
          const active = document.activeElement;
          const container = document.querySelector(navigation);
          return {
            insideNavigation:
              active !== null &&
              container !== null &&
              container.contains(active),
            matchedTargets:
              active instanceof Element
                ? requiredTargets.filter((target) => active.matches(target))
                : [],
            hasPopup:
              active instanceof Element &&
              (active.hasAttribute('aria-haspopup') ||
                active.hasAttribute('aria-controls')),
            controlledId:
              active instanceof Element
                ? (active.getAttribute('aria-controls') ?? undefined)
                : undefined,
            expanded:
              active instanceof Element
                ? (active.getAttribute('aria-expanded') ?? undefined)
                : undefined,
          };
        },
        {
          navigation: input.navigation,
          requiredTargets: input.requiredTargets,
        },
      );
      state.matchedTargets.forEach((target) => reached.add(target));
      steps.push({
        sequence,
        activeElement,
        insideNavigation: state.insideNavigation,
        matchedTargets: state.matchedTargets,
      });

      if (state.hasPopup && activeElement !== null) {
        await this.#page.keyboard.press('Enter');
        const after = await this.#page.evaluate((controlledId) => {
          const active = document.activeElement;
          const panel =
            controlledId === undefined
              ? null
              : document.getElementById(controlledId);
          const visible = (element: Element | null): boolean => {
            if (!(element instanceof HTMLElement)) return false;
            const styles = getComputedStyle(element);
            const rectangle = element.getBoundingClientRect();
            return (
              !element.hidden &&
              styles.display !== 'none' &&
              styles.visibility !== 'hidden' &&
              rectangle.width > 0 &&
              rectangle.height > 0
            );
          };
          return {
            expanded:
              active instanceof Element
                ? (active.getAttribute('aria-expanded') ?? undefined)
                : undefined,
            panelVisible: visible(panel),
          };
        }, state.controlledId);
        submenuOperations.push({
          trigger: activeElement.selector,
          ...(state.controlledId === undefined
            ? {}
            : { controlledId: state.controlledId }),
          ...(state.expanded === undefined
            ? {}
            : { expandedBefore: state.expanded }),
          ...(after.expanded === undefined
            ? {}
            : { expandedAfter: after.expanded }),
          panelVisible: after.panelVisible,
          operated:
            after.panelVisible ||
            (state.expanded !== 'true' && after.expanded === 'true'),
        });
      }

      const signature = activeElement?.selector ?? '<no-focus>';
      if (seen.has(signature)) {
        cycleDetected = reached.size < input.requiredTargets.length;
        terminationReason = cycleDetected
          ? 'cycle_detected'
          : 'targets_reached';
        break;
      }
      seen.add(signature);
      if (reached.size === input.requiredTargets.length) {
        terminationReason = 'targets_reached';
        break;
      }
    }

    const reachedTargets = input.requiredTargets.filter((target) =>
      reached.has(target),
    );
    return {
      ...input,
      steps,
      submenuOperations,
      reachedTargets,
      missingTargets: input.requiredTargets.filter(
        (target) => !reached.has(target),
      ),
      cycleDetected,
      terminationReason,
    };
  }
}
