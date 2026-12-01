import { randomUUID } from 'node:crypto';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  assertValidJsonReport,
  JsonReportError,
  type SerializedJsonReport,
} from './json-report.js';
import type { SerializedFindingRecord } from '../findings/serialized-types.js';
import type { FinalPriority } from '../findings/types.js';
import type { SerializedEvidenceRecord } from '../evidence/serialized-types.js';
import {
  calculateAccessibilityScore,
  calculatePageAccessibilityScores,
} from './accessibility-score.js';
import {
  isBacklogFinding,
  isCoverageFinding,
} from './finding-classification.js';

const PRIORITIES: readonly FinalPriority[] = [
  'critical',
  'high',
  'medium',
  'low',
];

export function createHtmlReport(report: SerializedJsonReport): string {
  assertValidJsonReport(report);
  const groups = PRIORITIES.map((priority) => ({
    priority,
    findings: report.findings.filter(
      (finding) =>
        isBacklogFinding(finding) && finding.final_priority === priority,
    ),
  })).filter((group) => group.findings.length > 0);
  const coverageFindings = report.findings.filter(isCoverageFinding);
  const evidenceById = new Map(report.evidence.map((item) => [item.id, item]));
  const backlogIndex = renderBacklogIndex(groups);
  const backlogContent =
    groups.length === 0
      ? '<section aria-labelledby="findings-heading"><h2 id="findings-heading">Backlog</h2><p>No confirmed backlog findings were produced by the executed protocol. Coverage records may still require attention, and this does not certify accessibility.</p></section>'
      : groups
          .map(
            ({ priority, findings }) =>
              `<section id="priority-${priority}" aria-labelledby="priority-${priority}-heading"><h2 id="priority-${priority}-heading">${label(priority)} <span aria-label="${findings.length} findings">(${findings.length})</span></h2>${findings.map((finding) => renderFinding(finding, evidenceById)).join('')}</section>`,
          )
          .join('');
  const coverageContent =
    coverageFindings.length === 0
      ? ''
      : `<section id="coverage-findings" aria-labelledby="coverage-findings-heading"><h2 id="coverage-findings-heading">Coverage blockers and review <span aria-label="${coverageFindings.length} records">(${coverageFindings.length})</span></h2><p>These records describe incomplete coverage or review state. They are not confirmed defects in the audited site backlog.</p>${coverageFindings.map((finding) => renderFinding(finding, evidenceById)).join('')}</section>`;
  const navigation =
    groups.length === 0 && coverageFindings.length === 0
      ? ''
      : `<nav aria-label="Report findings"><h2>Backlog</h2><ul>${groups.map(({ priority, findings }) => `<li><a href="#priority-${priority}">${label(priority)} (${findings.length})</a></li>`).join('')}${coverageFindings.length === 0 ? '' : `<li><a href="#coverage-findings">Coverage blockers and review (${coverageFindings.length})</a></li>`}</ul></nav>`;
  const executionSummary = renderExecutionSummary(report);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Accessibility audit report — ${escapeText(report.run_manifest.run_id)}</title>
  <style>
    :root {
      color-scheme: light dark;
      --font-sans: system-ui, sans-serif;
      --font-mono: ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace;

      --bg: #f6f3ee;
      --panel: #ffffff;
      --ink: #1c1a17;
      --ink-secondary: #55504a;
      --ink-muted: #6e675d;
      --border: #e1dad0;
      --accent: #0b6bbd;

      --critical-bg: #fbeaea; --critical-text: #a3123a; --critical-border: #f0c4cf; --critical-solid: #c81e3a;
      --high-bg: #fdeee0; --high-text: #b3510a; --high-border: #f6d2ae; --high-solid: #d9631f;
      --medium-bg: #fdf3d9; --medium-text: #8a6205; --medium-border: #f0dfa0; --medium-solid: #c9910c;
      --low-bg: #eef1fb; --low-text: #2c5c8f; --low-border: #c9dcf0; --low-solid: #4c7ea8;

      --cat-semantic_labeling-bg: #edeefb; --cat-semantic_labeling-text: #3d3f9c;
      --cat-color_contrast-bg: #f6ecf5; --cat-color_contrast-text: #7a3572;
      --cat-keyboard_navigation-bg: #e7f5f0; --cat-keyboard_navigation-text: #17714f;
      --cat-dynamic_content-bg: #f6f0df; --cat-dynamic_content-text: #7c631a;
      --cat-focus_visible-bg: #e6f4f7; --cat-focus_visible-text: #1c6478;

      --status-good-bg: #e9f6ef; --status-good-text: #1c7a4c;
      --status-info-bg: #eaf1fb; --status-info-text: #2c5c8f;

      font-family: var(--font-sans);
      line-height: 1.55;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #1a1815;
        --panel: #24211d;
        --ink: #f1efe9;
        --ink-secondary: #cdc6ba;
        --ink-muted: #a89f92;
        --border: #423d35;
        --accent: #6fb6ee;

        --critical-bg: #3a1620; --critical-text: #f5a5b6; --critical-border: #5c2532; --critical-solid: #e8546d;
        --high-bg: #3a2410; --high-text: #f3b57e; --high-border: #5c391b; --high-solid: #e8843b;
        --medium-bg: #362a0c; --medium-text: #eec96a; --medium-border: #57431a; --medium-solid: #d9a52c;
        --low-bg: #16283c; --low-text: #9dc4ec; --low-border: #24405c; --low-solid: #5f9bce;

        --cat-semantic_labeling-bg: #232455; --cat-semantic_labeling-text: #b7baf5;
        --cat-color_contrast-bg: #3a1f39; --cat-color_contrast-text: #e7b6e4;
        --cat-keyboard_navigation-bg: #12352a; --cat-keyboard_navigation-text: #8fe0bf;
        --cat-dynamic_content-bg: #352b0d; --cat-dynamic_content-text: #e8cd82;
        --cat-focus_visible-bg: #10333b; --cat-focus_visible-text: #8fd4e2;

        --status-good-bg: #123324; --status-good-text: #7fd6a8;
        --status-info-bg: #16283c; --status-info-text: #9dc4ec;
      }
    }
    * { box-sizing: border-box; }
    body { margin: 0 auto; max-width: 72rem; padding: 1rem; background: var(--bg); color: var(--ink); }
    a { color: var(--accent); text-underline-offset: .2em; }
    :focus-visible { outline: .2rem solid var(--accent); outline-offset: .2rem; border-radius: .15rem; }
    .skip-link { position: absolute; left: .5rem; top: -5rem; padding: .75rem; background: Canvas; color: CanvasText; z-index: 10; }
    .skip-link:focus { top: .5rem; }
    h1, h2, h3, h4, h5 { line-height: 1.25; }
    h1 { font-size: 1.9rem; margin: 0 0 .75rem; letter-spacing: -.01em; }
    h2 { font-size: 1.15rem; }
    h3 { font-size: 1.05rem; }
    .panel { background: var(--panel); border: 1px solid var(--border); border-radius: .75rem; padding: 1.25rem 1.5rem; margin-block: 1.25rem; }
    .eyebrow { font-size: .68rem; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--ink-muted); margin-bottom: .4rem; }
    .report-header-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 1.5rem; flex-wrap: wrap; margin-bottom: 1.5rem; }
    .report-meta { display: flex; align-items: center; gap: .6rem; flex-wrap: wrap; font-size: .8rem; }
    .run-id { display: inline-block; max-width: 14rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; vertical-align: middle; font-family: var(--font-mono); font-size: .75rem; background: var(--bg); border: 1px solid var(--border); border-radius: .4rem; padding: .2rem .5rem; color: var(--ink-secondary); }
    .status-dot { width: .45rem; height: .45rem; border-radius: 999px; background: currentColor; flex-shrink: 0; }
    .run-status-good { background: var(--status-good-bg); color: var(--status-good-text); }
    .run-status-medium { background: var(--medium-bg); color: var(--medium-text); border-color: var(--medium-border); }
    .run-status-critical { background: var(--critical-bg); color: var(--critical-text); border-color: var(--critical-border); }
    .run-status-neutral { background: var(--panel); color: var(--ink-muted); border-color: var(--border); }
    .protocol-text { color: var(--ink-muted); }
    .protocol-text strong { color: var(--ink-secondary); font-weight: 600; }
    .report-header-target { text-align: right; padding-top: 1.75rem; }
    .stat-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .75rem; }
    .stat-tile { border: 1px solid var(--border); border-radius: .6rem; padding: .8rem 1rem; }
    .stat-value { font-family: var(--font-mono); font-size: 1.5rem; font-weight: 600; }
    .stat-label { font-size: .68rem; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: var(--ink-muted); margin-top: .2rem; }
    .stat-tile--accent { border-color: var(--accent); }
    .stat-tile--accent .stat-value, .stat-tile--accent .stat-label { color: var(--accent); }
    @media (max-width: 640px) {
      .report-header-top { flex-direction: column; }
      .report-header-target { text-align: left; padding-top: 0; }
      .stat-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    .status-pill, .category-tag, .wcag-tag, .priority-chip { display: inline-flex; align-items: center; gap: .3rem; border-radius: 999px; padding: .1rem .6rem; font-size: .8rem; font-weight: 600; line-height: 1.6; white-space: nowrap; }
    .wcag-tag-list { display: inline-flex; flex-wrap: wrap; gap: .3rem; vertical-align: middle; }
    .wcag-tag { font-family: var(--font-mono); font-weight: 500; background: var(--bg); border: 1px solid var(--border); color: var(--ink-secondary); border-radius: .3rem; padding: .05rem .4rem; }
    .wcag-tag--more { color: var(--ink-muted); }
    .status-pill { border: 1px solid transparent; }
    .status-pill.status-good { background: var(--status-good-bg); color: var(--status-good-text); }
    .status-pill.status-info { background: var(--status-info-bg); color: var(--status-info-text); }
    .status-pill.status-neutral { background: var(--panel); color: var(--ink-muted); border-color: var(--border); }
    .category-tag { border: 1px solid var(--border); background: var(--panel); color: var(--ink-secondary); }
    .category-tag.cat-semantic_labeling { background: var(--cat-semantic_labeling-bg); color: var(--cat-semantic_labeling-text); border-color: transparent; }
    .category-tag.cat-color_contrast { background: var(--cat-color_contrast-bg); color: var(--cat-color_contrast-text); border-color: transparent; }
    .category-tag.cat-keyboard_navigation { background: var(--cat-keyboard_navigation-bg); color: var(--cat-keyboard_navigation-text); border-color: transparent; }
    .category-tag.cat-dynamic_content { background: var(--cat-dynamic_content-bg); color: var(--cat-dynamic_content-text); border-color: transparent; }
    .category-tag.cat-focus_visible { background: var(--cat-focus_visible-bg); color: var(--cat-focus_visible-text); border-color: transparent; }
    .priority-critical { --p-bg: var(--critical-bg); --p-text: var(--critical-text); --p-border: var(--critical-border); --p-solid: var(--critical-solid); }
    .priority-high { --p-bg: var(--high-bg); --p-text: var(--high-text); --p-border: var(--high-border); --p-solid: var(--high-solid); }
    .priority-medium { --p-bg: var(--medium-bg); --p-text: var(--medium-text); --p-border: var(--medium-border); --p-solid: var(--medium-solid); }
    .priority-low { --p-bg: var(--low-bg); --p-text: var(--low-text); --p-border: var(--low-border); --p-solid: var(--low-solid); }
    .priority-chip { background: var(--p-bg); color: var(--p-text); border: 1px solid var(--p-border); }
    .priority-chip.is-zero { background: var(--panel); color: var(--ink-muted); border-color: var(--border); }
    .priority-pip { width: .5rem; height: .5rem; border-radius: 999px; background: var(--p-solid); flex-shrink: 0; }
    .priority-chip.is-zero .priority-pip { background: var(--ink-muted); }
    .priority-bar { display: flex; height: .85rem; border-radius: .45rem; overflow: hidden; background: var(--border); margin-block: .5rem 1rem; }
    .priority-segment { background: var(--p-solid); }
    .priority-chips { display: flex; flex-wrap: wrap; gap: .6rem; }
    .category-bars { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .6rem; }
    .category-bar-row { display: flex; align-items: center; gap: .75rem; }
    .category-bar-row .category-tag { flex: 0 0 11rem; justify-content: center; }
    .bar-track { flex: 1; height: .5rem; border-radius: .3rem; background: var(--border); overflow: hidden; }
    .bar-fill { display: block; height: 100%; }
    .bar-fill.cat-semantic_labeling { background: var(--cat-semantic_labeling-text); }
    .bar-fill.cat-color_contrast { background: var(--cat-color_contrast-text); }
    .bar-fill.cat-keyboard_navigation { background: var(--cat-keyboard_navigation-text); }
    .bar-fill.cat-dynamic_content { background: var(--cat-dynamic_content-text); }
    .bar-fill.cat-focus_visible { background: var(--cat-focus_visible-text); }
    .category-value { font-family: var(--font-mono); font-weight: 600; min-width: 1.5rem; text-align: right; }
    .category-bar-row.is-zero .category-value { color: var(--ink-muted); }
    .confidence { display: inline-flex; align-items: center; gap: .4rem; }
    .confidence-track { width: 4.5rem; height: .35rem; border-radius: .2rem; background: var(--border); overflow: hidden; }
    .confidence-fill { display: block; height: 100%; background: var(--status-good-text); }
    .confidence-value { font-family: var(--font-mono); font-weight: 600; }
    .count-list { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: .5rem; }
    .count-list li { background: var(--panel); border: 1px solid var(--border); border-radius: 999px; padding: .2rem .75rem; font-size: .85rem; }
    .count-list li.is-zero { color: var(--ink-muted); }
    .callout { border: 1px solid var(--medium-border); border-left: .3rem solid var(--medium-solid); background: var(--medium-bg); border-radius: .6rem; padding: 1.1rem 1.3rem; margin-block: 1.25rem; color: var(--medium-text); }
    .callout dt, .callout h3, .callout h4 { color: inherit; }
    .callout dd, .callout li { color: var(--ink); }
    .lighthouse-head { display: flex; align-items: center; gap: 1rem; }
    .gauge-ring-track { stroke: var(--border); }
    .gauge-ring-value { stroke: var(--status-good-text); }
    .gauge-score { font: 700 1.15rem var(--font-mono); fill: var(--ink); }
    .gauge-score-suffix { font: 600 .55rem var(--font-sans); fill: var(--ink-muted); }
    .gauge-score--muted { font: 700 .8rem var(--font-sans); fill: var(--ink-muted); }
    .backlog-index .index-group { margin-block: 1rem 1.5rem; }
    .backlog-index h3 { display: flex; align-items: center; gap: .5rem; }
    .index-rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .5rem; }
    .index-row-link { display: flex; align-items: center; gap: .75rem; flex-wrap: wrap; border: 1px solid var(--border); border-left: .25rem solid var(--p-solid); border-radius: .5rem; padding: .6rem .9rem; color: var(--ink); text-decoration: none; }
    .index-row-link:hover, .index-row-link:focus-visible { border-color: var(--p-solid); }
    .index-row-title { font-weight: 600; flex: 1 1 16rem; }
    .index-row-confidence { font-family: var(--font-mono); font-size: .85rem; color: var(--ink-muted); }
    article { border: 1px solid var(--border); border-radius: .6rem; margin-block: 1rem; padding: 1.1rem 1.3rem; background: var(--panel); }
    article.finding { border-left-width: .3rem; border-left-style: solid; border-left-color: var(--p-solid); }
    .finding-details { border: 1px solid var(--border); border-left: .3rem solid var(--p-solid); border-radius: .6rem; margin-block: 1rem; background: var(--panel); }
    .finding-details > summary { cursor: pointer; padding: 1.1rem 1.3rem; }
    .finding-details > summary h3 { display: inline; margin: 0; }
    .finding-details > summary .finding-toggle { margin-left: .75rem; font-size: .85rem; color: var(--accent); white-space: nowrap; }
    .finding-details .finding-toggle-close, .finding-details[open] > summary .finding-toggle-open { display: none; }
    .finding-details[open] > summary .finding-toggle-close { display: inline; }
    .finding-details > article.finding { border: 0; margin: 0; padding-top: 0; scroll-margin-top: 5rem; }
    .metadata { display: flex; flex-wrap: wrap; gap: .5rem 1.5rem; padding: 0; list-style: none; align-items: center; }
    .evidence-details { border: 1px solid var(--border); border-radius: .35rem; margin-block: .75rem; padding: .5rem .75rem; background: var(--panel); }
    .evidence-details > summary { cursor: pointer; padding-block: .25rem; font-weight: 600; }
    .evidence-details dl { display: grid; grid-template-columns: max-content 1fr; gap: .25rem 1rem; }
    .evidence-details dt { font-weight: 700; }
    .evidence-details dd { margin: 0; overflow-wrap: anywhere; }
    .screenshot-gallery { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr)); gap: 1rem; margin-block: .75rem 1.25rem; }
    .screenshot-preview { margin: 0; min-width: 0; padding: .75rem; border: 1px solid var(--border); border-radius: .5rem; }
    .screenshot-preview a { display: block; }
    .screenshot-preview img { display: block; max-width: 100%; max-height: 26rem; width: auto; height: auto; }
    .screenshot-preview figcaption { margin-top: .5rem; font-size: .85rem; color: var(--ink-secondary); }
    .audit-score { border: 1px solid var(--border); border-radius: .6rem; padding: 1rem; margin-block: 1rem; }
    .score-value { font: 700 2rem var(--font-mono); margin-block: .4rem; }
    .page-score-details { border-top: 1px solid var(--border); margin-top: 1rem; padding-top: .75rem; }
    .page-score-details > summary { cursor: pointer; font-weight: 600; padding-block: .35rem; }
    .page-score-scroll { max-width: 100%; overflow-x: auto; margin-block: .75rem; }
    .page-score-table { width: 100%; min-width: 40rem; border-collapse: collapse; font-size: .9rem; }
    .page-score-table caption { text-align: left; font-weight: 600; padding-block: .5rem; }
    .page-score-table th, .page-score-table td { padding: .65rem; border-bottom: 1px solid var(--border); text-align: left; vertical-align: top; }
    .page-score-table thead { background: var(--bg); }
    .page-score-table tbody th { min-width: 12rem; max-width: 24rem; overflow-wrap: anywhere; }
    .page-score-table td { font-variant-numeric: tabular-nums; }
    .page-score-context { display: block; font-size: .85rem; font-weight: 400; margin-top: .3rem; color: var(--ink-secondary); }
    .occurrence-details { border-block: 1px solid var(--border); padding-block: .75rem; margin-block: 1rem; }
    .occurrence-details > summary { cursor: pointer; font-weight: 600; }
    .occurrence-list > li { padding-block: .5rem; overflow-wrap: anywhere; }
    pre { max-height: 24rem; overflow: auto; padding: .75rem; background: var(--bg); border: 1px solid var(--border); border-radius: .5rem; font-family: var(--font-mono); }
    code { overflow-wrap: anywhere; font-family: var(--font-mono); }
    @media (forced-colors: active) {
      .bar-track, .priority-bar, .confidence-track { forced-color-adjust: none; background: ButtonFace; border: 1px solid ButtonBorder; }
      .bar-fill, .priority-segment, .confidence-fill { forced-color-adjust: none; background: Highlight; }
      .gauge-ring-track { forced-color-adjust: none; stroke: ButtonFace; }
      .gauge-ring-value { forced-color-adjust: none; stroke: Highlight; }
      .gauge-score, .gauge-score-suffix, .gauge-score--muted { forced-color-adjust: none; fill: CanvasText; }
    }
  </style>
