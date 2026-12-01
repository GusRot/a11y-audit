import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';
import { AxeBuilder } from '@axe-core/playwright';
import { chromium } from 'playwright';

import {
  createHtmlReport,
  createJsonReport,
  createMarkdownReport,
  createSarifReport,
  persistHtmlReport,
  persistMarkdownReport,
  persistSarifReport,
} from '../../src/report/index.js';
import type { EvidenceRecord } from '../../src/evidence/index.js';
import type {
  FinalPriority,
  FindingRecord,
  JourneyImpact,
  TechnicalImpact,
} from '../../src/findings/index.js';
import type { SerializedRunManifest } from '../../src/run/index.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('Markdown report', () => {
  it('renders an empty validated report without claiming conformance', () => {
    const markdown = createMarkdownReport(
      createJsonReport(manifest(), {
        id: 'run_markdown',
        evidence: [],
        findings: [],
      }),
    );

    expect(markdown).toContain('# Accessibility audit report');
    expect(markdown).toContain('No findings were produced');
    expect(markdown).toContain('does not certify accessibility');
  });

  it('groups backlog items by priority with traceable relative evidence links', () => {
    const report = reportWithFindings();
    const markdown = createMarkdownReport(report);

    expect(report.summary).toMatchObject({
      pages: [{ id: 'page_cart', journey_stage: 'cart' }],
      findings: {
        total: 2,
        by_priority: { critical: 1, high: 1, medium: 0, low: 0 },
        by_status: { confirmed_behavioral: 2 },
        by_category: { focus_visible: 2 },
      },
    });
    expect(markdown).toContain('## Execution summary');
    expect(markdown).toContain('- focus\\_visible: 2');
    expect(markdown).toContain('- Excluded rules: legacy-rule');
    expect(markdown).toContain('- Out-of-scope areas: mobile viewport');
    expect(markdown).toContain('not an accessibility certification');
    expect(markdown).toContain('does not replace testing with disabled users');
    expect(markdown).toContain('must not be generalized');
    expect(markdown.indexOf('## Critical (1)')).toBeLessThan(
      markdown.indexOf('## High (1)'),
    );
    expect(markdown).toContain('### Broken \\[button\\]');
    expect(markdown).not.toContain('\n## injected');
    expect(markdown).toContain('#### Reproduction');
    expect(markdown).toContain(
      '[evidence\\_focus](<evidence/evidence_focus.json>)',
    );
    expect(markdown).toContain(
      '[artifact\\_focus](<evidence/evidence_focus/focus.json>)',
    );
  });

  it('persists report.md atomically with owner-only permissions', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'a11y-markdown-report-'));
    temporaryDirectories.push(directory);
    const markdown = createMarkdownReport(
      createJsonReport(manifest(), {
        id: 'run_markdown',
        evidence: [],
        findings: [],
      }),
    );

    const path = await persistMarkdownReport(join(directory, 'run'), markdown);

    expect(path).toBe(join(directory, 'run', 'report.md'));
    expect(await readFile(path, 'utf8')).toBe(markdown);
    expect((await stat(path)).mode & 0o777).toBe(0o600);
  });
});

