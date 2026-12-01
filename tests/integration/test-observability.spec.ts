import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { describe, expect, it } from 'vitest';

const execute = promisify(execFile);
const root = fileURLToPath(new URL('../../', import.meta.url));

describe('test observability artifacts', () => {
  it('preserves timeout phases, hook failures and retries without hiding failing exits or exposing payloads', async () => {
    const temporary = await mkdtemp(join(tmpdir(), 'a11y-test-diagnostics-'));
    try {
      const result = await execute(
        process.execPath,
        [
          'node_modules/vitest/vitest.mjs',
          'run',
          '--config',
          'tests/fixtures/observability/vitest.config.ts',
        ],
        {
          cwd: root,
          env: { ...process.env, A11Y_TEST_DIAGNOSTICS_PROBE_DIR: temporary },
          timeout: 15_000,
        },
      ).then(
        () => ({ code: 0 }),
        (cause: unknown) => cause as { code?: number },
      );
      expect(result.code).toBe(1);
      const [directory] = await readdir(temporary);
      expect(directory).toBeDefined();
      const output = join(temporary, directory!);
      expect(
        JSON.parse(await readFile(join(output, 'run.json'), 'utf8')).status,
      ).toBe('failed');
      const summaryText = await readFile(join(output, 'summary.json'), 'utf8');
      const summary = JSON.parse(summaryText);
      expect(summary.status).toBe('failed');
      expect(summary.counts).toMatchObject({ total: 7, flaky: 1 });
      expect(
        summary.tests.some(
          (test: { retry_count: number; flaky: boolean }) =>
            test.retry_count === 1 && test.flaky,
        ),
      ).toBe(true);
      expect(
        summary.tests.some((test: { failures: string[] }) =>
          test.failures.includes('test_timeout'),
        ),
      ).toBe(true);
      expect(
        summary.modules.some(
          (module: { state: string }) => module.state === 'failed',
        ),
      ).toBe(true);
      expect(
        summary.suite_failures.some((suite: { failures: string[] }) =>
          suite.failures.includes('hook_timeout'),
        ),
      ).toBe(true);
      const events = await readFile(join(output, 'events.jsonl'), 'utf8');
      expect(events).toContain('beforeAll');
      expect(events).toContain('afterAll');
      expect(events).toContain('hook_timeout');
      const phaseFiles = await readdir(join(output, 'phases'));
      const phases = (
        await Promise.all(
          phaseFiles.map((file) =>
            readFile(join(output, 'phases', file), 'utf8'),
          ),
        )
      ).join('\n');
      expect(phases).toContain('browser.execute');
      expect(phases).toContain('browser.close');
      expect(phases).toContain('"event":"start"');
      expect(phases).not.toContain('"event":"end"');
      const all =
        summaryText +
        events +
        phases +
        (await readFile(join(output, 'summary.md'), 'utf8'));
      expect(all).not.toContain('DIAGNOSTIC_CANARY');
      expect(all).not.toContain('private.test');
      expect(all).not.toContain('token=hidden');
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  }, 20_000);
});