</head>
<body>
  <a class="skip-link" href="#main-content">Skip to findings</a>
  <header class="panel">
    <div class="report-header-top">
      <div>
        <div class="eyebrow">Run report</div>
        <h1>Accessibility audit report</h1>
        <div class="report-meta">
          <code class="run-id" title="${escapeAttribute(report.run_manifest.run_id)}">${escapeText(report.run_manifest.run_id)}</code>
          <span class="status-pill run-status-${runStatusTone(report.run_manifest.status)}"><span class="status-dot" aria-hidden="true"></span>${escapeText(report.run_manifest.status)}</span>
          <span class="protocol-text">Protocol&nbsp;<strong>${escapeText(report.run_manifest.versions.protocol.id)}@${escapeText(report.run_manifest.versions.protocol.definition_version)}</strong></span>
        </div>
      </div>
      <div class="report-header-target">
        <div class="eyebrow">Target</div>
        ${externalLink(report.run_manifest.configuration.target_origin, report.run_manifest.configuration.target_origin)}
      </div>
    </div>
    <div class="stat-tiles">
      <div class="stat-tile"><div class="stat-value">${new Set(report.summary.pages.map((page) => page.url)).size}</div><div class="stat-label">Pages visited</div></div>
      <div class="stat-tile"><div class="stat-value">${report.run_manifest.counts.tests}</div><div class="stat-label">Tests run</div></div>
      <div class="stat-tile"><div class="stat-value">${report.evidence.length}</div><div class="stat-label">Evidence items</div></div>
      <div class="stat-tile stat-tile--accent"><div class="stat-value">${report.findings.length}</div><div class="stat-label">Findings</div></div>
    </div>
  </header>
  ${executionSummary}
  ${navigation}
  <main id="main-content" tabindex="-1">${backlogIndex}${backlogContent}${coverageContent}</main>
