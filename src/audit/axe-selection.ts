import axe from 'axe-core';

import type {
  AccessibilityStandard,
  AuditTestDefinition,
  RunAxeAction,
  ProtocolDefinition,
} from '../protocol/types.js';

export interface AxeRuleSelection {
  readonly standardVersion: AccessibilityStandard['version'];
  readonly targetLevel: AccessibilityStandard['targetLevel'];
  readonly requiredTags: readonly string[];
  readonly exceptionCriteria: readonly string[];
  readonly requestedTags: readonly string[];
  readonly requestedRules: readonly string[];
  readonly effectiveRules: readonly string[];
  readonly excludedTargets: readonly string[];
}

export class AxeSelectionError extends Error {
  readonly code = 'axe_selection_invalid';

  constructor(message: string) {
    super(message);
    this.name = 'AxeSelectionError';
  }
}

const WCAG_21_AA_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] as const;
const axeRules = axe.getRules();
const knownRules = new Set(axeRules.map((rule) => rule.ruleId));
const knownTags = new Set(axeRules.flatMap((rule) => rule.tags));

export function createAxeRuleSelection(
  standard: AccessibilityStandard,
  test: AuditTestDefinition,
  action: RunAxeAction,
): AxeRuleSelection {
  if (
    standard.name !== 'WCAG' ||
    standard.version !== '2.1' ||
    standard.targetLevel !== 'AA'
  ) {
    throw new AxeSelectionError('Only the WCAG 2.1 AA baseline is supported');
  }

  const exceptionCriteria = (standard.exceptions ?? [])
    .filter(
      (exception) =>
        exception.scope === test.category &&
        test.wcag.includes(exception.criterion),
    )
    .map((exception) => exception.criterion);
  const exceptionTags = exceptionCriteria.map(criterionTag);
  const requestedTags = [...(action.tags ?? [])];
  const requestedRules = [...(action.rules ?? [])];
  assertKnownValues('tag', [...exceptionTags, ...requestedTags], knownTags);
  assertKnownValues('rule', requestedRules, knownRules);

  const requiredTags = uniqueSorted([...WCAG_21_AA_TAGS, ...exceptionTags]);
  const allTags = new Set([...requiredTags, ...requestedTags]);
  const effectiveRules = uniqueSorted([
    ...axeRules
      .filter((rule) => rule.tags.some((tag) => allTags.has(tag)))
      .map((rule) => rule.ruleId),
    ...requestedRules,
  ]);
  if (effectiveRules.length === 0) {
    throw new AxeSelectionError('WCAG selection produced no axe rules');
  }

  return {
    standardVersion: standard.version,
    targetLevel: standard.targetLevel,
    requiredTags,
    exceptionCriteria: uniqueSorted(exceptionCriteria),
    requestedTags: uniqueSorted(requestedTags),
    requestedRules: uniqueSorted(requestedRules),
    effectiveRules,
    excludedTargets: [...(action.excludedTargets ?? [])],
  };
}

export function assertProtocolAxeSelections(
  protocol: ProtocolDefinition,
): void {
  for (const test of protocol.tests) {
    for (const action of test.executor.actions) {
      if (action.type === 'run_axe') {
        createAxeRuleSelection(protocol.standard, test, action);
      }
    }
  }
}

export function applyAxeRuleSelection(
  action: RunAxeAction,
  selection: AxeRuleSelection,
): RunAxeAction {
  return {
    type: 'run_axe',
    risk: 'safe',
    ...(action.id === undefined ? {} : { id: action.id }),
    rules: selection.effectiveRules,
    ...(action.excludedTargets === undefined
      ? {}
      : { excludedTargets: action.excludedTargets }),
  };
}

function criterionTag(criterion: string): string {
  return `wcag${criterion.replaceAll('.', '')}`;
}

function assertKnownValues(
  kind: 'tag' | 'rule',
  values: readonly string[],
  known: ReadonlySet<string>,
): void {
  const unknown = values.find((value) => !known.has(value));
  if (unknown !== undefined) {
    throw new AxeSelectionError(`Unknown axe ${kind} ${unknown}`);
  }
}

function uniqueSorted(values: readonly string[]): readonly string[] {
  return [...new Set(values)].sort();
}
