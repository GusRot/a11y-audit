import { readFileSync } from 'node:fs';

import { describe, expect, it, vi } from 'vitest';

import type { EvidenceRecord } from '../../src/evidence/types.js';
import type {
  EvaluationInput,
  EvaluationResult,
} from '../../src/evaluation/types.js';
import { OpenAIResponsesClientError } from '../../src/evaluation/openai-responses-client.js';
import { OpenAIReviewRequiredError } from '../../src/evaluation/openai-failures.js';
import { parseProtocolYaml } from '../../src/protocol/index.js';
import type {
  AuditTestDefinition,
  EvaluatorDefinition,
} from '../../src/protocol/types.js';
import { BrowserAuditTestExecutor } from '../../src/run/browser-audit-executor.js';
import {
  evaluateContextualFinding,
  type ContextualFindingInput,
} from '../../src/run/contextual-finding-evaluator.js';

const protocol = parseProtocolYaml(
  readFileSync(
    new URL('../../protocols/ecommerce-desktop.yaml', import.meta.url),
    'utf8',
  ),
  { environment: { AUDIT_BASE_URL: 'https://store.example/' } },
);
const kinds = ['navigation', 'visible_focus'] as const;
type Kind = (typeof kinds)[number];
const enabled: EvaluatorDefinition = {
  type: 'llm',
  question: 'Evaluate the recorded context.',
  allowedResults: ['pass', 'fail', 'inconclusive'],
};
const disabledConfigurations: readonly EvaluatorDefinition[] = [
  { type: 'rule', assertion: { type: 'focus_style_changed' } },
  {
    type: 'hybrid',
    deterministic: { type: 'rule', assertion: { type: 'focus_style_changed' } },
    llm: {
      enabled: false,
      question: 'Evaluate context.',
      allowedResults: ['pass', 'fail', 'inconclusive'],
    },
  },
];

function fakeEvaluator(
  result: 'pass' | 'fail' | 'inconclusive' = 'fail',
  overrides: Partial<EvaluationResult> = {},
) {
  return {
    metadata: { id: 'contextual-test-evaluator', version: '1.0' },
    evaluate: vi.fn(
      async (input: EvaluationInput): Promise<EvaluationResult> => ({
        schemaVersion: '0.1',
        result,
        confidence: result === 'inconclusive' ? 0 : 0.9,
        evidenceIds: input.evidence.map((e) => e.id),
        requiresHumanReview: result === 'inconclusive',
        ...(result === 'fail'
          ? {
              finding: {
                title: 'Contextual barrier',
                summary: 'The recorded context shows a barrier.',
                category: input.test.category,
                wcag: input.test.wcag,
              },
            }
          : {}),
        ...overrides,
      }),
    ),
  };
}

