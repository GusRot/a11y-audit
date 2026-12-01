// Deliberately failing probes: excluded from normal test discovery.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { testPhases } from '../../support/observability/browser-diagnostics.js';

it('passing case', () => {
  expect(true).toBe(true);
});
it('DIAGNOSTIC_CANARY private assertion https://private.test/?token=hidden', () => {
  expect('DIAGNOSTIC_CANARY').toBe('different');
});
it('test deadline', async (context) => {
  await testPhases(context).run(
    'browser.execute',
    () => new Promise<void>(() => {}),
  );
});

let attempts = 0;
it('explicit retry probe', { retry: 1 }, () => {
  attempts++;
  expect(attempts).toBe(2);
});

describe('beforeAll timeout', () => {
  beforeAll(() => new Promise<void>(() => {}));
  it('never reaches the test body', () => {});
});
describe('afterAll timeout', () => {
  afterAll(() => new Promise<void>(() => {}));
  it('body succeeds but suite must fail', () => {});
});
describe('cleanup timeout', () => {
  afterEach(async (context) => {
    await testPhases(context).run(
      'browser.close',
      () => new Promise<void>(() => {}),
    );
  });
  it('cleanup stalls', () => {});
});
