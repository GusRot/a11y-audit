import { randomUUID } from 'node:crypto';
import {
  mkdir,
  readFile,
  readdir,
  rename,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';

import { parseFinding } from '../findings/index.js';
import {
  calculateBasePriorityScore,
  deriveLongitudinalOperationalPriority,
  rankOperationalBacklog,
  type BacklogRankingInput,
} from '../priority/index.js';
import {
  assertValidJsonReport,
  type SerializedJsonReport,
} from '../report/index.js';
import { readProjectBacklog } from './backlog-store.js';
import { readProjectHistory } from './history-store.js';
import { readProjectContract } from './project-contract.js';

export interface ProjectDashboardData {
  readonly project: {
    readonly id: string;
    readonly name: string;
    readonly origin: string;
    readonly updatedAt: string;
    readonly priorityPolicyVersion: string;
  };
  readonly issues: readonly {
    readonly id: string;
    readonly status: string;
    readonly priority: string;
    readonly component: string;
    readonly route: string;
    readonly firstSeen: string;
    readonly lastSeen: string;
    readonly observations: number;
    readonly runIds: readonly string[];
    readonly engineeringEffort?: number;
    readonly severity: string;
    readonly baseScore: number | null;
    readonly dataCoverage: number | null;
    readonly impactRank: number | null;
    readonly deliveryRank: number | null;
    readonly deliveryScore: number | null;
    readonly quickWin: boolean;
    readonly priorityPolicyVersion: string | null;
  }[];
  readonly runs: readonly {
    readonly id: string;
    readonly status: string;
    readonly finishedAt: string;
    readonly findings: number;
    readonly issueIds: readonly string[];
  }[];
  readonly history: readonly {
    readonly type: string;
    readonly issueId: string;
    readonly runId: string;
    readonly occurredAt: string;
    readonly actor: string;
    readonly reason: string;
    readonly transition?: string;
  }[];
}

export class ProjectDashboardError extends Error {
  readonly code = 'dashboard_generation_failed';

  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, { cause: options?.cause });
    this.name = 'ProjectDashboardError';
  }
}

