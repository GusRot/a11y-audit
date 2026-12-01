import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { VisibleFocusTester } from '../../src/browser/visible-focus-tester.js';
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

const installed = existsSync(chromium.executablePath());
const fixture = (name: string) =>
  readFileSync(
    fileURLToPath(
      new URL(`../fixtures/behavioral/${name}.html`, import.meta.url),
    ),
    'utf8',
  );

describe.skipIf(!installed)('visible focus regressions', () => {
  let server: Server;
  let origin: string;
  const directories: string[] = [];
  beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.end(
        fixture(
          request.url === '/broken'
            ? 'invisible-focus'
            : request.url === '/pixels'
              ? 'pixel-focus'
              : request.url === '/subtle-color'
                ? 'subtle-color-focus'
                : request.url === '/strong-color'
                  ? 'strong-color-focus'
                  : 'visible-focus',
        ),
      );
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await Promise.all(
      directories.map((path) => rm(path, { recursive: true, force: true })),
    );
  });
  it('preserves before/after evidence and requests perceptibility review', async () => {
    const { result, outputDirectory } = await executeWithOutput('/accessible');
    expect(result.findings).toEqual([
      expect.objectContaining({
        status: 'requires_human_review',
        scientificProvenance: expect.objectContaining({
          category: 'focus_visible',
        }),
      }),
    ]);
    expect(result.evidence[0]).toMatchObject({ kind: 'computed_styles' });
    expect(result.evidence[0]!.artifacts).toHaveLength(3);
    expect((await focusDetails(result, outputDirectory)).indicatorType).toBe(
      'outline',
    );
  });
  it('reports an element with no observable focus style change', async () => {
    const evaluator: AccessibilityEvaluator = {
      metadata: { id: 'unexpected-focus-evaluator', version: '1.0' },
      evaluate: vi.fn<AccessibilityEvaluator['evaluate']>(),
    };
    const result = await execute('/broken', evaluator);
    expect(evaluator.evaluate).not.toHaveBeenCalled();
    expect(result.findings[0]).toMatchObject({
      status: 'confirmed_behavioral',
      component: { name: 'visible_focus_indicator', selector: '#target' },
      evidenceIds: [result.evidence[0]!.id],
    });
  });

  it('ignores outline-width changes when no outline is rendered', async () => {
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      await page.setContent(`<style>
        button { outline: none; outline-width: 3px; border: 1px solid black; background: black; color: white; }
        button:focus { outline-width: 0; background: rgb(65,64,66); border-color: rgb(65,64,66); }
      </style><button id="target">Add to cart</button>`);
      const result = await new VisibleFocusTester(page).run('#target');
      expect(result.before.styles.outlineStyle).toBe('none');
      expect(result.after.styles.outlineStyle).toBe('none');
      expect(result.indicatorType).toBe('border');
    } finally {
      await browser.close();
    }
  });
  it('requests review for a pixel-only indicator that does not change tracked styles', async () => {
    const { result, outputDirectory } = await executeWithOutput('/pixels');
    expect(result.findings).toEqual([
      expect.objectContaining({ status: 'requires_human_review' }),
    ]);
    const details = JSON.parse(
      await readFile(
        join(outputDirectory, result.evidence[0]!.artifacts[0]!.path),
        'utf8',
      ),
    ) as {
      styleIndicatorDetected: boolean;
      pixelIndicatorDetected: boolean;
      indicatorDetected: boolean;
      pixelDifference: { changedPixels: number; changedRatio: number };
      indicatorType: string;
    };
    expect(details).toMatchObject({
      styleIndicatorDetected: false,
      pixelIndicatorDetected: true,
      indicatorType: 'undefined',
      indicatorDetected: true,
    });
    expect(details.pixelDifference.changedPixels).toBeGreaterThan(0);
    expect(details.pixelDifference.changedRatio).toBeGreaterThan(0);
  });
  it('reports a color-only indicator below 3:1 between states', async () => {
    const { result, outputDirectory } =
      await executeWithOutput('/subtle-color');
    expect(result.findings[0]).toMatchObject({
      title: 'Focus indicator has insufficient state contrast',
      status: 'confirmed_behavioral',
      component: { name: 'visible_focus_indicator' },
    });
    const details = await focusDetails(result, outputDirectory);
    expect(details.colorOnlyContrast).toMatchObject({
      applicable: true,
      passes: false,
      minimumRequired: 3,
    });
    expect(details.colorOnlyContrast.maximumRatio).toBeLessThan(3);
    expect(details.indicatorDetected).toBe(false);
    expect(details.indicatorType).toBe('fill');
  });
  it('requests perceptibility review for a color-only indicator with at least 3:1 between states', async () => {
    const { result, outputDirectory } =
      await executeWithOutput('/strong-color');
    expect(result.findings).toEqual([
      expect.objectContaining({ status: 'requires_human_review' }),
    ]);
    const details = await focusDetails(result, outputDirectory);
    expect(details.colorOnlyContrast).toMatchObject({
      applicable: true,
      passes: true,
      minimumRequired: 3,
    });
    expect(details.colorOnlyContrast.maximumRatio).toBeGreaterThanOrEqual(3);
    expect(details.indicatorDetected).toBe(true);
    expect(details.indicatorType).toBe('fill');
  });
  it('evaluates focus perceptibility from styles and both screenshots', async () => {
    const evaluator: AccessibilityEvaluator & {
      evaluate: ReturnType<typeof vi.fn<AccessibilityEvaluator['evaluate']>>;
    } = {
      metadata: { id: 'mock-visual-evaluator', version: '1.0' },
      evaluate: vi.fn(async (input): Promise<EvaluationResult> => ({
        schemaVersion: '0.1',
        result: 'fail',
        confidence: 0.88,
        finding: {
          title: 'Focus indicator change is not perceptible',
          summary:
            'The screenshots show a style difference that is too subtle to identify focus reliably.',
          category: 'focus_visible',
          wcag: ['2.4.7'],
        },
        evidenceIds: [input.evidence[0]!.id],
        requiresHumanReview: false,
      })),
    };
    const result = await execute('/accessible', evaluator);

    expect(evaluator.evaluate).toHaveBeenCalledOnce();
    const evaluationInput = evaluator.evaluate.mock.calls[0]![0];
    expect(evaluationInput.question).toContain('perceptible');
    expect(evaluationInput.evidence[0]).toMatchObject({
      id: result.evidence[0]!.id,
      kind: 'computed_styles',
      truncated: false,
    });
    expect(evaluationInput.evidence[0]!.artifacts).toEqual([
      expect.objectContaining({ kind: 'json' }),
      expect.objectContaining({
        kind: 'image',
        content: expect.any(Uint8Array),
      }),
      expect.objectContaining({
        kind: 'image',
        content: expect.any(Uint8Array),
      }),
    ]);
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]).toMatchObject({
      title: 'Focus indicator change is not perceptible',
      status: 'ai_supported',
      confidence: 0.88,
      component: {
        name: 'visible_focus_perceptibility',
        selector: '#target',
      },
      evidenceIds: [result.evidence[0]!.id],
      detectors: [
        {
          type: 'ai',
          name: 'mock-visual-evaluator',
          version: '1.0',
        },
      ],
    });
  });
  async function execute(path: string, evaluator?: AccessibilityEvaluator) {
    return (await executeWithOutput(path, evaluator)).result;
  }
  async function executeWithOutput(
    path: string,
    evaluator?: AccessibilityEvaluator,
  ) {
    const outputDirectory = await mkdtemp(
      join(tmpdir(), 'a11y-visible-focus-'),
    );
    directories.push(outputDirectory);
    const targetUrl = `${origin}${path}`;
    return {
      result: await executePreparedBrowserAudit(
        configuration(
          targetUrl,
          outputDirectory,
          evaluator === undefined
            ? undefined
            : {
                type: 'llm',
                question:
                  'Is the observed focus indicator visually perceptible in the supplied before and after evidence?',
                allowedResults: ['pass', 'fail', 'inconclusive'],
              },
        ),
        evaluator === undefined ? {} : { evaluator },
      ),
      outputDirectory,
    };
  }
  async function focusDetails(
    result: Awaited<ReturnType<typeof executePreparedBrowserAudit>>,
    outputDirectory: string,
  ) {
    return JSON.parse(
      await readFile(
        join(outputDirectory, result.evidence[0]!.artifacts[0]!.path),
        'utf8',
      ),
    ) as {
      indicatorDetected: boolean;
      indicatorType: string;
      colorOnlyContrast: {
        applicable: boolean;
        maximumRatio: number;
        minimumRequired: number;
        passes: boolean | null;
      };
    };
  }
});

function configuration(
  targetUrl: string,
  outputDirectory: string,
  evaluator?: EvaluatorDefinition,
): PreparedRunConfiguration {
  return {
    targetUrl,
    protocolPath: 'inline-visible-focus',
    outputDirectory,
    headless: true,
    browserTimeoutMs: 5_000,
    protocol: protocol(targetUrl, evaluator),
  };
}
function protocol(
  targetUrl: string,
  evaluator?: EvaluatorDefinition,
): ProtocolDefinition {
  return {
    schemaVersion: '0.1',
    metadata: { id: 'visible-focus', version: '0.1', name: 'Visible focus' },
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
        id: 'visible-focus',
        category: 'focus_visible',
        researchPriority: 'medium',
        wcag: ['2.4.7'],
        objective: 'Verify visible focus.',
        executor: {
          type: 'scripted_browser',
          actions: [
            { type: 'goto', target: 'homepage', risk: 'safe' },
            { type: 'run_visible_focus_test', target: '#target', risk: 'safe' },
          ],
        },
        evidence: {
          collect: ['computed_styles', 'bounding_box', 'screenshot'],
        },
        evaluator: evaluator ?? {
          type: 'rule',
          assertion: { type: 'visible_focus_style_change' },
        },
      },
    ],
  };
}
