import { describe, expect, it, vi } from 'vitest';

import {
  convertContextualVisibleFocusEvaluationToFinding,
  convertVisibleFocusFailureToFinding,
} from '../../src/audit/index.js';
import type { VisibleFocusTestResult } from '../../src/browser/index.js';
import type { EvidenceStoreWrite } from '../../src/evidence/index.js';
import {
  evaluateVisibleFocusContext,
  type AccessibilityEvaluator,
  type EvaluationResult,
} from '../../src/evaluation/index.js';
import type {
  AuditTestDefinition,
  ProtocolDefinition,
} from '../../src/protocol/index.js';

describe('visible focus contextual evaluation', () => {
  it('keeps absence of a style change deterministic', async () => {
    const evaluator = fakeEvaluator(passResult());

    const routed = await evaluateVisibleFocusContext({
      evaluator,
      test: TEST,
      results: focusResult(false),
      evidence: evidenceWrite(),
    });

    expect(routed.route).toBe('deterministic');
    expect(routed.result).toMatchObject({ result: 'fail', confidence: 1 });
    expect(evaluator.evaluate).not.toHaveBeenCalled();
  });

  it('sends styles and before/after images for perceptibility analysis', async () => {
    const evaluator = fakeEvaluator(passResult());

    const routed = await evaluateVisibleFocusContext({
      evaluator,
      test: TEST,
      results: focusResult(true),
      evidence: evidenceWrite(),
    });

    expect(routed).toEqual({ route: 'evaluator', result: passResult() });
    const received = evaluator.evaluate.mock.calls[0]?.[0];
    expect(received?.question).toContain('perceptible');
    expect(received?.evidence[0]?.artifacts).toEqual([
      expect.objectContaining({ id: 'artifact_styles', kind: 'json' }),
      expect.objectContaining({ id: 'artifact_before', kind: 'image' }),
      expect.objectContaining({ id: 'artifact_after', kind: 'image' }),
    ]);
    expect(received?.evidence[0]?.artifacts[1]?.content).toBeInstanceOf(
      Uint8Array,
    );
  });

  it('materializes an inconclusive perceptibility result for human review', () => {
    const finding = convertContextualVisibleFocusEvaluationToFinding({
      protocol: PROTOCOL,
      test: TEST,
      results: focusResult(true),
      evidence: evidenceWrite().evidence,
      evaluation: {
        route: 'human_review',
        result: {
          schemaVersion: '0.1',
          result: 'inconclusive',
          confidence: 0,
          evidenceIds: ['evidence_focus'],
          requiresHumanReview: true,
        },
      },
      createId: () => 'finding_focus_review',
    });

    expect(finding).toMatchObject({
      id: 'finding_focus_review',
      status: 'requires_human_review',
      confidence: 0,
      scientificProvenance: {
        category: 'focus_visible',
        wcagCriteria: ['2.4.7'],
      },
      detectors: [{ name: 'visible-focus-context-review' }],
    });
  });

  it('categorizes a deterministic absence of focus indication as focus visible', () => {
    const finding = convertVisibleFocusFailureToFinding({
      protocol: PROTOCOL,
      test: TEST,
      results: focusResult(false),
      evidence: evidenceWrite().evidence,
      createId: () => 'finding_focus_absent',
    });

    expect(finding).toMatchObject({
      status: 'confirmed_behavioral',
      scientificProvenance: {
        category: 'focus_visible',
        wcagCriteria: ['2.4.7'],
      },
    });
  });
});

const PROTOCOL: ProtocolDefinition = {
  schemaVersion: '0.1',
  metadata: { id: 'focus-protocol', version: '0.1', name: 'Focus protocol' },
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
    id: 'focus-journey',
    inputs: {},
    stages: ['homepage'],
    stopBefore: ['place_order'],
  },
  tests: [],
};

