/**
 * Normalized protocol domain model.
 *
 * These types represent validated data consumed by the application. They are
 * intentionally independent from the serialized YAML shape, browser tooling,
 * storage, and AI providers.
 */

export const PROTOCOL_SCHEMA_VERSION = '0.1' as const;

export const ACCESSIBILITY_CATEGORIES = [
  'keyboard_navigation',
  'focus_visible',
  'dynamic_content',
  'color_contrast',
  'semantic_labeling',
] as const;

export type AccessibilityCategory = (typeof ACCESSIBILITY_CATEGORIES)[number];

export const RESEARCH_PRIORITIES = ['high', 'medium'] as const;

export type ResearchPriority = (typeof RESEARCH_PRIORITIES)[number];

export const EVALUATION_RESULTS = ['pass', 'fail', 'inconclusive'] as const;

export type EvaluationResult = (typeof EVALUATION_RESULTS)[number];

export const ACTION_RISKS = ['safe', 'destructive'] as const;

export type ActionRisk = (typeof ACTION_RISKS)[number];

export const EVIDENCE_KINDS = [
  'action',
  'active_element',
  'accessibility_tree',
  'axe_results',
  'bounding_box',
  'computed_styles',
  'dom_changes',
  'dom_snippet',
  'focus_sequence',
  'modal_focus',
  'screen_reader_announcement',
  'screenshot',
  'url',
  'visible_interactive_elements',
] as const;

export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

export interface ProtocolDefinition {
  readonly schemaVersion: typeof PROTOCOL_SCHEMA_VERSION;
  readonly metadata: ProtocolMetadata;
  readonly scope: ProtocolScope;
  readonly standard: AccessibilityStandard;
  readonly researchBasis: ResearchBasis;
  readonly journey: JourneyDefinition;
  readonly tests: readonly AuditTestDefinition[];
}

export interface ProtocolMetadata {
  readonly id: string;
  readonly version: string;
  readonly name: string;
  readonly description?: string;
}

export interface ProtocolScope {
  readonly platform: 'web';
  readonly viewport: ViewportDefinition;
  readonly domain: 'ecommerce';
}

export interface ViewportDefinition {
  readonly kind: 'desktop';
  readonly width: number;
  readonly height: number;
}

export interface AccessibilityStandard {
  readonly name: 'WCAG';
  readonly version: '2.1';
  readonly targetLevel: 'AA';
  readonly exceptions?: readonly StandardCriterionException[];
}

export interface StandardCriterionException {
  readonly criterion: string;
  readonly level: 'AAA';
  readonly scope: AccessibilityCategory;
}

export interface ResearchBasis {
  readonly artifact: string;
  readonly version: string;
  readonly sample?: ResearchSample;
  readonly note?: string;
}

export interface ResearchSample {
  readonly design: 'intentional_non_probability';
  readonly websites: number;
  readonly viewport: 'desktop';
}

export interface JourneyDefinition {
  readonly id: string;
  readonly name?: string;
  readonly inputs: Readonly<Record<string, JourneyInput>>;
  readonly stages: readonly JourneyStage[];
  readonly stopBefore: readonly DestructiveStopPoint[];
}

export type JourneyInput = StaticJourneyInput | EnvironmentJourneyInput;

export interface StaticJourneyInput {
  readonly source: 'static';
  readonly value: string;
}

export interface EnvironmentJourneyInput {
  readonly source: 'environment';
  readonly variable: string;
  readonly required: boolean;
}

export const JOURNEY_STAGES = [
  'homepage',
  'navigation_or_search',
  'product_listing',
  'product_detail',
  'add_to_cart',
  'cart',
  'checkout_start',
] as const;

export type JourneyStage = (typeof JOURNEY_STAGES)[number];

export const DESTRUCTIVE_STOP_POINTS = [
  'place_order',
  'confirm_purchase',
  'submit_payment',
] as const;

export type DestructiveStopPoint = (typeof DESTRUCTIVE_STOP_POINTS)[number];

