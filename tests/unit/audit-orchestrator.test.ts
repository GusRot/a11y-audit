import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it, vi } from 'vitest';

import type { EvidenceRecord } from '../../src/evidence/index.js';
import type { FindingRecord } from '../../src/findings/index.js';
import { parseProtocolYaml } from '../../src/protocol/index.js';
import { createScientificProvenance } from '../../src/research/index.js';
import {
  AuditTestExecutionError,
  orchestrateAudit,
  type AuditTestExecutionContext,
  type AuditTestExecutor,
} from '../../src/run/index.js';

const protocolPath = fileURLToPath(
  new URL('../../protocols/ecommerce-desktop.yaml', import.meta.url),
);

describe('audit orchestrator', () => {
  it('executes protocol tests in order and aggregates traceable outputs', async () => {
    const protocol = loadProtocol();
    const executed: string[] = [];
    const executor: AuditTestExecutor = {
      execute: vi.fn((context) => {
        executed.push(context.test.id);
        expect(context.journey).toBe(protocol.journey);
        const evidence = createEvidence(context);
        return Promise.resolve({
          evidence: [evidence],
          findings: [createFinding(context, evidence.id)],
        });
      }),
    };

    const result = await orchestrateAudit(
      { targetUrl: 'https://store.example/', protocol },
      {
        executor,
        createRunId: () => 'run_01',
        now: createClock(),
      },
    );

    expect(executed).toEqual(protocol.tests.map((test) => test.id));
    expect(result.status).toBe('completed');
    expect(result.tests).toHaveLength(protocol.tests.length);
    expect(result.tests.every((test) => test.status === 'completed')).toBe(
      true,
    );
    expect(result.evidence).toHaveLength(protocol.tests.length);
    expect(result.findings).toHaveLength(protocol.tests.length);
    expect(result.startedAt).toBe('2026-08-22T12:00:00.000Z');
    expect(result.finishedAt).toBe('2026-08-22T12:00:05.000Z');
  });

  it('treats WCAG provenance as an order-independent set', async () => {
    const protocol = loadProtocol();
    const executor: AuditTestExecutor = {
      execute: vi.fn((context) => {
        const evidence = createEvidence(context);
        const finding = createFinding(context, evidence.id);
        return Promise.resolve({
          evidence: [evidence],
          findings: [
            {
              ...finding,
              scientificProvenance: {
                ...finding.scientificProvenance,
                wcagCriteria: [
                  ...finding.scientificProvenance.wcagCriteria,
                ].reverse(),
              },
            },
          ],
        });
      }),
    };

    const result = await orchestrateAudit(
      { targetUrl: 'https://store.example/', protocol },
      { executor, createRunId: () => 'run_wcag_set', now: createClock() },
    );

    expect(result.status).toBe('completed');
  });

  it('deduplicates compatible axe findings across tests and remaps test IDs', async () => {
    const loaded = loadProtocol();
    const first = loaded.tests[0]!;
    const protocol = {
      ...loaded,
      tests: loaded.tests.map((test) => ({
        ...test,
        category: first.category,
        researchPriority: first.researchPriority,
        wcag: first.wcag,
      })),
    };
    const executor: AuditTestExecutor = {
      execute: vi.fn((context) => {
        const evidence = createEvidence(context);
        const base = createFinding(context, evidence.id);
        return Promise.resolve({
          evidence: [evidence],
          findings: [
            {
              ...base,
              status: 'confirmed_automated' as const,
              detectors: [
                { type: 'axe' as const, name: 'axe-core', version: '4.13.0' },
              ],
              component: { name: 'button-name', selector: '#checkout' },
              occurrences: [
                {
                  selector: '#checkout',
                  html: '<button></button>',
                  page: base.page,
                  evidenceIds: [evidence.id],
                },
              ],
            },
          ],
        });
      }),
    };

    const result = await orchestrateAudit(
      { targetUrl: 'https://store.example/', protocol },
      { executor, createRunId: () => 'run_deduplicated', now: createClock() },
    );

    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]).toMatchObject({
      id: 'finding_1',
      sourceFindingIds: ['finding_1', 'finding_2'],
      evidenceIds: ['evidence_1', 'evidence_2'],
    });
    expect(
      result.tests.map((item) =>
        item.status === 'completed' ? item.findingIds : [],
      ),
    ).toEqual([['finding_1'], ['finding_1']]);
  });

  it('stops execution after failure, closes the run, and skips remaining tests', async () => {
    const protocol = loadProtocol();
    const executor: AuditTestExecutor = {
      execute: vi.fn(() =>
        Promise.reject(new Error('secret executor diagnostics')),
      ),
    };

    const result = await orchestrateAudit(
      { targetUrl: 'https://store.example/', protocol },
      {
        executor,
        createRunId: () => 'run_failed',
        now: createClock(),
      },
    );

    expect(executor.execute).toHaveBeenCalledTimes(1);
    expect(result.status).toBe('failed');
    expect(result.tests).toEqual([
      expect.objectContaining({
        testId: protocol.tests[0]!.id,
        status: 'failed',
        error: {
          code: 'execution_error',
          message: 'Test executor failed unexpectedly',
        },
      }),
      {
        testId: protocol.tests[1]!.id,
        sequence: 2,
        status: 'skipped',
        reason: 'previous_test_failed',
      },
    ]);
    expect(JSON.stringify(result)).not.toContain('secret executor diagnostics');
    expect(result.finishedAt).toBe('2026-08-22T12:00:03.000Z');
  });

  it('records a redacted diagnostic for coded tool errors only', async () => {
    const protocol = loadProtocol();
    const cause = new Error(
      "locator.evaluate: strict mode violation: locator('main') resolved to 2 elements\n  1) <main>buyer@example.com</main>",
    );
    const toolError = Object.assign(
      new Error('Browser action capture_dom failed', { cause }),
      { code: 'browser_action_failed' },
    );
    const executor: AuditTestExecutor = {
      execute: vi.fn(() => Promise.reject(toolError)),
    };

    const result = await orchestrateAudit(
      { targetUrl: 'https://store.example/', protocol },
      { executor, createRunId: () => 'run_failed', now: createClock() },
    );

    expect(result.tests[0]).toMatchObject({
      status: 'failed',
      error: {
        code: 'execution_error',
        message: 'Test executor failed unexpectedly',
        detail:
          "[browser_action_failed] Browser action capture_dom failed <- locator.evaluate: strict mode violation: locator('main') resolved to 2 elements",
      },
    });
    expect(JSON.stringify(result)).not.toContain('buyer@example.com');
  });

  it('records an environmental block and continues independent tests', async () => {
    const protocol = loadProtocol();
    const executor: AuditTestExecutor = {
      execute: vi
        .fn<AuditTestExecutor['execute']>()
        .mockRejectedValueOnce(
          new AuditTestExecutionError('environment_blocked', {
            environmentReason: 'captcha',
          }),
        )
        .mockResolvedValue({ evidence: [], findings: [] }),
    };

    const result = await orchestrateAudit(
      { targetUrl: 'https://store.example/', protocol },
      { executor, now: createClock() },
    );

    expect(result.status).toBe('completed_with_blocks');
    expect(result.tests).toEqual([
      expect.objectContaining({
        status: 'environment_blocked',
        reason: 'captcha',
      }),
      expect.objectContaining({ status: 'completed' }),
    ]);
    expect(executor.execute).toHaveBeenCalledTimes(2);
    expect(result.findings).toEqual([]);
  });

  it('rejects evidence attributed to another run before aggregation', async () => {
    const protocol = loadProtocol();
    const executor: AuditTestExecutor = {
      execute: vi.fn((context) =>
        Promise.resolve({
          evidence: [{ ...createEvidence(context), runId: 'another_run' }],
          findings: [],
        }),
      ),
    };

    const result = await orchestrateAudit(
      { targetUrl: 'https://store.example/', protocol },
      {
        executor,
        createRunId: () => 'run_01',
        now: createClock(),
      },
    );

    expect(result.status).toBe('failed');
    expect(result.evidence).toEqual([]);
    expect(result.tests[0]).toMatchObject({
      status: 'failed',
      error: { code: 'invalid_executor_output' },
    });
  });

  it('rejects findings that reference unknown evidence', async () => {
    const protocol = loadProtocol();
    const executor: AuditTestExecutor = {
      execute: vi.fn((context) => {
        const evidence = createEvidence(context);
        return Promise.resolve({
          evidence: [evidence],
          findings: [createFinding(context, 'evidence_missing')],
        });
      }),
    };

    const result = await orchestrateAudit(
      { targetUrl: 'https://store.example/', protocol },
      {
        executor,
        createRunId: () => 'run_01',
        now: createClock(),
      },
    );

    expect(result.status).toBe('failed');
    expect(result.findings).toEqual([]);
    expect(result.tests[0]).toMatchObject({
      status: 'failed',
      error: { code: 'invalid_executor_output' },
    });
  });

  it('rejects findings attributed to another scientific category', async () => {
    const protocol = loadProtocol();
    const executor: AuditTestExecutor = {
      execute: vi.fn((context) => {
        const evidence = createEvidence(context);
        const finding = createFinding(context, evidence.id);
        return Promise.resolve({
          evidence: [evidence],
          findings: [
            {
              ...finding,
              scientificProvenance: {
                ...finding.scientificProvenance,
                category: 'focus_visible' as const,
              },
            },
          ],
        });
      }),
    };

    const result = await orchestrateAudit(
      { targetUrl: 'https://store.example/', protocol },
      {
        executor,
        createRunId: () => 'run_01',
        now: createClock(),
      },
    );

    expect(result.tests[0]).toMatchObject({
      status: 'failed',
      error: { code: 'invalid_executor_output' },
    });
  });

  it('accepts rule-specific category and WCAG for automated findings', async () => {
    const protocol = loadProtocol();
    const executor: AuditTestExecutor = {
      execute: vi.fn((context) => {
        const evidence = createEvidence(context);
        const finding = createFinding(context, evidence.id);
        return Promise.resolve({
          evidence: [evidence],
          findings: [
            {
              ...finding,
              status: 'confirmed_automated' as const,
              scientificProvenance: {
                ...finding.scientificProvenance,
                category: 'color_contrast' as const,
                wcagCriteria: ['1.4.3'],
              },
              detectors: [{ type: 'axe' as const, name: 'axe-core' }],
            },
          ],
        });
      }),
    };

    const result = await orchestrateAudit(
      { targetUrl: 'https://store.example/', protocol },
      { executor, createRunId: () => 'run_01', now: createClock() },
    );

    expect(result.tests[0]).toMatchObject({ status: 'completed' });
    expect(result.findings[0]?.scientificProvenance).toMatchObject({
      category: 'color_contrast',
      wcagCriteria: ['1.4.3'],
    });
  });
});