</body>
</html>
`;
}

function renderExecutionSummary(report: SerializedJsonReport): string {
  const pages =
    report.summary.pages.length === 0
      ? '<li>No page evidence was captured.</li>'
      : report.summary.pages
          .map(
            (page) =>
              `<li>${externalLink(page.url, page.id)} — ${escapeText(page.journey_stage)}${page.state === undefined ? '' : ` / ${escapeText(page.state)}`}</li>`,
          )
          .join('');
  return `<section class="panel" aria-labelledby="execution-summary-heading">
  <h2 id="execution-summary-heading">Execution summary</h2>
  ${renderAccessibilityScore(report)}
  <h3>Pages</h3><ul>${pages}</ul>
  <h3>Tests</h3>${countList(report.summary.tests, 'count-list')}
  <h3>Environment blocks</h3><p>Total: ${report.summary.environment_blocks.total}</p>${countList(report.summary.environment_blocks.by_reason, 'count-list')}
  ${renderLighthouseSummary(report)}
  <h3>Backlog findings by priority</h3>${renderPriorityBar(report.summary.findings.by_priority)}
  <h3>Findings by status</h3>${countList(report.summary.findings.by_status, 'count-list')}
  <h3>Findings by category</h3>${renderCategoryBars(report.summary.findings.by_category)}
  <div class="callout">
  <h3>Coverage and limitations</h3>
  <dl>
    <dt>Executed tests</dt><dd>${listOrNone(report.coverage.executed_test_ids)}</dd>
    <dt>Not executed tests</dt><dd>${listOrNone(report.coverage.not_executed_tests.map((test) => `${test.test_id} (${test.status}: ${test.reason})`))}</dd>
    <dt>Inconclusive findings</dt><dd>${listOrNone(report.coverage.inconclusive_finding_ids)}</dd>
    <dt>Excluded rules</dt><dd>${listOrNone(report.coverage.excluded_rules)}</dd>
    <dt>Excluded targets</dt><dd>${listOrNone(report.coverage.excluded_targets)}</dd>
    <dt>Out-of-scope areas</dt><dd>${listOrNone(report.coverage.out_of_scope_areas)}</dd>
    <dt>Out-of-scope findings</dt><dd>${listOrNone(report.coverage.out_of_scope_finding_ids)}</dd>
    <dt>Stopped before</dt><dd>${listOrNone(report.coverage.stopped_before)}</dd>
  </dl>
  <h4>Limitations</h4><ul>${report.coverage.limitations.map((item) => `<li>${escapeText(item)}</li>`).join('')}</ul>
  </div>