describe('contextual finding evaluator', () => {
  it.each(kinds)(
    'converts an enabled %s evaluator failure with preserved IDs and provenance',
    async (kind) => {
      const input = inputFor(kind);
      const evaluator = fakeEvaluator();
      const finding = await evaluateContextualFinding({ ...input, evaluator });
      expect(evaluator.evaluate).toHaveBeenCalledOnce();
      expect(finding).toMatchObject({
        id: 'finding_contextual',
        title: 'Contextual barrier',
        status: 'ai_supported',
        confidence: 0.9,
        evidenceIds: [input.evidence.id],
        page: input.evidence.page,
        component: {
          name:
            kind === 'navigation'
              ? 'main_navigation_keyboard_context'
              : 'visible_focus_perceptibility',
        },
        detectors: [
          {
            type: 'ai',
            name: evaluator.metadata.id,
            version: evaluator.metadata.version,
          },
        ],
      });
      expect(input.createFindingId).toHaveBeenCalledOnce();
    },
  );

  it.each(kinds)(
    'does not create a finding or allocate an ID for a contextual %s pass',
    async (kind) => {
      const input = inputFor(kind);
      expect(
        await evaluateContextualFinding({
          ...input,
          evaluator: fakeEvaluator('pass'),
        }),
      ).toBeUndefined();
      expect(input.createFindingId).not.toHaveBeenCalled();
    },
  );

  it.each(kinds)(
    'does not evaluate %s without a deterministic fallback signal',
    async (kind) => {
      const input = inputFor(kind);
      const evaluator = fakeEvaluator();
      expect(
        await evaluateContextualFinding({
          ...input,
          evaluator,
          contextualFallback: undefined,
        }),
      ).toBeUndefined();
      expect(evaluator.evaluate).not.toHaveBeenCalled();
      expect(input.createFindingId).not.toHaveBeenCalled();
    },
  );

  it.each(kinds)(
    'requires matching %s action, result and fallback',
    async (kind) => {
      const input = inputFor(kind);
      const other = inputFor(
        kind === 'navigation' ? 'visible_focus' : 'navigation',
      );
      const evaluator = fakeEvaluator();
      for (const mismatch of [
        { action: other.action },
        { result: other.result },
        { contextualFallback: other.contextualFallback },
      ]) {
        expect(
          await evaluateContextualFinding({ ...input, evaluator, ...mismatch }),
        ).toBeUndefined();
      }
      expect(evaluator.evaluate).not.toHaveBeenCalled();
      expect(input.createFindingId).not.toHaveBeenCalled();
    },
  );

  it.each(kinds)(
    'preserves %s behavior without a configured provider',
    async (kind) => {
      const input = inputFor(kind);
      const finding = await evaluateContextualFinding(input);
      if (kind === 'navigation') {
        expect(finding).toBeUndefined();
        expect(input.createFindingId).not.toHaveBeenCalled();
      } else {
        expect(finding).toMatchObject({
          status: 'requires_human_review',
          confidence: 0,
          evidenceIds: [input.evidence.id],
          detectors: [
            {
              type: 'deterministic_rule',
              name: 'visible-focus-context-review',
            },
          ],
        });
      }
    },
  );

  it.each(kinds)(
    'honors rule-only and disabled hybrid configurations for %s',
    async (kind) => {
      for (const configuration of disabledConfigurations) {
        const input = inputFor(kind);
        const evaluator = fakeEvaluator();
        const finding = await evaluateContextualFinding({
          ...input,
          evaluator,
          test: { ...input.test, evaluator: configuration },
        });
        expect(evaluator.evaluate).not.toHaveBeenCalled();
        if (kind === 'navigation') expect(finding).toBeUndefined();
        else expect(finding?.status).toBe('requires_human_review');
      }
    },
  );

  it.each(kinds)('supports enabled hybrid evaluation for %s', async (kind) => {
    const input = inputFor(kind);
    const evaluator = fakeEvaluator('pass');
    await evaluateContextualFinding({
      ...input,
      evaluator,
      test: {
        ...input.test,
        evaluator: {
          type: 'hybrid',
          deterministic: {
            type: 'rule',
            assertion: { type: 'focus_style_changed' },
          },
          llm: {
            enabled: true,
            question: 'Hybrid question',
            allowedResults: ['pass', 'fail', 'inconclusive'],
          },
        },
      },
    });
    expect(evaluator.evaluate.mock.calls[0]?.[0].question).toBe(
      'Hybrid question',
    );
  });

  it.each(kinds)(
    'skips %s evaluation when required artifacts are absent',
    async (kind) => {
      const input = inputFor(kind);
      const evaluator = fakeEvaluator();
      const required = kind === 'navigation' ? 1 : 3;
      for (let count = 0; count < required; count++) {
        expect(
          await evaluateContextualFinding({
            ...input,
            evaluator,
            evidence: {
              ...input.evidence,
              artifacts: input.evidence.artifacts.slice(0, count),
            },
          }),
        ).toBeUndefined();
      }
      expect(evaluator.evaluate).not.toHaveBeenCalled();
      expect(input.createFindingId).not.toHaveBeenCalled();
    },
  );

  it('sends a sanitized, complete navigation history with the original artifact ID', async () => {
    const input = navigationInput();
    const evaluator = fakeEvaluator('pass');
    await evaluateContextualFinding({
      ...input,
      evaluator,
      evidence: {
        ...input.evidence,
        page: {
          ...input.evidence.page,
          url: 'https://store.example/?token=private-token',
        },
      },
      result: {
        ...input.result,
        results: { ...input.result.results, start: '#buyer@example.com' },
      },
    });
    const received = evaluator.evaluate.mock.calls[0]![0];
    expect(received.evidencePack).toEqual({
      version: '0.1',
      redaction: 'applied',
    });
    expect(received.evidence[0]).toMatchObject({
      id: input.evidence.id,
      kind: 'focus_sequence',
      truncated: false,
      page: { url: 'https://store.example/' },
    });
    expect(received.evidence[0]?.artifacts).toHaveLength(1);
    expect(received.evidence[0]?.artifacts[0]?.id).toBe(
      input.evidence.artifacts[0]?.id,
    );
    const details: unknown = JSON.parse(
      String(received.evidence[0]?.artifacts[0]?.content),
    );
    expect(details).toMatchObject({
      steps: input.result.results.steps,
      start: '#[REDACTED]',
    });
    expect(JSON.stringify(received)).not.toMatch(/buyer@example|private-token/);
  });

  it('sends only the focus details and both before/after image payloads', async () => {
    const input = focusInput();
    const evaluator = fakeEvaluator('pass');
    await evaluateContextualFinding({ ...input, evaluator });
    const artifacts =
      evaluator.evaluate.mock.calls[0]![0].evidence[0]!.artifacts;
    expect(artifacts.map((a) => [a.id, a.kind])).toEqual(
      input.evidence.artifacts.map((a) => [a.id, a.kind]),
    );
    const details: unknown = JSON.parse(String(artifacts[0]?.content));
    const { beforeScreenshot, afterScreenshot, ...expectedDetails } =
      input.result.results;
    expect(details).toEqual(expectedDetails);
    expect(artifacts[1]?.content).toEqual(beforeScreenshot);
    expect(artifacts[2]?.content).toEqual(afterScreenshot);
  });

  it.each(kinds)(
    'does not promote uncertain %s evaluations into confirmed findings',
    async (kind) => {
      for (const evaluator of [
        fakeEvaluator('inconclusive'),
        fakeEvaluator('fail', { confidence: 0.5 }),
        fakeEvaluator('fail', { requiresHumanReview: true }),
      ]) {
        const finding = await evaluateContextualFinding({
          ...inputFor(kind),
          evaluator,
        });
        if (kind === 'navigation') expect(finding).toBeUndefined();
        else
          expect(finding).toMatchObject({
            status: 'requires_human_review',
            confidence: 0,
          });
      }
    },
  );

  it.each(kinds)(
    'keeps %s evidence truncation inconclusive without calling a provider',
    async (kind) => {
      const input = inputFor(kind);
      const evaluator = fakeEvaluator();
      const finding = await evaluateContextualFinding({
        ...input,
        evaluator,
        evidence: {
          ...input.evidence,
          inlineData: { oversized: 'x'.repeat(70 * 1024) },
        },
        result:
          kind === 'navigation'
            ? {
                ...navigationInput().result,
                results: {
                  ...navigationInput().result.results,
                  start: 'x'.repeat(70 * 1024),
                },
              }
            : {
                ...focusInput().result,
                results: {
                  ...focusInput().result.results,
                  target: 'x'.repeat(70 * 1024),
                },
              },
      });
      expect(evaluator.evaluate).not.toHaveBeenCalled();
      if (kind === 'navigation') expect(finding).toBeUndefined();
      else expect(finding?.status).toBe('requires_human_review');
    },
  );

  it.each(kinds)(
    'retains timeout and budget fallback semantics for %s',
    async (kind) => {
      for (const error of [
        new DOMException('timed out', 'TimeoutError'),
        new OpenAIReviewRequiredError('budget_exhausted'),
      ]) {
        const evaluator = fakeEvaluator();
        evaluator.evaluate.mockRejectedValueOnce(error);
        const finding = await evaluateContextualFinding({
          ...inputFor(kind),
          evaluator,
        });
        if (kind === 'navigation') expect(finding).toBeUndefined();
        else expect(finding?.status).toBe('requires_human_review');
      }
    },
  );

  it.each(kinds)(
    'propagates invalid evidence citations from %s evaluation',
    async (kind) => {
      const input = inputFor(kind);
      const evaluator = fakeEvaluator('fail', {
        evidenceIds: ['evidence_unrelated'],
      });
      await expect(
        evaluateContextualFinding({ ...input, evaluator }),
      ).rejects.toMatchObject({ code: 'evaluation_routing_invalid' });
      expect(input.createFindingId).not.toHaveBeenCalled();
    },
  );

  it.each(kinds)(
    'leaves %s provider authentication blocking and error translation in the facade',
    async (kind) => {
      const input = inputFor(kind);
      const cause = new OpenAIResponsesClientError('unauthorized', {
        status: 401,
      });
      const evaluator = fakeEvaluator();
      evaluator.evaluate.mockRejectedValueOnce(cause);
      await expect(
        evaluateContextualFinding({ ...input, evaluator }),
      ).rejects.toMatchObject({
        code: 'openai_environment_blocked',
        reason: 'authentication_required',
        cause,
      });

      evaluator.evaluate.mockRejectedValueOnce(cause);
      const executor = new BrowserAuditTestExecutor(
        { execute: async () => input.result, close: async () => {} },
        {
          runDirectory: '/tmp/unused-contextual-test',
          now: () => new Date('2026-10-22T01:00:00.000Z'),
          createEvidenceId: () => input.evidence.id,
          createFindingId: input.createFindingId,
          createEvidenceStore: () => ({
            persist: async (write) => ({
              evidence: write.evidence,
              manifestPath: 'evidence/contextual.json',
            }),
          }),
          evaluator,
        },
      );
      await expect(
        executor.execute({
          runId: 'run_contextual',
          sequence: 1,
          targetUrl: 'https://store.example/',
          protocol,
          journey: protocol.journey,
          test: {
            ...input.test,
            executor: { type: 'scripted_browser', actions: [input.action] },
          },
        }),
      ).rejects.toMatchObject({
        code: 'environment_blocked',
        environmentReason: 'authentication_required',
        cause: { code: 'openai_environment_blocked', cause },
      });
    },
  );

  it.each(kinds)(
    'does not mutate %s observations or persisted evidence',
    async (kind) => {
      const input = inputFor(kind);
      const before = JSON.stringify(input);
      deepFreeze(input);
      await evaluateContextualFinding(input);
      expect(JSON.stringify(input)).toBe(before);
    },
  );
});

