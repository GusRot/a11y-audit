import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { AxeResults } from 'axe-core';
import { describe, expect, it } from 'vitest';

import {
  convertAxeViolationsToFindings,
  convertDomRuleViolationsToFindings,
  classifyAxeNodeOwnership,
  deduplicateFindings,
  groupFindingsByCause,
} from '../../src/audit/index.js';
import type { EvidenceRecord } from '../../src/evidence/index.js';
import { parseProtocolYaml } from '../../src/protocol/index.js';

const protocolPath = fileURLToPath(
  new URL('../../protocols/ecommerce-desktop.yaml', import.meta.url),
);
const protocol = parseProtocolYaml(readFileSync(protocolPath, 'utf8'), {
  environment: { AUDIT_BASE_URL: 'https://shop.example/' },
});
const test = protocol.tests[0]!;
const evidence: EvidenceRecord = {
  schemaVersion: '0.1',
  id: 'evidence_axe',
  kind: 'axe_results',
  source: { type: 'axe', tool: 'axe-core', version: '4.13.0' },
  capturedAt: '2026-08-22T12:00:00.000Z',
  runId: 'run_1',
  testId: test.id,
  page: {
    id: 'page_homepage',
    url: 'https://shop.example/',
    journeyStage: 'homepage',
  },
  action: { sequence: 2, type: 'run_axe' },
  artifacts: [
    {
      id: 'artifact_axe',
      kind: 'json',
      path: 'tests/example/evidence_axe.axe.json',
      mediaType: 'application/json',
    },
  ],
  redaction: { status: 'not_required' },
};

describe('convertAxeViolationsToFindings', () => {
  it('normalizes every node, provenance, impact and technical guidance', () => {
    const findings = convertAxeViolationsToFindings({
      protocol,
      test,
      evidence,
      results: axeResults(),
      createId: () => 'finding_axe_rule',
    });

    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      id: 'finding_axe_rule',
      technicalImpact: 'serious',
      finalPriority: 'high',
      journeyImpact: 'none',
      status: 'confirmed_automated',
      confidence: 1,
      component: { name: 'button-name', selector: '#checkout' },
      evidenceIds: ['evidence_axe'],
      detectors: [{ type: 'axe', name: 'axe-core', version: '4.13.0' }],
      ownership: { type: 'unknown' },
      scientificProvenance: {
        category: test.category,
        empiricalPriority: test.researchPriority,
        wcagCriteria: ['4.1.2'],
      },
    });
    expect(findings[0]!.occurrences).toHaveLength(2);
    expect(findings[0]!.occurrences?.[0]).toMatchObject({
      selector: '#checkout',
      impact: 'serious',
    });
    expect(findings[0]!.occurrences?.[0]?.html).toContain('[REDACTED]');
    expect(findings[0]!.occurrences?.[0]?.failureSummary).toContain(
      '[REDACTED]',
    );
    expect(findings[0]!.recommendation).toContain(
      'https://dequeuniversity.com/rules/axe/4.13/button-name',
    );
  });

  it('derives contrast category and criterion from axe rule tags', () => {
    const results = axeResults();
    const violation = results.violations[0]!;
    violation.id = 'color-contrast';
    violation.tags = ['cat.color', 'wcag2aa', 'wcag143'];

    const [finding] = convertAxeViolationsToFindings({
      protocol,
      test,
      evidence,
      results,
      createId: () => 'finding_color_contrast',
    });

    expect(finding?.scientificProvenance).toMatchObject({
      category: 'color_contrast',
      wcagCriteria: ['1.4.3'],
      empiricalPriority: test.researchPriority,
    });
  });

  it('preserves the stylesheet and media query for orientation locks', () => {
    const results = axeResults();
    const violation = results.violations[0]!;
    violation.id = 'css-orientation-lock';
    violation.help = 'CSS Media queries must not lock display orientation';
    violation.nodes[0]!.failureSummary =
      'CSS Orientation lock is applied.\n  Observed orientation media queries: /assets/layout.css — @media (orientation: landscape)';

    const [finding] = convertAxeViolationsToFindings({
      protocol,
      test,
      evidence,
      results,
      createId: () => 'finding_orientation_lock',
    });

    expect(finding?.observed).toContain('/assets/layout.css');
    expect(finding?.observed).toContain('@media (orientation: landscape)');
  });

  it('uses a documented conservative fallback when axe omits impact', () => {
    const results = axeResults();
    results.violations[0]!.impact = null;

    const [finding] = convertAxeViolationsToFindings({
      protocol,
      test,
      evidence,
      results,
      createId: () => 'finding_unknown_impact',
    });

    expect(finding).toMatchObject({
      technicalImpact: 'moderate',
      finalPriority: 'medium',
    });
  });

  it('separates cross-origin iframe occurrences from unknown ownership', () => {
    const findings = convertAxeViolationsToFindings({
      protocol,
      test,
      evidence,
      results: axeResults(),
      ownershipContexts: [
        {
          selector: 'iframe',
          origin: 'https://vendor.example',
          relation: 'third_party',
        },
      ],
      createId: (() => {
        let sequence = 0;
        return () => `finding_owner_${++sequence}`;
      })(),
    });

    expect(findings).toHaveLength(2);
    expect(findings.map((finding) => finding.ownership)).toEqual([
      { type: 'unknown' },
      {
        type: 'third_party',
        detail: 'Cross-origin iframe: https://vendor.example',
      },
    ]);
  });
});

