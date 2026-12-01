import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  EvidenceStore,
  EvidenceStoreError,
  parseEvidence,
  type EvidenceRecord,
} from '../../src/evidence/index.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('Evidence Store', () => {
  it('persists immutable artifact and canonical evidence JSON with metadata', async () => {
    const runDirectory = await temporaryDirectory();
    const store = new EvidenceStore(runDirectory, 'run_01');
    const content = '<main aria-label="Products">Shoes</main>';

    const stored = await store.persist({
      evidence: evidenceRecord(),
      artifacts: new Map([['artifact_01', content]]),
    });

    expect(stored.manifestPath).toBe('evidence/evidence_01.json');
    expect(
      await readFile(join(runDirectory, 'tests/test/dom.html'), 'utf8'),
    ).toBe(content);
    expect(stored.evidence.artifacts[0]).toMatchObject({
      bytes: Buffer.byteLength(content),
      sha256: createHash('sha256').update(content).digest('hex'),
    });
    const serialized = JSON.parse(
      await readFile(join(runDirectory, stored.manifestPath), 'utf8'),
    ) as unknown;
    expect(parseEvidence(serialized)).toEqual(stored.evidence);
  });

  it('rejects collisions without replacing previously stored content', async () => {
    const runDirectory = await temporaryDirectory();
    const store = new EvidenceStore(runDirectory, 'run_01');
    await store.persist({
      evidence: evidenceRecord(),
      artifacts: new Map([['artifact_01', 'original']]),
    });

    await expect(
      store.persist({
        evidence: evidenceRecord(),
        artifacts: new Map([['artifact_01', 'replacement']]),
      }),
    ).rejects.toMatchObject({ code: 'evidence_store_collision' });
    expect(
      await readFile(join(runDirectory, 'tests/test/dom.html'), 'utf8'),
    ).toBe('original');
  });

  it('validates run ownership, payload set and declared hashes before writing', async () => {
    const runDirectory = await temporaryDirectory();
    const store = new EvidenceStore(runDirectory, 'run_01');
    await expect(
      store.persist({
        evidence: { ...evidenceRecord(), runId: 'run_other' },
        artifacts: new Map([['artifact_01', 'content']]),
      }),
    ).rejects.toBeInstanceOf(EvidenceStoreError);
    await expect(
      store.persist({ evidence: evidenceRecord(), artifacts: new Map() }),
    ).rejects.toMatchObject({ code: 'evidence_store_invalid' });
    await expect(
      store.persist({
        evidence: {
          ...evidenceRecord(),
          artifacts: [
            { ...evidenceRecord().artifacts[0]!, sha256: '0'.repeat(64) },
          ],
        },
        artifacts: new Map([['artifact_01', 'content']]),
      }),
    ).rejects.toMatchObject({ code: 'evidence_store_invalid' });
  });

  it('rejects a parent symlink that resolves outside the run directory', async () => {
    const runDirectory = await temporaryDirectory();
    const outsideDirectory = await temporaryDirectory();
    await symlink(outsideDirectory, join(runDirectory, 'escape'));
    const evidence = evidenceRecord();

    await expect(
      new EvidenceStore(runDirectory, 'run_01').persist({
        evidence: {
          ...evidence,
          artifacts: [{ ...evidence.artifacts[0]!, path: 'escape/dom.html' }],
        },
        artifacts: new Map([['artifact_01', 'must not escape']]),
      }),
    ).rejects.toMatchObject({ code: 'evidence_store_invalid' });
    await expect(
      readFile(join(outsideDirectory, 'dom.html')),
    ).rejects.toThrow();
  });

  it('redacts textual evidence before hashing and persistence', async () => {
    const runDirectory = await temporaryDirectory();
    const evidence = evidenceRecord();
    const stored = await new EvidenceStore(runDirectory, 'run_01').persist({
      evidence: {
        ...evidence,
        page: {
          ...evidence.page,
          url: 'https://store.example/account?token=private-token',
        },
        inlineData: {
          email: 'person@example.com',
          label: 'Account for backup@example.com',
        },
      },
      artifacts: new Map([
        [
          'artifact_01',
          '<input value="Personal name"><p>person@example.com</p>',
        ],
      ]),
    });

    const json = await readFile(
      join(runDirectory, stored.manifestPath),
      'utf8',
    );
    const artifact = await readFile(
      join(runDirectory, 'tests/test/dom.html'),
      'utf8',
    );
    expect(`${json}${artifact}`).not.toMatch(
      /private-token|person@example|backup@example|Personal name/,
    );
    expect(stored.evidence.redaction).toMatchObject({ status: 'applied' });
    expect(stored.evidence.page.url).toBe('https://store.example/account');
  });
});

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'a11y-evidence-store-'));
  temporaryDirectories.push(directory);
  return directory;
}

function evidenceRecord(): EvidenceRecord {
  return {
    schemaVersion: '0.1',
    id: 'evidence_01',
    kind: 'dom_snippet',
    source: { type: 'browser', tool: 'chromium', version: '151.0.0' },
    capturedAt: '2026-08-22T12:00:00.000Z',
    runId: 'run_01',
    testId: 'keyboard-main-navigation',
    page: {
      id: 'page_home',
      url: 'https://store.example/',
      journeyStage: 'homepage',
    },
    action: { sequence: 1, type: 'capture_dom' },
    artifacts: [
      {
        id: 'artifact_01',
        kind: 'html',
        path: 'tests/test/dom.html',
        mediaType: 'text/html',
      },
    ],
    redaction: { status: 'not_required' },
  };
}
