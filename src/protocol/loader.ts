import { readFile } from 'node:fs/promises';

import { Ajv2020 } from 'ajv/dist/2020.js';
import { parse, YAMLParseError } from 'yaml';

import protocolSchema from './protocol.schema.json' with { type: 'json' };
import { ProtocolError } from './errors.js';
import { formatAjvValidationErrors } from '../contracts/validation.js';
import {
  assertProtocolRiskPolicy,
  type ActionRiskPolicy,
} from './risk-policy.js';
import type {
  SerializedBrowserAction,
  SerializedEvaluatorDefinition,
  SerializedJourneyInput,
  SerializedProtocolDefinition,
  SerializedRunAxeAction,
} from './serialized-types.js';
import {
  PROTOCOL_SCHEMA_VERSION,
  type BrowserActionDefinition,
  type EvaluatorDefinition,
  type JourneyInput,
  type ProtocolDefinition,
} from './types.js';

export const DEFAULT_ALLOWED_ENVIRONMENT_VARIABLES = [
  'AUDIT_BASE_URL',
  'AUDIT_CATEGORY_URL',
  'AUDIT_PRODUCT_URL',
] as const;

export interface ProtocolLoaderOptions extends ActionRiskPolicy {
  readonly environment?: Readonly<Record<string, string | undefined>>;
  readonly allowedEnvironmentVariables?:
    ReadonlySet<string> | readonly string[];
  readonly sourceName?: string;
}

const ajv = new Ajv2020({ allErrors: true, strict: true });
const validateProtocol =
  ajv.compile<SerializedProtocolDefinition>(protocolSchema);

export async function loadProtocol(
  filePath: string,
  options: Omit<ProtocolLoaderOptions, 'sourceName'> = {},
): Promise<ProtocolDefinition> {
  let yaml: string;

  try {
    yaml = await readFile(filePath, 'utf8');
  } catch (cause) {
    throw new ProtocolError(
      'protocol_read_failed',
      `Unable to read protocol file: ${filePath}`,
      { cause },
    );
  }

  return parseProtocolYaml(yaml, { ...options, sourceName: filePath });
}

export function parseProtocolYaml(
  yaml: string,
  options: ProtocolLoaderOptions = {},
): ProtocolDefinition {
  const sourceName = options.sourceName ?? '<protocol>';
  let serialized: unknown;

  try {
    serialized = parse(yaml);
  } catch (cause) {
    const details =
      cause instanceof YAMLParseError
        ? [{ path: sourceName, message: cause.message }]
        : undefined;

    throw new ProtocolError(
      'protocol_yaml_invalid',
      `Invalid YAML in protocol: ${sourceName}`,
      {
        cause,
        ...(details === undefined ? {} : { details }),
      },
    );
  }

  if (!validateProtocol(serialized)) {
    throw new ProtocolError(
      'protocol_schema_invalid',
      `Protocol does not match the schema: ${sourceName}`,
      { details: formatAjvValidationErrors(validateProtocol.errors ?? []) },
    );
  }

  const protocol = normalizeProtocol(serialized, options);
  assertProtocolRiskPolicy(protocol, options);
  return protocol;
}

function normalizeProtocol(
  serialized: SerializedProtocolDefinition,
  options: ProtocolLoaderOptions,
): ProtocolDefinition {
  const metadata = serialized.protocol;

  return {
    schemaVersion: PROTOCOL_SCHEMA_VERSION,
    metadata: {
      id: metadata.id,
      version: metadata.version,
      name: metadata.name,
      ...(metadata.description === undefined
        ? {}
        : { description: metadata.description }),
    },
    scope: {
      platform: metadata.scope.platform,
      viewport: metadata.scope.viewport,
      domain: metadata.scope.domain,
    },
    standard: {
      name: metadata.standard.name,
      version: metadata.standard.version,
      targetLevel: metadata.standard.target,
      ...(metadata.standard.exceptions === undefined
        ? {}
        : { exceptions: metadata.standard.exceptions }),
    },
    researchBasis: {
      artifact: metadata.research_basis.artifact,
      version: metadata.research_basis.version,
      ...(metadata.research_basis.sample === undefined
        ? {}
        : { sample: metadata.research_basis.sample }),
      ...(metadata.research_basis.note === undefined
        ? {}
        : { note: metadata.research_basis.note }),
    },
    journey: {
      id: serialized.journey.id,
      ...(serialized.journey.name === undefined
        ? {}
        : { name: serialized.journey.name }),
      inputs: resolveJourneyInputs(serialized.journey.inputs, options),
      stages: serialized.journey.stages,
      stopBefore: serialized.journey.stop_before,
    },
    tests: serialized.tests.map((test) => ({
      id: test.id,
      ...(test.name === undefined ? {} : { name: test.name }),
      category: test.category,
      researchPriority: test.research_priority,
      wcag: test.wcag,
      objective: test.objective,
      executor:
        test.executor.type === 'automated'
          ? {
              type: 'automated',
              actions: test.executor.actions.map(normalizeRunAxeAction),
            }
          : {
              type: 'scripted_browser',
              actions: test.executor.actions.map(normalizeBrowserAction),
            },
      evidence: {
        collect: test.evidence.collect,
        ...(test.evidence.screenshot_policy === undefined
          ? {}
          : { screenshotPolicy: test.evidence.screenshot_policy }),
      },
      evaluator: normalizeEvaluator(test.evaluator),
    })),
  };
}

