import { CommanderError } from 'commander';

import { BrowserRunnerError } from '../browser/index.js';
import { DestinationPolicyError } from '../browser/destination-policy.js';
import { ProtocolError } from '../protocol/errors.js';
import { RunManifestError } from '../run/run-manifest.js';
import { JsonReportError } from '../report/index.js';
import { InstrumentVersionError } from '../run/instrument-versions.js';
import {
  ProjectContractError,
  ProjectBacklogError,
  ProjectDashboardError,
  ProjectExportError,
  ProjectHistoryError,
  ProjectRunStoreError,
} from '../project/index.js';
import { ProjectCommandError } from './project-command.js';
import { RunConfigurationError } from './run-command.js';

export function isSuccessfulCliExit(error: unknown): boolean {
  return error instanceof CommanderError && error.exitCode === 0;
}

export class AuditRunFailedError extends Error {
  readonly policyBlocked: boolean;

  constructor(policyBlocked: boolean) {
    super(
      policyBlocked
        ? 'Audit run was blocked by the safety policy'
        : 'Audit run failed',
    );
    this.name = 'AuditRunFailedError';
    this.policyBlocked = policyBlocked;
  }
}

export function exitCodeFor(error: unknown): number {
  if (
    (error instanceof ProtocolError &&
      error.code === 'protocol_action_blocked') ||
    error instanceof DestinationPolicyError ||
    (error instanceof BrowserRunnerError &&
      (error.code === 'browser_destination_blocked' ||
        error.code === 'browser_action_blocked')) ||
    (error instanceof AuditRunFailedError && error.policyBlocked)
  ) {
    return 3;
  }
  if (
    error instanceof ProtocolError ||
    error instanceof RunConfigurationError ||
    error instanceof ProjectCommandError ||
    error instanceof ProjectBacklogError ||
    error instanceof ProjectDashboardError ||
    error instanceof ProjectExportError ||
    error instanceof ProjectContractError ||
    error instanceof ProjectHistoryError ||
    error instanceof ProjectRunStoreError ||
    (error instanceof CommanderError && error.exitCode !== 0)
  ) {
    return 2;
  }
  return 1;
}

export function formatCliError(error: unknown): string {
  if (error instanceof ProtocolError) {
    const details = error.details.map(
      (detail) => `  ${detail.path}: ${detail.message}`,
    );
    return [`Erro: ${error.message}`, ...details].join('\n');
  }
  if (
    error instanceof RunConfigurationError ||
    error instanceof DestinationPolicyError ||
    error instanceof BrowserRunnerError ||
    error instanceof AuditRunFailedError ||
    error instanceof RunManifestError ||
    error instanceof JsonReportError ||
    error instanceof InstrumentVersionError ||
    error instanceof ProjectCommandError ||
    error instanceof ProjectBacklogError ||
    error instanceof ProjectDashboardError ||
    error instanceof ProjectExportError ||
    error instanceof ProjectContractError ||
    error instanceof ProjectHistoryError ||
    error instanceof ProjectRunStoreError ||
    error instanceof CommanderError
  ) {
    return `Erro: ${error.message.replace(/^error:\s*/i, '')}`;
  }
  return 'Erro inesperado ao preparar a auditoria.';
}
