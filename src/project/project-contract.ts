import { randomUUID } from 'node:crypto';
import { link, mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Ajv2020 } from 'ajv/dist/2020.js';

import {
  BASE_PRIORITY_POLICY_VERSION,
  DEFAULT_BASE_PRIORITY_POLICY,
  type BasePriorityDimensionName,
  type BasePriorityPolicy,
} from '../priority/base-priority-score.js';
import { BACKLOG_RANKING_POLICY_VERSION } from '../priority/backlog-ranking.js';
import type { EngineeringEffort } from './issue.js';
import type { AIProviderConfiguration } from '../evaluation/openai-configuration.js';

import schema from './project.schema.json' with { type: 'json' };

export const PROJECT_SCHEMA_VERSION = '0.1' as const;
export const RECONCILIATION_POLICY_VERSION = '0.1' as const;
export const FINGERPRINT_VERSION = '0.1' as const;

export interface ProjectContract {
  readonly schema_version: typeof PROJECT_SCHEMA_VERSION;
  readonly id: string;
  readonly name: string;
  readonly created_at: string;
  readonly target: { readonly authorized_origin: string };
  readonly protocol: {
    readonly id: string;
    readonly definition_version: string;
    readonly path: string;
  };
  readonly configuration: {
    readonly headless: boolean;
    readonly browser_timeout_ms: number;
    readonly lighthouse_enabled: boolean;
    readonly authentication_mode: 'none' | 'external_storage_state';
    readonly configured_journey_input_names: readonly string[];
    readonly ai: AIProviderConfiguration;
  };
  readonly reconciliation_policy: {
    readonly version: typeof RECONCILIATION_POLICY_VERSION;
    readonly fingerprint_version: typeof FINGERPRINT_VERSION;
    readonly approximate_match_threshold: number;
    readonly ambiguous_match_threshold: number;
    readonly comparable_absences_required: number;
    readonly human_resolution_allowed: boolean;
  };
  readonly priority_policy: {
    readonly version: '0.1';
    readonly score_algorithm_version: typeof BASE_PRIORITY_POLICY_VERSION;
    readonly ranking_algorithm_version: typeof BACKLOG_RANKING_POLICY_VERSION;
    readonly weights: BasePriorityPolicy['weights'];
    readonly scales: BasePriorityPolicy['scales'];
    readonly quick_win: {
      readonly minimum_base_score: number;
      readonly maximum_engineering_effort: EngineeringEffort;
    };
  };
}

type PriorityScaleOverrides = Partial<
  Record<BasePriorityDimensionName, Readonly<Record<string, number>>>
>;

export interface CreateProjectContractInput {
  readonly id: string;
  readonly name: string;
  readonly targetUrl: string;
  readonly protocol: ProjectContract['protocol'];
  readonly configuration?: Partial<ProjectContract['configuration']>;
  readonly reconciliationPolicy?: Partial<
    ProjectContract['reconciliation_policy']
  >;
  readonly priorityPolicy?: {
    readonly version?: ProjectContract['priority_policy']['version'];
    readonly score_algorithm_version?: typeof BASE_PRIORITY_POLICY_VERSION;
    readonly ranking_algorithm_version?: typeof BACKLOG_RANKING_POLICY_VERSION;
    readonly weights?: Partial<BasePriorityPolicy['weights']>;
    readonly scales?: PriorityScaleOverrides;
    readonly quick_win?: Partial<
      ProjectContract['priority_policy']['quick_win']
    >;
  };
  readonly createdAt?: string;
}

export class ProjectContractError extends Error {
  readonly code:
    'project_invalid' | 'project_already_exists' | 'project_persistence_failed';

  constructor(
    code: ProjectContractError['code'],
    message: string,
    options?: { readonly cause?: unknown },
  ) {
    super(message, { cause: options?.cause });
    this.name = 'ProjectContractError';
    this.code = code;
  }
}

const ajv = new Ajv2020({ allErrors: true, strict: true });
ajv.addFormat('date-time', {
  type: 'string',
  validate: (value: string) =>
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value) &&
    !Number.isNaN(Date.parse(value)),
});
ajv.addFormat('http-origin', {
  type: 'string',
  validate: (value: string) => {
    try {
      const url = new URL(value);
      return (
        (url.protocol === 'http:' || url.protocol === 'https:') &&
        value === url.origin
      );
    } catch {
      return false;
    }
  },
});
const validateProject = ajv.compile<ProjectContract>(schema);