describe('SARIF report', () => {
  it('projects validated findings without creating new conclusions', () => {
    const sarif = createSarifReport(reportWithFindings());

    expect(sarif).toMatchObject({
      version: '2.1.0',
      runs: [
        {
          tool: {
            driver: {
              name: 'a11y-audit',
              rules: [{ id: 'finding_high' }, { id: 'finding_critical' }],
            },
          },
          automationDetails: { id: 'run_markdown' },
          results: [
            {
              ruleId: 'finding_high',
              ruleIndex: 0,
              level: 'error',
              kind: 'fail',
              locations: [
                {
                  physicalLocation: {
                    artifactLocation: {
                      uri: 'https://shop.example/cart',
                    },
                  },
                  logicalLocations: [{ name: '#checkout', kind: 'element' }],
                },
              ],
              partialFingerprints: {
                'a11yAuditFindingId/v1': 'finding_high',
              },
              properties: {
                status: 'confirmed_behavioral',
                finalPriority: 'high',
                evidenceIds: ['evidence_focus'],
                wcagCriteria: ['2.4.7'],
              },
            },
            { ruleId: 'finding_critical', level: 'error', kind: 'fail' },
          ],
        },
      ],
    });
  });

  it('persists report.sarif atomically with owner-only permissions', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'a11y-sarif-report-'));
    temporaryDirectories.push(directory);
    const sarif = createSarifReport(reportWithFindings());

    const path = await persistSarifReport(join(directory, 'run'), sarif);

    expect(path).toBe(join(directory, 'run', 'report.sarif'));
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(sarif);
    expect((await stat(path)).mode & 0o777).toBe(0o600);
  });

  it('excludes coverage blockers from developer-facing SARIF results', () => {
    const base = reportWithFindings();
    const blocked = {
      ...base.findings[0]!,
      status: 'environment_blocked' as const,
      final_priority: 'low' as const,
    };
    const report = { ...base, findings: [blocked, base.findings[1]!] };

    const sarif = createSarifReport(report);

    expect(sarif.runs[0]?.results.map((result) => result.ruleId)).toEqual([
      'finding_critical',
    ]);
    expect(sarif.runs[0]?.tool.driver.rules.map((rule) => rule.id)).toEqual([
      'finding_critical',
    ]);
  });
});

