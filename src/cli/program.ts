import { Command } from 'commander';
import { resolve } from 'node:path';
import { EvidenceStore, type EvidenceRecord } from '../evidence/index.js';
import {
  collectLighthouseEvidence,
  LocalLighthouseProvider,
  selectIndependentLighthouseStates,
} from '../lighthouse/index.js';

import { AuditRunFailedError } from './error-handling.js';
import {
  createCliProject,
  importLegacyProjectRun,
  listCliProjects,
  reconcileCliProjectRun,
  reserveCliProjectRun,
  resolveProjectProtocolPath,
  showCliProject,
  updateCliProjectEngineeringEffort,
} from './project-command.js';
import { redactSensitiveText, redactUrl } from '../privacy/index.js';
import {
  createProjectDashboardData,
  createProjectExportData,
  finalizeProjectRunSnapshot,
  persistProjectDashboard,
  persistProjectExports,
} from '../project/index.js';
import {
  createHtmlReport,
  createJsonReport,
  createMarkdownReport,
  createManualAtVerificationPackage,
  createSarifReport,
  persistHtmlReport,
  persistJsonReport,
  persistMarkdownReport,
  persistManualAtVerificationPackage,
  persistSarifReport,
  type ReportCoverageInput,
} from '../report/index.js';

import {
  DEFAULT_BROWSER_TIMEOUT_MS,
  prepareRunConfiguration,
  RunConfigurationError,
  type PreparedRunConfiguration,
  type RunCommandInput,
} from './run-command.js';
import {
  createRunManifest,
  collectRunInstrumentVersions,
  executePreparedBrowserAudit,
  persistRunManifest,
  type AuditRunResult,
  type SerializedRunManifest,
  type RunInstrumentVersions,
} from '../run/index.js';

export interface CliDependencies {
  readonly prepareRun?: (
    input: RunCommandInput,
  ) => Promise<PreparedRunConfiguration>;
  readonly writeOutput?: (message: string) => void;
  readonly executeRun?: (
    configuration: PreparedRunConfiguration,
  ) => Promise<AuditRunResult>;
  readonly persistManifest?: (
    outputDirectory: string,
    manifest: SerializedRunManifest,
  ) => Promise<string>;
  readonly collectInstruments?: () => Promise<RunInstrumentVersions>;
  readonly collectLighthouse?: (
    configuration: PreparedRunConfiguration,
    result: AuditRunResult,
  ) => Promise<readonly EvidenceRecord[]>;
  readonly persistReports?: (
    outputDirectory: string,
    manifest: SerializedRunManifest,
    result: AuditRunResult,
    coverage: ReportCoverageInput,
  ) => Promise<PersistedReportPaths>;
}

export interface PersistedReportPaths {
  readonly json: string;
  readonly markdown: string;
  readonly html: string;
  readonly sarif: string;
  readonly manualAtJson: string;
  readonly manualAtMarkdown: string;
}