export function createProjectContract(
  input: CreateProjectContractInput,
): ProjectContract {
  let authorizedOrigin: string;
  try {
    const target = new URL(input.targetUrl);
    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
      throw new Error('unsupported protocol');
    }
    authorizedOrigin = target.origin;
  } catch (cause) {
    throw new ProjectContractError(
      'project_invalid',
      'Project target must be an absolute HTTP(S) URL',
      { cause },
    );
  }
  const policy = {
    version: RECONCILIATION_POLICY_VERSION,
    fingerprint_version: FINGERPRINT_VERSION,
    approximate_match_threshold: 0.85,
    ambiguous_match_threshold: 0.65,
    comparable_absences_required: 2,
    human_resolution_allowed: true,
    ...input.reconciliationPolicy,
  };
  if (policy.ambiguous_match_threshold >= policy.approximate_match_threshold) {
    throw new ProjectContractError(
      'project_invalid',
      'Ambiguous match threshold must be lower than approximate match threshold',
    );
  }
  const configuration = input.configuration;
  const priorityInput = input.priorityPolicy;
  const priorityPolicy: ProjectContract['priority_policy'] = {
    version: priorityInput?.version ?? '0.1',
    score_algorithm_version:
      priorityInput?.score_algorithm_version ?? BASE_PRIORITY_POLICY_VERSION,
    ranking_algorithm_version:
      priorityInput?.ranking_algorithm_version ??
      BACKLOG_RANKING_POLICY_VERSION,
    weights: {
      ...DEFAULT_BASE_PRIORITY_POLICY.weights,
      ...priorityInput?.weights,
    },
    scales: Object.fromEntries(
      Object.entries(DEFAULT_BASE_PRIORITY_POLICY.scales).map(
        ([dimension, scale]) => [
          dimension,
          {
            ...scale,
            ...priorityInput?.scales?.[dimension as BasePriorityDimensionName],
          },
        ],
      ),
    ) as BasePriorityPolicy['scales'],
    quick_win: {
      minimum_base_score: priorityInput?.quick_win?.minimum_base_score ?? 60,
      maximum_engineering_effort:
        priorityInput?.quick_win?.maximum_engineering_effort ?? 3,
    },
  };
  const project: ProjectContract = {
    schema_version: PROJECT_SCHEMA_VERSION,
    id: input.id,
    name: input.name.trim(),
    created_at: input.createdAt ?? new Date().toISOString(),
    target: { authorized_origin: authorizedOrigin },
    protocol: input.protocol,
    configuration: {
      headless: configuration?.headless ?? true,
      browser_timeout_ms: configuration?.browser_timeout_ms ?? 30_000,
      lighthouse_enabled: configuration?.lighthouse_enabled ?? false,
      authentication_mode: configuration?.authentication_mode ?? 'none',
      configured_journey_input_names: [
        ...new Set(configuration?.configured_journey_input_names ?? []),
      ].sort(),
      ai: configuration?.ai ?? { version: '0.1', provider: 'none' },
    },
    reconciliation_policy: policy,
    priority_policy: priorityPolicy,
  };
  assertValidProjectContract(project);
  return project;
}

export function parseProjectContract(value: unknown): ProjectContract {
  assertValidProjectContract(value);
  return structuredClone(value);
}

export async function readProjectContract(
  projectDirectory: string,
): Promise<ProjectContract> {
  try {
    return parseProjectContract(
      JSON.parse(
        await readFile(join(projectDirectory, 'project.json'), 'utf8'),
      ),
    );
  } catch (cause) {
    if (cause instanceof ProjectContractError) throw cause;
    throw new ProjectContractError(
      'project_invalid',
      'Unable to read a valid project contract',
      { cause },
    );
  }
}

export async function persistProjectContract(
  projectDirectory: string,
  project: ProjectContract,
): Promise<string> {
  assertValidProjectContract(project);
  const target = join(projectDirectory, 'project.json');
  const temporary = join(projectDirectory, `.project.json.${randomUUID()}.tmp`);
  try {
    await mkdir(projectDirectory, { recursive: true });
    await writeFile(temporary, `${JSON.stringify(project, null, 2)}\n`, {
      encoding: 'utf8',
      flag: 'wx',
      mode: 0o600,
    });
    await link(temporary, target);
    await unlink(temporary);
    return target;
  } catch (cause) {
    await unlink(temporary).catch(() => undefined);
    if (isAlreadyExists(cause)) {
      throw new ProjectContractError(
        'project_already_exists',
        'Project contract already exists and cannot be overwritten',
        { cause },
      );
    }
    throw new ProjectContractError(
      'project_persistence_failed',
      'Unable to persist project contract',
      { cause },
    );
  }
}

function assertValidProjectContract(
  value: unknown,
): asserts value is ProjectContract {
  if (!validateProject(value)) {
    throw new ProjectContractError(
      'project_invalid',
      'Project contract does not match schema version 0.1',
    );
  }
}

function isAlreadyExists(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    'code' in value &&
    value.code === 'EEXIST'
  );
}
