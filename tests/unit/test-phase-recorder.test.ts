import { describe, expect, it } from 'vitest';

import {
  classifyFailure,
  PhaseRecorder,
  type PhaseEvent,
} from '../support/observability/phase-recorder.js';

describe('test phase diagnostics', () => {
  it.each([
    [{ message: 'Test timed out in 80ms' }, 'test_timeout'],
    [{ message: 'Hook timed out in 80ms' }, 'hook_timeout'],
    [{ name: 'TimeoutError', message: 'private data' }, 'browser_timeout'],
    [{ code: 'wait_timeout' }, 'browser_timeout'],
    [
      { code: 'browser_action_failed', cause: { name: 'TimeoutError' } },
      'browser_timeout',
    ],
    [{ code: 'browser_destination_blocked' }, 'policy_blocked'],
    [{ code: 'browser_action_blocked' }, 'policy_blocked'],
    [
      { code: 'environment_blocked', cause: { name: 'TimeoutError' } },
      'environment_blocked',
    ],
    [{ code: 'openai_environment_blocked' }, 'environment_blocked'],
    [{ name: 'AssertionError' }, 'assertion'],
    [null, 'other'],
    ['private failure', 'other'],
  ])('classifies failure %# without storing its contents', (error, kind) => {
    expect(classifyFailure(error)).toBe(kind);
  });

  it('handles cyclic causes', () => {
    const error = new Error('private');
    error.cause = error;
    expect(classifyFailure(error)).toBe('other');
  });

  it('keeps return identity, timings and nested phases', async () => {
    const events: PhaseEvent[] = [];
    let time = 100;
    const recorder = new PhaseRecorder(
      (event) => events.push(event),
      () => time,
    );
    const result = {};
    await expect(
      recorder.run('journey.run', async () => {
        time += 10;
        return recorder.run(
          'browser.execute',
          async () => {
            time += 20;
            return result;
          },
          { runner_id: 2, action: 'goto' },
        );
      }),
    ).resolves.toBe(result);
    expect(
      events.map((event) => [
        event.phase_id,
        event.event,
        event.elapsed_ms,
        event.duration_ms,
      ]),
    ).toEqual([
      [1, 'start', 0, undefined],
      [2, 'start', 10, undefined],
      [2, 'end', 30, 20],
      [1, 'end', 30, 30],
    ]);
  });

  it('preserves failure identity but journals only the classification', async () => {
    const events: PhaseEvent[] = [];
    const recorder = new PhaseRecorder((event) => events.push(event));
    const error = Object.assign(
      new Error('DIAGNOSTIC_CANARY secret https://private.test/?token=hidden'),
      { name: 'TimeoutError' },
    );
    await expect(
      recorder.run('browser.close', async () => {
        throw error;
      }),
    ).rejects.toBe(error);
    expect(events[1]).toMatchObject({
      outcome: 'failed',
      failure: 'browser_timeout',
    });
    expect(JSON.stringify(events)).not.toContain('DIAGNOSTIC_CANARY');
    expect(JSON.stringify(events)).not.toContain('private.test');
  });

  it('leaves a start marker while an operation is stalled', async () => {
    const events: PhaseEvent[] = [];
    const recorder = new PhaseRecorder((event) => events.push(event));
    let finish!: () => void;
    const pending = recorder.run(
      'browser.close',
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ event: 'start', phase: 'browser.close' });
    finish();
    await pending;
    expect(events).toHaveLength(2);
  });

  it('does not change operation success or failure if diagnostic writes fail', async () => {
    const recorder = new PhaseRecorder(() => {
      throw new Error('disk full');
    });
    await expect(recorder.run('browser.launch', async () => 42)).resolves.toBe(
      42,
    );
    const error = new Error('original');
    await expect(
      recorder.run('browser.close', async () => {
        throw error;
      }),
    ).rejects.toBe(error);
    expect(recorder.writeErrors).toBe(4);
  });
});