function loadProtocol() {
  return parseProtocolYaml(readFileSync(protocolPath, 'utf8'), {
    environment: { AUDIT_BASE_URL: 'https://store.example/' },
  });
}

function createClock(): () => Date {
  let tick = 0;
  return () => new Date(Date.UTC(2026, 7, 22, 12, 0, tick++));
}

function createEvidence(context: AuditTestExecutionContext): EvidenceRecord {
  return {
    schemaVersion: '0.1',
    id: `evidence_${context.sequence}`,
    kind: 'action',
    source: { type: 'browser' },
    capturedAt: '2026-08-22T12:00:00.000Z',
    runId: context.runId,
    testId: context.test.id,
    page: {
      id: 'page_home',
      url: context.targetUrl,
      journeyStage: 'homepage',
    },
    action: { sequence: context.sequence, type: 'capture' },
    artifacts: [],
    inlineData: { executed: true },
    redaction: { status: 'not_required' },
  };
}

function createFinding(
  context: AuditTestExecutionContext,
  evidenceId: string,
): FindingRecord {
  return {
    schemaVersion: '0.1',
    id: `finding_${context.sequence}`,
    title: 'Example barrier',
    scientificProvenance: createScientificProvenance(
      context.protocol,
      context.test,
    ),
    finalPriority: 'high',
    technicalImpact: 'serious',
    journeyImpact: 'major',
    status: 'confirmed_behavioral',
    confidence: 1,
    page: {
      id: 'page_home',
      url: context.targetUrl,
      journeyStage: 'homepage',
    },
    component: { name: 'Main navigation' },
    description: 'Example observed barrier.',
    reproduction: {
      initialState: 'Homepage loaded.',
      steps: [{ sequence: 1, instruction: 'Inspect the component.' }],
    },
    expected: 'The component is accessible.',
    observed: 'The component presents a barrier.',
    evidenceIds: [evidenceId],
    recommendation: 'Correct the component semantics.',
    detectors: [{ type: 'deterministic_rule', name: 'example_rule' }],
    ownership: { type: 'unknown' },
  };
}
