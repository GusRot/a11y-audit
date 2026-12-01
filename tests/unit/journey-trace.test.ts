import { describe, expect, it } from 'vitest';

import { JourneyTraceTracker } from '../../src/run/journey-trace.js';

describe('JourneyTraceTracker', () => {
  it('reuses one transition while observations inspect the same state', () => {
    const trace = new JourneyTraceTracker('full-flow', 'homepage');

    const navigation = trace.observe({
      type: 'goto',
      target: 'homepage',
      risk: 'safe',
    });
    const axe = trace.observe({ type: 'run_axe', risk: 'safe' });
    const dom = trace.observe({ type: 'run_dom_rules', risk: 'safe' });

    expect(axe).toEqual(navigation);
    expect(dom).toEqual(navigation);
    expect(navigation).toEqual({
      id: 'full-flow:transition:1',
      sequence: 1,
      fromStage: 'homepage',
      toStage: 'homepage',
    });
  });

  it('advances compound ecommerce actions through their observable stages', () => {
    const trace = new JourneyTraceTracker('full-flow', 'homepage');
    trace.observe({ type: 'goto', target: 'homepage', risk: 'safe' });

    expect(
      trace.observe({ type: 'select_product_variants', risk: 'safe' }),
    ).toMatchObject({
      sequence: 2,
      fromStage: 'homepage',
      toStage: 'product_detail',
    });
    expect(
      trace.observe({ type: 'run_add_to_cart', risk: 'safe' }),
    ).toMatchObject({
      sequence: 3,
      fromStage: 'product_detail',
      toStage: 'add_to_cart',
    });
    expect(
      trace.observe({ type: 'run_cart_test', risk: 'safe' }),
    ).toMatchObject({
      sequence: 4,
      fromStage: 'add_to_cart',
      toStage: 'cart',
    });
    expect(
      trace.observe({ type: 'run_checkout_start_test', risk: 'safe' }),
    ).toMatchObject({
      sequence: 5,
      fromStage: 'cart',
      toStage: 'checkout_start',
    });
  });

  it('starts a new trace when a route resets to the same named stage', () => {
    const trace = new JourneyTraceTracker('multi-route', 'homepage');
    const directRoute = trace.observe({
      type: 'goto',
      target: 'homepage',
      risk: 'safe',
    });
    trace.observe({ type: 'run_axe', risk: 'safe' });
    const longRoute = trace.observe({
      type: 'goto',
      target: 'homepage',
      risk: 'safe',
    });

    expect(directRoute.sequence).toBe(1);
    expect(longRoute).toMatchObject({
      id: 'multi-route:transition:2',
      sequence: 2,
      fromStage: 'homepage',
      toStage: 'homepage',
    });
  });

  it('does not advance a compound action without an observed transition', () => {
    const trace = new JourneyTraceTracker('observed-flow', 'homepage');
    trace.observe({ type: 'goto', target: 'homepage', risk: 'safe' });

    const unresolved = trace.observe(
      { type: 'select_product_variants', risk: 'safe' },
      false,
    );

    expect(unresolved).toMatchObject({
      fromStage: 'homepage',
      toStage: 'homepage',
    });
    expect(trace.stage).toBe('homepage');
  });
});
