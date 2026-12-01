import type { BrowserActionResult } from '../browser/index.js';
import type {
  EvidenceArtifactContent,
  EvidenceRecord,
  EvidenceStore,
} from '../evidence/index.js';
import type {
  BrowserActionDefinition,
  JourneyStage,
} from '../protocol/index.js';
import type { AuditTestExecutionContext } from './orchestrator.js';
import type { JourneyTransitionReference } from './journey-trace.js';

const OBSERVABLE_ACTION_TYPES = [
  'press_repeatedly',
  'capture_focus',
  'capture_screen_reader_announcement',
  'capture_dom',
  'capture_accessibility_tree',
  'take_screenshot',
  'capture_dom_changes',
  'run_modal_focus_test',
  'run_keyboard_navigation_test',
  'run_visible_focus_test',
  'run_dynamic_content_test',
  'select_product_variants',
  'run_add_to_cart',
  'run_cart_test',
  'run_checkout_start_test',
  'run_transactional_components_test',
] as const satisfies readonly BrowserActionDefinition['type'][];

type ObservableActionType = (typeof OBSERVABLE_ACTION_TYPES)[number];
type ObservableAction = Extract<
  BrowserActionDefinition,
  { type: ObservableActionType }
>;

type ObservableResult = Extract<
  BrowserActionResult,
  { type: ObservableAction['type'] }
>;

/** Classifies observation kinds only; does not validate action/result payloads. */
export function isObservableBrowserValue<T extends { readonly type: string }>(
  value: T,
): value is Extract<T, { type: ObservableActionType }> {
  return OBSERVABLE_ACTION_TYPES.some((type) => type === value.type);
}

export interface BrowserEvidenceCollectorOptions {
  readonly runDirectory: string;
  readonly now: () => Date;
  readonly createEvidenceId: () => string;
  readonly createEvidenceStore: (
    runDirectory: string,
    runId: string,
  ) => Pick<EvidenceStore, 'persist'>;
}

export class BrowserEvidenceCollector {
  readonly #options: BrowserEvidenceCollectorOptions;

  constructor(options: BrowserEvidenceCollectorOptions) {
    this.#options = options;
  }

  async collect(input: {
    readonly context: AuditTestExecutionContext;
    readonly action: ObservableAction;
    readonly actionIndex: number;
    readonly journeyStage: JourneyStage;
    readonly transition: JourneyTransitionReference;
    readonly result: ObservableResult;
  }): Promise<EvidenceRecord> {
    if (
      input.action.type === 'run_visible_focus_test' &&
      input.result.type === 'run_visible_focus_test'
    ) {
      return this.#collectVisibleFocus({
        context: input.context,
        action: input.action,
        actionIndex: input.actionIndex,
        journeyStage: input.journeyStage,
        transition: input.transition,
        result: input.result,
      });
    }
    const payload = evidencePayload(input.action, input.result);
    const evidenceId = this.#options.createEvidenceId();
    const artifactId = `${evidenceId}_artifact`;
    const record: EvidenceRecord = {
      schemaVersion: '0.1',
      id: evidenceId,
      kind: payload.kind,
      source: { type: 'browser', tool: 'playwright' },
      capturedAt: this.#options.now().toISOString(),
      runId: input.context.runId,
      testId: input.context.test.id,
      page: {
        id: `page_${input.journeyStage}`,
        url: input.result.url,
        journeyStage: input.journeyStage,
      },
      action: {
        sequence: input.actionIndex + 1,
        type: input.action.type,
        ...(input.action.id === undefined ? {} : { id: input.action.id }),
      },
      transition: input.transition,
      categories: observationCategories(
        input.action,
        input.context.test.category,
      ),
      artifacts: [
        {
          id: artifactId,
          kind: payload.artifactKind,
          path: `tests/${input.context.test.id}/${evidenceId}.${payload.extension}`,
          mediaType: payload.mediaType,
        },
      ],
      inlineData: observationMetadata(input.action),
      redaction: { status: 'not_required' },
    };
    const artifacts = new Map<string, EvidenceArtifactContent>([
      [artifactId, payload.content],
    ]);
    const store = this.#options.createEvidenceStore(
      this.#options.runDirectory,
      input.context.runId,
    );
    return (await store.persist({ evidence: record, artifacts })).evidence;
  }

  async #collectVisibleFocus(input: {
    readonly context: AuditTestExecutionContext;
    readonly action: Extract<
      ObservableAction,
      { type: 'run_visible_focus_test' }
    >;
    readonly actionIndex: number;
    readonly journeyStage: JourneyStage;
    readonly transition: JourneyTransitionReference;
    readonly result: Extract<
      ObservableResult,
      { type: 'run_visible_focus_test' }
    >;
  }): Promise<EvidenceRecord> {
    const evidenceId = this.#options.createEvidenceId();
    const detailsId = `${evidenceId}_details`;
    const beforeId = `${evidenceId}_before`;
    const afterId = `${evidenceId}_after`;
    const record: EvidenceRecord = {
      schemaVersion: '0.1',
      id: evidenceId,
      kind: 'computed_styles',
      source: { type: 'browser', tool: 'playwright' },
      capturedAt: this.#options.now().toISOString(),
      runId: input.context.runId,
      testId: input.context.test.id,
      page: {
        id: `page_${input.journeyStage}`,
        url: input.result.url,
        journeyStage: input.journeyStage,
      },
      action: {
        sequence: input.actionIndex + 1,
        type: input.action.type,
        ...(input.action.id === undefined ? {} : { id: input.action.id }),
      },
      transition: input.transition,
      categories: observationCategories(
        input.action,
        input.context.test.category,
      ),
      artifacts: [
        {
          id: detailsId,
          kind: 'json',
          path: `tests/${input.context.test.id}/${evidenceId}.visible-focus.json`,
          mediaType: 'application/json',
        },
        {
          id: beforeId,
          kind: 'image',
          path: `tests/${input.context.test.id}/${evidenceId}.before.png`,
          mediaType: 'image/png',
        },
        {
          id: afterId,
          kind: 'image',
          path: `tests/${input.context.test.id}/${evidenceId}.after.png`,
          mediaType: 'image/png',
        },
      ],
      inlineData: { target: input.action.target, scope: 'element' },
      redaction: { status: 'not_required' },
    };
    const {
      before,
      after,
      styleIndicatorDetected,
      pixelIndicatorDetected,
      pixelDifference,
      colorOnlyContrast,
      indicatorType,
      indicatorDetected,
      target,
    } = input.result.results;
    const artifacts = new Map<string, EvidenceArtifactContent>([
      [
        detailsId,
        JSON.stringify(
          {
            target,
            before,
            after,
            styleIndicatorDetected,
            pixelIndicatorDetected,
            pixelDifference,
            colorOnlyContrast,
            indicatorType,
            indicatorDetected,
          },
          null,
          2,
        ),
      ],
      [beforeId, input.result.results.beforeScreenshot],
      [afterId, input.result.results.afterScreenshot],
    ]);
    const store = this.#options.createEvidenceStore(
      this.#options.runDirectory,
      input.context.runId,
    );
    return (await store.persist({ evidence: record, artifacts })).evidence;
  }
}

