import { randomUUID } from 'node:crypto';
import { readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { SerializedFindingRecord } from '../findings/serialized-types.js';
import {
  assertValidJsonReport,
  type SerializedJsonReport,
} from '../report/index.js';
import { readProjectBacklog } from './backlog-store.js';
import { readProjectContract } from './project-contract.js';

export interface ProjectExportItem {
  readonly issueId: string;
  readonly workflowStatus: string;
  readonly highestPriority: string;
  readonly firstSeenAt: string;
  readonly lastSeenAt: string;
  readonly observationCount: number;
  readonly latestRunId: string;
  readonly latestFindingId: string;
  readonly engineeringEffort?: number;
  readonly finding?: SerializedFindingRecord;
}

export interface ProjectExportData {
  readonly project: {
    readonly id: string;
    readonly name: string;
    readonly origin: string;
  };
  readonly generatedAt: string;
  readonly items: readonly ProjectExportItem[];
}

export interface ProjectSarifExport {
  readonly $schema: 'https://json.schemastore.org/sarif-2.1.0.json';
  readonly version: '2.1.0';
  readonly runs: readonly Record<string, unknown>[];
}

export class ProjectExportError extends Error {
  readonly code = 'project_export_failed';

  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, { cause: options?.cause });
    this.name = 'ProjectExportError';
  }
}

export async function createProjectExportData(
  projectDirectory: string,
  generatedAt = new Date().toISOString(),
): Promise<ProjectExportData> {
  const [project, backlog] = await Promise.all([
    readProjectContract(projectDirectory),
    readProjectBacklog(projectDirectory),
  ]);
  const items = await Promise.all(
    backlog.issues.map(async (issue): Promise<ProjectExportItem> => {
      const latest = issue.observations.at(-1)!;
      const finding = await readSnapshotFinding(
        projectDirectory,
        latest.run_id,
        latest.finding_id,
      );
      return {
        issueId: issue.issue_id,
        workflowStatus: issue.workflow_status,
        highestPriority: issue.highest_observed_priority,
        firstSeenAt: issue.first_seen_at,
        lastSeenAt: issue.last_seen_at,
        observationCount: issue.observation_count,
        latestRunId: latest.run_id,
        latestFindingId: latest.finding_id,
        ...(issue.engineering_effort === undefined
          ? {}
          : { engineeringEffort: issue.engineering_effort }),
        ...(finding === undefined ? {} : { finding }),
      };
    }),
  );
  return {
    project: {
      id: project.id,
      name: project.name,
      origin: project.target.authorized_origin,
    },
    generatedAt,
    items: items.sort(
      (left, right) =>
        priorityRank(left.highestPriority) -
          priorityRank(right.highestPriority) ||
        left.issueId.localeCompare(right.issueId),
    ),
  };
}

export function createProjectMarkdownExport(data: ProjectExportData): string {
  const lines = [
    `# Backlog de acessibilidade — ${md(data.project.name)}`,
    '',
    `- Projeto: ${md(data.project.id)}`,
    `- Origem: ${md(data.project.origin)}`,
    `- Gerado em: ${md(data.generatedAt)}`,
    `- Issues: ${data.items.length}`,
    '',
  ];
  if (data.items.length === 0)
    return `${lines.join('\n')}Nenhuma issue registrada.\n`;
  for (const item of data.items) {
    lines.push(
      `## ${md(item.issueId)} — ${md(item.finding?.title ?? item.finding?.component.name ?? 'Issue de acessibilidade')}`,
      '',
      `- Issue ID estável: ${md(item.issueId)}`,
      `- Finding ID do snapshot: ${md(item.latestFindingId)}`,
      `- Workflow: ${md(item.workflowStatus)}`,
      `- Maior prioridade observada: ${md(item.highestPriority)}`,
      `- Observações: ${item.observationCount}`,
      `- Esforço de engenharia: ${item.engineeringEffort === undefined ? 'não estimado' : `${item.engineeringEffort} pontos`}`,
      `- Primeira ocorrência: ${md(item.firstSeenAt)}`,
      `- Última ocorrência: ${md(item.lastSeenAt)}`,
      `- Run mais recente: [${md(item.latestRunId)}](<runs/${urlPart(item.latestRunId)}/report.html>)`,
    );
    if (item.finding !== undefined) {
      lines.push(
        `- Página: [abrir página auditada](<${markdownDestination(httpUrl(item.finding.page.url) ?? '#')}>)`,
        '',
        md(item.finding.description),
        '',
        `Recomendação: ${md(item.finding.recommendation)}`,
      );
    }
    lines.push('');
  }
  return `${lines.join('\n')}\n`;
}