function resolveJourneyInputs(
  inputs: Readonly<Record<string, SerializedJourneyInput>>,
  options: ProtocolLoaderOptions,
): Readonly<Record<string, JourneyInput>> {
  const environment = options.environment ?? process.env;
  const allowed = new Set<string>(DEFAULT_ALLOWED_ENVIRONMENT_VARIABLES);
  for (const variable of options.allowedEnvironmentVariables ?? []) {
    allowed.add(variable);
  }
  const resolved: Record<string, JourneyInput> = {};

  for (const [name, input] of Object.entries(inputs)) {
    if (input.source === 'static') {
      resolved[name] = input;
      continue;
    }

    if (!allowed.has(input.variable)) {
      throw new ProtocolError(
        'protocol_environment_forbidden',
        `Protocol references a forbidden environment variable at journey.inputs.${name}`,
        {
          details: [
            {
              path: `/journey/inputs/${name}/variable`,
              message: `Environment variable ${input.variable} is not allowed`,
            },
          ],
        },
      );
    }

    const value = environment[input.variable];
    if (value === undefined || value.length === 0) {
      if (input.required) {
        throw new ProtocolError(
          'protocol_environment_missing',
          `Required environment variable is missing for journey.inputs.${name}`,
          {
            details: [
              {
                path: `/journey/inputs/${name}`,
                message: `Required environment variable ${input.variable} is not set`,
              },
            ],
          },
        );
      }

      continue;
    }

    resolved[name] = { source: 'static', value };
  }

  return resolved;
}

function normalizeRunAxeAction(action: SerializedRunAxeAction) {
  return {
    type: action.action,
    risk: action.risk,
    ...(action.id === undefined ? {} : { id: action.id }),
    ...(action.tags === undefined ? {} : { tags: action.tags }),
    ...(action.rules === undefined ? {} : { rules: action.rules }),
    ...(action.excluded_targets === undefined
      ? {}
      : { excludedTargets: action.excluded_targets }),
  } as const;
}