function commonInput(kind: Kind) {
  const test: AuditTestDefinition = {
    ...protocol.tests[0]!,
    id: 'contextual-test',
    category: kind === 'navigation' ? 'keyboard_navigation' : 'focus_visible',
    wcag: kind === 'navigation' ? ['2.1.1', '2.4.3'] : ['2.4.7'],
    evidence: {
      collect: [kind === 'navigation' ? 'focus_sequence' : 'computed_styles'],
    },
    evaluator: enabled,
  };
  const evidence: EvidenceRecord = {
    schemaVersion: '0.1',
    id: 'evidence_contextual',
    kind: kind === 'navigation' ? 'focus_sequence' : 'computed_styles',
    source: { type: 'browser', tool: 'playwright' },
    capturedAt: '2026-10-22T01:00:00.000Z',
    runId: 'run_contextual',
    testId: test.id,
    page: {
      id: 'page_homepage',
      url: 'https://store.example/',
      journeyStage: 'homepage',
    },
    action: {
      sequence: 1,
      type:
        kind === 'navigation'
          ? 'run_keyboard_navigation_test'
          : 'run_visible_focus_test',
    },
    artifacts: [
      {
        id: 'artifact_details',
        kind: 'json',
        path: 'tests/contextual/details.json',
        mediaType: 'application/json',
      },
      ...(kind === 'navigation'
        ? []
        : [
            {
              id: 'artifact_before',
              kind: 'image' as const,
              path: 'tests/contextual/before.png',
              mediaType: 'image/png',
            },
            {
              id: 'artifact_after',
              kind: 'image' as const,
              path: 'tests/contextual/after.png',
              mediaType: 'image/png',
            },
          ]),
    ],
    redaction: { status: 'not_required' },
  };
  return {
    protocol,
    test,
    evidence,
    createFindingId: vi.fn(() => 'finding_contextual'),
  };
}

