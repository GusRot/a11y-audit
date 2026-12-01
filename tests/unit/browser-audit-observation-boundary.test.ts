import { readFileSync } from 'node:fs';

import { describe, expect, it, vi } from 'vitest';

import type { BrowserActionResult } from '../../src/browser/browser-runner.js';
import type { EvidenceStoreWrite } from '../../src/evidence/store.js';
import { parseProtocolYaml } from '../../src/protocol/index.js';
import type { BrowserActionDefinition } from '../../src/protocol/types.js';
import { BrowserAuditTestExecutor } from '../../src/run/browser-audit-executor.js';
import type { AuditTestExecutionContext } from '../../src/run/orchestrator.js';

const protocol = parseProtocolYaml(
  readFileSync(
    new URL('../../protocols/ecommerce-desktop.yaml', import.meta.url),
    'utf8',
  ),
  { environment: { AUDIT_BASE_URL: 'https://store.example/' } },
);
const observedAction = {
  type: 'capture_dom',
  target: 'main',
  risk: 'safe',
} as const;
const unobservedAction = {
  type: 'capture',
  risk: 'safe',
  evidence: ['dom_snippet'],
} as const;
const observedResult = {
  type: 'capture_dom',
  html: '<main>Catalog</main>',
  url: 'https://store.example/',
} as const;
const unobservedResult = { type: 'capture', requestedEvidence: [] } as const;

describe('executor observation boundary', () => {
  it.each([
    { action: observedAction, result: observedResult, count: 1 },
    { action: observedAction, result: unobservedResult, count: 0 },
    { action: unobservedAction, result: observedResult, count: 0 },
    { action: unobservedAction, result: unobservedResult, count: 0 },
  ])(
    'requires both action $action.type and result $result.type to be observable',
    async ({ action, result, count }) => {
      const fixture = executor(result);
      const output = await fixture.executor.execute(context(action));
      expect(fixture.persist).toHaveBeenCalledTimes(count);
      expect(fixture.createEvidenceId).toHaveBeenCalledTimes(count);
      expect(output.evidence).toHaveLength(count);
      expect(output.findings).toEqual([]);
      if (count > 0) {
        expect(output.evidence[0]).toMatchObject({
          id: 'evidence_boundary',
          kind: 'dom_snippet',
          action: { sequence: 1, type: 'capture_dom' },
          page: { id: 'page_homepage', journeyStage: 'homepage' },
        });
        expect(
          fixture.persist.mock.calls[0]![0].artifacts.get(
            'evidence_boundary_artifact',
          ),
        ).toBe(observedResult.html);
      }
    },
  );

  it('does not hide mismatched observable results or persist fabricated evidence', async () => {
    const fixture = executor(observedResult);
    await expect(
      fixture.executor.execute(
        context({ type: 'capture_focus', risk: 'safe' }),
      ),
    ).rejects.toThrow(
      'Browser observation result capture_dom does not match action capture_focus',
    );
    expect(fixture.persist).not.toHaveBeenCalled();
    expect(fixture.createEvidenceId).not.toHaveBeenCalled();
  });

  it('keeps behavioral persistence optional when not configured', async () => {
    const executor = new BrowserAuditTestExecutor({
      execute: async () => observedResult,
      close: async () => {},
    });
    await expect(executor.execute(context(observedAction))).resolves.toEqual({
      evidence: [],
      findings: [],
    });
  });
});

function context(action: BrowserActionDefinition): AuditTestExecutionContext {
  return {
    runId: 'run_boundary',
    sequence: 1,
    targetUrl: 'https://store.example/',
    protocol,
    journey: protocol.journey,
    test: {
      ...protocol.tests[0]!,
      executor: { type: 'scripted_browser', actions: [action] },
    },
  };
}

function executor(result: BrowserActionResult) {
  const persist = vi.fn(async (write: EvidenceStoreWrite) => ({
    evidence: write.evidence,
    manifestPath: `evidence/${write.evidence.id}.json`,
  }));
  const createEvidenceId = vi.fn(() => 'evidence_boundary');
  return {
    persist,
    createEvidenceId,
    executor: new BrowserAuditTestExecutor(
      { execute: async () => result, close: async () => {} },
      {
        runDirectory: '/tmp/a11y-observation-boundary-unused',
        now: () => new Date('2026-10-22T12:00:00.000Z'),
        createEvidenceId,
        createFindingId: () => 'finding_boundary',
        createEvidenceStore: () => ({ persist }),
      },
    ),
  };
}
