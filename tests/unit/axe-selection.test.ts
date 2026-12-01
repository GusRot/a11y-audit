import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  applyAxeRuleSelection,
  AxeSelectionError,
  createAxeRuleSelection,
} from '../../src/audit/index.js';
import {
  parseProtocolYaml,
  type AuditTestDefinition,
  type RunAxeAction,
} from '../../src/protocol/index.js';

const protocolPath = fileURLToPath(
  new URL('../../protocols/ecommerce-desktop.yaml', import.meta.url),
);
const protocol = parseProtocolYaml(readFileSync(protocolPath, 'utf8'), {
  environment: { AUDIT_BASE_URL: 'https://store.example/' },
});
const baseTest = protocol.tests[0]!;

describe('axe WCAG rule selection', () => {
  it('always includes the WCAG 2.1 A/AA baseline', () => {
    const selection = createAxeRuleSelection(
      protocol.standard,
      baseTest,
      axeAction(),
    );

    expect(selection.requiredTags).toEqual([
      'wcag21a',
      'wcag21aa',
      'wcag2a',
      'wcag2aa',
    ]);
    expect(selection.effectiveRules).toContain('image-alt');
    expect(selection.effectiveRules).toContain('color-contrast');
    expect(selection.effectiveRules).not.toContain('color-contrast-enhanced');
  });

  it('adds a scoped AAA exception only to the matching category and criterion', () => {
    const test: AuditTestDefinition = {
      ...baseTest,
      category: 'color_contrast',
      wcag: ['1.4.6'],
    };
    const selection = createAxeRuleSelection(
      protocol.standard,
      test,
      axeAction(),
    );

    expect(selection.exceptionCriteria).toEqual(['1.4.6']);
    expect(selection.requiredTags).toContain('wcag146');
    expect(selection.effectiveRules).toContain('color-contrast-enhanced');
  });

  it('unions requested tags and rules without reducing the baseline', () => {
    const action = axeAction({
      tags: ['best-practice'],
      rules: ['region'],
      excludedTargets: ['#third-party-widget'],
    });
    const selection = createAxeRuleSelection(
      protocol.standard,
      baseTest,
      action,
    );
    const executable = applyAxeRuleSelection(action, selection);

    expect(selection.effectiveRules).toContain('image-alt');
    expect(selection.effectiveRules).toContain('region');
    expect(executable).toMatchObject({
      type: 'run_axe',
      risk: 'safe',
      rules: selection.effectiveRules,
      excludedTargets: ['#third-party-widget'],
    });
    expect(executable.tags).toBeUndefined();
  });

  it.each([
    axeAction({ tags: ['unknown-wcag-tag'] }),
    axeAction({ rules: ['unknown-axe-rule'] }),
  ])('rejects unknown filters instead of excluding silently', (action) => {
    expect(() =>
      createAxeRuleSelection(protocol.standard, baseTest, action),
    ).toThrowError(AxeSelectionError);
  });
});

function axeAction(overrides: Partial<RunAxeAction> = {}): RunAxeAction {
  return { type: 'run_axe', risk: 'safe', ...overrides };
}