export function createProgram(dependencies: CliDependencies = {}): Command {
  const prepareRun = dependencies.prepareRun ?? prepareRunConfiguration;
  const writeOutput =
    dependencies.writeOutput ?? ((message) => console.log(message));
  const executeRun = dependencies.executeRun ?? executePreparedBrowserAudit;
  const persistManifest = dependencies.persistManifest ?? persistRunManifest;
  const collectInstruments =
    dependencies.collectInstruments ?? collectRunInstrumentVersions;
  const collectLighthouse =
    dependencies.collectLighthouse ?? collectIndependentLighthouseEvidence;
  const persistReports = dependencies.persistReports ?? persistAuditReports;
  const program = new Command();

  program.exitOverride().configureOutput({ writeErr: () => undefined });

  program
    .name('a11y-audit')
    .description('Auditoria prioritária de acessibilidade para e-commerce')
    .version('1.1.0')
    .action(() => {
      program.outputHelp();
    });

  program
    .command('run')
    .description('Valida e prepara uma execução segura de auditoria')
    .requiredOption('--url <url>', 'URL HTTP(S) do e-commerce auditado')
    .requiredOption('--protocol <file>', 'arquivo YAML do protocolo')
    .option('--output <directory>', 'diretório dos artefatos', 'runs')
    .option('--headed', 'exibir o navegador durante a execução', false)
    .option(
      '--lighthouse',
      'executar Lighthouse local complementar nos estados suportados',
      false,
    )
    .option(
      '--trusted-certificate-spki <sha256-base64>',
      'confiar somente no certificado com este hash SPKI SHA-256',
    )
    .option(
      '--timeout <milliseconds>',
      'timeout das operações do navegador',
      String(DEFAULT_BROWSER_TIMEOUT_MS),
    )
    .option(
      '--ai-provider <provider>',
      'provider de IA: none ou openai',
      'none',
    )
    .option('--ai-model <model>', 'modelo do provider de IA')
    .option('--ai-timeout <milliseconds>', 'timeout de cada chamada de IA')
    .option('--ai-attempts <count>', 'máximo de tentativas por chamada de IA')
    .option(
      '--ai-max-output-tokens <count>',
      'limite de tokens de saída por chamada de IA',
    )
    .action((options: RunCommandInput) => performAudit(options));

  const project = program
    .command('project')
    .description('Gerencia projetos e seus runs longitudinais');

  project
    .command('create')
    .requiredOption('--id <id>', 'identificador estável em slug')
    .requiredOption('--name <name>', 'nome do projeto')
    .requiredOption('--url <url>', 'origem HTTP(S) autorizada')
    .requiredOption('--protocol <file>', 'arquivo YAML do protocolo')
    .option('--projects <directory>', 'diretório de projetos', 'projects')
    .option('--headed', 'executar com navegador visível', false)
    .option('--lighthouse', 'habilitar Lighthouse', false)
    .option(
      '--timeout <milliseconds>',
      'timeout do navegador',
      String(DEFAULT_BROWSER_TIMEOUT_MS),
    )
    .option(
      '--ai-provider <provider>',
      'provider de IA: none ou openai',
      'none',
    )
    .option('--ai-model <model>', 'modelo do provider de IA')
    .option('--ai-timeout <milliseconds>', 'timeout de cada chamada de IA')
    .option('--ai-attempts <count>', 'máximo de tentativas por chamada de IA')
    .option(
      '--ai-max-output-tokens <count>',
      'limite de tokens de saída por chamada de IA',
    )
    .action(async (options) => {
      const inspected = await prepareRun({
        url: options.url,
        protocol: options.protocol,
        output: joinProjectOutput(options.projects, options.id),
        headed: options.headed,
        timeout: options.timeout,
        lighthouse: options.lighthouse,
        aiProvider: options.aiProvider,
        aiModel: options.aiModel,
        aiTimeout: options.aiTimeout,
        aiAttempts: options.aiAttempts,
        aiMaxOutputTokens: options.aiMaxOutputTokens,
      });
      const created = await createCliProject({
        projectsDirectory: options.projects,
        id: options.id,
        name: options.name,
        targetUrl: inspected.targetUrl,
        protocolPath: inspected.protocolPath,
        protocolId: inspected.protocol.metadata.id,
        protocolVersion: inspected.protocol.metadata.version,
        headless: inspected.headless,
        browserTimeoutMs: inspected.browserTimeoutMs,
        lighthouseEnabled: inspected.lighthouseEnabled === true,
        ...(inspected.ai === undefined ? {} : { ai: inspected.ai }),
      });
      writeOutput(
        `Projeto criado: ${created.directory}\nContrato: ${created.contractPath}`,
      );
    });

  project
    .command('list')
    .option('--projects <directory>', 'diretório de projetos', 'projects')
    .action(async (options) => {
      const projects = await listCliProjects(options.projects);
      writeOutput(
        projects.length === 0
          ? 'Nenhum projeto encontrado.'
          : projects
              .map(
                (item) =>
                  `${item.id}\t${item.name}\t${item.authorizedOrigin}\truns=${item.runCount}`,
              )
              .join('\n'),
      );
    });

  project
    .command('show <id>')
    .option('--projects <directory>', 'diretório de projetos', 'projects')
    .option('--json', 'emitir JSON estruturado', false)
    .action(async (id, options) => {
      const details = await showCliProject(options.projects, id);
      writeOutput(
        options.json
          ? JSON.stringify(details, null, 2)
          : [
              `Projeto: ${details.id} — ${details.name}`,
              `Origem: ${details.authorizedOrigin}`,
              `Protocolo: ${details.protocol.id}@${details.protocol.definition_version}`,
              `Runs: ${details.runCount}`,
              `Diretório: ${details.directory}`,
            ].join('\n'),
      );
    });

  project
    .command('run <id>')
    .option('--projects <directory>', 'diretório de projetos', 'projects')
    .option('--headed', 'sobrescrever para navegador visível', false)
    .option('--lighthouse', 'sobrescrever para habilitar Lighthouse', false)
    .option('--no-ai', 'desabilitar IA somente neste run')
    .action(async (id, options) => {
      const reserved = await reserveCliProjectRun(options.projects, id);
      await performAudit(
        {
          url: reserved.project.target.authorized_origin,
          protocol: resolveProjectProtocolPath(
            joinProjectOutput(options.projects, id),
            reserved.project,
          ),
          output: reserved.directory,
          headed: options.headed || !reserved.project.configuration.headless,
          timeout: String(reserved.project.configuration.browser_timeout_ms),
          lighthouse:
            options.lighthouse ||
            reserved.project.configuration.lighthouse_enabled,
          aiProvider:
            options.ai === false
              ? 'none'
              : reserved.project.configuration.ai.provider,
          ...(options.ai === false ||
          reserved.project.configuration.ai.provider === 'none'
            ? {}
            : {
                aiModel: reserved.project.configuration.ai.model,
                aiTimeout: String(reserved.project.configuration.ai.timeoutMs),
                aiAttempts: String(
                  reserved.project.configuration.ai.maxAttempts,
                ),
                aiMaxOutputTokens: String(
                  reserved.project.configuration.ai.maxOutputTokens,
                ),
              }),
        },
        reserved.runId,
        joinProjectOutput(options.projects, id),
      );
    });

  project
    .command('import <id> <run-directory>')
    .option('--projects <directory>', 'diretório de projetos', 'projects')
    .action(async (id, runDirectory, options) => {
      const snapshot = await importLegacyProjectRun({
        projectsDirectory: options.projects,
        projectId: id,
        sourceDirectory: runDirectory,
      });
      writeOutput(
        `Run importado: ${snapshot.run_id}\nArquivos verificados: ${snapshot.files.length}`,
      );
    });

  project
    .command('dashboard <id>')
    .description('gera dashboard longitudinal estático')
    .option('--projects <directory>', 'diretório de projetos', 'projects')
    .action(async (id, options) => {
      const projectDirectory = joinProjectOutput(options.projects, id);
      const paths = await persistProjectDashboard(
        projectDirectory,
        await createProjectDashboardData(projectDirectory),
      );
      writeOutput(`Dashboard: ${paths.html}`);
    });

  project
    .command('export <id>')
    .description('gera backlog longitudinal em Markdown, HTML e SARIF')
    .option('--projects <directory>', 'diretório de projetos', 'projects')
    .action(async (id, options) => {
      const projectDirectory = joinProjectOutput(options.projects, id);
      const paths = await persistProjectExports(
        projectDirectory,
        await createProjectExportData(projectDirectory),
      );
      writeOutput(
        `Backlog Markdown: ${paths.markdown}\nBacklog HTML: ${paths.html}\nBacklog SARIF: ${paths.sarif}`,
      );
    });

  project
    .command('effort <id> <issue-id>')
    .description('registra esforço manual em story points')
    .requiredOption(
      '--points <points>',
      'story points: 1, 2, 3, 5, 8, 13 ou 21',
    )
    .requiredOption('--actor <actor>', 'pessoa ou equipe responsável')
    .option('--reason <reason>', 'motivo ou contexto da estimativa')
    .option('--projects <directory>', 'diretório de projetos', 'projects')
    .action(async (id, issueId, options) => {
      const projectDirectory = joinProjectOutput(options.projects, id);
      const effort = parseEngineeringEffort(options.points);
      const result = await updateCliProjectEngineeringEffort({
        projectDirectory,
        issueId,
        effort,
        actorId: options.actor,
        ...(options.reason === undefined ? {} : { reason: options.reason }),
      });
      await persistProjectDashboard(
        projectDirectory,
        await createProjectDashboardData(projectDirectory),
      );
      await persistProjectExports(
        projectDirectory,
        await createProjectExportData(projectDirectory),
      );
      writeOutput(
        result.changed
          ? `Esforço atualizado: ${issueId} = ${effort} pontos`
          : `Esforço inalterado: ${issueId} = ${effort} pontos`,
      );
    });

  async function performAudit(
    options: RunCommandInput,
    reservedRunId?: string,
    projectDirectory?: string,
  ): Promise<void> {
    const basePrepared = await prepareRun(options);
    const prepared =
      reservedRunId === undefined
        ? basePrepared
        : { ...basePrepared, runId: reservedRunId };
    writeOutput('Auditoria preparada. Iniciando execução...');
    const browserResult = await executeRun(prepared);
    const lighthouseEvidence = prepared.lighthouseEnabled
      ? await collectLighthouse(prepared, browserResult)
      : [];
    const result = appendLighthouseEvidence(browserResult, lighthouseEvidence);
    if (reservedRunId !== undefined && result.id !== reservedRunId) {
      throw new Error('Project run returned an unexpected run ID');
    }
    const collectedInstruments = await collectInstruments();
    const axeInstruments = result.evidence.some(
      (evidence) => evidence.source.type === 'axe',
    )
      ? {
          ...collectedInstruments,
          axe: {
            status: 'used' as const,
            version: collectedInstruments.axe.version,
          },
        }
      : collectedInstruments;
    const usedLighthouseEvidence = result.evidence.find(
      (evidence) => evidence.source.type === 'lighthouse',
    );
    const instruments =
      usedLighthouseEvidence?.source.version === undefined
        ? axeInstruments
        : {
            ...axeInstruments,
            lighthouse: {
              status: 'used' as const,
              version: usedLighthouseEvidence.source.version,
            },
          };
    writeOutput('Execução concluída. Gerando relatórios...');
    const manifest = createRunManifest(prepared, result, instruments);
    const manifestPath = await persistManifest(
      prepared.outputDirectory,
      manifest,
    );
    const reportPaths = await persistReports(
      prepared.outputDirectory,
      manifest,
      result,
      {
        excludedTargets: prepared.protocol.tests.flatMap((test) =>
          test.executor.actions.flatMap((action) =>
            action.type === 'run_axe' ? (action.excludedTargets ?? []) : [],
          ),
        ),
      },
    );
    if (projectDirectory !== undefined) {
      await finalizeProjectRunSnapshot({
        projectDirectory,
        runId: result.id,
      });
      await reconcileCliProjectRun({
        projectDirectory,
        runId: result.id,
        observedAt: result.finishedAt,
        findings: result.findings,
      });
      await persistProjectDashboard(
        projectDirectory,
        await createProjectDashboardData(projectDirectory),
      );
      await persistProjectExports(
        projectDirectory,
        await createProjectExportData(projectDirectory, result.finishedAt),
      );
    }
    writeOutput(formatRunResult(prepared, result, manifestPath, reportPaths));
    if (result.status === 'failed') {
      throw new AuditRunFailedError(
        result.tests.some(
          (test) =>
            test.status === 'failed' && test.error.code === 'policy_blocked',
        ),
      );
    }
  }

  return program;
}