function normalizeBrowserAction(
  action: SerializedBrowserAction,
): BrowserActionDefinition {
  const base = {
    risk: action.risk,
    ...(action.id === undefined ? {} : { id: action.id }),
  };

  switch (action.action) {
    case 'goto':
      return {
        ...base,
        type: action.action,
        target: action.target,
        ...(action.wait_until === undefined
          ? {}
          : { waitUntil: action.wait_until }),
      };
    case 'focus':
    case 'click':
      return { ...base, type: action.action, target: action.target };
    case 'capture_dom':
      return {
        ...base,
        type: action.action,
        target: action.target,
        risk: action.risk,
      };
    case 'press':
      return {
        ...base,
        type: action.action,
        key: action.key,
        ...(action.target === undefined ? {} : { target: action.target }),
      };
    case 'press_repeatedly':
      return {
        ...base,
        type: action.action,
        key: action.key,
        max: action.max,
        ...(action.stop_when === undefined
          ? {}
          : { stopWhen: action.stop_when }),
      };
    case 'type':
      return {
        ...base,
        type: action.action,
        target: action.target,
        valueFrom: action.value_from,
      };
    case 'wait':
      return {
        ...base,
        type: action.action,
        milliseconds: action.milliseconds,
      };
    case 'wait_for_selector':
      return {
        ...base,
        type: action.action,
        target: action.target,
        state: action.state,
        ...(action.timeout_ms === undefined
          ? {}
          : { timeoutMs: action.timeout_ms }),
      };
    case 'capture':
      return { ...base, type: action.action, evidence: action.evidence };
    case 'run_axe':
      return normalizeRunAxeAction(action);
    case 'run_dom_rules':
      return { ...base, type: action.action, risk: action.risk };
    case 'capture_focus':
    case 'capture_screen_reader_announcement':
      return { ...base, type: action.action, risk: action.risk };
    case 'capture_accessibility_tree':
      return {
        ...base,
        type: action.action,
        risk: action.risk,
        ...(action.target === undefined ? {} : { target: action.target }),
      };
    case 'take_screenshot':
      return {
        ...base,
        type: action.action,
        risk: action.risk,
        ...(action.target === undefined ? {} : { target: action.target }),
        ...(action.full_page === undefined
          ? {}
          : { fullPage: action.full_page }),
      };
    case 'start_dom_observation':
      return {
        ...base,
        type: action.action,
        risk: action.risk,
        ...(action.target === undefined ? {} : { target: action.target }),
      };
    case 'capture_dom_changes':
      return { ...base, type: action.action, risk: action.risk };
    case 'run_modal_focus_test':
      return {
        ...base,
        type: action.action,
        risk: action.risk,
        trigger: action.trigger,
        modal: action.modal,
        close: action.close,
        maxTabSteps: action.max_tab_steps,
        ...(action.repetitions === undefined
          ? {}
          : { repetitions: action.repetitions }),
      };
    case 'run_keyboard_navigation_test':
      return {
        ...base,
        type: action.action,
        start: action.start,
        navigation: action.navigation,
        requiredTargets: action.required_targets,
        maxTabSteps: action.max_tab_steps,
      };
    case 'run_visible_focus_test':
      return {
        ...base,
        type: action.action,
        risk: action.risk,
        target: action.target,
      };
    case 'run_dynamic_content_test':
      return {
        ...base,
        type: action.action,
        trigger: action.trigger,
        content: action.content,
      };
    case 'select_product_variants':
      return {
        ...base,
        type: action.action,
        ...(action.product_input === undefined
          ? {}
          : { productInput: action.product_input }),
        ...(action.interaction_mode === undefined
          ? {}
          : { interactionMode: action.interaction_mode }),
      };
    case 'run_add_to_cart':
      return {
        ...base,
        type: action.action,
        ...(action.trigger === undefined ? {} : { trigger: action.trigger }),
        ...(action.cart === undefined ? {} : { cart: action.cart }),
        ...(action.feedback === undefined ? {} : { feedback: action.feedback }),
        ...(action.interaction_mode === undefined
          ? {}
          : { interactionMode: action.interaction_mode }),
      };
    case 'run_cart_test':
      return {
        ...base,
        type: action.action,
        risk: action.risk,
        ...(action.product_input === undefined
          ? {}
          : { productInput: action.product_input }),
        ...(action.cart === undefined ? {} : { cart: action.cart }),
        ...(action.checkout === undefined ? {} : { checkout: action.checkout }),
        ...(action.interaction_mode === undefined
          ? {}
          : { interactionMode: action.interaction_mode }),
      };
    case 'run_checkout_start_test':
      return {
        ...base,
        type: action.action,
        risk: action.risk,
        ...(action.checkout === undefined ? {} : { checkout: action.checkout }),
        ...(action.content === undefined ? {} : { content: action.content }),
        ...(action.interaction_mode === undefined
          ? {}
          : { interactionMode: action.interaction_mode }),
      };
    case 'run_transactional_components_test':
      return {
        ...base,
        type: action.action,
        risk: action.risk,
        ...(action.max_components === undefined
          ? {}
          : { maxComponents: action.max_components }),
      };
  }
}

function normalizeEvaluator(
  evaluator: SerializedEvaluatorDefinition,
): EvaluatorDefinition {
  if (evaluator.type === 'rule') {
    return evaluator;
  }

  if (evaluator.type === 'llm') {
    return {
      type: evaluator.type,
      question: evaluator.question,
      allowedResults: evaluator.allowed_results,
      ...(evaluator.pass_conditions === undefined
        ? {}
        : { passConditions: evaluator.pass_conditions }),
      ...(evaluator.fail_examples === undefined
        ? {}
        : { failExamples: evaluator.fail_examples }),
    };
  }

  return {
    type: evaluator.type,
    deterministic: evaluator.deterministic,
    llm: {
      enabled: evaluator.llm.enabled,
      question: evaluator.llm.question,
      allowedResults: evaluator.llm.allowed_results,
      ...(evaluator.llm.only_when === undefined
        ? {}
        : { onlyWhen: evaluator.llm.only_when }),
      ...(evaluator.llm.pass_conditions === undefined
        ? {}
        : { passConditions: evaluator.llm.pass_conditions }),
      ...(evaluator.llm.fail_examples === undefined
        ? {}
        : { failExamples: evaluator.llm.fail_examples }),
    },
  };
}