describe('classifyAxeNodeOwnership', () => {
  it('classifies only iframe targets backed by collected origin evidence', () => {
    const nodes = axeResults().violations[0]!.nodes;
    const contexts = [
      {
        selector: 'iframe',
        origin: 'https://shop.example',
        relation: 'first_party' as const,
      },
    ];

    expect(classifyAxeNodeOwnership(nodes[0]!, contexts)).toEqual({
      type: 'unknown',
    });
    expect(classifyAxeNodeOwnership(nodes[1]!, contexts)).toEqual({
      type: 'first_party',
      detail: 'Same-origin iframe: https://shop.example',
    });
  });
});

describe('deduplicateFindings', () => {
  it('groups the same axe rule without losing pages, evidence or source IDs', () => {
    const secondEvidence: EvidenceRecord = {
      ...evidence,
      id: 'evidence_axe_product',
      page: {
        id: 'page_product',
        url: 'https://shop.example/product/1',
        journeyStage: 'product_detail',
      },
    };
    const first = convertAxeViolationsToFindings({
      protocol,
      test,
      evidence,
      results: axeResults(),
      createId: () => 'finding_first',
    })[0]!;
    const second = convertAxeViolationsToFindings({
      protocol,
      test,
      evidence: secondEvidence,
      results: axeResults(),
      createId: () => 'finding_second',
    })[0]!;
    const thirdEvidence: EvidenceRecord = {
      ...evidence,
      id: 'evidence_axe_cart',
      page: {
        id: 'page_cart',
        url: 'https://shop.example/cart',
        journeyStage: 'cart',
      },
    };
    const third = convertAxeViolationsToFindings({
      protocol,
      test,
      evidence: thirdEvidence,
      results: axeResults(),
      createId: () => 'finding_third',
    })[0]!;

    const deduplicated = deduplicateFindings([first, second, third]);

    expect(deduplicated).toHaveLength(1);
    expect(deduplicated[0]).toMatchObject({
      id: 'finding_first',
      sourceFindingIds: ['finding_first', 'finding_second', 'finding_third'],
      evidenceIds: [
        'evidence_axe',
        'evidence_axe_product',
        'evidence_axe_cart',
      ],
    });
    expect(
      new Set(deduplicated[0]!.occurrences?.map((item) => item.page?.url)),
    ).toEqual(
      new Set([
        'https://shop.example/',
        'https://shop.example/product/1',
        'https://shop.example/cart',
      ]),
    );
    expect(deduplicated[0]!.occurrences).toHaveLength(6);
    expect(deduplicated[0]!.observed).toContain('6 elements');
    expect(deduplicated[0]!.observed).toContain(
      'Observed across 3 page states',
    );
    expect(deduplicated[0]!.observed.match(/Observed across/g)).toHaveLength(1);
    expect(deduplicated[0]!.observed).not.toMatch(/element occurrence\(s\)/);
    expect(deduplicated[0]!.recommendation).toBe(first.recommendation);
  });

  it('does not heuristically group findings from other detector types', () => {
    const automatic = convertAxeViolationsToFindings({
      protocol,
      test,
      evidence,
      results: axeResults(),
      createId: () => 'finding_automatic',
    })[0]!;
    const behavioral = {
      ...automatic,
      id: 'finding_behavioral',
      status: 'confirmed_behavioral' as const,
      detectors: [{ type: 'human' as const, name: 'reviewer' }],
    };

    expect(deduplicateFindings([automatic, behavioral])).toHaveLength(2);
  });

  it('groups deterministic rule findings only when their causal signature matches', () => {
    const first = convertAxeViolationsToFindings({
      protocol,
      test,
      evidence,
      results: axeResults(),
      createId: () => 'finding_rule_first',
    })[0]!;
    const detector = [
      {
        type: 'deterministic_rule' as const,
        name: 'semantic-name-rule',
        version: '0.1.0',
      },
    ];
    const matchingFirst = { ...first, detectors: detector };
    const second = {
      ...matchingFirst,
      id: 'finding_rule_second',
      evidenceIds: ['evidence_rule_second'],
      journeyImpact: 'major' as const,
    };

    const grouped = groupFindingsByCause([matchingFirst, second]);

    expect(grouped).toHaveLength(1);
    expect(grouped[0]).toMatchObject({
      id: 'finding_rule_first',
      journeyImpact: 'major',
      sourceFindingIds: ['finding_rule_first', 'finding_rule_second'],
      evidenceIds: ['evidence_axe', 'evidence_rule_second'],
    });
  });
});