const TEST: AuditTestDefinition = {
  id: 'visible-focus-context',
  category: 'focus_visible',
  researchPriority: 'high',
  wcag: ['2.4.7'],
  objective: 'Evaluate focus indicator perceptibility.',
  executor: { type: 'scripted_browser', actions: [] },
  evidence: { collect: ['computed_styles'] },
  evaluator: {
    type: 'hybrid',
    deterministic: {
      type: 'rule',
      assertion: { type: 'focus_style_changed' },
    },
    llm: {
      enabled: true,
      question: 'Is the changed focus indicator perceptible?',
      allowedResults: ['pass', 'fail', 'inconclusive'],
    },
  },
};

function focusResult(indicatorDetected: boolean): VisibleFocusTestResult {
  const boundingBox = { x: 10, y: 20, width: 120, height: 40 };
  const styles = {
    outlineStyle: indicatorDetected ? 'solid' : 'none',
    outlineWidth: indicatorDetected ? '2px' : '0px',
    outlineColor: 'rgb(0, 0, 0)',
    boxShadow: 'none',
    borderColor: 'rgb(0, 0, 0)',
    borderWidth: '0px',
    backgroundColor: 'rgb(255, 255, 255)',
    color: 'rgb(0, 0, 0)',
  };
  return {
    target: '#checkout',
    before: {
      styles: { ...styles, outlineStyle: 'none', outlineWidth: '0px' },
      boundingBox,
      visible: true,
    },
    after: { styles, boundingBox, visible: true },
    beforeScreenshot: Buffer.from([1, 2, 3]),
    afterScreenshot: Buffer.from([4, 5, 6]),
    styleIndicatorDetected: indicatorDetected,
    pixelIndicatorDetected: false,
    pixelDifference: {
      before: { width: 1, height: 1 },
      after: { width: 1, height: 1 },
      changedPixels: 0,
      totalPixels: 1,
      changedRatio: 0,
      channelThreshold: 8,
      dimensionsChanged: false,
    },
    colorOnlyContrast: {
      applicable: false,
      minimumRequired: 3,
      passes: null,
    },
    indicatorType: indicatorDetected ? 'outline' : 'undefined',
    indicatorDetected,
  };
}

function evidenceWrite(): EvidenceStoreWrite {
  return {
    evidence: {
      schemaVersion: '0.1',
      id: 'evidence_focus',
      kind: 'computed_styles',
      source: { type: 'browser', tool: 'playwright' },
      capturedAt: '2026-08-23T12:00:00.000Z',
      runId: 'run_focus',
      testId: TEST.id,
      page: {
        id: 'page_cart',
        url: 'https://shop.example/cart',
        journeyStage: 'cart',
      },
      action: { sequence: 1, type: 'run_visible_focus_test' },
      artifacts: [
        {
          id: 'artifact_styles',
          kind: 'json',
          path: 'styles.json',
          mediaType: 'application/json',
        },
        {
          id: 'artifact_before',
          kind: 'image',
          path: 'before.png',
          mediaType: 'image/png',
        },
        {
          id: 'artifact_after',
          kind: 'image',
          path: 'after.png',
          mediaType: 'image/png',
        },
      ],
      redaction: { status: 'not_required' },
    },
    artifacts: new Map<string, string | Uint8Array>([
      ['artifact_styles', JSON.stringify(focusResult(true))],
      ['artifact_before', Uint8Array.from([1, 2, 3])],
      ['artifact_after', Uint8Array.from([4, 5, 6])],
    ]),
  };
}

function fakeEvaluator(output: EvaluationResult): AccessibilityEvaluator & {
  evaluate: ReturnType<typeof vi.fn<AccessibilityEvaluator['evaluate']>>;
} {
  return {
    metadata: { id: 'fake', version: '1.0' },
    evaluate: vi.fn(async () => output),
  };
}

function passResult(): EvaluationResult {
  return {
    schemaVersion: '0.1',
    result: 'pass',
    confidence: 0.82,
    evidenceIds: ['evidence_focus'],
    requiresHumanReview: false,
  };
}