export function createProjectHtmlExport(data: ProjectExportData): string {
  const items = data.items
    .map(
      (
        item,
      ) => `<article id="${attr(item.issueId)}"><h2>${html(item.issueId)} — ${html(item.finding?.title ?? item.finding?.component.name ?? 'Issue de acessibilidade')}</h2>
<dl><dt>Issue ID estável</dt><dd><code>${html(item.issueId)}</code></dd><dt>Finding ID do snapshot</dt><dd><code>${html(item.latestFindingId)}</code></dd><dt>Workflow</dt><dd>${html(item.workflowStatus)}</dd><dt>Maior prioridade</dt><dd>${html(item.highestPriority)}</dd><dt>Observações</dt><dd>${item.observationCount}</dd><dt>Esforço de engenharia</dt><dd>${item.engineeringEffort === undefined ? 'não estimado' : `${item.engineeringEffort} pontos`}</dd><dt>Primeira ocorrência</dt><dd>${html(item.firstSeenAt)}</dd><dt>Última ocorrência</dt><dd>${html(item.lastSeenAt)}</dd><dt>Run</dt><dd><a href="runs/${attr(urlPart(item.latestRunId))}/report.html">${html(item.latestRunId)}</a></dd></dl>
${item.finding === undefined ? '' : `<p><a href="${httpHref(item.finding.page.url)}">Abrir página auditada</a></p><p>${html(item.finding.description)}</p><p><strong>Recomendação:</strong> ${html(item.finding.recommendation)}</p>`}</article>`,
    )
    .join('');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Backlog — ${html(data.project.name)}</title><style>:root{color-scheme:light dark;font-family:system-ui,sans-serif;line-height:1.5}body{max-width:72rem;margin:auto;padding:1rem}article{border:1px solid ButtonBorder;border-radius:.5rem;padding:1rem;margin:1rem 0}dl{display:grid;grid-template-columns:max-content 1fr;gap:.3rem 1rem}dt{font-weight:700}dd{margin:0;overflow-wrap:anywhere}:focus-visible{outline:.2rem solid #0b78d0;outline-offset:.2rem}</style></head><body><header><h1>Backlog de acessibilidade</h1><p><strong>${html(data.project.name)}</strong> — ${html(data.project.origin)}</p><p>Gerado em ${html(data.generatedAt)} · ${data.items.length} issues</p></header><main>${items || '<p>Nenhuma issue registrada.</p>'}</main></body></html>\n`;
}

export function createProjectSarifExport(
  data: ProjectExportData,
): ProjectSarifExport {
  const rules = data.items.map((item) => ({
    id: item.issueId,
    shortDescription: {
      text: item.finding?.title ?? item.finding?.component.name ?? item.issueId,
    },
    fullDescription: {
      text:
        item.finding?.description ??
        `Longitudinal accessibility issue ${item.issueId}`,
    },
    help: {
      text:
        item.finding?.recommendation ??
        'Inspect the linked immutable run snapshot.',
    },
    properties: { tags: ['accessibility', 'longitudinal-backlog'] },
  }));
  const results = data.items.map((item, ruleIndex) => ({
    ruleId: item.issueId,
    ruleIndex,
    level:
      item.highestPriority === 'critical' || item.highestPriority === 'high'
        ? 'error'
        : item.highestPriority === 'medium'
          ? 'warning'
          : 'note',
    kind:
      item.workflowStatus === 'resolved' ||
      item.workflowStatus === 'false_positive'
        ? 'notApplicable'
        : item.workflowStatus === 'needs_review'
          ? 'review'
          : 'fail',
    message: {
      text: item.finding?.description ?? `Accessibility issue ${item.issueId}`,
    },
    locations:
      item.finding === undefined || httpUrl(item.finding.page.url) === undefined
        ? []
        : [
            {
              physicalLocation: {
                artifactLocation: { uri: httpUrl(item.finding.page.url)! },
              },
              logicalLocations: [
                {
                  name:
                    item.finding.component.selector ??
                    item.finding.component.name,
                  kind: item.finding.component.role ?? 'element',
                },
              ],
            },
          ],
    partialFingerprints: {
      'a11yAuditIssueId/v1': item.issueId,
      'a11yAuditFindingId/v1': item.latestFindingId,
    },
    properties: {
      issueId: item.issueId,
      findingId: item.latestFindingId,
      runId: item.latestRunId,
      workflowStatus: item.workflowStatus,
      observationCount: item.observationCount,
      ...(item.engineeringEffort === undefined
        ? {}
        : { engineeringEffort: item.engineeringEffort }),
    },
  }));
  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'a11y-audit',
            semanticVersion: '0.8.0',
            informationUri: 'https://github.com/GusRot/a11y-audit',
            rules,
          },
        },
        automationDetails: { id: `project/${data.project.id}` },
        results,
      },
    ],
  };
}