export async function createProjectDashboardData(
  projectDirectory: string,
): Promise<ProjectDashboardData> {
  const [project, backlog, history, runs] = await Promise.all([
    readProjectContract(projectDirectory),
    readProjectBacklog(projectDirectory),
    readProjectHistory(projectDirectory),
    readDashboardRuns(projectDirectory),
  ]);
  const projectedIssues = await Promise.all(
    backlog.issues.map(async (issue) => {
      const latest = issue.observations.at(-1)!;
      const finding = await readLatestFinding(
        projectDirectory,
        latest.run_id,
        latest.finding_id,
      );
      const priority =
        finding === undefined
          ? undefined
          : deriveLongitudinalOperationalPriority({
              finding,
              issue,
              history,
            });
      const basePriority =
        priority === undefined
          ? undefined
          : calculateBasePriorityScore(priority.dimensions, {
              version: project.priority_policy.score_algorithm_version,
              weights: project.priority_policy.weights,
              scales: project.priority_policy.scales,
            });
      return {
        issue,
        severity: priority?.dimensions.severity.value,
        basePriority,
      };
    }),
  );
  const rankable: BacklogRankingInput[] = projectedIssues
    .filter(
      (item) =>
        item.severity !== undefined &&
        item.basePriority !== undefined &&
        !['resolved', 'accepted_risk', 'false_positive'].includes(
          item.issue.workflow_status,
        ),
    )
    .map((item) => ({
      issueId: item.issue.issue_id,
      severity: item.severity!,
      basePriority: item.basePriority!,
      ...(item.issue.engineering_effort === undefined
        ? {}
        : { engineeringEffort: item.issue.engineering_effort }),
    }));
  const impactRanking = new Map(
    rankOperationalBacklog(rankable, {
      view: 'impact-first',
      policyVersion: project.priority_policy.ranking_algorithm_version,
    }).map((item) => [item.issueId, item]),
  );
  const deliveryRanking = new Map(
    rankOperationalBacklog(rankable, {
      view: 'delivery',
      policyVersion: project.priority_policy.ranking_algorithm_version,
    }).map((item) => [item.issueId, item]),
  );
  const issues = projectedIssues
    .map(({ issue, severity, basePriority }) => {
      const impact = impactRanking.get(issue.issue_id);
      const delivery = deliveryRanking.get(issue.issue_id);
      return {
        id: issue.issue_id,
        status: issue.workflow_status,
        priority: issue.highest_observed_priority,
        component:
          issue.fingerprints.at(-1)?.signals.component_name ?? 'unknown',
        route: issue.fingerprints.at(-1)?.signals.normalized_route ?? '/',
        firstSeen: issue.first_seen_at,
        lastSeen: issue.last_seen_at,
        observations: issue.observation_count,
        runIds: issue.observations.map((observation) => observation.run_id),
        ...(issue.engineering_effort === undefined
          ? {}
          : { engineeringEffort: issue.engineering_effort }),
        severity: severity ?? 'unknown',
        baseScore: basePriority?.score ?? null,
        dataCoverage: basePriority?.dataCoverage ?? null,
        impactRank: impact?.rank ?? null,
        deliveryRank: delivery?.rank ?? null,
        deliveryScore: delivery?.deliveryScore ?? null,
        quickWin:
          issue.engineering_effort !== undefined &&
          issue.engineering_effort <=
            project.priority_policy.quick_win.maximum_engineering_effort &&
          (basePriority?.score ?? 0) >=
            project.priority_policy.quick_win.minimum_base_score,
        priorityPolicyVersion: basePriority?.policyVersion ?? null,
      };
    })
    .sort(
      (left, right) =>
        (left.impactRank ?? Number.MAX_SAFE_INTEGER) -
          (right.impactRank ?? Number.MAX_SAFE_INTEGER) ||
        left.id.localeCompare(right.id),
    );
  return {
    project: {
      id: project.id,
      name: project.name,
      origin: project.target.authorized_origin,
      updatedAt: backlog.updated_at,
      priorityPolicyVersion: project.priority_policy.version,
    },
    issues,
    runs: runs.map((run) => ({
      ...run,
      issueIds: backlog.issues
        .filter((issue) =>
          issue.observations.some(
            (observation) => observation.run_id === run.id,
          ),
        )
        .map((issue) => issue.issue_id),
    })),
    history: history
      .map((event) => ({
        type: event.type,
        issueId: event.issue_id,
        runId: event.run_id,
        occurredAt: event.occurred_at,
        actor: `${event.actor.type}:${event.actor.id}`,
        reason: event.reason,
        ...(event.type === 'workflow_transition'
          ? { transition: `${event.from} → ${event.to}` }
          : event.type === 'engineering_effort_changed'
            ? {
                transition: `engineering effort ${event.from ?? 'not_estimated'} → ${event.to}`,
              }
            : {}),
      }))
      .reverse(),
  };
}