</section>`;
}

function renderAccessibilityScore(report: SerializedJsonReport): string {
  const score =
    report.summary.accessibility_score ??
    calculateAccessibilityScore(report.evidence, report.run_manifest);
  return `<div class="audit-score">
  <h3>Automated accessibility score</h3>
  <p class="score-value">${score.value === null ? 'Not available' : `${score.value} / 100`}</p>
  <p>${score.passed} passed / ${score.passed + score.failed} conclusive axe rule checks across ${score.page_states} observed page states; ${score.failed} failed, ${score.incomplete} incomplete, ${score.inapplicable} not applicable.</p>
  <p><strong>Protocol completion:</strong> ${score.completed_tests} / ${score.total_tests} tests${score.coverage_percentage === null ? '' : ` (${score.coverage_percentage}%)`}. Blocked, skipped and failed tests are not passes.</p>
  <p>Score = passed / (passed + failed) × 100, counting each axe rule once per observed page state. Incomplete and inapplicable checks are excluded. Manual, behavioral and DOM-only checks remain outside this score; review their findings separately. This is an automated-check indicator, not a WCAG conformance percentage or Lighthouse score.</p>
  ${score.missing_result_evidence === 0 ? '' : `<p>${score.missing_result_evidence} axe evidence records have no scoring metadata and are excluded.</p>`}
  ${renderPageAccessibilityScores(report)}
