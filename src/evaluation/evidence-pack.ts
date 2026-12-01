import type {
  EvidenceArtifactContent,
  EvidenceStoreWrite,
} from '../evidence/index.js';
import {
  redactEvidenceWrite,
  redactJson,
  redactSensitiveText,
  redactUrl,
} from '../privacy/index.js';
import type {
  AuditTestDefinition,
  EvaluationResult as ResultValue,
} from '../protocol/index.js';
import type {
  EvaluationArtifact,
  EvaluationEvidenceReference,
  EvaluationInput,
} from './types.js';

export const DEFAULT_EVIDENCE_PACK_LIMITS = {
  maximumEvidence: 12,
  maximumArtifactBytes: 64 * 1024,
  maximumTotalBytes: 256 * 1024,
} as const;

export interface EvidencePackOptions {
  readonly maximumEvidence?: number;
  readonly maximumArtifactBytes?: number;
  readonly maximumTotalBytes?: number;
}

export function createEvidencePack(input: {
  readonly id: string;
  readonly test: AuditTestDefinition;
  readonly question: string;
  readonly allowedResults: readonly ResultValue[];
  readonly evidence: readonly EvidenceStoreWrite[];
  readonly relevantEvidenceIds?: readonly string[];
  readonly limits?: EvidencePackOptions;
}): EvaluationInput {
  const limits = { ...DEFAULT_EVIDENCE_PACK_LIMITS, ...input.limits };
  validateLimits(limits);
  const relevantIds =
    input.relevantEvidenceIds === undefined
      ? undefined
      : new Set(input.relevantEvidenceIds);
  const allowedKinds = new Set(input.test.evidence.collect);
  let totalBytes = 0;
  const evidence = input.evidence
    .filter(
      (write) =>
        write.evidence.testId === input.test.id &&
        allowedKinds.has(write.evidence.kind) &&
        (relevantIds === undefined || relevantIds.has(write.evidence.id)),
    )
    .slice(0, limits.maximumEvidence)
    .map((write) => {
      const sanitized = redactEvidenceWrite(write);
      const artifacts: EvaluationArtifact[] = [];
      let truncated = false;
      for (const reference of sanitized.evidence.artifacts) {
        const content = sanitized.artifacts.get(reference.id);
        if (content === undefined) continue;
        const bounded = boundContent(content, limits.maximumArtifactBytes);
        if (totalBytes + bounded.bytes > limits.maximumTotalBytes) {
          truncated = true;
          continue;
        }
        totalBytes += bounded.bytes;
        truncated ||= bounded.truncated;
        artifacts.push({
          id: reference.id,
          kind: reference.kind,
          mediaType: reference.mediaType,
          content: bounded.content,
        });
      }
      return toEvaluationEvidence(sanitized.evidence, artifacts, truncated);
    });

  return {
    id: input.id,
    evidencePack: { version: '0.1', redaction: 'applied' },
    test: {
      id: input.test.id,
      objective: input.test.objective,
      category: input.test.category,
      wcag: input.test.wcag,
    },
    question: input.question,
    allowedResults: input.allowedResults,
    evidence,
  };
}

export class EvidencePackPrivacyError extends Error {
  readonly code = 'evidence_pack_privacy_invalid';

  constructor(message: string) {
    super(message);
    this.name = 'EvidencePackPrivacyError';
  }
}

