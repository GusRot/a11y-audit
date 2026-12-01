import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { PreparedRunConfiguration } from '../../src/cli/run-command.js';
import type {
  AccessibilityEvaluator,
  EvaluationResult,
} from '../../src/evaluation/index.js';
import type {
  EvaluatorDefinition,
  ProtocolDefinition,
} from '../../src/protocol/index.js';
import { executePreparedBrowserAudit } from '../../src/run/index.js';

const chromiumInstalled = existsSync(chromium.executablePath());
const fixture = (name: string) =>
  readFileSync(
    fileURLToPath(
      new URL(`../fixtures/behavioral/${name}.html`, import.meta.url),
    ),
    'utf8',
  );
const accessible = fixture('accessible-menu');
const broken = fixture('broken-menu');

describe.skipIf(!chromiumInstalled)('keyboard navigation regressions', () => {
  let server: Server;
  let origin: string;
  const directories: string[] = [];

  beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.end(request.url === '/broken' ? broken : accessible);
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) =>
        error === undefined ? resolve() : reject(error),
      );
    });
    await Promise.all(
      directories.map((directory) =>
        rm(directory, { recursive: true, force: true }),
      ),
    );
  });

  it('accepts a reachable and keyboard-operable main menu', async () => {
    const { result, evidence } = await execute('/accessible');
    expect(result.evidence).toHaveLength(1);
    expect(result.evidence[0]).toMatchObject({ kind: 'focus_sequence' });
    expect(result.findings).toEqual([]);
    expect(evidence.terminationReason).toBe('targets_reached');
  });

  it('reports an unreachable submenu and stops a repeated focus cycle', async () => {
    const evaluator: AccessibilityEvaluator = {
      metadata: { id: 'unexpected-navigation-evaluator', version: '1.0' },
      evaluate: vi.fn<AccessibilityEvaluator['evaluate']>(),
    };
    const { result, evidence } = await execute('/broken', 10, evaluator);
    expect(evaluator.evaluate).not.toHaveBeenCalled();
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]).toMatchObject({
      status: 'confirmed_behavioral',
      component: {
        name: 'main_navigation_keyboard',
        selector: '#main-navigation',
      },
      evidenceIds: [result.evidence[0]!.id],
    });
    expect(result.findings[0]!.observed).toContain('unreachable_targets');
    expect(result.findings[0]!.observed).toContain(
      'submenu_not_keyboard_operable',
    );
    expect(result.findings[0]!.observed).toContain(
      'focus_cycle_without_progress',
    );
    expect(evidence.terminationReason).toBe('cycle_detected');
  });

  it('records exhaustion when the maximum step budget is reached', async () => {
    const { evidence } = await execute('/accessible', 1);

    expect(evidence.terminationReason).toBe('max_steps_reached');
  });

  it('evaluates a complete mega-menu focus history contextually with AI evidence', async () => {
    const evaluator: AccessibilityEvaluator & {
      evaluate: ReturnType<typeof vi.fn<AccessibilityEvaluator['evaluate']>>;
    } = {
      metadata: { id: 'mock-context-evaluator', version: '1.0' },
      evaluate: vi.fn(async (input): Promise<EvaluationResult> => ({
        schemaVersion: '0.1',
        result: 'fail',
        confidence: 0.91,
        finding: {
          title: 'Mega-menu focus order loses category context',
          summary:
            'The recorded focus progression reaches every target but does not preserve the menu hierarchy.',
          category: 'keyboard_navigation',
          wcag: ['2.1.1', '2.4.3'],
        },
        evidenceIds: [input.evidence[0]!.id],
        requiresHumanReview: false,
      })),
    };
    const { result } = await execute('/accessible', 10, evaluator);

    expect(evaluator.evaluate).toHaveBeenCalledOnce();
    const evaluationInput = evaluator.evaluate.mock.calls[0]![0];
    expect(evaluationInput.question).toContain('logical progression');
    expect(evaluationInput.evidence[0]).toMatchObject({
      id: result.evidence[0]!.id,
      kind: 'focus_sequence',
      truncated: false,
    });
    expect(evaluationInput.evidence[0]!.artifacts[0]!.content).toContain(
      'terminationReason',
    );
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]).toMatchObject({
      title: 'Mega-menu focus order loses category context',
      status: 'ai_supported',
      finalPriority: 'high',
      confidence: 0.91,
      component: {
        name: 'main_navigation_keyboard_context',
        selector: '#main-navigation',
        role: 'navigation',
      },
      evidenceIds: [result.evidence[0]!.id],
      detectors: [
        {
          type: 'ai',
          name: 'mock-context-evaluator',
          version: '1.0',
        },
      ],
    });
  });

  async function execute(
    path: string,
    maxTabSteps = 10,
    evaluator?: AccessibilityEvaluator,
  ) {
    const outputDirectory = await mkdtemp(join(tmpdir(), 'a11y-keyboard-nav-'));
    directories.push(outputDirectory);
    const targetUrl = `${origin}${path}`;
    const result = await executePreparedBrowserAudit(
      configuration(
        targetUrl,
        outputDirectory,
        maxTabSteps,
        evaluator === undefined
          ? undefined
          : {
              type: 'llm',
              question:
                'Does the focus history show logical progression through the mega-menu?',
              allowedResults: ['pass', 'fail', 'inconclusive'],
            },
      ),
      evaluator === undefined ? {} : { evaluator },
    );
    const evidence = JSON.parse(
      await readFile(
        join(outputDirectory, result.evidence[0]!.artifacts[0]!.path),
        'utf8',
      ),
    ) as { terminationReason: string };
    return { result, evidence };
  }
});