function navigationInput() {
  return {
    ...commonInput('navigation'),
    contextualFallback: 'navigation',
    action: {
      type: 'run_keyboard_navigation_test',
      risk: 'safe',
      start: '#start',
      navigation: '#nav',
      requiredTargets: ['#products'],
      maxTabSteps: 5,
    },
    result: {
      type: 'run_keyboard_navigation_test',
      url: 'https://store.example/',
      results: {
        start: '#start',
        navigation: '#nav',
        requiredTargets: ['#products'],
        steps: [
          {
            sequence: 1,
            activeElement: null,
            insideNavigation: true,
            matchedTargets: ['#products'],
          },
        ],
        submenuOperations: [],
        reachedTargets: ['#products'],
        missingTargets: [],
        cycleDetected: false,
        terminationReason: 'targets_reached',
      },
    },
  } satisfies ContextualFindingInput;
}

function focusInput() {
  const snapshot = {
    boundingBox: { x: 0, y: 0, width: 20, height: 20 },
    visible: true,
    styles: {
      outlineColor: 'black',
      outlineStyle: 'solid',
      outlineWidth: '2px',
      boxShadow: 'none',
      borderColor: 'black',
      borderWidth: '0px',
      backgroundColor: 'white',
      color: 'black',
    },
  };
  return {
    ...commonInput('visible_focus'),
    contextualFallback: 'visible_focus',
    action: {
      type: 'run_visible_focus_test',
      risk: 'safe',
      target: '#control',
    },
    result: {
      type: 'run_visible_focus_test',
      url: 'https://store.example/',
      results: {
        target: '#control',
        before: {
          ...snapshot,
          styles: {
            ...snapshot.styles,
            outlineStyle: 'none',
            outlineWidth: '0px',
          },
        },
        after: snapshot,
        beforeScreenshot: Buffer.from('masked before'),
        afterScreenshot: Buffer.from('masked after'),
        styleIndicatorDetected: true,
        pixelIndicatorDetected: true,
        pixelDifference: {
          before: { width: 20, height: 20 },
          after: { width: 20, height: 20 },
          changedPixels: 10,
          totalPixels: 400,
          changedRatio: 0.025,
          channelThreshold: 8,
          dimensionsChanged: false,
        },
        colorOnlyContrast: {
          applicable: false,
          minimumRequired: 3,
          passes: null,
        },
        indicatorType: 'outline',
        indicatorDetected: true,
      },
    },
  } satisfies ContextualFindingInput;
}

function inputFor(kind: Kind) {
  return kind === 'navigation' ? navigationInput() : focusInput();
}

function deepFreeze(value: unknown): void {
  if (
    value !== null &&
    typeof value === 'object' &&
    !ArrayBuffer.isView(value)
  ) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
}