export function createProjectDashboardHtml(data: ProjectDashboardData): string {
  const counts = countStatuses(data.issues.map((issue) => issue.status));
  const issueRows = data.issues
    .map(
      (
        issue,
      ) => `<tr data-status="${attribute(issue.status)}" data-impact-rank="${issue.impactRank ?? 999999}" data-delivery-rank="${issue.deliveryRank ?? 999999}">
        <td data-rank>${issue.impactRank ?? '—'}</td><th scope="row"><code>${text(issue.id)}</code>${issue.quickWin ? ' <strong title="Alto valor relativo ao esforço">Quick win</strong>' : ''}</th>
        <td>${text(issue.status)}</td><td>${text(issue.severity)}</td><td>${issue.baseScore ?? '—'}${issue.dataCoverage === null ? '' : ` <small>(${Math.round(issue.dataCoverage * 100)}% dados)</small>`}</td>
        <td>${text(issue.component)}</td><td><code>${text(issue.route)}</code></td>
        <td>${issue.observations}</td><td>${text(issue.lastSeen)}</td>
        <td><label for="effort-${attribute(issue.id)}" class="visually-hidden">Esforço de ${text(issue.id)}</label><select id="effort-${attribute(issue.id)}" data-effort="${attribute(issue.id)}" aria-describedby="effort-status"><option value="">Não estimado</option>${[1, 2, 3, 5, 8, 13, 21].map((point) => `<option value="${point}"${issue.engineeringEffort === point ? ' selected' : ''}>${point}</option>`).join('')}</select><button type="button" data-save-effort="${attribute(issue.id)}" aria-describedby="effort-status">Salvar <span class="visually-hidden">esforço de ${text(issue.id)}</span></button></td>
      </tr>`,
    )
    .join('');
  const runRows = data.runs
    .map(
      (run) =>
        `<tr><th scope="row"><a href="runs/${attribute(run.id)}/report.html"><code>${text(run.id)}</code></a></th><td>${text(run.status)}</td><td>${text(run.finishedAt)}</td><td>${run.findings}</td><td>${run.issueIds.length}</td></tr>`,
    )
    .join('');
  const history = data.history
    .map(
      (event) =>
        `<li><time datetime="${attribute(event.occurredAt)}">${text(event.occurredAt)}</time> — <code>${text(event.issueId)}</code> — ${text(event.transition ?? event.type)}<br><small>${text(event.actor)}: ${text(event.reason)} (<code>${text(event.runId)}</code>)</small></li>`,
    )
    .join('');
  const safeData = JSON.stringify(data).replaceAll('<', '\\u003c');
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Dashboard de acessibilidade — ${text(data.project.name)}</title>
<style>
:root{color-scheme:light dark;font-family:system-ui,sans-serif;line-height:1.5}body{margin:0 auto;max-width:90rem;padding:1rem}a{text-underline-offset:.2em}:focus-visible{outline:.2rem solid #0b78d0;outline-offset:.2rem}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(10rem,1fr));gap:1rem}.card,section{border:1px solid ButtonBorder;border-radius:.6rem;padding:1rem;margin-block:1rem}.card strong{display:block;font-size:1.8rem}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid ButtonBorder;padding:.55rem;text-align:left}thead th{position:sticky;top:0;background:Canvas}.table-wrap{overflow:auto}label{font-weight:700}select,input,button{margin:.4rem;padding:.35rem}li{margin-block:.45rem}.skip{position:absolute;top:-5rem}.skip:focus{top:.5rem}.muted{color:GrayText}.visually-hidden{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
</style></head><body><a class="skip" href="#main">Ir para o conteúdo</a>
<header><h1>Dashboard longitudinal</h1><p><strong>${text(data.project.name)}</strong> — <a href="${safeHttpHref(data.project.origin)}">${text(data.project.origin)}</a></p><nav aria-label="Exportações do backlog"><a href="backlog.html">HTML</a> · <a href="backlog.md">Markdown</a> · <a href="backlog.sarif">SARIF</a></nav><p class="muted">Atualizado em ${text(data.project.updatedAt)} · política de prioridade ${text(data.project.priorityPolicyVersion)}</p></header>
<main id="main" tabindex="-1">
<section aria-labelledby="summary"><h2 id="summary">Backlog atual</h2><div class="cards">
${card('Total', data.issues.length)}${card('Abertas', counts['open'] ?? 0)}${card('Regressões', counts['regressed'] ?? 0)}${card('Não observadas', counts['not_observed'] ?? 0)}${card('Resolvidas', counts['resolved'] ?? 0)}${card('Runs', data.runs.length)}
</div><label for="status-filter">Filtrar por estado</label><select id="status-filter"><option value="">Todos</option>${Object.keys(
    counts,
  )
    .sort()
    .map((status) => `<option>${text(status)}</option>`)
    .join(
      '',
    )}</select><label for="backlog-view">Ordenação</label><select id="backlog-view"><option value="impact">Impacto primeiro</option><option value="delivery">Entrega</option></select><span id="ranking-status" role="status" aria-live="polite" aria-atomic="true"></span><br><label for="effort-actor">Autor da estimativa</label><input id="effort-actor" autocomplete="name" placeholder="nome ou equipe" aria-describedby="effort-status"><button id="refresh-ranking" type="button" disabled aria-controls="issues" aria-describedby="effort-status">Atualizar ordenação com estimativas salvas</button><p id="effort-status" role="status" aria-live="polite" aria-atomic="true"></p>
<div class="table-wrap"><table id="issues"><thead><tr><th>Posição</th><th>Issue</th><th>Estado</th><th>Severidade</th><th>Score-base</th><th>Componente</th><th>Rota</th><th>Observações</th><th>Última ocorrência</th><th>Esforço (pontos)</th></tr></thead><tbody>${issueRows || '<tr><td colspan="10">Nenhuma issue reconciliada.</td></tr>'}</tbody></table></div></section>
<section aria-labelledby="trend"><h2 id="trend">Tendência por run</h2><div class="table-wrap"><table><thead><tr><th>Run</th><th>Estado</th><th>Finalizado</th><th>Findings</th><th>Issues observadas</th></tr></thead><tbody>${runRows || '<tr><td colspan="5">Nenhum run finalizado.</td></tr>'}</tbody></table></div></section>
<section aria-labelledby="compare"><h2 id="compare">Comparar runs</h2><label for="run-a">Run A</label><select id="run-a"></select><label for="run-b">Run B</label><select id="run-b"></select><button id="compare-button" type="button">Comparar</button><div id="diff" aria-live="polite"><p>Selecione dois runs.</p></div></section>
<section aria-labelledby="history"><h2 id="history">Histórico e regressões</h2><ol>${history || '<li>Nenhum evento registrado.</li>'}</ol></section>
</main><script type="application/json" id="dashboard-data">${safeData}</script><script src="dashboard.js"></script></body></html>\n`;
}

export async function persistProjectDashboard(
  projectDirectory: string,
  data: ProjectDashboardData,
): Promise<{ readonly html: string; readonly script: string }> {
  const html = createProjectDashboardHtml(data);
  await mkdir(projectDirectory, { recursive: true });
  const htmlPath = await atomicWrite(projectDirectory, 'dashboard.html', html);
  const scriptPath = await atomicWrite(
    projectDirectory,
    'dashboard.js',
    DASHBOARD_SCRIPT,
  );
  return { html: htmlPath, script: scriptPath };
}

async function readLatestFinding(
  projectDirectory: string,
  runId: string,
  findingId: string,
) {
  try {
    const report = JSON.parse(
      await readFile(
        join(projectDirectory, 'runs', runId, 'report.json'),
        'utf8',
      ),
    ) as SerializedJsonReport;
    assertValidJsonReport(report);
    const finding = report.findings.find((item) => item.id === findingId);
    return finding === undefined ? undefined : parseFinding(finding);
  } catch {
    return undefined;
  }
}

async function readDashboardRuns(projectDirectory: string): Promise<
  readonly {
    id: string;
    status: string;
    finishedAt: string;
    findings: number;
  }[]
> {
  let entries;
  try {
    entries = await readdir(join(projectDirectory, 'runs'), {
      withFileTypes: true,
    });
  } catch {
    return [];
  }
  const runs = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory())
      .map(async (entry) => {
        try {
          const report = JSON.parse(
            await readFile(
              join(projectDirectory, 'runs', entry.name, 'report.json'),
              'utf8',
            ),
          ) as Record<string, unknown>;
          const manifest = report['run_manifest'] as Record<string, unknown>;
          const findings = report['findings'];
          return {
            id: entry.name,
            status: String(manifest['status']),
            finishedAt: String(manifest['finished_at']),
            findings: Array.isArray(findings) ? findings.length : 0,
          };
        } catch {
          return {
            id: entry.name,
            status: 'incomplete',
            finishedAt: '',
            findings: 0,
          };
        }
      }),
  );
  return runs.sort(
    (left, right) =>
      left.finishedAt.localeCompare(right.finishedAt) ||
      left.id.localeCompare(right.id),
  );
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
    throw new ProjectDashboardError(`Unable to persist ${filename}`, { cause });
  }
}

function countStatuses(values: readonly string[]): Record<string, number> {
  const result: Record<string, number> = {};
  for (const value of values) result[value] = (result[value] ?? 0) + 1;
  return result;
}
function card(label: string, value: number): string {
  return `<div class="card"><span>${text(label)}</span><strong>${value}</strong></div>`;
}
function text(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
function attribute(value: string): string {
  return text(value);
}
function safeHttpHref(value: string): string {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:'
      ? attribute(url.href)
      : '#';
  } catch {
    return '#';
  }
}

const DASHBOARD_SCRIPT = `(() => {
  const data = JSON.parse(document.getElementById('dashboard-data').textContent);
  const filter = document.getElementById('status-filter');
  filter.addEventListener('change', () => document.querySelectorAll('#issues tbody tr[data-status]').forEach(row => { row.hidden = filter.value !== '' && row.dataset.status !== filter.value; }));
  const backlogView = document.getElementById('backlog-view'); const rankingStatus = document.getElementById('ranking-status');
  backlogView.addEventListener('change', () => {
    const field = backlogView.value === 'delivery' ? 'deliveryRank' : 'impactRank'; const rows = [...document.querySelectorAll('#issues tbody tr[data-status]')]; rows.sort((left, right) => Number(left.dataset[field]) - Number(right.dataset[field]) || left.textContent.localeCompare(right.textContent)); const body = document.querySelector('#issues tbody'); for (const row of rows) { body.append(row); const issue = data.issues.find(item => row.querySelector('code')?.textContent === item.id); row.querySelector('[data-rank]').textContent = issue?.[field] ?? '—'; } rankingStatus.textContent = backlogView.value === 'delivery' ? 'Ordenado para entrega, preservando pisos de severidade.' : 'Ordenado por impacto, sem usar esforço.';
  });
  const effortStatus = document.getElementById('effort-status'); const refreshRanking = document.getElementById('refresh-ranking'); let lastSavedIssue = '';
  try { const restored = JSON.parse(sessionStorage.getItem('a11y-audit-ranking-refresh') || 'null'); sessionStorage.removeItem('a11y-audit-ranking-refresh'); if (restored?.view === 'delivery') { backlogView.value = 'delivery'; backlogView.dispatchEvent(new Event('change')); } if (typeof restored?.issueId === 'string') { const restoredButton = document.querySelector('[data-save-effort="' + CSS.escape(restored.issueId) + '"]'); if (restoredButton) { restoredButton.focus(); effortStatus.textContent = 'Ordenação atualizada. O foco voltou ao esforço de ' + restored.issueId + '.'; } } } catch {}
  for (const button of document.querySelectorAll('[data-save-effort]')) button.addEventListener('click', async () => {
    const issueId = button.dataset.saveEffort; const select = document.querySelector('[data-effort="' + CSS.escape(issueId) + '"]'); const actor = document.getElementById('effort-actor').value.trim();
    if (!select.value) { effortStatus.textContent = 'Selecione os story points antes de salvar.'; select.focus(); return; }
    if (!actor) { effortStatus.textContent = 'Informe o autor da estimativa antes de salvar.'; document.getElementById('effort-actor').focus(); return; }
    button.disabled = true; button.setAttribute('aria-busy', 'true'); effortStatus.textContent = 'Salvando esforço de ' + issueId + '…';
    try { const response = await fetch('/api/issues/' + encodeURIComponent(issueId) + '/effort', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ points: Number(select.value), actor }) }); if (!response.ok) throw new Error(await response.text()); lastSavedIssue = issueId; refreshRanking.disabled = false; effortStatus.textContent = 'Esforço de ' + issueId + ' salvo como ' + select.value + ' pontos. A ordem atual foi mantida. Use Atualizar ordenação quando estiver pronto.'; }
    catch { effortStatus.textContent = 'Não foi possível salvar o esforço de ' + issueId + '.'; }
    finally { button.disabled = false; button.removeAttribute('aria-busy'); button.focus(); }
  });
  refreshRanking.addEventListener('click', () => { try { sessionStorage.setItem('a11y-audit-ranking-refresh', JSON.stringify({ issueId: lastSavedIssue, view: backlogView.value })); } catch {} window.location.reload(); });
  const a = document.getElementById('run-a'); const b = document.getElementById('run-b');
  for (const run of data.runs) { for (const select of [a,b]) { const option = document.createElement('option'); option.value = run.id; option.textContent = run.id; select.append(option); } }
  if (data.runs.length > 1) b.selectedIndex = data.runs.length - 1;
  document.getElementById('compare-button').addEventListener('click', () => {
    const left = data.runs.find(run => run.id === a.value); const right = data.runs.find(run => run.id === b.value); const target = document.getElementById('diff'); target.replaceChildren();
    if (!left || !right) { target.textContent = 'Selecione dois runs válidos.'; return; }
    const leftIds = new Set(left.issueIds); const rightIds = new Set(right.issueIds);
    const groups = [['Novas no run B', [...rightIds].filter(id => !leftIds.has(id))], ['Não observadas no run B', [...leftIds].filter(id => !rightIds.has(id))], ['Persistentes', [...rightIds].filter(id => leftIds.has(id))]];
    for (const [label, ids] of groups) { const heading = document.createElement('h3'); heading.textContent = label + ' (' + ids.length + ')'; target.append(heading); const list = document.createElement('ul'); for (const id of ids) { const item = document.createElement('li'); item.textContent = id; list.append(item); } target.append(list); }
  });
})();\n`;
