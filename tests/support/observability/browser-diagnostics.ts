import { createHash } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { inject, vi, type TestContext } from 'vitest';

import { BrowserRunner } from '../../../src/browser/browser-runner.js';
import { ACTION_PRIMITIVE_CATALOG } from '../../../src/protocol/action-primitives.js';
import { PhaseRecorder } from './phase-recorder.js';

declare module 'vitest' {
  export interface ProvidedContext {
    testDiagnosticsDirectory: string;
  }
}

const recorders = new WeakMap<TestContext['task'], PhaseRecorder>();
const phaseScopes = new AsyncLocalStorage<{
  phases: PhaseRecorder;
  nextRunner: number;
}>();

export function testPhases(context: TestContext): PhaseRecorder {
  const existing = recorders.get(context.task);
  if (existing !== undefined) return existing;
  const directory = inject('testDiagnosticsDirectory');
  const relativeFile = `phases/${createHash('sha256').update(context.task.id).digest('hex')}.jsonl`;
  if (directory !== undefined)
    mkdirSync(join(directory, 'phases'), { recursive: true });
  const recorder = new PhaseRecorder((event) => {
    if (directory !== undefined)
      appendFileSync(
        join(directory, relativeFile),
        JSON.stringify({
          test_id: context.task.id,
          retry_count: context.task.result?.retryCount ?? 0,
          repeat_count: context.task.result?.repeatCount ?? 0,
          ...event,
        }) + '\n',
      );
  });
  recorders.set(context.task, recorder);
  Object.assign(context.task.meta, {
    testDiagnostics: { journal: directory === undefined ? null : relativeFile },
  });
  context.onTestFinished(() => {
    Object.assign(context.task.meta, {
      testDiagnostics: {
        journal: directory === undefined ? null : relativeFile,
        write_errors: recorder.writeErrors,
      },
    });
  });
  return recorder;
}

/** Opt-in test-only wrappers; all calls still execute the real browser code. */
export function observeTestBrowsers(
  context: TestContext,
  phases = testPhases(context),
): void {
  if (context.task.concurrent)
    throw new Error('Browser phase instrumentation requires sequential tests');
  const originalLaunch = BrowserRunner.launch;
  const restores: Array<() => void> = [];
  const scope = { phases, nextRunner: 0 };
  const launch = vi
    .spyOn(BrowserRunner, 'launch')
    .mockImplementation(async (options) => {
      const active = phaseScopes.getStore() ?? scope;
      const runner_id = ++active.nextRunner;
      const run: PhaseRecorder['run'] = (phase, operation, details) =>
        phaseScopes.run(active, () =>
          active.phases.run(phase, operation, details),
        );
      const runner = await run(
        'browser.launch',
        () => originalLaunch.call(BrowserRunner, options),
        { runner_id },
      );
      const execute = runner.execute.bind(runner);
      const close = runner.close.bind(runner);
      const journey = runner.runMultipleRouteJourney.bind(runner);
      const executeSpy = vi
        .spyOn(runner, 'execute')
        .mockImplementation((action) =>
          run('browser.execute', () => execute(action), {
            runner_id,
            ...(Object.hasOwn(ACTION_PRIMITIVE_CATALOG, action.type)
              ? { action: action.type }
              : {}),
          }),
        );
      const closeSpy = vi
        .spyOn(runner, 'close')
        .mockImplementation(() => run('browser.close', close, { runner_id }));
      const journeySpy = vi
        .spyOn(runner, 'runMultipleRouteJourney')
        .mockImplementation((input) =>
          run('journey.run', () => journey(input), { runner_id }),
        );
      restores.push(() => {
        executeSpy.mockRestore();
        closeSpy.mockRestore();
        journeySpy.mockRestore();
      });
      return runner;
    });
  context.onTestFinished(() => {
    for (const restore of restores.reverse()) restore();
    launch.mockRestore();
  });
}
