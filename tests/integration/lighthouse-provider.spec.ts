import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { EvidenceStore } from '../../src/evidence/index.js';
import {
  collectLighthouseEvidence,
  type LighthouseProvider,
} from '../../src/lighthouse/index.js';

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
  directories.length = 0;
});

describe('Lighthouse provider boundary', () => {
  it('persists sanitized metadata without producing a finding', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'lighthouse-provider-'));
    directories.push(directory);
    const collect = vi.fn(() => Promise.resolve(lhr()));
    const provider: LighthouseProvider = { id: 'fake-lighthouse', collect };

    const evidence = await collectLighthouseEvidence({
      provider,
      url: 'https://shop.example/',
      runId: 'run_lighthouse',
      testId: 'semantic-labeling',
      page: {
        id: 'page_homepage',
        url: 'https://shop.example/',
        journeyStage: 'homepage',
      },
      action: { sequence: 3, type: 'capture', id: 'lighthouse_metadata' },
      evidenceId: 'evidence_lighthouse',
      capturedAt: '2026-08-22T12:00:00.000Z',
      store: new EvidenceStore(directory, 'run_lighthouse'),
    });

    expect(collect).toHaveBeenCalledWith({
      url: 'https://shop.example/',
      mode: 'snapshot',
      category: 'accessibility',
    });
    expect(evidence).toMatchObject({
      source: {
        type: 'lighthouse',
        tool: 'fake-lighthouse',
        version: '12.6.1',
      },
      inlineData: {
        mode: 'snapshot',
        accessibility_score: 0.82,
      },
    });
    const raw = await readFile(
      join(directory, evidence.artifacts[0]!.path),
      'utf8',
    );
    expect(raw).toContain('button-name');
  });
});

function lhr() {
  return {
    lighthouseVersion: '12.6.1',
    fetchTime: '2026-08-22T12:00:00.000Z',
    requestedUrl: 'https://shop.example/',
    finalDisplayedUrl: 'https://shop.example/',
    categories: {
      accessibility: { score: 0.82, auditRefs: [{ id: 'button-name' }] },
    },
    audits: {
      'button-name': {
        id: 'button-name',
        title: 'Buttons have accessible names',
        score: 0,
        scoreDisplayMode: 'binary',
      },
    },
  };
}
