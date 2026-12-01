import { describe, expect, it } from 'vitest';

import {
  convertContextualNavigationEvaluationToFinding,
  convertDynamicContentFailureToFinding,
  convertKeyboardNavigationFailureToFinding,
  convertModalFocusFailureToFinding,
  convertTransactionalComponentFailuresToFindings,
} from '../../src/audit/index.js';
import type { EvidenceRecord } from '../../src/evidence/index.js';
import type {
  AuditTestDefinition,
  ProtocolDefinition,
} from '../../src/protocol/index.js';

describe('behavioral converter category resolution', () => {
  it('classifies dynamic content independently from the parent test', () => {
    const finding = convertDynamicContentFailureToFinding({
      protocol: PROTOCOL,
      test: TEST,
      evidence: EVIDENCE,
      results: {
        trigger: '#load',
        content: '#results',
        before: { text: 'Before', focusedWithin: false },
        after: { text: 'After', focusedWithin: false },
        changed: true,
        communicated: false,
        communicationMethod: 'none',
      },
    });

    expectCategory(finding, 'dynamic_content', ['4.1.3']);
  });

  it('classifies keyboard navigation independently from the parent test', () => {
    const results = keyboardResults();
    const finding = convertKeyboardNavigationFailureToFinding({
      protocol: PROTOCOL,
      test: TEST,
      evidence: EVIDENCE,
      results,
    });

    expectCategory(finding, 'keyboard_navigation', ['2.1.1', '2.4.3']);
  });

  it('classifies modal focus management as keyboard navigation', () => {
    const finding = convertModalFocusFailureToFinding({
      protocol: PROTOCOL,
      test: TEST,
      evidence: EVIDENCE,
      results: {
        trigger: '#open',
        modal: '#dialog',
        close: '#close',
        modalSnapshot: {
          role: 'dialog',
          ariaModal: 'true',
          accessibleName: 'Options',
          visible: true,
        },
        triggerBeforeOpen: null,
        initialFocus: null,
        containmentSequence: [],
        focusAfterClose: null,
        assertions: {
          initialFocusInside: false,
          focusContained: true,
          focusRestored: true,
        },
        repetitions: 1,
        attempts: [{ sequence: 1, failed: true }],
        reproductionRate: 1,
      },
    });

    expectCategory(finding, 'keyboard_navigation', ['2.1.1', '2.4.3']);
  });

  it('selects a category from the failed transactional dimension', () => {
    const [finding] = convertTransactionalComponentFailuresToFindings({
      protocol: PROTOCOL,
      test: TEST,
      evidence: EVIDENCE,
      results: {
        components: [
          {
            kind: 'quantity',
            name: 'Quantity',
            reached: true,
            focusVisible: false,
            operated: true,
            stateChanged: true,
            accessibleStatePresent: true,
            dynamicallyAnnounced: false,
            keys: ['Tab', 'ArrowUp'],
          },
        ],
        discoveredKinds: ['quantity'],
        notObservedKinds: [],
        failedKinds: ['quantity'],
      },
    });

    expectCategory(finding, 'focus_visible', ['2.4.7']);
  });

  it('keeps exhausted transactional traversal as human review', () => {
    const [finding] = convertTransactionalComponentFailuresToFindings({
      protocol: PROTOCOL,
      test: TEST,
      evidence: EVIDENCE,
      results: {
        components: [
          {
            kind: 'pagination',
            name: 'Page 2',
            reached: false,
            focusVisible: false,
            operated: false,
            stateChanged: false,
            accessibleStatePresent: true,
            dynamicallyAnnounced: false,
            keys: Array.from({ length: 400 }, () => 'Tab'),
            inconclusive: true,
          },
        ],
        discoveredKinds: ['pagination'],
        notObservedKinds: [],
        failedKinds: [],
      },
    });

    expect(finding).toMatchObject({
      title: 'pagination control reachability requires review',
      status: 'requires_human_review',
      finalPriority: 'medium',
      confidence: 0.5,
    });
    expect(finding?.reproduction.steps[0]?.instruction).not.toContain(
      'Tab, Tab',
    );
  });

  it('classifies contextual navigation findings returned by AI', () => {
    const finding = convertContextualNavigationEvaluationToFinding({
      protocol: PROTOCOL,
      test: TEST,
      evidence: EVIDENCE,
      results: keyboardResults(),
      evaluation: {
        route: 'evaluator',
        result: {
          schemaVersion: '0.1',
          result: 'fail',
          confidence: 0.9,
          finding: {
            title: 'Navigation order obscures hierarchy',
            summary:
              'Focus order does not preserve the visible menu hierarchy.',
            category: 'keyboard_navigation',
            wcag: ['2.4.3'],
          },
          evidenceIds: [EVIDENCE.id],
          requiresHumanReview: false,
        },
      },
      evaluator: {
        metadata: { id: 'mock-ai', version: '1.0' },
        evaluate: async () => {
          throw new Error('unused');
        },
      },
    });

    expectCategory(finding, 'keyboard_navigation', ['2.1.1', '2.4.3']);
  });
});

function keyboardResults() {
  return {
    start: 'body',
    navigation: 'nav',
    requiredTargets: ['#products'],
    steps: [],
    submenuOperations: [],
    reachedTargets: [],
    missingTargets: ['#products'],
    cycleDetected: false,
    terminationReason: 'max_steps_reached' as const,
  };
}

function expectCategory(
  finding:
    | {
        readonly scientificProvenance: {
          readonly category: string;
          readonly wcagCriteria: readonly string[];
        };
      }
    | undefined,
  category: string,
  wcagCriteria: readonly string[],
): void {
  expect(finding).toBeDefined();
  expect(finding?.scientificProvenance).toMatchObject({
    category,
    wcagCriteria,
  });
}

const TEST: AuditTestDefinition = {
  id: 'broad-journey-test',
  category: 'semantic_labeling',
  researchPriority: 'high',
  wcag: ['2.1.1', '2.4.3', '2.4.7', '4.1.2', '4.1.3'],
  objective: 'Exercise multiple behavioral categories.',
  executor: { type: 'scripted_browser', actions: [] },
  evidence: { collect: ['visible_interactive_elements'] },
  evaluator: { type: 'rule', assertion: { type: 'safe_journey_completed' } },
};

const PROTOCOL: ProtocolDefinition = {
  schemaVersion: '0.1',
  metadata: {
    id: 'category-protocol',
    version: '0.1',
    name: 'Category protocol',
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
    id: 'category-journey',
    inputs: {},
    stages: ['homepage'],
    stopBefore: ['place_order'],
  },
  tests: [TEST],
};

const EVIDENCE: EvidenceRecord = {
  schemaVersion: '0.1',
  id: 'evidence_category',
  kind: 'visible_interactive_elements',
  source: { type: 'browser', tool: 'playwright' },
  capturedAt: '2026-08-28T10:00:00.000Z',
  runId: 'run_category',
  testId: TEST.id,
  page: {
    id: 'page_homepage',
    url: 'https://shop.example/',
    journeyStage: 'homepage',
  },
  action: { sequence: 1, type: 'capture_focus' },
  artifacts: [],
  redaction: { status: 'not_required' },
};
