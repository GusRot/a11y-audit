import type { AxeResults } from 'axe-core';

import type { AxeRuleSelection } from '../audit/axe-selection.js';
import type { DomRuleResults } from '../audit/dom-aria-rules.js';
import type { FrameOwnershipContext } from '../audit/ownership.js';
import {
  categoryForCriterion,
  extractAxeWcagCriteria,
} from '../audit/finding-provenance.js';
import type {
  EvidenceArtifactContent,
  EvidenceRecord,
  EvidenceStore,
} from '../evidence/index.js';
import type {
  AccessibilityCategory,
  AuditTestDefinition,
  BrowserActionDefinition,
  JourneyStage,
} from '../protocol/types.js';
import { captureAutomaticScreenshots } from './automatic-screenshots.js';
import type { JourneyTransitionReference } from './journey-trace.js';

export interface AutomaticEvidenceRecorderOptions {
  readonly runDirectory: string;
  readonly now: () => Date;
  readonly createEvidenceId: () => string;
  readonly createEvidenceStore: (
    runDirectory: string,
    runId: string,
  ) => Pick<EvidenceStore, 'persist'>;
  readonly captureScreenshot?: (
    selector: string,
  ) => Promise<Buffer | undefined>;
}

interface AutomaticEvidenceContext {
  readonly runId: string;
  readonly test: Pick<
    AuditTestDefinition,
    'id' | 'category' | 'wcag' | 'evidence'
  >;
  readonly actionIndex: number;
  readonly journeyStage: JourneyStage;
  readonly transition: JourneyTransitionReference;
}

export class AutomaticEvidenceRecorder {
  readonly #options: AutomaticEvidenceRecorderOptions;

  constructor(options: AutomaticEvidenceRecorderOptions) {
    this.#options = options;
  }

