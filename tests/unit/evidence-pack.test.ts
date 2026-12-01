import { describe, expect, it } from 'vitest';

import type { EvidenceStoreWrite } from '../../src/evidence/index.js';
import { createEvidencePack } from '../../src/evaluation/index.js';
import type { AuditTestDefinition } from '../../src/protocol/index.js';

describe('Evidence Pack', () => {
  it('keeps only relevant test evidence and redacts external content again', () => {
    const pack = createEvidencePack({
      id: 'evaluation_navigation',
      test: TEST,
      question: 'Is navigation reachable?',
      allowedResults: ['pass', 'fail', 'inconclusive'],
      relevantEvidenceIds: ['evidence_relevant', 'evidence_wrong_kind'],
      evidence: [
        evidenceWrite('evidence_relevant', 'test_navigation', 'dom_snippet'),
        evidenceWrite('evidence_other_test', 'test_other', 'dom_snippet'),
        evidenceWrite('evidence_wrong_kind', 'test_navigation', 'screenshot'),
      ],
    });

    expect(pack.evidence).toHaveLength(1);
    expect(pack.evidence[0]).toMatchObject({
      id: 'evidence_relevant',
      kind: 'dom_snippet',
      page: {
        url: 'https://shop.example/account',
        journeyStage: 'homepage',
      },
      inlineData: { password: '[REDACTED]' },
      truncated: false,
    });
    expect(pack.evidence[0]?.artifacts[0]?.content).toContain(
      '"email": "[REDACTED]"',
    );
    const serialized = JSON.stringify(pack);
    expect(serialized).not.toContain('person@example.com');
    expect(serialized).not.toContain('secret-value');
    expect(serialized).not.toContain('token=private');
    expect(serialized).not.toMatch(/runId|capturedAt|sha256|artifact\.json/);
  });

  it('bounds artifact and total payload sizes and reports truncation', () => {
    const pack = createEvidencePack({
      id: 'evaluation_navigation',
      test: TEST,
      question: 'Is navigation reachable?',
      allowedResults: ['inconclusive'],
      evidence: [
        evidenceWrite('evidence_relevant', 'test_navigation', 'dom_snippet'),
      ],
      limits: {
        maximumEvidence: 1,
        maximumArtifactBytes: 12,
        maximumTotalBytes: 12,
      },
    });

    expect(pack.evidence[0]?.truncated).toBe(true);
    expect(
      Buffer.byteLength(
        pack.evidence[0]?.artifacts[0]?.content as string,
        'utf8',
      ),
    ).toBeLessThanOrEqual(12);
  });

  it('truncates text only at a complete UTF-8 character boundary', () => {
    const pack = createEvidencePack({
      id: 'evaluation_navigation',
      test: TEST,
      question: 'Is navigation reachable?',
      allowedResults: ['inconclusive'],
      evidence: [
        evidenceWrite(
          'evidence_relevant',
          'test_navigation',
          'dom_snippet',
          'aé',
        ),
      ],
      limits: {
        maximumEvidence: 1,
        maximumArtifactBytes: 2,
        maximumTotalBytes: 2,
      },
    });

    expect(pack.evidence[0]?.artifacts[0]?.content).toBe('a');
    expect(pack.evidence[0]?.artifacts[0]?.content).not.toContain('\uFFFD');
    expect(pack.evidence[0]?.truncated).toBe(true);
  });

  it('rejects invalid resource limits', () => {
    expect(() =>
      createEvidencePack({
        id: 'evaluation_navigation',
        test: TEST,
        question: 'Is navigation reachable?',
        allowedResults: ['inconclusive'],
        evidence: [],
        limits: { maximumEvidence: 0 },
      }),
    ).toThrowError(RangeError);
  });
});

const TEST: AuditTestDefinition = {
  id: 'test_navigation',
  category: 'keyboard_navigation',
  researchPriority: 'high',
  wcag: ['2.1.1'],
  objective: 'Evaluate navigation.',
  executor: { type: 'scripted_browser', actions: [] },
  evidence: { collect: ['dom_snippet'] },
  evaluator: {
    type: 'llm',
    question: 'Is navigation reachable?',
    allowedResults: ['pass', 'fail', 'inconclusive'],
  },
};

function evidenceWrite(
  id: string,
  testId: string,
  kind: 'dom_snippet' | 'screenshot',
  content = JSON.stringify({
    email: 'person@example.com',
    observation: 'menu',
  }),
): EvidenceStoreWrite {
  const artifactId = `${id}_artifact`;
  return {
    evidence: {
      schemaVersion: '0.1',
      id,
      kind,
      source: { type: 'browser', tool: 'playwright' },
      capturedAt: '2026-08-23T12:00:00.000Z',
      runId: 'run_private',
      testId,
      page: {
        id: 'page_homepage',
        url: 'https://shop.example/account?token=private',
        journeyStage: 'homepage',
      },
      action: { sequence: 1, type: 'capture_dom' },
      artifacts: [
        {
          id: artifactId,
          kind: 'json',
          path: 'private/artifact.json',
          mediaType: 'application/json',
          sha256: 'a'.repeat(64),
          bytes: 100,
        },
      ],
      inlineData: { password: 'secret-value' },
      redaction: { status: 'not_required' },
    },
    artifacts: new Map([[artifactId, content]]),
  };
}
