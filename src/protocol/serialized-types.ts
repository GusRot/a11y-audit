import type {
  AccessibilityCategory,
  ActionRisk,
  DestructiveStopPoint,
  EvaluationResult,
  EvidenceKind,
  JourneyStage,
  ResearchPriority,
} from './types.js';

export interface SerializedProtocolDefinition {
  readonly protocol: SerializedProtocolMetadata;
  readonly journey: SerializedJourneyDefinition;
  readonly tests: readonly SerializedAuditTestDefinition[];
}

export interface SerializedProtocolMetadata {
  readonly id: string;
  readonly version: string;
  readonly name: string;
  readonly description?: string;
  readonly scope: {
    readonly platform: 'web';
    readonly viewport: {
      readonly kind: 'desktop';
      readonly width: number;
      readonly height: number;
    };
    readonly domain: 'ecommerce';
  };
  readonly standard: {
    readonly name: 'WCAG';
    readonly version: '2.1';
    readonly target: 'AA';
    readonly exceptions?: readonly {
      readonly criterion: string;
      readonly level: 'AAA';
      readonly scope: AccessibilityCategory;
    }[];
  };
  readonly research_basis: {
    readonly artifact: string;
    readonly version: string;
    readonly sample?: {
      readonly design: 'intentional_non_probability';
      readonly websites: number;
      readonly viewport: 'desktop';
    };
    readonly note?: string;
  };
}

export interface SerializedJourneyDefinition {
  readonly id: string;
  readonly name?: string;
  readonly inputs: Readonly<Record<string, SerializedJourneyInput>>;
  readonly stages: readonly JourneyStage[];
  readonly stop_before: readonly DestructiveStopPoint[];
}

export type SerializedJourneyInput =
  | {
      readonly source: 'static';
      readonly value: string;
    }
  | {
      readonly source: 'environment';
      readonly variable: string;
      readonly required: boolean;
    };

export interface SerializedAuditTestDefinition {
  readonly id: string;
  readonly name?: string;
  readonly category: AccessibilityCategory;
  readonly research_priority: ResearchPriority;
  readonly wcag: readonly string[];
  readonly objective: string;
  readonly executor: SerializedExecutorDefinition;
  readonly evidence: {
    readonly collect: readonly EvidenceKind[];
    readonly screenshot_policy?: 'never' | 'on_failure' | 'always';
  };
  readonly evaluator: SerializedEvaluatorDefinition;
}

export type SerializedExecutorDefinition =
  | {
      readonly type: 'automated';
      readonly actions: readonly SerializedRunAxeAction[];
    }
  | {
      readonly type: 'scripted_browser';
      readonly actions: readonly SerializedBrowserAction[];
    };

interface SerializedBaseAction {
  readonly id?: string;
  readonly risk: ActionRisk;
}

export interface SerializedRunAxeAction extends SerializedBaseAction {
  readonly action: 'run_axe';
  readonly risk: 'safe';
  readonly tags?: readonly string[];
  readonly rules?: readonly string[];
  readonly excluded_targets?: readonly string[];
}