</div>`;
}

function renderPageAccessibilityScores(report: SerializedJsonReport): string {
  const pages = calculatePageAccessibilityScores(report.evidence);
  const rows = pages
    .map(({ page, score }) => {
      const unavailable =
        score.value !== null
          ? ''
          : `<span class="page-score-context">${score.page_states === 0 ? 'No scored axe results.' : 'No conclusive checks.'}</span>`;
      const missing =
        score.missing_result_evidence === 0
          ? ''
          : `<span class="page-score-context">${score.missing_result_evidence} axe evidence record${score.missing_result_evidence === 1 ? '' : 's'} excluded: scoring metadata unavailable.</span>`;
      return `<tr>
      <th scope="row">${externalLink(page.url, page.url)}<span class="page-score-context">${escapeText(page.journey_stage)}${page.state === undefined ? '' : ` / ${escapeText(page.state)}`}</span>${missing}</th>
      <td>${score.value === null ? 'Not available' : `${score.value} / 100`}${unavailable}</td>
      <td>${score.passed}</td><td>${score.failed}</td><td>${score.incomplete}</td><td>${score.inapplicable}</td>
    </tr>`;
    })
    .join('');
  return `<details class="page-score-details">
    <summary>View scores by page (${pages.length} observed ${pages.length === 1 ? 'state' : 'states'})</summary>
    <p>Pages are separated by journey stage and recorded state. The overall score combines rule checks, not an average of these scores. Incomplete and not-applicable checks are excluded from each score. States without conclusive axe results have no score; unobserved pages are not listed.</p>
    ${
      pages.length === 0
        ? '<p>No page evidence was captured.</p>'
        : `<div class="page-score-scroll" role="region" aria-label="Page score breakdown" tabindex="0">
      <table class="page-score-table">
        <caption>Automated accessibility scores by observed page state</caption>
        <thead><tr><th scope="col">Page / state</th><th scope="col">Score</th><th scope="col">Passed</th><th scope="col">Failed</th><th scope="col">Incomplete</th><th scope="col">Not applicable</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`
    }
  </details>`;
}

function renderLighthouseSummary(report: SerializedJsonReport): string {
  const states = report.summary.lighthouse.states;
  if (states.length === 0) {
    return `<h3>Lighthouse by state</h3>
  <p>Lighthouse was not configured or no independently reproducible state was collected.</p>
  <p><strong>Complementary only:</strong> no score is WCAG approval or certification.</p>`;
  }
  return `<h3>Lighthouse by state</h3>
  <p><strong>Complementary only:</strong> scores and audits are not WCAG approval or certification.</p>
  ${states
    .map(
      (
        state,
      ) => `<article aria-labelledby="lighthouse-${escapeAttribute(state.evidence_id)}">
    <div class="lighthouse-head">
    ${renderAccessibilityGauge(state.accessibility_score)}
    <h4 id="lighthouse-${escapeAttribute(state.evidence_id)}">${escapeText(state.journey_stage)}</h4>
    </div>
    <dl>
      <dt>State URL</dt><dd>${externalLink(state.url, 'Open state')}</dd>
      <dt>Version</dt><dd>${escapeText(state.version)}</dd>
      <dt>Accessibility score</dt><dd>${state.accessibility_score === null ? 'not available' : `${Math.round(state.accessibility_score * 100)}/100`}</dd>
      <dt>Evidence</dt><dd><a href="evidence/${escapeAttribute(state.evidence_id)}.json">${escapeText(state.evidence_id)}</a></dd>
      <dt>Complete LHR</dt><dd><a href="${escapeAttribute(state.lhr_path)}">Open Lighthouse JSON</a></dd>
    </dl>
    <details><summary>Audits (${state.audits.length})</summary>
      <ul>${state.audits
        .map(
          (audit) =>
            `<li>${escapeText(audit.title)} (<code>${escapeText(audit.id)}</code>): ${audit.score === null ? escapeText(audit.score_display_mode) : audit.score}</li>`,
        )
        .join('')}</ul>
    </details>
  </article>`,
    )
    .join('')}`;
}

function renderAccessibilityGauge(score: number | null): string {
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  if (score === null) {
    return `<svg width="76" height="76" viewBox="0 0 76 76" aria-hidden="true" class="gauge" focusable="false">
    <circle cx="38" cy="38" r="${radius}" class="gauge-ring-track" stroke-width="8" fill="none" />
    <text x="38" y="42" text-anchor="middle" class="gauge-score--muted">N/A</text>
  </svg>`;
  }
  const clamped = Math.max(0, Math.min(1, score));
  const dash = circumference * clamped;
  const value = Math.round(score * 100);
  return `<svg width="76" height="76" viewBox="0 0 76 76" aria-hidden="true" class="gauge" focusable="false">
    <circle cx="38" cy="38" r="${radius}" class="gauge-ring-track" stroke-width="8" fill="none" />
    <circle cx="38" cy="38" r="${radius}" class="gauge-ring-value" stroke-width="8" fill="none" stroke-linecap="round" stroke-dasharray="${dash.toFixed(2)} ${circumference.toFixed(2)}" transform="rotate(-90 38 38)" />
    <text x="38" y="36" text-anchor="middle" class="gauge-score">${value}</text>
    <text x="38" y="50" text-anchor="middle" class="gauge-score-suffix">/ 100</text>
  </svg>`;
}

function runStatusTone(
  status: string,
): 'good' | 'medium' | 'critical' | 'neutral' {
  if (status === 'completed') {
    return 'good';
  }
  if (status === 'completed_with_blocks') {
    return 'medium';
  }
  if (status === 'failed') {
    return 'critical';
  }
  return 'neutral';
}

function renderPriorityBar(counts: Readonly<Record<string, number>>): string {
  const total = PRIORITIES.reduce(
    (sum, priority) => sum + (counts[priority] ?? 0),
    0,
  );
  const segments = PRIORITIES.map((priority) => {
    const value = counts[priority] ?? 0;
    if (value === 0 || total === 0) {
      return '';
    }
    const pct = (value / total) * 100;
    return `<span class="priority-segment priority-${priority}" style="flex-basis:${pct.toFixed(3)}%"></span>`;
  }).join('');
  const chips = PRIORITIES.map((priority) => {
    const value = counts[priority] ?? 0;
    return `<span class="priority-chip priority-${priority}${value === 0 ? ' is-zero' : ''}"><span class="priority-pip" aria-hidden="true"></span>${value} ${label(priority)}</span>`;
  }).join('');
  return `<div class="priority-bar" aria-hidden="true">${segments}</div><div class="priority-chips">${chips}</div>`;
}

function renderCategoryBars(counts: Readonly<Record<string, number>>): string {
  const entries = Object.entries(counts);
  const max = entries.reduce(
    (highest, [, value]) => Math.max(highest, value),
    0,
  );
  return `<ul class="category-bars">${entries
    .map(([name, value]) => {
      const pct = max === 0 ? 0 : (value / max) * 100;
      return `<li class="category-bar-row${value === 0 ? ' is-zero' : ''}">${categoryTagHtml(name)}<span class="bar-track" aria-hidden="true"><span class="bar-fill cat-${escapeAttribute(name)}" style="width:${pct.toFixed(2)}%"></span></span><span class="category-value">${value}</span></li>`;
    })
    .join('')}</ul>`;
}

function categoryTagHtml(category: string): string {
  return `<span class="category-tag cat-${escapeAttribute(category)}">${escapeText(category)}</span>`;
}

function wcagTagsHtml(codes: readonly string[], limit?: number): string {
  const shown = limit === undefined ? codes : codes.slice(0, limit);
  const overflow = codes.length - shown.length;
  const tags = shown
    .map((code) => `<span class="wcag-tag">${escapeText(code)}</span>`)
    .join('');
  const more =
    overflow > 0
      ? `<span class="wcag-tag wcag-tag--more">+${overflow}</span>`
      : '';
  return `<span class="wcag-tag-list">${tags}${more}</span>`;
}

function statusTone(status: string): 'good' | 'info' | 'neutral' {
  if (status === 'confirmed_automated') {
    return 'good';
  }
  if (status === 'confirmed_behavioral') {
    return 'info';
  }
  return 'neutral';
}

function statusPillHtml(status: string): string {
  return `<span class="status-pill status-${statusTone(status)}">${escapeText(status)}</span>`;
}

function confidenceHtml(confidence: number): string {
  const pct = Math.round(confidence * 100);
  return `<span class="confidence"><span class="confidence-track" aria-hidden="true"><span class="confidence-fill" style="width:${pct}%"></span></span><span class="confidence-value">${pct}%</span></span>`;
}

function renderBacklogIndex(
  groups: readonly {
    readonly priority: FinalPriority;
    readonly findings: readonly SerializedFindingRecord[];
  }[],
): string {
  if (groups.length === 0) {
    return '';
  }
  return `<section class="panel backlog-index" aria-labelledby="backlog-index-heading">
  <h2 id="backlog-index-heading">Backlog index</h2>
  ${groups
    .map(
      ({
        priority,
        findings,
      }) => `<div class="index-group priority-${priority}">
    <h3>${label(priority)} <span aria-label="${findings.length} findings">(${findings.length})</span></h3>
    <ul class="index-rows">${findings.map((finding) => renderIndexRow(finding)).join('')}</ul>
  </div>`,
    )
    .join('')}
