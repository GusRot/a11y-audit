import { expect, it, type TestContext } from 'vitest';

import {
  BrowserRunner,
  type BrowserRunnerOptions,
} from '../../src/browser/browser-runner.js';
import { observeTestBrowsers } from '../support/observability/browser-diagnostics.js';
import {
  PhaseRecorder,
  type PhaseEvent,
} from '../support/observability/phase-recorder.js';

it('attributes late child runners to their original test, not the next test', async () => {
  const originalLaunch = BrowserRunner.launch;
  const first = context('phase-isolation-first');
  const second = context('phase-isolation-second');
  const firstEvents: PhaseEvent[] = [];
  const secondEvents: PhaseEvent[] = [];
  let finish!: () => void;
  const wait = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const options: BrowserRunnerOptions = {
    authorizedUrl: 'https://store.example/',
    headless: true,
    timeoutMs: 1000,
    viewport: { kind: 'desktop', width: 1024, height: 768 },
    journeyInputs: {},
  };
  // Minimal public-method doubles: no browser is created by this regression.
  BrowserRunner.launch = async () =>
    ({
      execute: async () => ({ type: 'capture', requestedEvidence: [] }),
      close: async () => {},
      runMultipleRouteJourney: async () => {
        await wait;
        const child = await BrowserRunner.launch(options);
        await child.close();
        return { discoveredRouteIds: [], rejectedRouteIds: [], scenarios: [] };
      },
    }) as unknown as BrowserRunner;
  try {
    observeTestBrowsers(
      first.value,
      new PhaseRecorder((event) => firstEvents.push(event)),
    );
    const runner = await BrowserRunner.launch(options);
    const late = runner.runMultipleRouteJourney();
    first.finish(); // Simulate test deadline and observer restoration.
    observeTestBrowsers(
      second.value,
      new PhaseRecorder((event) => secondEvents.push(event)),
    );
    const next = await BrowserRunner.launch(options);
    finish();
    await late;
    await next.close();
    second.finish();
    for (const [events, expected] of [
      [firstEvents, [1, 2]],
      [secondEvents, [1]],
    ] as const) {
      expect(
        events
          .filter(
            (event) =>
              event.phase === 'browser.launch' && event.event === 'start',
          )
          .map((event) => event.runner_id),
      ).toEqual(expected);
    }
  } finally {
    finish();
    second.finish();
    first.finish();
    BrowserRunner.launch = originalLaunch;
  }
});

function context(id: string) {
  const finished: Array<() => void> = [];
  return {
    id,
    value: {
      task: { id, meta: {}, concurrent: false },
      onTestFinished: (callback: () => void) => finished.push(callback),
    } as unknown as TestContext,
    finish: () => {
      for (const callback of finished.splice(0).reverse()) callback();
    },
  };
}