export interface AuditTestDefinition {
  readonly id: string;
  readonly name?: string;
  readonly category: AccessibilityCategory;
  readonly researchPriority: ResearchPriority;
  readonly wcag: readonly string[];
  readonly objective: string;
  readonly executor: ExecutorDefinition;
  readonly evidence: EvidenceRequest;
  readonly evaluator: EvaluatorDefinition;
}

export type ExecutorDefinition =
  AutomatedExecutorDefinition | ScriptedBrowserExecutorDefinition;

export interface AutomatedExecutorDefinition {
  readonly type: 'automated';
  readonly actions: readonly AutomatedActionDefinition[];
}

export interface ScriptedBrowserExecutorDefinition {
  readonly type: 'scripted_browser';
  readonly actions: readonly BrowserActionDefinition[];
}

export type AutomatedActionDefinition = RunAxeAction;

export type BrowserActionDefinition =
  | GotoAction
  | FocusAction
  | PressAction
  | PressRepeatedlyAction
  | ClickAction
  | TypeAction
  | WaitAction
  | WaitForSelectorAction
  | CaptureAction
  | RunAxeAction
  | RunDomRulesAction
  | CaptureFocusAction
  | CaptureScreenReaderAnnouncementAction
  | CaptureDomAction
  | CaptureAccessibilityTreeAction
  | TakeScreenshotAction
  | StartDomObservationAction
  | CaptureDomChangesAction
  | RunModalFocusTestAction
  | RunKeyboardNavigationTestAction
  | RunVisibleFocusTestAction
  | RunDynamicContentTestAction
  | SelectProductVariantsAction
  | RunAddToCartAction
  | RunCartTestAction
  | RunCheckoutStartTestAction
  | RunTransactionalComponentsTestAction;

interface BaseActionDefinition<Risk extends ActionRisk = ActionRisk> {
  readonly id?: string;
  readonly risk: Risk;
}

export interface GotoAction extends BaseActionDefinition {
  readonly type: 'goto';
  readonly target: string;
  readonly waitUntil?: NavigationWaitCondition;
}

export type NavigationWaitCondition =
  'commit' | 'dom_content_loaded' | 'load' | 'network_idle';

export interface FocusAction extends BaseActionDefinition {
  readonly type: 'focus';
  readonly target: string;
}

export interface PressAction extends BaseActionDefinition {
  readonly type: 'press';
  readonly key: string;
  readonly target?: string;
}

export interface PressRepeatedlyAction extends BaseActionDefinition {
  readonly type: 'press_repeatedly';
  readonly key: string;
  readonly max: number;
  readonly stopWhen?: string;
}

export interface ClickAction extends BaseActionDefinition {
  readonly type: 'click';
  readonly target: string;
}

export interface TypeAction extends BaseActionDefinition {
  readonly type: 'type';
  readonly target: string;
  readonly valueFrom: string;
}

export interface WaitAction extends BaseActionDefinition {
  readonly type: 'wait';
  readonly milliseconds: number;
}

export interface WaitForSelectorAction extends BaseActionDefinition {
  readonly type: 'wait_for_selector';
  readonly target: string;
  readonly state: 'attached' | 'detached' | 'visible' | 'hidden';
  readonly timeoutMs?: number;
}

export interface CaptureAction extends BaseActionDefinition {
  readonly type: 'capture';
  readonly evidence: readonly EvidenceKind[];
}

export interface RunAxeAction extends BaseActionDefinition<'safe'> {
  readonly type: 'run_axe';
  readonly tags?: readonly string[];
  readonly rules?: readonly string[];
  readonly excludedTargets?: readonly string[];
}

export interface RunDomRulesAction extends BaseActionDefinition<'safe'> {
  readonly type: 'run_dom_rules';
}

export interface CaptureFocusAction extends BaseActionDefinition<'safe'> {
  readonly type: 'capture_focus';
}

export interface CaptureScreenReaderAnnouncementAction extends BaseActionDefinition<'safe'> {
  readonly type: 'capture_screen_reader_announcement';
}

