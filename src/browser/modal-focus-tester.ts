import type { Page } from 'playwright';

import {
  FocusTracker,
  type FocusSequenceStep,
  type FocusSnapshot,
} from './focus-tracker.js';

export interface ModalFocusTestResult {
  readonly trigger: string;
  readonly modal: string;
  readonly close: string;
  readonly modalSnapshot: {
    readonly role?: string;
    readonly ariaModal?: string;
    readonly accessibleName: string;
    readonly visible: boolean;
  };
  readonly triggerBeforeOpen: FocusSnapshot | null;
  readonly initialFocus: FocusSnapshot | null;
  readonly containmentSequence: readonly (FocusSequenceStep & {
    readonly insideModal: boolean;
  })[];
  readonly focusAfterClose: FocusSnapshot | null;
  readonly assertions: {
    readonly initialFocusInside: boolean;
    readonly focusContained: boolean;
    readonly focusRestored: boolean;
  };
  readonly repetitions: number;
  readonly attempts: readonly {
    readonly sequence: number;
    readonly failed: boolean;
  }[];
  readonly reproductionRate: number;
}

export class ModalFocusTester {
  readonly #page: Page;
  readonly #focusTracker: FocusTracker;

  constructor(page: Page, focusTracker: FocusTracker) {
    this.#page = page;
    this.#focusTracker = focusTracker;
  }

  async run(input: {
    readonly trigger: string;
    readonly modal: string;
    readonly close: string;
    readonly maxTabSteps: number;
    readonly repetitions?: number;
  }): Promise<ModalFocusTestResult> {
    const repetitions = input.repetitions ?? 1;
    if (repetitions > 1) {
      const results: ModalFocusTestResult[] = [];
      for (let sequence = 1; sequence <= repetitions; sequence += 1) {
        results.push(await this.run({ ...input, repetitions: 1 }));
      }
      const last = results.at(-1)!;
      const attempts = results.map((result, index) => ({
        sequence: index + 1,
        failed: Object.values(result.assertions).some((passed) => !passed),
      }));
      return {
        ...last,
        repetitions,
        attempts,
        reproductionRate:
          attempts.filter((attempt) => attempt.failed).length / repetitions,
      };
    }
    const trigger = this.#page.locator(input.trigger);
    const modal = this.#page.locator(input.modal);
    await trigger.focus();
    const triggerBeforeOpen = await this.#focusTracker.capture();
    await trigger.click();
    await modal.waitFor({ state: 'visible' });

    const modalSnapshot = await modal.evaluate((element) => {
      const labelledBy = (element.getAttribute('aria-labelledby') ?? '')
        .split(/\s+/)
        .filter(Boolean)
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      const rectangle = element.getBoundingClientRect();
      const styles = getComputedStyle(element);
      return {
        ...(element.getAttribute('role') === null
          ? {}
          : { role: element.getAttribute('role')! }),
        ...(element.getAttribute('aria-modal') === null
          ? {}
          : { ariaModal: element.getAttribute('aria-modal')! }),
        accessibleName:
          element.getAttribute('aria-label')?.trim() || labelledBy,
        visible:
          styles.display !== 'none' &&
          styles.visibility !== 'hidden' &&
          rectangle.width > 0 &&
          rectangle.height > 0,
      };
    });
    const initialFocus = await this.#focusTracker.capture();
    const initialFocusInside = await focusIsInside(this.#page, input.modal);
    const containmentSequence: Array<
      FocusSequenceStep & { readonly insideModal: boolean }
    > = [];
    for (let sequence = 1; sequence <= input.maxTabSteps; sequence += 1) {
      await this.#page.keyboard.press('Tab');
      containmentSequence.push({
        sequence,
        key: 'Tab',
        activeElement: await this.#focusTracker.capture(),
        insideModal: await focusIsInside(this.#page, input.modal),
      });
    }

    await this.#page.locator(input.close).click();
    await modal.waitFor({ state: 'hidden' });
    const focusAfterClose = await this.#focusTracker.capture();
    const focusRestored = await trigger.evaluate(
      (element) => element === document.activeElement,
    );
    const assertions = {
      initialFocusInside,
      focusContained: containmentSequence.every((step) => step.insideModal),
      focusRestored,
    };
    const failed = Object.values(assertions).some((passed) => !passed);
    return {
      ...input,
      modalSnapshot,
      triggerBeforeOpen,
      initialFocus,
      containmentSequence,
      focusAfterClose,
      assertions,
      repetitions: 1,
      attempts: [{ sequence: 1, failed }],
      reproductionRate: failed ? 1 : 0,
    };
  }
}

function focusIsInside(page: Page, modal: string): Promise<boolean> {
  return page
    .locator(modal)
    .evaluate(
      (element) =>
        document.activeElement !== null &&
        element.contains(document.activeElement),
    );
}