</section>`;
}

function renderIndexRow(finding: SerializedFindingRecord): string {
  return `<li><a class="index-row-link" href="#${escapeAttribute(finding.id)}">
    <span class="priority-pip" aria-hidden="true"></span>
    <span class="index-row-title">${escapeText(finding.title)}</span>
    ${categoryTagHtml(finding.scientific_provenance.category)}
    ${wcagTagsHtml(finding.scientific_provenance.wcag_criteria, 3)}
    <span class="index-row-confidence">${Math.round(finding.confidence * 100)}%</span>
    ${statusPillHtml(finding.status)}
  </a></li>`;
}

function countList(
  counts: Readonly<Record<string, number>>,
  className?: string,
): string {
  const listClass = className === undefined ? '' : ` class="${className}"`;
  return `<ul${listClass}>${Object.entries(counts)
    .map(
      ([name, count]) =>
        `<li${count === 0 ? ' class="is-zero"' : ''}>${escapeText(name)}: ${count}</li>`,
    )
    .join('')}</ul>`;
}

function listOrNone(values: readonly string[]): string {
  return values.length === 0 ? 'none' : values.map(escapeText).join(', ');
}

export async function persistHtmlReport(
  outputDirectory: string,
  html: string,
): Promise<string> {
  const reportPath = join(outputDirectory, 'report.html');
  const temporaryPath = join(
    outputDirectory,
    `.report.html.${randomUUID()}.tmp`,
  );
  try {
    await mkdir(outputDirectory, { recursive: true });
    await writeFile(temporaryPath, html, {
      encoding: 'utf8',
      flag: 'wx',
      mode: 0o600,
    });
    await rename(temporaryPath, reportPath);
    return reportPath;
  } catch (cause) {
    await unlink(temporaryPath).catch(() => undefined);
    throw new JsonReportError(
      'report_persistence_failed',
      'Unable to persist HTML report',
      { cause },
    );
  }
}

function renderFinding(
  finding: SerializedFindingRecord,
  evidenceById: ReadonlyMap<string, SerializedJsonReport['evidence'][number]>,
): string {
  const evidence = finding.evidence_ids
    .map((id) => renderEvidence(id, evidenceById.get(id)))
    .join('');
  return `<details class="finding-details priority-${finding.final_priority}">
  <summary><h3 id="${escapeAttribute(finding.id)}-title">${escapeText(finding.title)}</h3><span class="finding-toggle finding-toggle-open" aria-hidden="true">View issue</span><span class="finding-toggle finding-toggle-close" aria-hidden="true">Close issue</span></summary>
  <article id="${escapeAttribute(finding.id)}" class="finding priority-${finding.final_priority}" aria-labelledby="${escapeAttribute(finding.id)}-title">
  <ul class="metadata">
    <li><strong>Status:</strong> ${statusPillHtml(finding.status)}</li>
    <li><strong>Category:</strong> ${categoryTagHtml(finding.scientific_provenance.category)}</li>
    <li><strong>WCAG:</strong> ${wcagTagsHtml(finding.scientific_provenance.wcag_criteria)}</li>
    <li><strong>Confidence:</strong> ${confidenceHtml(finding.confidence)}</li>
  </ul>
  <p><strong>Page:</strong> ${externalLink(finding.page.url, 'Open audited page')}</p>
  <p><strong>Component:</strong> ${escapeText(finding.component.name)}</p>
  <p>${escapeText(finding.description)}</p>
  ${renderFindingOccurrences(finding)}
  ${renderFindingScreenshots(finding, evidenceById)}
  <h4>Reproduction</h4>
  <p><strong>Initial state:</strong> ${escapeText(finding.reproduction.initial_state)}</p>
  <ol>${finding.reproduction.steps.map((step) => `<li>${escapeText(step.instruction)}</li>`).join('')}</ol>
  <p><strong>Expected:</strong> ${escapeText(finding.expected)}</p>
  <p><strong>Observed:</strong> ${escapeText(finding.observed)}</p>
  <p><strong>Recommendation:</strong> ${escapeText(finding.recommendation)}</p>
  <h4>Evidence</h4><div class="evidence-list">${evidence}</div>
