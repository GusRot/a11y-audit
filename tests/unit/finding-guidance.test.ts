import { describe, expect, it } from 'vitest';

import {
  assertActionableGuidance,
  formatCount,
  resolveFindingGuidance,
} from '../../src/findings/index.js';

describe('finding guidance resolver', () => {
  it.each([
    {
      ruleId: 'image-alt',
      title: 'Images must have alternative text',
      description: 'Ensures images have alternative text',
      selector: '.logo',
      expectedPhrase: 'Informative images',
      recommendationPhrase: 'alt attribute',
    },
    {
      ruleId: 'listitem',
      title: 'List items must be contained in a list',
      description: 'Ensures li elements are used semantically',
      selector: '.login-item',
      expectedPhrase: 'semantic list container',
      recommendationPhrase: 'ul or ol',
    },
    {
      ruleId: 'list',
      title: 'Lists must contain valid direct children',
      description: 'A list directly contains a nested list',
      selector: '.product-description > ul',
      expectedPhrase: 'direct children',
      recommendationPhrase: 'nested ul or ol inside the li',
    },
    {
      ruleId: 'nested-interactive',
      title: 'Interactive controls must not be nested',
      description: 'Ensures controls do not contain focusable descendants',
      selector: '[role="tab"]',
      expectedPhrase: 'single operable target',
      recommendationPhrase: 'one element owns the interactive role',
    },
    {
      ruleId: 'duplicate-landmark-name',
      title: 'Repeated landmarks must have distinct names',
      description: 'Repeated regions include an unnamed instance',
      selector: 'footer [role="region"]',
      expectedPhrase: 'distinct accessible name',
      recommendationPhrase: 'remove role="region"',
    },
  ])(
    'creates actionable family guidance for $ruleId',
    ({
      ruleId,
      title,
      description,
      selector,
      expectedPhrase,
      recommendationPhrase,
    }) => {
      const guidance = resolveFindingGuidance({
        detector: 'axe',
        ruleId,
        title,
        description,
        category: 'semantic_labeling',
        wcag: ['1.3.1'],
        occurrenceCount: 1,
        selector,
        failureSummaries: ['Fix the recorded element.'],
      });

      expect(() => assertActionableGuidance(guidance)).not.toThrow();
      expect(guidance.expected).toContain(expectedPhrase);
      expect(guidance.observed).toContain(selector);
      expect(guidance.recommendation).toContain(recommendationPhrase);
      expect(guidance.recommendation).toContain('Verification:');
      expect(JSON.stringify(guidance)).not.toMatch(
        /element\(s\)|occurrence\(s\)/,
      );
    },
  );

  it('names the actual repeated landmark role in its recommendation', () => {
    const guidance = resolveFindingGuidance({
      detector: 'dom',
      ruleId: 'duplicate-landmark-name-navigation',
      title: 'Repeated navigation landmarks must have distinct names',
      description: 'Repeated navigation landmarks include an unnamed instance',
      category: 'semantic_labeling',
      wcag: ['1.3.1'],
      occurrenceCount: 2,
      selector: 'nav',
      failureSummaries: ['Duplicate navigation landmark has no unique label.'],
    });

    expect(guidance.recommendation).toContain('remove role="navigation"');
  });

  it('directs grouped contrast findings to every recorded occurrence', () => {
    const guidance = resolveFindingGuidance({
      detector: 'axe',
      ruleId: 'color-contrast',
      title: 'Elements must meet contrast thresholds',
      description: 'Foreground and background contrast is insufficient',
      category: 'color_contrast',
      wcag: ['1.4.3'],
      occurrenceCount: 7,
      selector: '.first-affected-control',
    });

    expect(guidance.recommendation).toContain('every recorded occurrence');
    expect(guidance.recommendation).toContain('occurrence list');
  });

  it('extracts the ARIA attribute and missing IDs from detector evidence', () => {
    const guidance = resolveFindingGuidance({
      detector: 'dom',
      ruleId: 'aria-controls-reference-exists',
      title: 'ARIA controls references must exist',
      description: 'ARIA controls must resolve',
      category: 'semantic_labeling',
      wcag: ['4.1.2'],
      occurrenceCount: 1,
      selector: '.menu-button',
      html: '<button aria-controls="menu-panel"></button>',
      failureSummaries: ['aria-controls references missing ID(s): menu-panel'],
      detectorRecommendation: 'Correct or remove the reference.',
    });

    expect(guidance.specificity).toBe('contextual');
    expect(guidance.observed).toContain('aria-controls="menu-panel"');
    expect(guidance.observed).toContain('missing IDs: menu-panel');
  });

  it('keeps distinct accessible-name rules actionable and rule-specific', () => {
    const cases = [
      ['button-name', 'button semantics', 'icon-only button'],
      ['link-name', 'link semantics', 'descriptive link text'],
      ['select-name', 'select control', 'label[for]'],
      ['aria-command-name', 'ARIA command role', 'native button or link'],
      [
        'role-control-name',
        'interactive ARIA role',
        'required keyboard behavior',
      ],
      [
        'label-content-name-mismatch',
        'omitted or contradicted its visible label',
        'contains the visible control text',
      ],
    ] as const;
    const recommendations: string[] = [];

    for (const [ruleId, observedPhrase, recommendationPhrase] of cases) {
      const guidance = resolveFindingGuidance({
        detector: ruleId === 'role-control-name' ? 'dom' : 'axe',
        ruleId,
        title: `${ruleId} accessible name failure`,
        description: 'The recorded control did not expose the required name.',
        category: 'semantic_labeling',
        wcag: ['4.1.2'],
        occurrenceCount: 1,
        selector: `#${ruleId}`,
        failureSummaries: ['The computed name was empty or inconsistent.'],
      });

      expect(guidance.specificity).toBe('contextual');
      expect(guidance.observed).toContain(observedPhrase);
      expect(guidance.recommendation).toContain(recommendationPhrase);
      expect(guidance.recommendation).toContain('Verification:');
      expect(() => assertActionableGuidance(guidance)).not.toThrow();
      recommendations.push(guidance.recommendation);
    }

    expect(new Set(recommendations).size).toBe(cases.length);
  });

  it('retains a family fallback for an unknown accessible-name rule', () => {
    const guidance = resolveFindingGuidance({
      detector: 'axe',
      ruleId: 'future-control-name',
      title: 'Control must have an accessible name',
      description: 'Future accessible-name rule.',
      category: 'semantic_labeling',
      wcag: ['4.1.2'],
      occurrenceCount: 1,
      selector: '#future-control',
    });

    expect(guidance.specificity).toBe('family');
    expect(guidance.recommendation).toContain('visible native label');
  });

  it('uses correct singular and plural forms', () => {
    expect(formatCount(1, 'occurrence', 'occurrences')).toBe('1 occurrence');
    expect(formatCount(2, 'occurrence', 'occurrences')).toBe('2 occurrences');
  });
});
