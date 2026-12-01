import type { Locator, Page } from 'playwright';

import { waitForObservableState } from './observable-state-wait.js';

export interface KeyboardOperationResult {
  readonly reached: boolean;
  readonly activated: boolean;
  readonly keys: readonly string[];
  readonly activationKey?: 'Enter' | 'Space';
  readonly terminationReason?: 'target_unavailable' | 'maximum_steps_exhausted';
}

export interface KeyboardReachResult {
  readonly reached: boolean;
  readonly keys: readonly string[];
  readonly terminationReason?: 'target_unavailable' | 'maximum_steps_exhausted';
}

export interface KeyboardOverlayOperationResult {
  readonly triggerName: string;
  readonly kind: 'menu' | 'dialog';
  readonly opened: boolean;
  readonly arrowOperated: boolean;
  readonly dismissed: boolean;
  readonly focusReturned: boolean;
  readonly keys: readonly string[];
  readonly triggered?: boolean;
}

/** Operates a control without focus(), click(), tap(), or pointer input. */
export class KeyboardOnlyOperator {
  readonly #page: Page;

  constructor(page: Page) {
    this.#page = page;
  }

  async activate(
    target: Locator,
    maximumSteps = 200,
  ): Promise<KeyboardOperationResult> {
    const control = target.first();
    const reach = await this.reach(control, maximumSteps);
    if (!reach.reached) {
      return {
        reached: false,
        activated: false,
        keys: reach.keys,
        ...(reach.terminationReason === undefined
          ? {}
          : { terminationReason: reach.terminationReason }),
      };
    }

    const keys = [...reach.keys];
    const activationKey = await preferredActivationKey(control);
    await this.#page.keyboard.press(activationKey);
    keys.push(activationKey);
    return { reached: true, activated: true, keys, activationKey };
  }

  async reach(
    target: Locator,
    maximumSteps = 200,
  ): Promise<KeyboardReachResult> {
    const control = target.first();
    if ((await control.count()) === 0 || !(await control.isVisible())) {
      return {
        reached: false,
        keys: [],
        terminationReason: 'target_unavailable',
      };
    }
    const keys = await this.#dismissBlockingDialogOutside(control);
    let reached = await isActive(control);
    for (let step = 0; !reached && step < maximumSteps; step += 1) {
      await this.#page.keyboard.press('Tab');
      keys.push('Tab');
      reached = await isActive(control);
    }
    for (let step = 0; !reached && step < maximumSteps; step += 1) {
      await this.#page.keyboard.press('Shift+Tab');
      keys.push('Shift+Tab');
      reached = await isActive(control);
    }
    return reached
      ? { reached, keys }
      : { reached, keys, terminationReason: 'maximum_steps_exhausted' };
  }

