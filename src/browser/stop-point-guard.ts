import type { Locator } from 'playwright';

import {
  DESTRUCTIVE_STOP_POINTS,
  type DestructiveStopPoint,
} from '../protocol/types.js';
import { BrowserRunnerError } from './browser-runner-error.js';

export class StopPointGuard {
  readonly #stopPoints: readonly DestructiveStopPoint[];

  constructor(stopPoints?: readonly DestructiveStopPoint[]) {
    this.#stopPoints = stopPoints ?? DESTRUCTIVE_STOP_POINTS;
  }

  async assertAllowed(locator: Locator, action: string): Promise<void> {
    const stopPoint = await matchedStopPoint(locator, this.#stopPoints);
    if (stopPoint !== undefined) {
      throw new BrowserRunnerError(
        'browser_action_blocked',
        `Action ${action} was blocked by mandatory stop point ${stopPoint}`,
      );
    }
  }
}

export async function matchedStopPoint(
  locator: Locator,
  stopPoints: readonly DestructiveStopPoint[],
): Promise<DestructiveStopPoint | undefined> {
  if ((await locator.count()) === 0) return undefined;
  const identity = await locator
    .first()
    .evaluate((element) =>
      [
        element.getAttribute('aria-label'),
        element.getAttribute('name'),
        element.getAttribute('id'),
        element.getAttribute('data-action'),
        element.textContent,
        element instanceof HTMLInputElement ? element.value : undefined,
      ]
        .filter(Boolean)
        .join(' ')
        .toLocaleLowerCase(),
    );
  return stopPoints.find((stopPoint) =>
    STOP_POINT_PATTERNS[stopPoint].test(identity),
  );
}

const STOP_POINT_PATTERNS: Readonly<Record<DestructiveStopPoint, RegExp>> = {
  place_order:
    /place[\s_-]*order|submit[\s_-]*order|realizar[\s_-]*pedido|fazer[\s_-]*pedido/iu,
  confirm_purchase:
    /confirm[\s_-]*(purchase|order)|confirmar[\s_-]*(compra|pedido)/iu,
  submit_payment:
    /submit[\s_-]*payment|pay[\s_-]*now|finalizar[\s_-]*pagamento|pagar[\s_-]*agora/iu,
};