describe('HTML report', () => {
  it('keeps the overall score and renders a collapsed per-page breakdown from existing evidence', () => {
    const report = reportWithPageScores();
    const before = JSON.stringify(report);
    const html = createHtmlReport(report);

    expect(html).toContain('<p class="score-value">80 / 100</p>');
    expect(html).toContain('<details class="page-score-details">');
    expect(html).toContain('View scores by page (5 observed states)');
    expect(html).toContain('<td>75 / 100</td>');
    expect(html).toContain('<td>100 / 100</td>');
    expect(html.match(/<td>Not available/g)).toHaveLength(3);
    expect(html).toContain('No scored axe results.');
    expect(html).toContain('No conclusive checks.');
    expect(html).toContain(
      '1 axe evidence record excluded: scoring metadata unavailable.',
    );
    expect(html).toContain('not an average of these scores');
    expect(html).not.toContain('<script');
    expect(JSON.stringify(report)).toBe(before);

    const { accessibility_score: score, ...legacySummary } = report.summary;
    expect(score).toMatchObject({ value: 80, missing_result_evidence: 1 });
    expect(createHtmlReport({ ...report, summary: legacySummary })).toContain(
      '<p class="score-value">80 / 100</p>',
    );
  });

  it('renders empty and legacy reports without a presumed page score', () => {
    const empty = createHtmlReport(
      createJsonReport(manifest(), {
        id: 'run_markdown',
        evidence: [],
        findings: [],
      }),
    );
    expect(empty).toContain('View scores by page (0 observed states)');
    expect(empty).not.toContain('<table class="page-score-table">');
    const legacy = createHtmlReport(reportWithFindings());
    expect(legacy).toContain('View scores by page (1 observed state)');
    expect(legacy).toContain('<td>Not available');
    expect(legacy).not.toContain('<td>100 / 100');
  });

  it('escapes page-score labels and rejects unsafe page links', () => {
    const report = reportWithFindings();
    const html = createHtmlReport({
      ...report,
      evidence: report.evidence.map((item) => ({
        ...item,
        page: {
          ...item.page,
          url: 'javascript:alert(1)',
          state: '<img src=x onerror="alert(1)">',
        },
      })),
    });
    expect(html).toContain(
      'cart / &lt;img src=x onerror=&quot;alert(1)&quot;&gt;',
    );
    expect(html).not.toContain('<img src=x');
    expect(html).not.toMatch(/href="javascript:/i);
  });

  it.skipIf(!existsSync(chromium.executablePath()))(
    'opens and closes page scores independently by mouse and keyboard, with accessible responsive details',
    async () => {
      const browser = await chromium.launch({ headless: true });
      try {
        const context = await browser.newContext();
        const page = await context.newPage();
        await page.setContent(createHtmlReport(reportWithPageScores()));
        const details = page.locator('.page-score-details');
        const summary = details.locator(':scope > summary');
        const table = details.getByRole('table');
        expect(await table.isVisible()).toBe(false);
        await summary.click();
        expect(await table.isVisible()).toBe(true);
        const rows = table.locator('tbody tr');
        expect(await rows.count()).toBe(5);
        expect(await rows.nth(0).locator('td').allTextContents()).toEqual([
          '100 / 100',
          '1',
          '0',
          '0',
          '0',
        ]);
        expect(await rows.nth(1).locator('td').allTextContents()).toEqual([
          '75 / 100',
          '3',
          '1',
          '1',
          '1',
        ]);
        expect(await page.locator('.finding-details[open]').count()).toBe(0);
        await page.locator('.index-row-link[href="#finding_critical"]').click();
        expect(await table.isVisible()).toBe(true);
        await summary.click();
        expect(await table.isVisible()).toBe(false);
        expect(await page.locator('.finding-details[open]').count()).toBe(1);
        await page.keyboard.press('Enter');
        expect(await table.isVisible()).toBe(true);
        await page.keyboard.press('Space');
        expect(await table.isVisible()).toBe(false);
        await page.keyboard.press('Space');
        expect(await table.isVisible()).toBe(true);

        for (const colorScheme of ['light', 'dark'] as const) {
          await page.emulateMedia({ colorScheme });
          expect((await new AxeBuilder({ page }).analyze()).violations).toEqual(
            [],
          );
        }
        await page.setViewportSize({ width: 375, height: 812 });
        const scroll = details.getByRole('region', {
          name: 'Page score breakdown',
        });
        expect(
          await scroll.evaluate(
            (element) => element.scrollWidth > element.clientWidth,
          ),
        ).toBe(true);
        expect(
          await scroll.evaluate(
            (element) =>
              element.getBoundingClientRect().right <= window.innerWidth,
          ),
        ).toBe(true);
        await scroll.focus();
        await page.keyboard.press('ArrowRight');
        await expect
          .poll(() => scroll.evaluate((element) => element.scrollLeft))
          .toBeGreaterThan(0);
      } finally {
        await browser.close();
      }
    },
  );

  it.skipIf(!existsSync(chromium.executablePath()))(
    'has no detectable axe violations and exposes keyboard navigation',
    async () => {
      const browser = await chromium.launch({ headless: true });
      try {
        const context = await browser.newContext();
        const page = await context.newPage();
        await page.setContent(createHtmlReport(reportWithFindings()));
        await page.locator('.finding-details').evaluateAll((items) => {
          for (const item of items) item.setAttribute('open', '');
        });
        const results = await new AxeBuilder({ page }).analyze();
        expect(results.violations).toEqual([]);

        await page.keyboard.press('Tab');
        expect(await page.locator(':focus').getAttribute('href')).toBe(
          '#main-content',
        );
        await page.keyboard.press('Enter');
        expect(await page.locator(':focus').getAttribute('id')).toBe(
          'main-content',
        );
      } finally {
        await browser.close();
      }
    },
  );
  it.skipIf(!existsSync(chromium.executablePath()))(
    'opens only the linked finding and supports closing and reopening by mouse and keyboard',
    async () => {
      const browser = await chromium.launch({ headless: true });
      try {
        const page = await browser.newPage();
        await page.setContent(createHtmlReport(reportWithFindings()));
        const disclosures = page.locator('.finding-details');
        const openStates = () =>
          disclosures.evaluateAll((items) =>
            items.map((item) => item.hasAttribute('open')),
          );
        const critical = disclosures.filter({
          has: page.locator('#finding_critical'),
        });
        const summary = critical.locator(':scope > summary');
        const indexLink = page.locator(
          '.index-row-link[href="#finding_critical"]',
        );

        expect(await openStates()).toEqual([false, false]);
        await indexLink.click();
        expect(await openStates()).toEqual([true, false]);
        expect(
          await critical.getByText('Close issue', { exact: true }).isVisible(),
        ).toBe(true);

        const evidenceSummary = critical
          .locator('.evidence-details > summary')
          .first();
        await evidenceSummary.click();
        expect(await critical.locator('.evidence-details[open]').count()).toBe(
          1,
        );
        expect(await openStates()).toEqual([true, false]);
        await evidenceSummary.click();
        expect(await critical.locator('.evidence-details[open]').count()).toBe(
          0,
        );

        await summary.click();
        expect(await openStates()).toEqual([false, false]);
        await indexLink.click();
        expect(await openStates()).toEqual([true, false]);
        await summary.focus();
        await page.keyboard.press('Enter');
        expect(await openStates()).toEqual([false, false]);
        await page.keyboard.press('Space');
        expect(await openStates()).toEqual([true, false]);

        await page.locator('.index-row-link[href="#finding_high"]').click();
        expect(await openStates()).toEqual([true, true]);
        await summary.click();
        expect(await openStates()).toEqual([false, true]);
      } finally {
        await browser.close();
      }
    },
  );
  it('renders semantic navigation and escapes audited content', () => {
    const html = createHtmlReport(reportWithFindings());

    expect(html).toContain('<html lang="en">');
    expect(html).toContain('href="#main-content"');
    expect(html).toContain('<nav aria-label="Report findings">');
    expect(html).toContain('id="execution-summary-heading"');
    expect(html).toContain(
      '<li class="category-bar-row"><span class="category-tag cat-focus_visible">focus_visible</span><span class="bar-track" aria-hidden="true"><span class="bar-fill cat-focus_visible" style="width:100.00%"></span></span><span class="category-value">2</span></li>',
    );
    expect(html).toContain('<dt>Excluded rules</dt><dd>legacy-rule</dd>');
    expect(html).toContain('not an accessibility certification');
    expect(html).toContain('does not replace testing with disabled users');
    expect(html).toContain('must not be generalized');
    expect(html.indexOf('Critical (1)')).toBeLessThan(html.indexOf('High (1)'));
    expect(html).toContain('Broken [button]\n## injected');
    expect(html).not.toContain('<h2>injected</h2>');
    expect(html).toContain('href="evidence/evidence_focus.json"');
    expect(html).toContain('href="evidence/evidence_focus/focus.json"');
    expect(html).toContain('<details class="evidence-details">');
    expect(html).toContain('<strong>computed_styles</strong>');
    expect(html).toContain('Open raw evidence JSON');
    expect(html).toContain('<dt>Redaction</dt><dd>not required</dd>');
    expect(html).not.toContain('<script');
  });

  it('renders a scannable backlog index linking into each full finding', () => {
    const html = createHtmlReport(reportWithFindings());

    expect(html).toContain('id="backlog-index-heading"');
    expect(html).toContain('href="#finding_high"');
    expect(html).toContain('href="#finding_critical"');
    expect(html.indexOf('id="backlog-index-heading"')).toBeLessThan(
      html.indexOf('id="finding_critical"'),
    );
    expect(html).toContain('<span class="index-row-confidence">100%</span>');
  });

  it('shows saved screenshots directly in each linked issue with focus labels and full-size links', () => {
    const report = reportWithFindings();
    const beforePath = 'tests/test_focus/focus.before.png';
    const afterPath = 'tests/test_focus/focus.after.png';
    const html = createHtmlReport({
      ...report,
      evidence: report.evidence.map((evidence) => ({
        ...evidence,
        artifacts: [
          ...evidence.artifacts,
          {
            id: 'focus_before',
            kind: 'image' as const,
            path: beforePath,
            media_type: 'image/png',
          },
          {
            id: 'focus_after',
            kind: 'image' as const,
            path: afterPath,
            media_type: 'image/png',
          },
        ],
      })),
    });

    expect(html).toContain(
      `<img src="${beforePath}" alt="Before focus: checkout_button" loading="lazy" decoding="async">`,
    );
    expect(html).toContain(
      `<img src="${afterPath}" alt="After focus: checkout_button" loading="lazy" decoding="async">`,
    );
    expect(html).toContain(
      `<a href="${beforePath}" aria-label="Open full-size image — Before focus: checkout_button">`,
    );
    expect(html).toContain('<figcaption>Before focus</figcaption>');
    expect(html).toContain('<figcaption>After focus</figcaption>');
    expect(html.match(/class="screenshot-gallery"/g)).toHaveLength(2);
    expect(html.indexOf('class="screenshot-gallery"')).toBeLessThan(
      html.indexOf('<h4>Reproduction</h4>'),
    );
  });

  it('states when screenshots are absent and keeps unsupported image types as artifact links', () => {
    const report = reportWithFindings();
    const html = createHtmlReport({
      ...report,
      evidence: report.evidence.map((evidence) => ({
        ...evidence,
        artifacts: [
          ...evidence.artifacts,
          {
            id: 'diagram',
            kind: 'image' as const,
            path: 'evidence/diagram.svg',
            media_type: 'image/svg+xml',
          },
        ],
      })),
    });

    expect(
      html.match(/No screenshot was captured for this issue\./g),
    ).toHaveLength(2);
    expect(html).not.toContain('<img ');
    expect(html).toContain('href="evidence/diagram.svg"');
    expect(html).toContain('href="evidence/evidence_focus/focus.json"');
  });

  it('shows every occurrence and only the automatic screenshots belonging to that finding', () => {
    const report = reportWithFindings();
    const html = createHtmlReport({
      ...report,
      evidence: report.evidence.map((evidence) => ({
        ...evidence,
        action: { ...evidence.action, type: 'run_dom_rules' as const },
        inline_data: {
          screenshots: [
            {
              rule: 'label-rule',
              selector: '#sorter',
              artifact_id: 'sorter_image',
              status: 'captured',
            },
            {
              rule: 'contrast-rule',
              selector: '#banner',
              artifact_id: 'banner_image',
              status: 'captured',
            },
          ],
        },
        artifacts: [
          ...evidence.artifacts,
          {
            id: 'sorter_image',
            kind: 'image' as const,
            path: 'evidence/sorter.png',
            media_type: 'image/png',
          },
          {
            id: 'banner_image',
            kind: 'image' as const,
            path: 'evidence/banner.png',
            media_type: 'image/png',
          },
        ],
      })),
      findings: report.findings.map((finding, index) => ({
        ...finding,
        component: { name: index === 0 ? 'label-rule' : 'contrast-rule' },
        occurrences: [
          {
            selector: index === 0 ? '#sorter' : '#banner',
            html: '<select aria-label="<untrusted>"></select>',
            failure_summary: 'Missing <label>',
            page: finding.page,
            evidence_ids: finding.evidence_ids,
          },
        ],
      })),
    });
    const highIssue = html
      .split('<article id="finding_high"')[1]!
      .split('</article>')[0]!;
    const criticalIssue = html
      .split('<article id="finding_critical"')[1]!
      .split('</article>')[0]!;
    expect(highIssue).toContain('Affected elements (1)');
    expect(highIssue).toContain('<code>#sorter</code>');
    expect(highIssue).toContain('Missing &lt;label&gt;');
    expect(highIssue).toContain(
      '&lt;select aria-label=&quot;&lt;untrusted&gt;&quot;',
    );
    expect(highIssue).toContain('<img src="evidence/sorter.png"');
    expect(highIssue).not.toContain('<img src="evidence/banner.png"');
    expect(criticalIssue).toContain('<img src="evidence/banner.png"');
    expect(criticalIssue).not.toContain('<img src="evidence/sorter.png"');
  });

  it('does not create live links for non-HTTP report URLs', () => {
    const report = reportWithFindings();
    const unsafeUrl = 'javascript:alert(1)';
    const unsafeReport = {
      ...report,
      run_manifest: {
        ...report.run_manifest,
        configuration: {
          ...report.run_manifest.configuration,
          target_origin: unsafeUrl,
        },
      },
      summary: {
        ...report.summary,
        pages: report.summary.pages.map((page) => ({
          ...page,
          url: unsafeUrl,
        })),
      },
      evidence: report.evidence.map((item) => ({
        ...item,
        page: { ...item.page, url: unsafeUrl },
      })),
      findings: report.findings.map((item) => ({
        ...item,
        page: { ...item.page, url: unsafeUrl },
      })),
    };

    const html = createHtmlReport(unsafeReport);

    expect(html).not.toMatch(/href="javascript:/i);
    expect(html).toContain('<span>Open audited page</span>');
  });

  it('separates coverage blockers from the prioritized site backlog', () => {
    const base = reportWithFindings();
    const blocked = {
      ...base.findings[0]!,
      status: 'environment_blocked' as const,
      final_priority: 'low' as const,
    };
    const report = { ...base, findings: [blocked, base.findings[1]!] };

    const html = createHtmlReport(report);
    const markdown = createMarkdownReport(report);

    expect(html).toContain('Coverage blockers and review (1)');
    expect(html).toContain('not confirmed defects in the audited site backlog');
    expect(html).not.toContain('id="priority-low"');
    expect(markdown).toContain('## Coverage blockers and review (1)');
    expect(markdown).not.toContain('## Low (1)');
  });

  it('keeps the three public format structures stable', () => {
    const report = reportWithFindings();
    const markdown = createMarkdownReport(report);
    const html = createHtmlReport(report);

    expect({
      jsonKeys: Object.keys(report),
      markdownSections: markdown.match(/^## .+$/gm),
      htmlLandmarks: [
        ...html.matchAll(/<(header|nav|main|section|article)\b/g),
      ].map((match) => match[1]),
    }).toMatchInlineSnapshot(`
      {
        "htmlLandmarks": [
          "header",
          "section",
          "nav",
          "main",
          "section",
          "section",
          "article",
          "section",
          "article",
        ],
        "jsonKeys": [
          "schema_version",
          "run_manifest",
          "summary",
          "coverage",
          "evidence",
          "findings",
        ],
        "markdownSections": [
          "## Execution summary",
          "## Coverage and limitations",
          "## Critical (1)",
          "## High (1)",
        ],
      }
    `);
  });

  it('persists report.html atomically with owner-only permissions', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'a11y-html-report-'));
    temporaryDirectories.push(directory);
    const html = createHtmlReport(reportWithFindings());

    const path = await persistHtmlReport(join(directory, 'run'), html);

    expect(path).toBe(join(directory, 'run', 'report.html'));
    expect(await readFile(path, 'utf8')).toBe(html);
    expect((await stat(path)).mode & 0o777).toBe(0o600);
  });
});