export async function persistProjectExports(
  projectDirectory: string,
  data: ProjectExportData,
): Promise<{ markdown: string; html: string; sarif: string }> {
  const [markdown, htmlPath, sarif] = await Promise.all([
    atomicWrite(
      projectDirectory,
      'backlog.md',
      createProjectMarkdownExport(data),
    ),
    atomicWrite(
      projectDirectory,
      'backlog.html',
      createProjectHtmlExport(data),
    ),
    atomicWrite(
      projectDirectory,
      'backlog.sarif',
      `${JSON.stringify(createProjectSarifExport(data), null, 2)}\n`,
    ),
  ]);
  return { markdown, html: htmlPath, sarif };
}

async function readSnapshotFinding(
  projectDirectory: string,
  runId: string,
  findingId: string,
): Promise<SerializedFindingRecord | undefined> {
  try {
    const report = JSON.parse(
      await readFile(
        join(projectDirectory, 'runs', runId, 'report.json'),
        'utf8',
      ),
    ) as SerializedJsonReport;
    assertValidJsonReport(report);
    return report.findings.find((finding) => finding.id === findingId);
  } catch {
    return undefined;
  }
}

async function atomicWrite(
  directory: string,
  filename: string,
  content: string,
): Promise<string> {
  const target = join(directory, filename);
  const temporary = join(directory, `.${filename}.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, content, {
      encoding: 'utf8',
      flag: 'wx',
      mode: 0o600,
    });
    await rename(temporary, target);
    return target;
  } catch (cause) {
    await unlink(temporary).catch(() => undefined);
    throw new ProjectExportError(
      `Unable to persist project export ${filename}`,
      { cause },
    );
  }
}
function priorityRank(value: string): number {
  return ['critical', 'high', 'medium', 'low'].indexOf(value);
}
function md(value: string): string {
  return value
    .replaceAll('\\', '\\\\')
    .replaceAll('[', '\\[')
    .replaceAll(']', '\\]')
    .replaceAll('*', '\\*')
    .replaceAll('_', '\\_')
    .replaceAll('`', '\\`')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/\s+/g, ' ')
    .trim();
}
function markdownDestination(value: string): string {
  return value
    .replaceAll('%', '%25')
    .replaceAll('<', '%3C')
    .replaceAll('>', '%3E')
    .replaceAll('\n', '%0A')
    .replaceAll('\r', '%0D');
}
function html(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
function attr(value: string): string {
  return html(value);
}
function urlPart(value: string): string {
  return encodeURIComponent(value);
}
function httpHref(value: string): string {
  return attr(httpUrl(value) ?? '#');
}
function httpUrl(value: string): string | undefined {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:'
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}
