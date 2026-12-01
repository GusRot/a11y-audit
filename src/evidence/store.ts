import { createHash, randomUUID } from 'node:crypto';
import { link, mkdir, realpath, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

import { serializeEvidence } from './serialization.js';
import type { EvidenceArtifactReference, EvidenceRecord } from './types.js';
import { redactEvidenceWrite } from '../privacy/index.js';

export type EvidenceArtifactContent = string | Uint8Array;

export interface EvidenceStoreWrite {
  readonly evidence: EvidenceRecord;
  readonly artifacts: ReadonlyMap<string, EvidenceArtifactContent>;
}

export interface StoredEvidence {
  readonly evidence: EvidenceRecord;
  readonly manifestPath: string;
}

export type EvidenceStoreErrorCode =
  | 'evidence_store_invalid'
  | 'evidence_store_collision'
  | 'evidence_store_persistence_failed';

export class EvidenceStoreError extends Error {
  readonly code: EvidenceStoreErrorCode;

  constructor(
    code: EvidenceStoreErrorCode,
    message: string,
    options?: { readonly cause?: unknown },
  ) {
    super(message, { cause: options?.cause });
    this.name = 'EvidenceStoreError';
    this.code = code;
  }
}

export class EvidenceStore {
  readonly #runDirectory: string;
  readonly #runId: string;

  constructor(runDirectory: string, runId: string) {
    if (!isAbsolute(runDirectory) || runId.trim().length === 0) {
      throw new EvidenceStoreError(
        'evidence_store_invalid',
        'Evidence Store requires an absolute run directory and a run ID',
      );
    }
    this.#runDirectory = resolve(runDirectory);
    this.#runId = runId;
  }

  async persist(write: EvidenceStoreWrite): Promise<StoredEvidence> {
    const sanitized = redactEvidenceWrite(write);
    if (sanitized.evidence.runId !== this.#runId) {
      throw new EvidenceStoreError(
        'evidence_store_invalid',
        'Evidence belongs to a different run',
      );
    }
    // Validates IDs, paths, timestamps and the public contract before I/O.
    serializeEvidence(sanitized.evidence);
    validateArtifactPayloads(sanitized.evidence.artifacts, sanitized.artifacts);

    const artifacts = sanitized.evidence.artifacts.map((artifact) =>
      enrichArtifact(artifact, sanitized.artifacts.get(artifact.id)!),
    );
    const evidence: EvidenceRecord = { ...sanitized.evidence, artifacts };
    const serialized = serializeEvidence(evidence);
    const manifestPath = `evidence/${evidence.id}.json`;
    const allPaths = [
      ...artifacts.map((artifact) => artifact.path),
      manifestPath,
    ];
    if (new Set(allPaths).size !== allPaths.length) {
      throw new EvidenceStoreError(
        'evidence_store_invalid',
        'Evidence artifact paths must be unique and cannot replace its JSON record',
      );
    }

    await mkdir(this.#runDirectory, { recursive: true });
    const root = await realpath(this.#runDirectory);
    const created: string[] = [];

    try {
      for (const artifact of artifacts) {
        const target = await resolveContainedTarget(root, artifact.path);
        await writeImmutableFile(
          target,
          toBytes(sanitized.artifacts.get(artifact.id)!),
        );
        created.push(target);
      }
      const evidenceTarget = await resolveContainedTarget(root, manifestPath);
      await writeImmutableFile(
        evidenceTarget,
        Buffer.from(`${JSON.stringify(serialized, null, 2)}\n`, 'utf8'),
      );
      created.push(evidenceTarget);
    } catch (cause) {
      await Promise.all(
        created.map((path) => unlink(path).catch(() => undefined)),
      );
      if (isCollision(cause)) {
        throw new EvidenceStoreError(
          'evidence_store_collision',
          'Evidence or artifact already exists and cannot be replaced',
          { cause },
        );
      }
      if (cause instanceof EvidenceStoreError) throw cause;
      throw new EvidenceStoreError(
        'evidence_store_persistence_failed',
        'Unable to persist evidence',
        { cause },
      );
    }

    return { evidence, manifestPath };
  }
}

function validateArtifactPayloads(
  references: readonly EvidenceArtifactReference[],
  payloads: ReadonlyMap<string, EvidenceArtifactContent>,
): void {
  const referenceIds = new Set(references.map((artifact) => artifact.id));
  if (
    referenceIds.size !== references.length ||
    references.some((artifact) => !payloads.has(artifact.id)) ||
    [...payloads.keys()].some((id) => !referenceIds.has(id))
  ) {
    throw new EvidenceStoreError(
      'evidence_store_invalid',
      'Artifact payloads must match evidence references exactly',
    );
  }
}

function enrichArtifact(
  artifact: EvidenceArtifactReference,
  content: EvidenceArtifactContent,
): EvidenceArtifactReference {
  const bytes = toBytes(content);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (
    (artifact.bytes !== undefined && artifact.bytes !== bytes.byteLength) ||
    (artifact.sha256 !== undefined && artifact.sha256 !== sha256)
  ) {
    throw new EvidenceStoreError(
      'evidence_store_invalid',
      `Declared metadata does not match artifact ${artifact.id}`,
    );
  }
  return { ...artifact, bytes: bytes.byteLength, sha256 };
}

async function resolveContainedTarget(
  root: string,
  relativePath: string,
): Promise<string> {
  const target = resolve(root, relativePath);
  if (!isContained(root, target)) {
    throw new EvidenceStoreError(
      'evidence_store_invalid',
      'Evidence path escapes the run directory',
    );
  }
  const parent = dirname(target);
  await mkdir(parent, { recursive: true });
  const actualParent = await realpath(parent);
  if (!isContained(root, actualParent)) {
    throw new EvidenceStoreError(
      'evidence_store_invalid',
      'Evidence path resolves outside the run directory',
    );
  }
  return target;
}

function isContained(root: string, target: string): boolean {
  const path = relative(root, target);
  return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

async function writeImmutableFile(
  target: string,
  content: Uint8Array,
): Promise<void> {
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, content, { flag: 'wx', mode: 0o600 });
    await link(temporary, target);
  } finally {
    await unlink(temporary).catch(() => undefined);
  }
}

function toBytes(content: EvidenceArtifactContent): Uint8Array {
  return typeof content === 'string' ? Buffer.from(content, 'utf8') : content;
}

function isCollision(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    'code' in value &&
    value.code === 'EEXIST'
  );
}