  async #dismissBlockingDialogOutside(target: Locator): Promise<string[]> {
    const dialog = this.#page
      .locator('[role="dialog"][aria-modal="true"], dialog[open]')
      .filter({ visible: true })
      .first();
    if (
      (await dialog.count()) === 0 ||
      (await target.evaluate(
        (element) =>
          element.closest(
            '[role="dialog"][aria-modal="true"], dialog[open]',
          ) !== null,
      ))
    ) {
      return [];
    }
    const close = dialog
      .getByRole('button', {
        name: /close|dismiss|fechar|cancel|not now|no thanks/i,
      })
      .filter({ visible: true })
      .first();
    if ((await close.count()) === 0) return [];
    const keys: string[] = [];
    for (let step = 0; step < 20 && !(await isActive(close)); step += 1) {
      await this.#page.keyboard.press('Tab');
      keys.push('Tab');
    }
    if (!(await isActive(close))) return keys;
    await this.#page.keyboard.press('Enter');
    keys.push('Enter');
    await waitForObservableState(
      this.#page,
      async () => !(await dialog.isVisible()),
      1_000,
    );
    return keys;
  }

  async exerciseOverlays(
    maximumControls = 3,
  ): Promise<readonly KeyboardOverlayOperationResult[]> {
    const results: KeyboardOverlayOperationResult[] = [];
    const blockingDialog = this.#page
      .locator('[role="dialog"][aria-modal="true"], dialog[open]')
      .filter({ visible: true })
      .first();
    if ((await blockingDialog.count()) > 0) {
      const close = blockingDialog
        .getByRole('button', {
          name: /close|dismiss|fechar|cancel|not now|no thanks/i,
        })
        .filter({ visible: true })
        .first();
      const triggerName = await accessibleName(
        blockingDialog,
        'open modal dialog',
      );
      const activation = await this.activate(close, 20);
      await waitForObservableState(
        this.#page,
        async () => !(await blockingDialog.isVisible()),
        1_000,
      );
      results.push({
        triggerName,
        kind: 'dialog',
        opened: true,
        arrowOperated: false,
        dismissed: !(await blockingDialog.isVisible()),
        focusReturned: false,
        keys: activation.keys,
        triggered: false,
      });
    }

    const triggers = this.#page
      .locator('[aria-haspopup="menu"], [aria-haspopup="dialog"]')
      .filter({ visible: true });
    const count = Math.min(await triggers.count(), maximumControls);
    for (let index = 0; index < count; index += 1) {
      const trigger = triggers.nth(index);
      const kind =
        (await trigger.getAttribute('aria-haspopup')) === 'dialog'
          ? 'dialog'
          : 'menu';
      const triggerName = await accessibleName(trigger, `trigger_${index + 1}`);
      const controlledId = await trigger.getAttribute('aria-controls');
      const controlled =
        controlledId === null
          ? undefined
          : this.#page.locator(`[id=${JSON.stringify(controlledId)}]`).first();
      const activation = await this.activate(trigger);
      const keys = [...activation.keys];
      if (!activation.activated) {
        results.push({
          triggerName,
          kind,
          opened: false,
          arrowOperated: false,
          dismissed: false,
          focusReturned: false,
          keys,
          triggered: true,
        });
        continue;
      }
      await waitForObservableState(
        this.#page,
        () => isOverlayOpen(trigger, controlled),
        1_000,
      );
      const opened = await isOverlayOpen(trigger, controlled);
      let arrowOperated = false;
      if (opened) {
        await this.#page.keyboard.press('ArrowDown');
        keys.push('ArrowDown');
        arrowOperated = true;
      }
      await this.#page.keyboard.press('Escape');
      keys.push('Escape');
      await waitForObservableState(
        this.#page,
        async () => !(await isOverlayOpen(trigger, controlled)),
        1_000,
      );
      results.push({
        triggerName,
        kind,
        opened,
        arrowOperated,
        dismissed: !(await isOverlayOpen(trigger, controlled)),
        focusReturned: await isActive(trigger),
        keys,
        triggered: true,
      });
    }
    return results;
  }
}

async function isOverlayOpen(
  trigger: Locator,
  controlled: Locator | undefined,
): Promise<boolean> {
  if ((await trigger.getAttribute('aria-expanded')) === 'true') return true;
  return (
    controlled !== undefined &&
    (await controlled.count()) > 0 &&
    (await controlled.isVisible())
  );
}

async function accessibleName(
  locator: Locator,
  fallback: string,
): Promise<string> {
  return locator.evaluate(
    (element, defaultName) =>
      element.getAttribute('aria-label') ??
      element.textContent?.replace(/\s+/g, ' ').trim() ??
      defaultName,
    fallback,
  );
}

async function isActive(target: Locator): Promise<boolean> {
  return target.evaluate(
    (element) =>
      document.activeElement === element ||
      (document.activeElement !== null &&
        element.contains(document.activeElement)),
  );
}

async function preferredActivationKey(
  target: Locator,
): Promise<'Enter' | 'Space'> {
  return target.evaluate((element) => {
    const role = element.getAttribute('role');
    if (
      role === 'checkbox' ||
      role === 'radio' ||
      role === 'switch' ||
      (element instanceof HTMLInputElement &&
        (element.type === 'checkbox' || element.type === 'radio'))
    ) {
      return 'Space' as const;
    }
    return 'Enter' as const;
  });
}