export function sanitizeEvidencePackForExternalProvider(
  input: EvaluationInput,
  options: EvidencePackOptions = {},
): EvaluationInput {
  if (
    input.evidencePack?.version !== '0.1' ||
    input.evidencePack.redaction !== 'applied'
  ) {
    throw new EvidencePackPrivacyError(
      'External evaluation requires a redacted Evidence Pack',
    );
  }
  const limits = { ...DEFAULT_EVIDENCE_PACK_LIMITS, ...options };
  validateLimits(limits);
  let totalBytes = 0;
  return {
    ...input,
    test: {
      ...input.test,
      objective: redactSensitiveText(input.test.objective).value,
    },
    question: redactSensitiveText(input.question).value,
    evidence: input.evidence
      .slice(0, limits.maximumEvidence)
      .map((evidence) => {
        let truncated = evidence.truncated;
        const artifacts: EvaluationArtifact[] = [];
        for (const artifact of evidence.artifacts) {
          if (typeof artifact.content !== 'string') {
            truncated = true;
            continue;
          }
          const redacted = redactEvaluationArtifact(
            artifact.content,
            artifact.kind,
          );
          const bounded = boundContent(redacted, limits.maximumArtifactBytes);
          if (totalBytes + bounded.bytes > limits.maximumTotalBytes) {
            truncated = true;
            continue;
          }
          totalBytes += bounded.bytes;
          truncated ||= bounded.truncated;
          artifacts.push({ ...artifact, content: bounded.content });
        }
        return {
          ...evidence,
          page: { ...evidence.page, url: redactUrl(evidence.page.url).value },
          ...(evidence.inlineData === undefined
            ? {}
            : { inlineData: redactJson(evidence.inlineData).value }),
          artifacts,
          truncated,
        };
      }),
  };
}

function redactEvaluationArtifact(
  content: string,
  kind: EvaluationArtifact['kind'],
): string {
  if (kind === 'json') {
    try {
      return JSON.stringify(redactJson(JSON.parse(content)).value, null, 2);
    } catch {
      // Malformed JSON still receives text-pattern redaction.
    }
  }
  return redactSensitiveText(content).value;
}

function toEvaluationEvidence(
  evidence: EvidenceStoreWrite['evidence'],
  artifacts: readonly EvaluationArtifact[],
  truncated: boolean,
): EvaluationEvidenceReference {
  return {
    id: evidence.id,
    kind: evidence.kind,
    page: {
      url: evidence.page.url,
      journeyStage: evidence.page.journeyStage,
    },
    action: {
      sequence: evidence.action.sequence,
      type: evidence.action.type,
    },
    ...(evidence.inlineData === undefined
      ? {}
      : { inlineData: evidence.inlineData }),
    artifacts,
    truncated,
  };
}

function boundContent(
  content: EvidenceArtifactContent,
  maximumBytes: number,
): {
  readonly content: string | Uint8Array;
  readonly bytes: number;
  readonly truncated: boolean;
} {
  const bytes =
    typeof content === 'string' ? Buffer.from(content, 'utf8') : content;
  if (bytes.byteLength <= maximumBytes) {
    return { content, bytes: bytes.byteLength, truncated: false };
  }
  const boundary =
    typeof content === 'string'
      ? utf8Boundary(bytes, maximumBytes)
      : maximumBytes;
  const bounded = bytes.subarray(0, boundary);
  return {
    content:
      typeof content === 'string'
        ? Buffer.from(bounded).toString('utf8')
        : bounded,
    bytes: bounded.byteLength,
    truncated: true,
  };
}

function utf8Boundary(bytes: Uint8Array, maximumBytes: number): number {
  let boundary = maximumBytes;
  while (boundary > 0) {
    const firstExcludedByte = bytes[boundary];
    if (
      firstExcludedByte === undefined ||
      (firstExcludedByte & 0b1100_0000) !== 0b1000_0000
    ) {
      break;
    }
    boundary -= 1;
  }
  return boundary;
}

function validateLimits(limits: Required<EvidencePackOptions>): void {
  if (
    !Number.isInteger(limits.maximumEvidence) ||
    !Number.isInteger(limits.maximumArtifactBytes) ||
    !Number.isInteger(limits.maximumTotalBytes) ||
    limits.maximumEvidence < 1 ||
    limits.maximumArtifactBytes < 1 ||
    limits.maximumTotalBytes < 1
  ) {
    throw new RangeError('Evidence Pack limits must be positive integers');
  }
}