export type SerializedBrowserAction =
  | (SerializedBaseAction & {
      readonly action: 'goto';
      readonly target: string;
      readonly wait_until?:
        'commit' | 'dom_content_loaded' | 'load' | 'network_idle';
    })
  | (SerializedBaseAction & {
      readonly action: 'focus';
      readonly target: string;
    })
  | (SerializedBaseAction & {
      readonly action: 'press';
      readonly key: string;
      readonly target?: string;
    })
  | (SerializedBaseAction & {
      readonly action: 'press_repeatedly';
      readonly key: string;
      readonly max: number;
      readonly stop_when?: string;
    })
  | (SerializedBaseAction & {
      readonly action: 'click';
      readonly target: string;
    })
  | (SerializedBaseAction & {
      readonly action: 'type';
      readonly target: string;
      readonly value_from: string;
    })
  | (SerializedBaseAction & {
      readonly action: 'wait';
      readonly milliseconds: number;
    })
  | (SerializedBaseAction & {
      readonly action: 'wait_for_selector';
      readonly target: string;
      readonly state: 'attached' | 'detached' | 'visible' | 'hidden';
      readonly timeout_ms?: number;
    })
  | (SerializedBaseAction & {
      readonly action: 'capture';
      readonly evidence: readonly EvidenceKind[];
    })
  | SerializedRunAxeAction
  | (SerializedBaseAction & {
      readonly action: 'run_dom_rules';
      readonly risk: 'safe';
    })
  | (SerializedBaseAction & {
      readonly action: 'capture_focus';
      readonly risk: 'safe';
    })
  | (SerializedBaseAction & {
      readonly action: 'capture_screen_reader_announcement';
      readonly risk: 'safe';
    })
  | (SerializedBaseAction & {
      readonly action: 'capture_dom';
      readonly target: string;
      readonly risk: 'safe';
    })
  | (SerializedBaseAction & {
      readonly action: 'capture_accessibility_tree';
      readonly target?: string;
      readonly risk: 'safe';
    })
  | (SerializedBaseAction & {
      readonly action: 'take_screenshot';
      readonly target?: string;
      readonly full_page?: boolean;
      readonly risk: 'safe';
    })
  | (SerializedBaseAction & {
      readonly action: 'start_dom_observation';
      readonly target?: string;
      readonly risk: 'safe';
    })
  | (SerializedBaseAction & {
      readonly action: 'capture_dom_changes';
      readonly risk: 'safe';
    })
  | (SerializedBaseAction & {
      readonly action: 'run_modal_focus_test';
      readonly trigger: string;
      readonly modal: string;
      readonly close: string;
      readonly max_tab_steps: number;
      readonly repetitions?: number;
    })
  | (SerializedBaseAction & {
      readonly action: 'run_keyboard_navigation_test';
      readonly start: string;
      readonly navigation: string;
      readonly required_targets: readonly string[];
      readonly max_tab_steps: number;
    })
  | (SerializedBaseAction & {
      readonly action: 'run_visible_focus_test';
      readonly target: string;
      readonly risk: 'safe';
    })
  | (SerializedBaseAction & {
      readonly action: 'run_dynamic_content_test';
      readonly trigger: string;
      readonly content: string;
    })
  | (SerializedBaseAction & {
      readonly action: 'select_product_variants';
      readonly product_input?: string;
      readonly interaction_mode?: 'pointer' | 'keyboard';
    })
  | (SerializedBaseAction & {
      readonly action: 'run_add_to_cart';
      readonly trigger?: string;
      readonly cart?: string;
      readonly feedback?: string;
      readonly interaction_mode?: 'pointer' | 'keyboard';
    })
  | (SerializedBaseAction & {
      readonly action: 'run_cart_test';
      readonly product_input?: string;
      readonly cart?: string;
      readonly checkout?: string;
      readonly interaction_mode?: 'pointer' | 'keyboard';
      readonly risk: 'safe';
    })
  | (SerializedBaseAction & {
      readonly action: 'run_checkout_start_test';
      readonly checkout?: string;
      readonly content?: string;
      readonly interaction_mode?: 'pointer' | 'keyboard';
      readonly risk: 'safe';
    })
  | (SerializedBaseAction & {
      readonly action: 'run_transactional_components_test';
      readonly max_components?: number;
      readonly risk: 'safe';
    });

export type SerializedEvaluatorDefinition =
  | {
      readonly type: 'rule';
      readonly assertion: SerializedRuleAssertion;
    }
  | ({ readonly type: 'llm' } & SerializedLlmDefinition)
  | {
      readonly type: 'hybrid';
      readonly deterministic: {
        readonly type: 'rule';
        readonly assertion: SerializedRuleAssertion;
      };
      readonly llm: SerializedLlmDefinition & {
        readonly enabled: boolean;
        readonly only_when?: readonly string[];
      };
    };

interface SerializedRuleAssertion {
  readonly type: string;
  readonly target?: string;
  readonly expected?: unknown;
}

interface SerializedLlmDefinition {
  readonly question: string;
  readonly allowed_results: readonly EvaluationResult[];
  readonly pass_conditions?: readonly string[];
  readonly fail_examples?: readonly string[];
}