export interface CaptureDomAction extends BaseActionDefinition<'safe'> {
  readonly type: 'capture_dom';
  readonly target: string;
}

export interface CaptureAccessibilityTreeAction extends BaseActionDefinition<'safe'> {
  readonly type: 'capture_accessibility_tree';
  readonly target?: string;
}

export interface TakeScreenshotAction extends BaseActionDefinition<'safe'> {
  readonly type: 'take_screenshot';
  readonly target?: string;
  readonly fullPage?: boolean;
}

export interface StartDomObservationAction extends BaseActionDefinition<'safe'> {
  readonly type: 'start_dom_observation';
  readonly target?: string;
}

export interface CaptureDomChangesAction extends BaseActionDefinition<'safe'> {
  readonly type: 'capture_dom_changes';
}

export interface RunModalFocusTestAction extends BaseActionDefinition {
  readonly type: 'run_modal_focus_test';
  readonly trigger: string;
  readonly modal: string;
  readonly close: string;
  readonly maxTabSteps: number;
  readonly repetitions?: number;
}

export interface RunKeyboardNavigationTestAction extends BaseActionDefinition {
  readonly type: 'run_keyboard_navigation_test';
  readonly start: string;
  readonly navigation: string;
  readonly requiredTargets: readonly string[];
  readonly maxTabSteps: number;
}

export interface RunVisibleFocusTestAction extends BaseActionDefinition<'safe'> {
  readonly type: 'run_visible_focus_test';
  readonly target: string;
}

export interface RunDynamicContentTestAction extends BaseActionDefinition {
  readonly type: 'run_dynamic_content_test';
  readonly trigger: string;
  readonly content: string;
}

export interface SelectProductVariantsAction extends BaseActionDefinition {
  readonly type: 'select_product_variants';
  readonly productInput?: string;
  readonly interactionMode?: 'pointer' | 'keyboard';
}

export interface RunAddToCartAction extends BaseActionDefinition {
  readonly type: 'run_add_to_cart';
  readonly trigger?: string;
  readonly cart?: string;
  readonly feedback?: string;
  readonly interactionMode?: 'pointer' | 'keyboard';
}

export interface RunCartTestAction extends BaseActionDefinition<'safe'> {
  readonly type: 'run_cart_test';
  readonly productInput?: string;
  readonly cart?: string;
  readonly checkout?: string;
  readonly interactionMode?: 'pointer' | 'keyboard';
}

export interface RunCheckoutStartTestAction extends BaseActionDefinition<'safe'> {
  readonly type: 'run_checkout_start_test';
  readonly checkout?: string;
  readonly content?: string;
  readonly interactionMode?: 'pointer' | 'keyboard';
}

export interface RunTransactionalComponentsTestAction extends BaseActionDefinition<'safe'> {
  readonly type: 'run_transactional_components_test';
  readonly maxComponents?: number;
}

export interface EvidenceRequest {
  readonly collect: readonly EvidenceKind[];
  readonly screenshotPolicy?: 'never' | 'on_failure' | 'always';
}

export type EvaluatorDefinition =
  RuleEvaluatorDefinition | LlmEvaluatorDefinition | HybridEvaluatorDefinition;

export interface RuleEvaluatorDefinition {
  readonly type: 'rule';
  readonly assertion: RuleAssertionDefinition;
}

export interface RuleAssertionDefinition {
  readonly type: string;
  readonly target?: string;
  readonly expected?: unknown;
}

export interface LlmEvaluatorDefinition {
  readonly type: 'llm';
  readonly question: string;
  readonly allowedResults: readonly EvaluationResult[];
  readonly passConditions?: readonly string[];
  readonly failExamples?: readonly string[];
}

export interface HybridEvaluatorDefinition {
  readonly type: 'hybrid';
  readonly deterministic: RuleEvaluatorDefinition;
  readonly llm: Omit<LlmEvaluatorDefinition, 'type'> & {
    readonly enabled: boolean;
    readonly onlyWhen?: readonly string[];
  };
}