function observationCategories(
  action: ObservableAction,
  declaredCategory: AuditTestExecutionContext['test']['category'],
) {
  const categories = new Set([declaredCategory]);
  switch (action.type) {
    case 'press_repeatedly':
    case 'run_keyboard_navigation_test':
    case 'run_modal_focus_test':
      categories.add('keyboard_navigation');
      break;
    case 'capture_focus':
      categories.add('keyboard_navigation');
      categories.add('semantic_labeling');
      break;
    case 'run_visible_focus_test':
      categories.add('focus_visible');
      break;
    case 'capture_screen_reader_announcement':
      categories.add('semantic_labeling');
      categories.add('dynamic_content');
      break;
    case 'capture_dom_changes':
    case 'run_dynamic_content_test':
    case 'run_add_to_cart':
    case 'run_checkout_start_test':
      categories.add('dynamic_content');
      break;
    case 'select_product_variants':
      categories.add('keyboard_navigation');
      categories.add('semantic_labeling');
      break;
    case 'capture_dom':
    case 'capture_accessibility_tree':
      categories.add('semantic_labeling');
      break;
    case 'run_cart_test':
    case 'take_screenshot':
      break;
    case 'run_transactional_components_test':
      categories.add('keyboard_navigation');
      categories.add('focus_visible');
      categories.add('dynamic_content');
      categories.add('semantic_labeling');
      break;
  }
  return [...categories];
}

function observationMetadata(action: ObservableAction) {
  switch (action.type) {
    case 'press_repeatedly':
      return { key: action.key, maximum_steps: action.max };
    case 'capture_focus':
      return { scope: 'active_element' };
    case 'capture_screen_reader_announcement':
      return { scope: 'virtual_cursor' };
    case 'capture_dom':
      return { target: action.target };
    case 'capture_accessibility_tree':
      return { target: action.target ?? 'body' };
    case 'take_screenshot':
      return {
        scope:
          action.target !== undefined
            ? 'element'
            : action.fullPage === true
              ? 'full_page'
              : 'viewport',
        ...(action.target === undefined ? {} : { target: action.target }),
      };
    case 'capture_dom_changes':
      return { scope: 'observation_window' };
    case 'run_modal_focus_test':
      return {
        trigger: action.trigger,
        modal: action.modal,
        close: action.close,
        maximum_tab_steps: action.maxTabSteps,
        repetitions: action.repetitions ?? 1,
      };
    case 'run_keyboard_navigation_test':
      return {
        start: action.start,
        navigation: action.navigation,
        required_targets: action.requiredTargets,
        maximum_tab_steps: action.maxTabSteps,
      };
    case 'run_visible_focus_test':
      return { target: action.target, scope: 'element' };
    case 'run_dynamic_content_test':
      return { trigger: action.trigger, content: action.content };
    case 'select_product_variants':
      return {
        product_input: action.productInput ?? 'discovered_product',
        interaction_mode: action.interactionMode ?? 'pointer',
      };
    case 'run_add_to_cart':
      return {
        trigger: action.trigger ?? 'add_to_cart',
        cart: action.cart ?? 'cart',
        feedback: action.feedback ?? 'cart_feedback',
        interaction_mode: action.interactionMode ?? 'pointer',
      };
    case 'run_cart_test':
      return {
        product_input: action.productInput ?? 'discovered_product',
        cart: action.cart ?? 'cart_content',
        checkout: action.checkout ?? 'checkout',
        interaction_mode: action.interactionMode ?? 'pointer',
      };
    case 'run_checkout_start_test':
      return {
        checkout: action.checkout ?? 'checkout',
        content: action.content ?? 'checkout_content',
        scope: 'first_step_only',
        interaction_mode: action.interactionMode ?? 'pointer',
      };
    case 'run_transactional_components_test':
      return {
        maximum_components: action.maxComponents ?? 12,
        scope: 'discovered_transactional_components',
      };
  }
}

