import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism, freemem, loadavg, totalmem } from 'node:os';
import { join, relative } from 'node:path';

import { chromium } from 'playwright';
import type { Reporter } from 'vitest/reporters';
import { classifyFailure } from './phase-recorder.js';
// Load the ProvidedContext declaration without importing test-runner code.
import type {} from './browser-diagnostics.js';

type Test = Parameters<NonNullable<Reporter['onTestCaseReady']>>[0];
type Modules = Parameters<NonNullable<Reporter['onTestRunEnd']>>[0];
type Hook = Parameters<NonNullable<Reporter['onHookStart']>>[0];
type Context = Parameters<NonNullable<Reporter['onInit']>>[0];

export default class TestDiagnosticsReporter implements Reporter {
  readonly #outputRoot: string | undefined;
  #context!: Context;
  #directory = '';
  #started = 0;
  #metadata: Record<string, unknown> = {};
  #hooks = new Map<string, { hook: Hook; started: number }>();
  #hookResults: Array<{ id: string; hook: string; duration_ms: number }> = [];
  #suiteFailures: Array<{
    id: string;
    file: string;
    line: number | null;
    failures: ReturnType<typeof classifyFailure>[];
  }> = [];

  constructor(options: { outputRoot?: string } = {}) {
    this.#outputRoot = options.outputRoot;
  }

  onInit(context: Context): void {
    this.#context = context;
  }

  onTestRunStart(): void {
    this.#started = performance.now();
    this.#hooks.clear();
    this.#hookResults = [];
    this.#suiteFailures = [];
    this.#directory = join(
      this.#outputRoot ?? join(this.#context.config.root, 'test-results'),
      `${new Date().toISOString().replaceAll(':', '-')}-${randomUUID().slice(0, 8)}`,
    );
    mkdirSync(this.#directory, { recursive: true });
    this.#context.provide('testDiagnosticsDirectory', this.#directory);
    const config = this.#context.config;
    const metadata = {
      schema_version: '0.1',
      status: 'running',
      started_at: new Date().toISOString(),
      node: process.versions.node,
      platform: process.platform,
      arch: process.arch,
      cpu_count: availableParallelism(),
      load_average: loadavg(),
      memory_free_bytes: freemem(),
      memory_total_bytes: totalmem(),
      chromium_installed: existsSync(chromium.executablePath()),
      max_workers: config.maxWorkers,
      test_timeout_ms: config.testTimeout,
      hook_timeout_ms: config.hookTimeout,
    };
    this.#metadata = metadata;
    writeFileSync(
      join(this.#directory, 'run.json'),
      JSON.stringify(metadata, null, 2) + '\n',
    );
    this.#event('run_start', metadata);
    this.#context.logger.log(
      `Test diagnostics: ${relative(config.root, this.#directory)}`,
    );
  }

  onTestCaseReady(test: Test): void {
    this.#event('test_start', this.#identity(test));
  }

  onProcessTimeout(): void {
    this.#event('process_timeout', {});
  }

  onTestCaseResult(test: Test): void {
    this.#event('test_end', this.#testResult(test));
  }

  onHookStart(hook: Hook): void {
    const id = `${hook.entity.id}:${hook.name}`;
    this.#hooks.set(id, { hook, started: performance.now() });
    this.#event('hook_start', { id: hook.entity.id, hook: hook.name });
  }

  onHookEnd(hook: Hook): void {
    const key = `${hook.entity.id}:${hook.name}`;
    const active = this.#hooks.get(key);
    if (active === undefined) return;
    const result = {
      id: hook.entity.id,
      hook: hook.name,
      duration_ms: Math.round(performance.now() - active.started),
    };
    this.#hookResults.push(result);
    this.#hooks.delete(key);
    this.#event('hook_end', result);
  }

  onTestSuiteResult: NonNullable<Reporter['onTestSuiteResult']> = (suite) => {
    if (suite.state() === 'failed')
      this.#suiteFailures.push({
        id: suite.id,
        file: suite.module.relativeModuleId,
        line: suite.location?.line ?? null,
        failures: suite.errors().map(classifyFailure),
      });
    this.#event('suite_end', {
      id: suite.id,
      file: suite.module.relativeModuleId,
      state: suite.state(),
      failures: suite.errors().map(classifyFailure),
    });
  };

  onTestModuleEnd: NonNullable<Reporter['onTestModuleEnd']> = (module) => {
    this.#event('module_end', {
      file: module.relativeModuleId,
      state: module.state(),
      failures: module.errors().map(classifyFailure),
    });
  };

  onTestRunEnd: NonNullable<Reporter['onTestRunEnd']> = (
    modules,
    errors,
    reason,
  ) => {
    const tests = modules.flatMap((module) =>
      [...module.children.allTests()].map((test) => this.#testResult(test)),
    );
    const summary = {
      schema_version: '0.1',
      status: reason,
      duration_ms: Math.round(performance.now() - this.#started),
      counts: {
        total: tests.length,
        passed: tests.filter((test) => test.state === 'passed').length,
        failed: tests.filter((test) => test.state === 'failed').length,
        skipped: tests.filter((test) => test.state === 'skipped').length,
        pending: tests.filter((test) => test.state === 'pending').length,
        flaky: tests.filter((test) => test.flaky).length,
        near_timeout: tests.filter((test) => test.near_timeout).length,
        timeouts: tests.filter((test) =>
          test.failures.some((failure) => failure.endsWith('_timeout')),
        ).length,
      },
      unhandled_failures: errors.map(classifyFailure),
      modules: this.#modules(modules),
      suite_failures: this.#suiteFailures,
      tests,
      hooks: this.#hookResults,
      unfinished_hooks: [...this.#hooks.values()].map(({ hook, started }) => ({
        id: hook.entity.id,
        hook: hook.name,
        elapsed_ms: Math.round(performance.now() - started),
      })),
      slowest_tests: [...tests]
        .filter((test) => test.duration_ms !== null)
        .sort((a, b) => (b.duration_ms ?? 0) - (a.duration_ms ?? 0))
        .slice(0, 15),
    };
    writeFileSync(
      join(this.#directory, 'summary.json'),
      JSON.stringify(summary, null, 2) + '\n',
    );
    writeFileSync(
      join(this.#directory, 'run.json'),
      JSON.stringify(
        {
          ...this.#metadata,
          status: reason,
          duration_ms: summary.duration_ms,
          finished_at: new Date().toISOString(),
        },
        null,
        2,
      ) + '\n',
    );
    const lines = [
      '# Test diagnostics',
      '',
      `Status: ${reason}. Tests: ${tests.length}; failed: ${summary.counts.failed}; flaky: ${summary.counts.flaky}; timeout cases: ${summary.counts.timeouts}.`,
      '',
      '## Slowest tests',
      '',
      ...summary.slowest_tests.map(
        (test) =>
          `- ${test.file}:${test.line ?? 1} (${test.id}): ${test.duration_ms} ms / ${test.timeout_ms} ms; ${test.state}`,
      ),
      '',
      'See summary.json for module/hook failures, retries and budgets. events.jsonl and phases/*.jsonl retain start markers even when execution does not finish.',
      '',
      'Metadata only: no test parameter values, error messages, stacks, DOM, screenshots, URLs, cookies, credentials or environment-variable contents.',
      '',
    ];
    writeFileSync(join(this.#directory, 'summary.md'), lines.join('\n'));
    this.#event('run_end', { status: reason, counts: summary.counts });
    this.#context.logger.log(
      `Test diagnostics saved: ${relative(this.#context.config.root, join(this.#directory, 'summary.md'))}`,
    );
  };

  #identity(test: Test) {
    return {
      id: test.id,
      file: test.module.relativeModuleId,
      line: test.location?.line ?? null,
      timeout_ms: test.options.timeout ?? this.#context.config.testTimeout,
    };
  }

  #testResult(test: Test) {
    const diagnostic = test.diagnostic();
    const metadata = test.meta() as {
      testDiagnostics?: { journal?: string | null; write_errors?: number };
    };
    return {
      ...this.#identity(test),
      state: test.result().state,
      duration_ms: diagnostic?.duration ?? null,
      near_timeout:
        diagnostic !== undefined &&
        diagnostic.duration >=
          0.8 * (test.options.timeout ?? this.#context.config.testTimeout),
      retry_count: diagnostic?.retryCount ?? 0,
      repeat_count: diagnostic?.repeatCount ?? 0,
      flaky: diagnostic?.flaky ?? false,
      failures: (test.result().errors ?? []).map(classifyFailure),
      phase_journal: metadata.testDiagnostics?.journal ?? null,
      phase_write_errors: metadata.testDiagnostics?.write_errors ?? 0,
    };
  }

  #modules(modules: Modules) {
    return modules.map((module) => ({
      file: module.relativeModuleId,
      state: module.state(),
      failures: module.errors().map(classifyFailure),
      duration_ms: module.diagnostic().duration,
    }));
  }

  #event(event: string, data: object): void {
    appendFileSync(
      join(this.#directory, 'events.jsonl'),
      JSON.stringify({
        event,
        elapsed_ms: Math.round(performance.now() - this.#started),
        ...data,
      }) + '\n',
    );
  }
}