  async recordAxe(
    input: AutomaticEvidenceContext & {
      readonly action: Extract<BrowserActionDefinition, { type: 'run_axe' }>;
      readonly results: AxeResults;
      readonly selection: AxeRuleSelection;
      readonly ownershipContexts: readonly FrameOwnershipContext[];
    },
  ): Promise<EvidenceRecord> {
    const {
      runId,
      test,
      action,
      actionIndex,
      journeyStage,
      transition,
      results,
      selection,
      ownershipContexts,
    } = input;
    const evidenceId = this.#options.createEvidenceId();
    const artifactId = evidenceId.replace(/^evidence_/, 'artifact_');
    const screenshots = await captureAutomaticScreenshots({
      enabled:
        test.evidence.screenshotPolicy !== undefined &&
        test.evidence.screenshotPolicy !== 'never',
      ...(this.#options.captureScreenshot === undefined
        ? {}
        : { capture: this.#options.captureScreenshot }),
      candidates: results.violations.flatMap((rule) => {
        const target = rule.nodes[0]?.target;
        // Nested frame/shadow targets need a dedicated resolver; do not capture
        // an unrelated element by treating them as a main-document selector.
        return target?.length === 1 && typeof target[0] === 'string'
          ? [{ rule: rule.id, selector: target[0] }]
          : [];
      }),
      evidenceId,
      testId: test.id,
    });
    const record: EvidenceRecord = {
      schemaVersion: '0.1',
      id: evidenceId,
      kind: 'axe_results',
      source: {
        type: 'axe',
        tool: results.testEngine.name,
        version: results.testEngine.version,
      },
      capturedAt: this.#options.now().toISOString(),
      runId,
      testId: test.id,
      page: {
        id: `page_${journeyStage}`,
        url: results.url,
        journeyStage,
      },
      action: {
        sequence: actionIndex + 1,
        type: action.type,
        ...(action.id === undefined ? {} : { id: action.id }),
      },
      transition,
      categories: axeEvidenceCategories(test.category, results),
      artifacts: [
        {
          id: artifactId,
          kind: 'json',
          path: `tests/${test.id}/${evidenceId}.axe.json`,
          mediaType: 'application/json',
        },
        ...screenshots.artifacts,
      ],
      inlineData: {
        rule_results: {
          passed: results.passes.map((rule) => rule.id),
          failed: results.violations.map((rule) => rule.id),
          incomplete: results.incomplete.map((rule) => rule.id),
          inapplicable: results.inapplicable.map((rule) => rule.id),
        },
        screenshots: screenshots.screenshots,
        axe_selection: {
          standard_version: selection.standardVersion,
          target_level: selection.targetLevel,
          required_tags: selection.requiredTags,
          exception_criteria: selection.exceptionCriteria,
          requested_tags: selection.requestedTags,
          requested_rules: selection.requestedRules,
          effective_rules: selection.effectiveRules,
          excluded_targets: selection.excludedTargets,
        },
        ownership_contexts: ownershipContexts.map((context) => ({
          selector: context.selector,
          origin: context.origin,
          relation: context.relation,
        })),
      },
      redaction: { status: 'not_required' },
    };
    const store = this.#options.createEvidenceStore(
      this.#options.runDirectory,
      runId,
    );
    const stored = await store.persist({
      evidence: record,
      artifacts: new Map<string, EvidenceArtifactContent>([
        [artifactId, JSON.stringify(results, null, 2)],
        ...screenshots.contents,
      ]),
    });
    return stored.evidence;
  }

  async recordDomRules(
    input: AutomaticEvidenceContext & {
      readonly action: Extract<
        BrowserActionDefinition,
        { type: 'run_dom_rules' }
      >;
      readonly results: DomRuleResults;
    },
  ): Promise<EvidenceRecord> {
    const {
      runId,
      test,
      action,
      actionIndex,
      journeyStage,
      transition,
      results,
    } = input;
    const evidenceId = this.#options.createEvidenceId();
    const artifactId = evidenceId.replace(/^evidence_/, 'artifact_');
    const screenshots = await captureAutomaticScreenshots({
      enabled:
        test.evidence.screenshotPolicy !== undefined &&
        test.evidence.screenshotPolicy !== 'never',
      ...(this.#options.captureScreenshot === undefined
        ? {}
        : { capture: this.#options.captureScreenshot }),
      candidates: results.violations
        .filter((rule) =>
          rule.wcag.some((criterion) => test.wcag.includes(criterion)),
        )
        .flatMap((rule) =>
          rule.nodes[0] === undefined
            ? []
            : [{ rule: rule.id, selector: rule.nodes[0].selector }],
        ),
      evidenceId,
      testId: test.id,
    });
    const record: EvidenceRecord = {
      schemaVersion: '0.1',
      id: evidenceId,
      kind: 'action',
      source: {
        type: 'deterministic_rule',
        tool: results.engine.name,
        version: results.engine.version,
      },
      capturedAt: this.#options.now().toISOString(),
      runId,
      testId: test.id,
      page: {
        id: `page_${journeyStage}`,
        url: results.url,
        journeyStage,
      },
      action: {
        sequence: actionIndex + 1,
        type: action.type,
        ...(action.id === undefined ? {} : { id: action.id }),
      },
      transition,
      categories: uniqueCategories([test.category, 'semantic_labeling']),
      artifacts: [
        {
          id: artifactId,
          kind: 'json',
          path: `tests/${test.id}/${evidenceId}.dom-rules.json`,
          mediaType: 'application/json',
        },
        ...screenshots.artifacts,
      ],
      inlineData: {
        screenshots: screenshots.screenshots,
        rule_ids: results.violations.map((violation) => violation.id),
        violation_count: results.violations.length,
      },
      redaction: { status: 'not_required' },
    };
    const store = this.#options.createEvidenceStore(
      this.#options.runDirectory,
      runId,
    );
    const stored = await store.persist({
      evidence: record,
      artifacts: new Map<string, EvidenceArtifactContent>([
        [artifactId, JSON.stringify(results, null, 2)],
        ...screenshots.contents,
      ]),
    });
    return stored.evidence;
  }
}

function axeEvidenceCategories(
  declaredCategory: AccessibilityCategory,
  results: AxeResults,
): readonly AccessibilityCategory[] {
  return uniqueCategories([
    declaredCategory,
    ...results.violations.flatMap((violation) =>
      extractAxeWcagCriteria(violation.tags).map(categoryForCriterion),
    ),
  ]);
}

function uniqueCategories(
  categories: readonly AccessibilityCategory[],
): readonly AccessibilityCategory[] {
  return [...new Set(categories)];
}