function joinProjectOutput(
  projectsDirectory: string,
  projectId: string,
): string {
  return resolve(projectsDirectory, projectId);
}

function parseEngineeringEffort(value: string): 1 | 2 | 3 | 5 | 8 | 13 | 21 {
  const parsed = Number(value);
  if (![1, 2, 3, 5, 8, 13, 21].includes(parsed)) {
    throw new RunConfigurationError(
      'Engineering effort must be one of 1, 2, 3, 5, 8, 13, or 21',
    );
  }
  return parsed as 1 | 2 | 3 | 5 | 8 | 13 | 21;
}

async function collectIndependentLighthouseEvidence(
  configuration: PreparedRunConfiguration,
  result: AuditRunResult,
): Promise<readonly EvidenceRecord[]> {
  const selection = selectIndependentLighthouseStates({
    targetUrl: configuration.targetUrl,
    result,
  });
  const evidence: EvidenceRecord[] = [];
  for (const [index, target] of selection.targets.entries()) {
    evidence.push(
      await collectLighthouseEvidence({
        provider: new LocalLighthouseProvider(undefined, {
          ...(configuration.trustedCertificateSpki === undefined
            ? {}
            : {
                trustedCertificateSpki: configuration.trustedCertificateSpki,
              }),
        }),
        url: target.url,
        runId: result.id,
        testId: target.testId,
        page: {
          id: `page_lighthouse_${target.id}`,
          url: target.url,
          journeyStage: target.journeyStage,
          state:
            target.provenanceEvidenceId === undefined
              ? 'independent_navigation'
              : `independent_navigation_from:${target.provenanceEvidenceId}`,
        },
        action: {
          sequence: index + 1,
          type: 'capture',
          id: `lighthouse_${target.id}`,
        },
        evidenceId: `evidence_lighthouse_${target.id}`,
        capturedAt: new Date().toISOString(),
        store: new EvidenceStore(configuration.outputDirectory, result.id),
      }),
    );
  }
  return evidence;
}

