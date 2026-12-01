import type { ActionPrimitive } from '../protocol/index.js';
import { type EvidenceRecord, type EvidenceStore } from '../evidence/index.js';
import { importLighthouseResult } from './importer.js';
import type { LighthouseProvider } from './types.js';

export async function collectLighthouseEvidence(input: {
  readonly provider: LighthouseProvider;
  readonly url: string;
  readonly runId: string;
  readonly testId: string;
  readonly page: EvidenceRecord['page'];
  readonly action: {
    readonly sequence: number;
    readonly type: ActionPrimitive;
    readonly id?: string;
  };
  readonly evidenceId: string;
  readonly capturedAt: string;
  readonly store: Pick<EvidenceStore, 'persist'>;
}): Promise<EvidenceRecord> {
  const raw = await input.provider.collect({
    url: input.url,
    mode: 'snapshot',
    category: 'accessibility',
  });
  const metadata = importLighthouseResult(raw);
  const artifactId = input.evidenceId.replace(/^evidence_/, 'artifact_');
  const evidence: EvidenceRecord = {
    schemaVersion: '0.1',
    id: input.evidenceId,
    kind: 'action',
    source: {
      type: 'lighthouse',
      tool: input.provider.id,
      version: metadata.version,
    },
    capturedAt: input.capturedAt,
    runId: input.runId,
    testId: input.testId,
    page: input.page,
    action: input.action,
    artifacts: [
      {
        id: artifactId,
        kind: 'json',
        path: `tests/${input.testId}/${input.evidenceId}.lighthouse.json`,
        mediaType: 'application/json',
      },
    ],
    inlineData: {
      mode: 'snapshot',
      category: 'accessibility',
      accessibility_score: metadata.accessibilityScore,
      audits: metadata.audits.map((audit) => ({
        id: audit.id,
        title: audit.title,
        score: audit.score,
        score_display_mode: audit.scoreDisplayMode,
      })),
    },
    redaction: { status: 'not_required' },
  };
  const stored = await input.store.persist({
    evidence,
    artifacts: new Map([[artifactId, JSON.stringify(raw, null, 2)]]),
  });
  return stored.evidence;
}