</article>
</details>`;
}

function renderFindingOccurrences(finding: SerializedFindingRecord): string {
  if (finding.occurrences === undefined || finding.occurrences.length === 0)
    return '';
  return `<details class="occurrence-details"><summary>Affected elements (${finding.occurrences.length})</summary>
  <ol class="occurrence-list">${finding.occurrences
    .map((occurrence) => {
      const page = occurrence.page ?? finding.page;
      return `<li><p>${externalLink(page.url, page.url)} — ${escapeText(page.journey_stage)}</p>
    <p><strong>Selector:</strong> <code>${escapeText(occurrence.selector)}</code></p>
    ${occurrence.failure_summary === undefined ? '' : `<p>${escapeText(occurrence.failure_summary)}</p>`}
    <details><summary>Recorded HTML</summary><pre><code>${escapeText(occurrence.html)}</code></pre></details>
    <p>Evidence: ${(occurrence.evidence_ids ?? finding.evidence_ids).map((id) => `<a href="evidence/${escapeAttribute(id)}.json">${escapeText(id)}</a>`).join(', ')}</p></li>`;
    })
    .join('')}</ol></details>`;
}

function screenshotMetadata(
  evidence: SerializedEvidenceRecord,
  artifactId: string,
) {
  const data = evidence.inline_data;
  const entries = isRecord(data) ? data['screenshots'] : undefined;
  if (!Array.isArray(entries)) return undefined;
  for (const entry of entries) {
    if (
      isRecord(entry) &&
      entry['artifact_id'] === artifactId &&
      typeof entry['rule'] === 'string' &&
      typeof entry['selector'] === 'string'
    ) {
      return { rule: entry['rule'], selector: entry['selector'] };
    }
  }
  return undefined;
}

function renderFindingScreenshots(
  finding: SerializedFindingRecord,
  evidenceById: ReadonlyMap<string, SerializedEvidenceRecord>,
): string {
  const previews: string[] = [];
  const paths = new Set<string>();
  for (const id of finding.evidence_ids) {
    const evidence = evidenceById.get(id);
    if (evidence === undefined) continue;
    for (const artifact of evidence.artifacts) {
      if (
        artifact.kind !== 'image' ||
        !/^image\/(png|jpeg|webp|gif)$/.test(artifact.media_type) ||
        paths.has(artifact.path)
      ) {
        continue;
      }
      const captured = screenshotMetadata(evidence, artifact.id);
      if (
        evidence.action.type === 'run_axe' ||
        evidence.action.type === 'run_dom_rules'
      ) {
        if (captured === undefined || captured.rule !== finding.component.name)
          continue;
        if (
          finding.occurrences !== undefined &&
          !finding.occurrences.some(
            (occurrence) =>
              occurrence.selector === captured.selector &&
              (occurrence.page ?? finding.page).url === evidence.page.url,
          )
        )
          continue;
      }
      paths.add(artifact.path);
      const caption =
        evidence.action.type === 'run_visible_focus_test' &&
        /\.before\.[^.]+$/.test(artifact.path)
          ? 'Before focus'
          : evidence.action.type === 'run_visible_focus_test' &&
              /\.after\.[^.]+$/.test(artifact.path)
            ? 'After focus'
            : captured === undefined
              ? `Screenshot ${previews.length + 1}`
              : `${evidence.page.journey_stage} — ${captured.selector}`;
      const description = `${caption}: ${finding.component.name}`;
      const path = escapeAttribute(artifact.path);
      previews.push(`<figure class="screenshot-preview">
    <a href="${path}" aria-label="${escapeAttribute(`Open full-size image — ${description}`)}"><img src="${path}" alt="${escapeAttribute(description)}" loading="lazy" decoding="async"></a>
    <figcaption>${escapeText(caption)}</figcaption>
  </figure>`);
    }
  }
  return previews.length === 0
    ? '<h4>Screenshots</h4><p>No screenshot was captured for this issue.</p>'
    : `<h4>Screenshots</h4><p>Select an image to view it at full size.</p><div class="screenshot-gallery">${previews.join('')}</div>`;
}

function renderEvidence(
  id: string,
  evidence: SerializedEvidenceRecord | undefined,
): string {
  const rawPath = `evidence/${escapeAttribute(id)}.json`;
  if (evidence === undefined) {
    return `<p><a href="${rawPath}">${escapeText(id)}</a> — metadata unavailable in report.</p>`;
  }
  const source = [
    evidence.source.type,
    evidence.source.tool,
    evidence.source.version,
  ]
    .filter((value): value is string => value !== undefined)
    .join(' / ');
  const artifacts =
    evidence.artifacts.length === 0
      ? '<p>No linked artifacts.</p>'
      : `<ul>${evidence.artifacts
          .map(
            (artifact) => `<li>
      <a href="${escapeAttribute(artifact.path)}">${escapeText(artifact.id)}</a>
      — ${escapeText(artifact.kind)}, ${escapeText(artifact.media_type)}${artifact.bytes === undefined ? '' : `, ${artifact.bytes} bytes`}
      ${artifact.sha256 === undefined ? '' : `<br><small>SHA-256: <code>${escapeText(artifact.sha256)}</code></small>`}
    </li>`,
          )
          .join('')}</ul>`;
  const inlineData =
    evidence.inline_data === undefined
      ? ''
      : `<details class="technical-details">
    <summary>Inline technical data</summary>
    <pre><code>${escapeText(JSON.stringify(evidence.inline_data, null, 2))}</code></pre>
  </details>`;
  const redaction =
    evidence.redaction.status === 'not_required'
      ? 'not required'
      : `applied (${evidence.redaction.removed_fields.join(', ')})`;
  const transition =
    evidence.transition === undefined
      ? 'not correlated'
      : `${evidence.transition.id} (#${evidence.transition.sequence}: ${evidence.transition.from_stage} → ${evidence.transition.to_stage})`;
  const categories =
    evidence.categories === undefined
      ? 'not classified'
      : evidence.categories.join(', ');
  return `<details class="evidence-details">
  <summary><strong>${escapeText(evidence.kind)}</strong> — <code>${escapeText(evidence.id)}</code></summary>
  <dl>
    <dt>Source</dt><dd>${escapeText(source)}</dd>
    <dt>Captured</dt><dd>${escapeText(evidence.captured_at)}</dd>
    <dt>Test</dt><dd><code>${escapeText(evidence.test_id)}</code></dd>
    <dt>Page</dt><dd>${externalLink(evidence.page.url, evidence.page.id)} — ${escapeText(evidence.page.journey_stage)}</dd>
    <dt>Action</dt><dd>${escapeText(evidence.action.type)} (#${evidence.action.sequence})</dd>
    <dt>Journey transition</dt><dd>${escapeText(transition)}</dd>
    <dt>Observed categories</dt><dd>${escapeText(categories)}</dd>
    <dt>Redaction</dt><dd>${escapeText(redaction)}</dd>
  </dl>
  <h5>Artifacts</h5>
  ${artifacts}
  ${inlineData}
  <p><a href="${rawPath}">Open raw evidence JSON</a></p>
</details>`;
}

function label(priority: FinalPriority): string {
  return `${priority[0]!.toUpperCase()}${priority.slice(1)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function escapeText(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function escapeAttribute(value: string): string {
  return escapeText(value).replaceAll('\n', '&#10;').replaceAll('\r', '&#13;');
}

function externalLink(url: string, labelText: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return `<span>${escapeText(labelText)}</span>`;
    }
    return `<a href="${escapeAttribute(parsed.href)}">${escapeText(labelText)}</a>`;
  } catch {
    return `<span>${escapeText(labelText)}</span>`;
  }
}