function reportWithFindings() {
  const baseManifest = manifest();
  return createJsonReport(
    {
      ...baseManifest,
      counts: { ...baseManifest.counts, evidence: 1, findings: 2 },
    },
    {
      id: 'run_markdown',
      evidence: [evidenceRecord()],
      findings: [
        finding('finding_high', 'high', 'critical', 'none'),
        finding('finding_critical', 'critical', 'minor', 'blocking'),
      ],
    },
    {
      excludedRules: ['legacy-rule', 'legacy-rule'],
      excludedTargets: ['.advertisement'],
      outOfScopeAreas: ['mobile viewport'],
    },
  );
}

function reportWithPageScores() {
  const focus = evidenceRecord();
  const home = {
    id: 'page_homepage',
    url: 'https://shop.example/',
    journeyStage: 'homepage' as const,
  };
  const axe = (
    id: string,
    page: EvidenceRecord['page'],
    ruleResults?: {
      passed: string[];
      failed: string[];
      incomplete: string[];
      inapplicable: string[];
    },
  ): EvidenceRecord => ({
    ...focus,
    id,
    page,
    kind: 'axe_results',
    source: { type: 'axe', tool: 'axe-core', version: '4.13.0' },
    action: { sequence: 1, type: 'run_axe' },
    artifacts: [],
    inlineData: ruleResults === undefined ? {} : { rule_results: ruleResults },
  });
  const records: EvidenceRecord[] = [
    focus,
    axe('axe_home', home, {
      passed: ['a', 'b', 'c'],
      failed: ['d'],
      incomplete: ['e'],
      inapplicable: ['f'],
    }),
    axe(
      'axe_home_repeat',
      { ...home, id: 'page_home_repeat' },
      {
        passed: ['a', 'b', 'c', 'd', 'e'],
        failed: [],
        incomplete: [],
        inapplicable: ['f'],
      },
    ),
    axe('axe_cart', focus.page, {
      passed: ['a'],
      failed: [],
      incomplete: [],
      inapplicable: [],
    }),
    {
      ...focus,
      id: 'action_add_to_cart',
      page: {
        ...focus.page,
        id: 'page_add_to_cart',
        journeyStage: 'add_to_cart',
      },
    },
    axe(
      'axe_menu',
      { ...home, state: 'menu_open' },
      { passed: [], failed: [], incomplete: ['a'], inapplicable: [] },
    ),
    axe('axe_legacy', {
      ...home,
      id: 'page_listing',
      url: 'https://shop.example/category',
      journeyStage: 'product_listing',
    }),
  ];
  const base = manifest();
  return createJsonReport(
    {
      ...base,
      counts: { ...base.counts, evidence: records.length, findings: 2 },
    },
    {
      id: base.run_id,
      evidence: records,
      findings: [
        finding('finding_high', 'high', 'critical', 'none'),
        finding('finding_critical', 'critical', 'minor', 'blocking'),
      ],
    },
  );
}