describe('convertDomRuleViolationsToFindings', () => {
  it('creates a traceable deterministic finding for applicable WCAG rules', () => {
    const findings = convertDomRuleViolationsToFindings({
      protocol,
      test,
      evidence: { ...evidence, source: { type: 'deterministic_rule' } },
      createId: () => 'finding_dom_rule',
      results: {
        engine: { name: 'a11y-audit-dom-rules', version: '0.1.0' },
        url: evidence.page.url,
        violations: [
          {
            id: 'aria-controls-reference-exists',
            title: 'ARIA controls references must exist',
            description: 'The controlled element must exist.',
            impact: 'serious',
            wcag: ['4.1.2'],
            recommendation: 'Correct the missing reference.',
            nodes: [
              {
                selector: '#menu',
                html: '<button data-email="buyer@example.com"></button>',
                failureSummary: 'Missing panel for buyer@example.com',
              },
            ],
          },
        ],
      },
    });

    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      id: 'finding_dom_rule',
      status: 'confirmed_automated',
      detectors: [
        {
          type: 'deterministic_rule',
          name: 'a11y-audit-dom-rules',
          version: '0.1.0',
        },
      ],
      evidenceIds: ['evidence_axe'],
      scientificProvenance: {
        category: 'semantic_labeling',
        wcagCriteria: ['4.1.2'],
      },
      observed:
        '1 element at #menu declared an ARIA ID reference, but one or more referenced IDs were absent.',
    });
    expect(findings[0]!.occurrences?.[0]?.html).toContain('[REDACTED]');
    expect(findings[0]!.occurrences?.[0]?.failureSummary).toContain(
      '[REDACTED]',
    );
  });
});

function axeResults(): AxeResults {
  return {
    testEngine: { name: 'axe-core', version: '4.13.0' },
    testRunner: { name: 'axe' },
    testEnvironment: {
      userAgent: 'test',
      windowWidth: 1280,
      windowHeight: 720,
      orientationAngle: 0,
      orientationType: 'landscape-primary',
    },
    timestamp: '2026-08-22T12:00:00.000Z',
    url: 'https://shop.example/',
    toolOptions: {},
    passes: [],
    incomplete: [],
    inapplicable: [],
    violations: [
      {
        id: 'button-name',
        impact: 'serious',
        tags: ['wcag2a', 'wcag412'],
        description: 'Ensure buttons have discernible text',
        help: 'Buttons must have discernible text',
        helpUrl: 'https://dequeuniversity.com/rules/axe/4.13/button-name',
        nodes: [
          {
            any: [],
            all: [],
            none: [],
            impact: 'serious',
            target: ['#checkout'],
            html: '<button data-email="buyer@example.com"></button>',
            failureSummary: 'Contact buyer@example.com to fix this node',
          },
          {
            any: [],
            all: [],
            none: [],
            impact: 'serious',
            target: ['iframe', '#pay'],
            html: '<button></button>',
            failureSummary: 'Fix the button label',
          },
        ],
      },
    ],
  };
}