function configuration(
  targetUrl: string,
  outputDirectory: string,
  maxTabSteps: number,
  evaluator?: EvaluatorDefinition,
): PreparedRunConfiguration {
  return {
    targetUrl,
    protocolPath: 'inline-keyboard-navigation-protocol',
    outputDirectory,
    headless: true,
    browserTimeoutMs: 5_000,
    protocol: protocol(targetUrl, maxTabSteps, evaluator),
  };
}

function protocol(
  targetUrl: string,
  maxTabSteps: number,
  evaluator?: EvaluatorDefinition,
): ProtocolDefinition {
  return {
    schemaVersion: '0.1',
    metadata: {
      id: 'keyboard-navigation',
      version: '0.1',
      name: 'Keyboard navigation',
    },
    scope: {
      platform: 'web',
      viewport: { kind: 'desktop', width: 1280, height: 720 },
      domain: 'ecommerce',
    },
    standard: { name: 'WCAG', version: '2.1', targetLevel: 'AA' },
    researchBasis: {
      artifact: 'priority_accessibility_verification_guide',
      version: '0.1',
    },
    journey: {
      id: 'fixture',
      inputs: { homepage: { source: 'static', value: targetUrl } },
      stages: ['homepage'],
      stopBefore: ['place_order', 'confirm_purchase', 'submit_payment'],
    },
    tests: [
      {
        id: 'main-navigation-keyboard',
        category: 'keyboard_navigation',
        researchPriority: 'high',
        wcag: ['2.1.1', '2.1.2', '2.4.3'],
        objective: 'Verify the main navigation using only the keyboard.',
        executor: {
          type: 'scripted_browser',
          actions: [
            { type: 'goto', target: 'homepage', risk: 'safe' },
            {
              type: 'run_keyboard_navigation_test',
              start: '#start',
              navigation: '#main-navigation',
              requiredTargets: ['#products', '#category'],
              maxTabSteps,
              risk: 'safe',
            },
          ],
        },
        evidence: { collect: ['focus_sequence'] },
        evaluator: evaluator ?? {
          type: 'rule',
          assertion: { type: 'main_navigation_keyboard' },
        },
      },
    ],
  };
}