function manifest(): SerializedRunManifest {
  return {
    schema_version: '0.1',
    run_id: 'run_markdown',
    status: 'completed',
    started_at: '2026-08-23T12:00:00.000Z',
    finished_at: '2026-08-23T12:00:01.000Z',
    configuration: {
      target_origin: 'https://shop.example',
      headless: true,
      timeout_ms: 30_000,
      viewport: { kind: 'desktop', width: 1440, height: 900 },
      configured_journey_inputs: [],
      stop_before: ['place_order', 'confirm_purchase', 'submit_payment'],
      ai: { version: '0.1', provider: 'none' },
    },
    versions: {
      protocol: {
        id: 'ecommerce-priority-a11y',
        definition_version: '0.1',
        schema_version: '0.1',
      },
      research_guide: {
        id: 'priority_accessibility_verification_guide',
        version: '0.1',
      },
      evidence_schema_version: '0.1',
      finding_schema_version: '0.1',
      report_format_version: '0.1',
    },
    instruments: {
      runtime: { name: 'node', version: '22.0.0' },
      browser: {
        automation: { name: 'playwright', version: '1.62.1' },
        engine: { name: 'chromium', version: '140.0.0.0' },
      },
      axe: { status: 'available_not_used', version: '4.13.0' },
      lighthouse: { status: 'not_configured' },
      journey_adapters: [],
      ai_evaluator: { status: 'not_configured' },
    },
    tests: [],
    counts: {
      tests: 0,
      completed: 0,
      failed: 0,
      environment_blocked: 0,
      skipped: 0,
      evidence: 0,
      findings: 0,
    },
  };
}

