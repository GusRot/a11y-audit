import type { Locator } from 'playwright';
import { describe, expect, it, vi } from 'vitest';

import { BrowserRunnerError } from '../../src/browser/browser-runner.js';
import {
  matchedStopPoint,
  StopPointGuard,
} from '../../src/browser/stop-point-guard.js';
import { DESTRUCTIVE_STOP_POINTS } from '../../src/protocol/types.js';

describe('stop-point guard', () => {
  it.each([
    ['place_order', 'place order'],
    ['place_order', 'submit_order'],
    ['place_order', 'realizar-pedido'],
    ['place_order', 'fazer pedido'],
    ['confirm_purchase', 'confirm purchase'],
    ['confirm_purchase', 'confirm_order'],
    ['confirm_purchase', 'confirmar compra'],
    ['confirm_purchase', 'confirmar-pedido'],
    ['submit_payment', 'submit payment'],
    ['submit_payment', 'pay_now'],
    ['submit_payment', 'finalizar pagamento'],
    ['submit_payment', 'pagar-agora'],
  ] as const)(
    'blocks %s before activation: %s',
    async (stopPoint, identity) => {
      const { locator } = target(identity);
      await expect(
        new StopPointGuard().assertAllowed(locator, 'press'),
      ).rejects.toMatchObject({
        name: 'BrowserRunnerError',
        code: 'browser_action_blocked',
        message: `Action press was blocked by mandatory stop point ${stopPoint}`,
      });
      await expect(
        matchedStopPoint(locator, DESTRUCTIVE_STOP_POINTS),
      ).resolves.toBe(stopPoint);
    },
  );

  it('does not disclose sensitive element identity in its public error', async () => {
    const { locator } = target('private@example.test confirm purchase');
    const error = await new StopPointGuard()
      .assertAllowed(locator, 'click')
      .catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(BrowserRunnerError);
    expect(error).toMatchObject({
      message:
        'Action click was blocked by mandatory stop point confirm_purchase',
    });
  });

  it.each(['add to cart', 'checkout', 'submit search', ''])(
    'allows non-stop target: %s',
    async (identity) => {
      await expect(
        new StopPointGuard().assertAllowed(target(identity).locator, 'click'),
      ).resolves.toBeUndefined();
    },
  );

  it('preserves configured subsets, empty lists, and precedence', async () => {
    const { locator } = target('place order confirm purchase pay now');
    await expect(
      new StopPointGuard([]).assertAllowed(locator, 'click'),
    ).resolves.toBeUndefined();
    await expect(
      new StopPointGuard(['submit_payment', 'place_order']).assertAllowed(
        locator,
        'click',
      ),
    ).rejects.toMatchObject({
      message:
        'Action click was blocked by mandatory stop point submit_payment',
    });
    await expect(
      new StopPointGuard(['submit_payment']).assertAllowed(
        target('place order').locator,
        'click',
      ),
    ).resolves.toBeUndefined();
  });

  it('does not evaluate an absent target', async () => {
    const fixture = target('place order', 0);
    await expect(
      new StopPointGuard().assertAllowed(fixture.locator, 'click'),
    ).resolves.toBeUndefined();
    expect(fixture.evaluate).not.toHaveBeenCalled();
  });

  it.each(['count', 'evaluate'] as const)(
    'does not swallow %s failures',
    async (operation) => {
      const fixture = target('place order');
      const error = new Error('Target detached');
      fixture[operation].mockRejectedValue(error);
      await expect(
        new StopPointGuard().assertAllowed(fixture.locator, 'click'),
      ).rejects.toBe(error);
    },
  );
});

function target(identity: string, matches = 1) {
  const evaluate = vi.fn(async () => identity);
  const count = vi.fn(async () => matches);
  const first = vi.fn(() => ({ evaluate }));
  return { locator: { count, first } as unknown as Locator, evaluate, count };
}