function evidencePayload(
  action: ObservableAction,
  result: ObservableResult,
): {
  readonly kind: EvidenceRecord['kind'];
  readonly artifactKind: EvidenceRecord['artifacts'][number]['kind'];
  readonly extension: string;
  readonly mediaType: string;
  readonly content: EvidenceArtifactContent;
} {
  if (action.type !== result.type) {
    throw new Error(
      `Browser observation result ${result.type} does not match action ${action.type}`,
    );
  }
  switch (result.type) {
    case 'press_repeatedly':
      return {
        kind: 'focus_sequence',
        artifactKind: 'json',
        extension: 'focus-sequence.json',
        mediaType: 'application/json',
        content: JSON.stringify(result.focusSequence, null, 2),
      };
    case 'capture_focus':
      return {
        kind: 'active_element',
        artifactKind: 'json',
        extension: 'active-element.json',
        mediaType: 'application/json',
        content: JSON.stringify(result.activeElement, null, 2),
      };
    case 'capture_screen_reader_announcement':
      return {
        kind: 'screen_reader_announcement',
        artifactKind: 'json',
        extension: 'screen-reader-announcement.json',
        mediaType: 'application/json',
        content: JSON.stringify(result.snapshot, null, 2),
      };
    case 'capture_dom':
      return {
        kind: 'dom_snippet',
        artifactKind: 'html',
        extension: 'dom.html',
        mediaType: 'text/html',
        content: result.html,
      };
    case 'capture_accessibility_tree':
      return {
        kind: 'accessibility_tree',
        artifactKind: 'text',
        extension: 'accessibility-tree.txt',
        mediaType: 'text/plain',
        content: result.snapshot,
      };
    case 'take_screenshot':
      return {
        kind: 'screenshot',
        artifactKind: 'image',
        extension: 'png',
        mediaType: result.mediaType,
        content: result.bytes,
      };
    case 'capture_dom_changes':
      return {
        kind: 'dom_changes',
        artifactKind: 'json',
        extension: 'dom-changes.json',
        mediaType: 'application/json',
        content: JSON.stringify(result.observation, null, 2),
      };
    case 'run_modal_focus_test':
      return {
        kind: 'modal_focus',
        artifactKind: 'json',
        extension: 'modal-focus.json',
        mediaType: 'application/json',
        content: JSON.stringify(result.results, null, 2),
      };
    case 'run_keyboard_navigation_test':
      return {
        kind: 'focus_sequence',
        artifactKind: 'json',
        extension: 'keyboard-navigation.json',
        mediaType: 'application/json',
        content: JSON.stringify(result.results, null, 2),
      };
    case 'run_visible_focus_test':
      throw new Error('Visible-focus evidence requires compound persistence');
    case 'run_dynamic_content_test':
      return {
        kind: 'dom_changes',
        artifactKind: 'json',
        extension: 'dynamic-content.json',
        mediaType: 'application/json',
        content: JSON.stringify(result.results, null, 2),
      };
    case 'select_product_variants':
      return {
        kind: 'visible_interactive_elements',
        artifactKind: 'json',
        extension: 'product-variants.json',
        mediaType: 'application/json',
        content: JSON.stringify(result.results, null, 2),
      };
    case 'run_add_to_cart':
      return {
        kind: 'dom_changes',
        artifactKind: 'json',
        extension: 'add-to-cart.json',
        mediaType: 'application/json',
        content: JSON.stringify(result.results, null, 2),
      };
    case 'run_cart_test':
      return {
        kind: 'visible_interactive_elements',
        artifactKind: 'json',
        extension: 'cart.json',
        mediaType: 'application/json',
        content: JSON.stringify(result.results, null, 2),
      };
    case 'run_checkout_start_test':
      return {
        kind: 'visible_interactive_elements',
        artifactKind: 'json',
        extension: 'checkout-start.json',
        mediaType: 'application/json',
        content: JSON.stringify(result.results, null, 2),
      };
    case 'run_transactional_components_test':
      return {
        kind: 'visible_interactive_elements',
        artifactKind: 'json',
        extension: 'transactional-components.json',
        mediaType: 'application/json',
        content: JSON.stringify(result.results, null, 2),
      };
  }
}