function evidenceRecord(): EvidenceRecord {
  return {
    schemaVersion: '0.1',
    id: 'evidence_focus',
    kind: 'computed_styles',
    source: { type: 'browser', tool: 'playwright', version: '1.62.1' },
    capturedAt: '2026-08-23T12:00:00.500Z',
    runId: 'run_markdown',
    testId: 'test_focus',
    page: {
      id: 'page_cart',
      url: 'https://shop.example/cart',
      journeyStage: 'cart',
    },
    action: { sequence: 1, type: 'run_visible_focus_test' },
    artifacts: [
      {
        id: 'artifact_focus',
        kind: 'json',
        path: 'evidence/evidence_focus/focus.json',
        mediaType: 'application/json',
      },
    ],
    redaction: { status: 'not_required' },
  };
}

function finding(
  id: string,
  finalPriority: FinalPriority,
  technicalImpact: TechnicalImpact,
  journeyImpact: JourneyImpact,
): FindingRecord {
  return {
    schemaVersion: '0.1',
    id,
    title: 'Broken [button]\n## injected',
    scientificProvenance: {
      guide: {
        id: 'priority_accessibility_verification_guide',
        version: '0.1',
      },
      category: 'focus_visible',
      empiricalPriority: 'high',
      wcagCriteria: ['2.4.7'],
    },
    finalPriority,
    technicalImpact,
    journeyImpact,
    status: 'confirmed_behavioral',
    confidence: 1,
    page: {
      id: 'page_cart',
      url: 'https://shop.example/cart',
      journeyStage: 'cart',
    },
    component: { name: 'checkout_button', selector: '#checkout' },
    description: 'The focus indicator is not perceptible.',
    reproduction: {
      initialState: 'Open the cart.',
      steps: [{ sequence: 1, instruction: 'Focus the checkout button.' }],
    },
    expected: 'Focus is visually apparent.',
    observed: 'No visible change was observed.',
    evidenceIds: ['evidence_focus'],
    recommendation:
      'Provide a perceivable focus treatment. Verification: Navigate with the keyboard.',
    detectors: [
      {
        type: 'deterministic_rule',
        name: 'visible-focus-style-change',
        version: '0.1.0',
      },
    ],
    ownership: { type: 'unknown' },
  };
}