function appendLighthouseEvidence(
  result: AuditRunResult,
  evidence: readonly EvidenceRecord[],
): AuditRunResult {
  if (evidence.length === 0) return result;
  const idsByTest = new Map<string, string[]>();
  for (const item of evidence) {
    const ids = idsByTest.get(item.testId) ?? [];
    ids.push(item.id);
    idsByTest.set(item.testId, ids);
  }
  return {
    ...result,
    evidence: [...result.evidence, ...evidence],
    tests: result.tests.map((test) => {
      const ids = idsByTest.get(test.testId);
      return ids === undefined || test.status !== 'completed'
        ? test
        : { ...test, evidenceIds: [...test.evidenceIds, ...ids] };
    }),
  };
}

function formatRunResult(
  configuration: PreparedRunConfiguration,
  result: AuditRunResult,
  manifestPath: string,
  reportPaths: PersistedReportPaths,
): string {
  const priorities = ['critical', 'high', 'medium', 'low'] as const;
  const priorityCounts = Object.fromEntries(
    priorities.map((priority) => [
      priority,
      result.findings.filter(
        (finding) =>
          finding.finalPriority === priority &&
          (finding.status === 'confirmed_automated' ||
            finding.status === 'confirmed_behavioral' ||
            finding.status === 'ai_supported'),
      ).length,
    ]),
  );
  const safePath = (value: string) => redactSensitiveText(value).value;
  return [
    'Execução de auditoria encerrada.',
    `Run: ${result.id}`,
    `Status: ${result.status}`,
    `URL: ${redactUrl(configuration.targetUrl).value}`,
    `Protocolo: ${configuration.protocol.metadata.id}@${configuration.protocol.metadata.version}`,
    `Saída: ${configuration.outputDirectory}`,
    `Navegador: ${configuration.headless ? 'headless' : 'headed'}`,
    `Testes: ${result.tests.length}`,
    `Evidências: ${result.evidence.length}`,
    `Findings: ${result.findings.length}`,
    `Prioridades: ${priorities.map((priority) => `${priority}=${priorityCounts[priority]}`).join(', ')}`,
    `Manifesto: ${safePath(manifestPath)}`,
    `Report JSON: ${safePath(reportPaths.json)}`,
    `Report Markdown: ${safePath(reportPaths.markdown)}`,
    `Report HTML: ${safePath(reportPaths.html)}`,
    `Report SARIF: ${safePath(reportPaths.sarif)}`,
    `Manual AT JSON: ${safePath(reportPaths.manualAtJson)}`,
    `Manual AT Markdown: ${safePath(reportPaths.manualAtMarkdown)}`,
    ...result.tests.flatMap((test) =>
      test.status === 'failed'
        ? [
            `Falha em ${test.testId}: ${test.error.code}${
              test.error.detail === undefined ? '' : ` (${test.error.detail})`
            }`,
          ]
        : [],
    ),
  ].join('\n');
}

async function persistAuditReports(
  outputDirectory: string,
  manifest: SerializedRunManifest,
  result: AuditRunResult,
  coverage: ReportCoverageInput,
): Promise<PersistedReportPaths> {
  const report = createJsonReport(manifest, result, coverage);
  const markdown = createMarkdownReport(report);
  const html = createHtmlReport(report);
  const sarif = createSarifReport(report);
  const manualAt = createManualAtVerificationPackage(report);
  const [json, markdownPath, htmlPath, sarifPath, manualAtPaths] =
    await Promise.all([
      persistJsonReport(outputDirectory, report),
      persistMarkdownReport(outputDirectory, markdown),
      persistHtmlReport(outputDirectory, html),
      persistSarifReport(outputDirectory, sarif),
      persistManualAtVerificationPackage(outputDirectory, manualAt),
    ]);
  return {
    json,
    markdown: markdownPath,
    html: htmlPath,
    sarif: sarifPath,
    manualAtJson: manualAtPaths.json,
    manualAtMarkdown: manualAtPaths.markdown,
  };
}
