import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { AxeResults, Result } from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { DomRuleResults } from '../../src/audit/dom-aria-rules.js';
import { createAxeRuleSelection } from '../../src/audit/axe-selection.js';
import {
  BrowserRunnerError,
  BrowserWaitError,
} from '../../src/browser/index.js';
import {
  EvidenceStore,
  EvidenceStoreError,
  parseEvidence,
  type EvidenceRecord,
  type EvidenceStoreWrite,
} from '../../src/evidence/index.js';
import { parseProtocolYaml } from '../../src/protocol/index.js';
import { AutomaticEvidenceRecorder } from '../../src/run/automatic-evidence-recorder.js';
import { BrowserAuditTestExecutor } from '../../src/run/browser-audit-executor.js';

const protocol = parseProtocolYaml(
  readFileSync(
    new URL('../../protocols/ecommerce-desktop.yaml', import.meta.url),
    'utf8',
  ),
  { environment: { AUDIT_BASE_URL: 'https://store.example/' } },
);
const test = {
  ...protocol.tests[0]!,
  evidence: {
    ...protocol.tests[0]!.evidence,
    screenshotPolicy: 'on_failure' as const,
  },
};
const context = {
  runId: 'run_recorder',
  test,
  actionIndex: 2,
  journeyStage: 'homepage' as const,
  transition: {
    id: `${test.id}:transition:1`,
    sequence: 1,
    fromStage: 'homepage' as const,
    toStage: 'homepage' as const,
  },
};
const axeAction = {
  type: 'run_axe' as const,
  risk: 'safe' as const,
  id: 'axe-check',
};
const domAction = { type: 'run_dom_rules' as const, risk: 'safe' as const };
const selection = createAxeRuleSelection(protocol.standard, test, axeAction);
const options = {
  runDirectory: '/tmp/a11y-recorder-unused',
  now: () => new Date('2026-10-22T01:00:00.000Z'),
  createEvidenceId: () => 'evidence_recorder',
};
const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

function axeInput() {
  return {
    ...context,
    action: axeAction,
    results: axeResults(),
    selection,
    ownershipContexts: [
      {
        selector: '#vendor',
        origin: 'https://vendor.example',
        relation: 'third_party' as const,
      },
    ],
  };
}

function domInput() {
  return { ...context, action: domAction, results: domResults() };
}

function memoryStore() {
  return {
    persist: vi.fn(async (write: EvidenceStoreWrite) => ({
      evidence: write.evidence,
      manifestPath: `evidence/${write.evidence.id}.json`,
    })),
  };
}

describe('automatic evidence recorder', () => {
  it('preserves axe provenance, action, transition, categories, payload and score metadata', async () => {
    const store = memoryStore();
    const createEvidenceStore = vi.fn(() => store);
    const input = axeInput();
    const evidence = await new AutomaticEvidenceRecorder({
      ...options,
      createEvidenceStore,
    }).recordAxe(input);
    expect(createEvidenceStore).toHaveBeenCalledWith(
      options.runDirectory,
      context.runId,
    );
    expect(evidence).toMatchObject({
      schemaVersion: '0.1',
      id: 'evidence_recorder',
      kind: 'axe_results',
      capturedAt: '2026-10-22T01:00:00.000Z',
      runId: context.runId,
      testId: test.id,
      source: { type: 'axe', tool: 'axe-core', version: '4.13.0' },
      page: {
        id: 'page_homepage',
        url: input.results.url,
        journeyStage: 'homepage',
      },
      action: { sequence: 3, type: 'run_axe', id: 'axe-check' },
      transition: context.transition,
      categories: ['semantic_labeling', 'color_contrast'],
      artifacts: [
        {
          id: 'artifact_recorder',
          kind: 'json',
          path: `tests/${test.id}/evidence_recorder.axe.json`,
          mediaType: 'application/json',
        },
      ],
      inlineData: {
        rule_results: {
          passed: ['document-title'],
          failed: ['button-name', 'color-contrast'],
          incomplete: ['link-name'],
          inapplicable: ['image-alt'],
        },
        screenshots: [],
        axe_selection: {
          standard_version: selection.standardVersion,
          target_level: selection.targetLevel,
          required_tags: selection.requiredTags,
          exception_criteria: selection.exceptionCriteria,
          requested_tags: selection.requestedTags,
          requested_rules: selection.requestedRules,
          effective_rules: selection.effectiveRules,
          excluded_targets: selection.excludedTargets,
        },
        ownership_contexts: input.ownershipContexts,
      },
      redaction: { status: 'not_required' },
    });
    expect(
      store.persist.mock.calls[0]![0].artifacts.get('artifact_recorder'),
    ).toBe(JSON.stringify(input.results, null, 2));
  });

  it('preserves DOM evidence and records all rules, but captures only relevant first nodes', async () => {
    const store = memoryStore();
    const image = Buffer.from('masked image');
    const captureScreenshot = vi.fn(async () => image);
    const input = domInput();
    const evidence = await new AutomaticEvidenceRecorder({
      ...options,
      createEvidenceStore: () => store,
      captureScreenshot,
    }).recordDomRules(input);
    expect(captureScreenshot.mock.calls).toEqual([['#control']]);
    expect(evidence).toMatchObject({
      kind: 'action',
      source: {
        type: 'deterministic_rule',
        tool: input.results.engine.name,
        version: input.results.engine.version,
      },
      action: { sequence: 3, type: 'run_dom_rules' },
      transition: context.transition,
      categories: ['semantic_labeling'],
      inlineData: {
        rule_ids: [
          'aria-controls-reference-exists',
          'outside-scope',
          'no-nodes',
        ],
        violation_count: 3,
        screenshots: [
          {
            rule: 'aria-controls-reference-exists',
            selector: '#control',
            artifact_id: 'evidence_recorder_screenshot_1',
            status: 'captured',
          },
        ],
      },
    });
    expect(evidence.action).not.toHaveProperty('id');
    expect(evidence.artifacts[0]?.path).toBe(
      `tests/${test.id}/evidence_recorder.dom-rules.json`,
    );
    const payloads = store.persist.mock.calls[0]![0].artifacts;
    expect(payloads.get('artifact_recorder')).toBe(
      JSON.stringify(input.results, null, 2),
    );
    expect(payloads.get('evidence_recorder_screenshot_1')).toBe(image);
  });

  it('does not resolve nested axe frame/shadow targets as main-document selectors', async () => {
    const store = memoryStore();
    const captureScreenshot = vi.fn(async () => Buffer.from('masked image'));
    const input = axeInput();
    input.results.violations.push(
      rule('frame', ['#frame', '#button']),
      rule('shadow', [['#host', '#button']]),
      { ...rule('empty'), nodes: [] },
    );
    await new AutomaticEvidenceRecorder({
      ...options,
      createEvidenceStore: () => store,
      captureScreenshot,
    }).recordAxe(input);
    expect(captureScreenshot.mock.calls).toEqual([['#control'], ['#contrast']]);
  });

  it.each(['never', undefined] as const)(
    'honors screenshot policy %s',
    async (screenshotPolicy) => {
      const store = memoryStore();
      const captureScreenshot = vi.fn(async () => Buffer.from('image'));
      const input = {
        ...axeInput(),
        test: {
          ...test,
          evidence: {
            collect: test.evidence.collect,
            ...(screenshotPolicy === undefined ? {} : { screenshotPolicy }),
          },
        },
      };
      const evidence = await new AutomaticEvidenceRecorder({
        ...options,
        createEvidenceStore: () => store,
        captureScreenshot,
      }).recordAxe(input);
      expect(captureScreenshot).not.toHaveBeenCalled();
      expect(evidence.artifacts).toHaveLength(1);
      expect(evidence.inlineData).toMatchObject({ screenshots: [] });
    },
  );

  it('keeps unavailable screenshot status and limits capture to eight representative nodes', async () => {
    const store = memoryStore();
    const captureScreenshot = vi.fn(async () => undefined);
    const input = axeInput();
    input.results.violations = Array.from({ length: 12 }, (_, index) =>
      rule(`rule-${index}`, [`#node-${index}`]),
    );
    const evidence = await new AutomaticEvidenceRecorder({
      ...options,
      createEvidenceStore: () => store,
      captureScreenshot,
    }).recordAxe(input);
    expect(captureScreenshot).toHaveBeenCalledTimes(8);
    expect(evidence.artifacts).toHaveLength(1);
    expect(evidence.inlineData).toMatchObject({
      screenshots: Array.from({ length: 8 }, (_, index) => ({
        rule: `rule-${index}`,
        selector: `#node-${index}`,
        status: 'unavailable',
      })),
    });
  });

  it.each(['axe', 'dom'] as const)(
    'keeps %s evidence without violations and does not capture images',
    async (kind) => {
      const store = memoryStore();
      const captureScreenshot = vi.fn(async () => Buffer.from('image'));
      const recorder = new AutomaticEvidenceRecorder({
        ...options,
        createEvidenceStore: () => store,
        captureScreenshot,
      });
      const evidence =
        kind === 'axe'
          ? await recorder.recordAxe({
              ...axeInput(),
              results: { ...axeResults(), violations: [] },
            })
          : await recorder.recordDomRules({
              ...domInput(),
              results: { ...domResults(), violations: [] },
            });
      expect(captureScreenshot).not.toHaveBeenCalled();
      expect(evidence.artifacts).toHaveLength(1);
      expect(evidence.inlineData).toMatchObject(
        kind === 'axe'
          ? { rule_results: { failed: [], incomplete: ['link-name'] } }
          : { rule_ids: [], violation_count: 0 },
      );
    },
  );

  it.each(['axe', 'dom'] as const)(
    'returns the store-enriched %s record and propagates persistence errors unchanged',
    async (kind) => {
      const store = memoryStore();
      const recorder = new AutomaticEvidenceRecorder({
        ...options,
        createEvidenceStore: () => store,
      });
      const record = () =>
        kind === 'axe'
          ? recorder.recordAxe(axeInput())
          : recorder.recordDomRules(domInput());
      let enriched: EvidenceRecord | undefined;
      store.persist.mockImplementationOnce(async (write) => {
        enriched = {
          ...write.evidence,
          redaction: { status: 'applied', removedFields: ['example'] },
        };
        return { evidence: enriched, manifestPath: 'evidence/record.json' };
      });
      expect(await record()).toBe(enriched);
      const error = new EvidenceStoreError(
        'evidence_store_persistence_failed',
        'store failed',
        { cause: new Error('disk full') },
      );
      store.persist.mockRejectedValueOnce(error);
      await expect(record()).rejects.toBe(error);
    },
  );

  it('does not swallow capture policy errors or persist a partial observation', async () => {
    const store = memoryStore();
    const error = new BrowserRunnerError(
      'browser_destination_blocked',
      'blocked',
    );
    const recorder = new AutomaticEvidenceRecorder({
      ...options,
      createEvidenceStore: () => store,
      captureScreenshot: async () => {
        throw error;
      },
    });
    await expect(recorder.recordAxe(axeInput())).rejects.toBe(error);
    expect(store.persist).not.toHaveBeenCalled();
  });

  it.each(['axe', 'dom'] as const)(
    'persists sanitized %s bytes, hashes and immutable paths through the real store',
    async (kind) => {
      const runDirectory = await mkdtemp(join(tmpdir(), 'a11y-auto-recorder-'));
      temporaryDirectories.push(runDirectory);
      const image = Buffer.from('already masked screenshot bytes');
      const recorder = new AutomaticEvidenceRecorder({
        ...options,
        runDirectory,
        createEvidenceStore: (directory, runId) =>
          new EvidenceStore(directory, runId),
        captureScreenshot: async () => image,
      });
      const axe = axeInput();
      const dom = domInput();
      const input = kind === 'axe' ? axe : dom;
      const before = JSON.stringify(input);
      deepFreeze(input);
      const record = () =>
        kind === 'axe' ? recorder.recordAxe(axe) : recorder.recordDomRules(dom);
      const evidence = await record();
      // The same observation can be read, but cannot replace immutable evidence.
      await expect(record()).rejects.toMatchObject({
        code: 'evidence_store_collision',
      });
      const manifest = await readFile(
        join(runDirectory, `evidence/${evidence.id}.json`),
        'utf8',
      );
      expect(parseEvidence(JSON.parse(manifest))).toEqual(evidence);
      expect(evidence.redaction.status).toBe('applied');
      expect(evidence.page.url).toBe('https://store.example/');
      let persistedText = manifest;
      for (const artifact of evidence.artifacts) {
        const bytes = await readFile(join(runDirectory, artifact.path));
        expect(artifact.bytes).toBe(bytes.byteLength);
        expect(artifact.sha256).toBe(
          createHash('sha256').update(bytes).digest('hex'),
        );
        expect(artifact.path).toMatch(
          new RegExp(`^tests/${test.id}/evidence_recorder\\.`),
        );
        if (artifact.kind === 'json') persistedText += bytes.toString('utf8');
        else expect(bytes).toEqual(image);
      }
      expect(persistedText).not.toMatch(
        /private-token|buyer@example\.com|Personal name/,
      );
      expect(persistedText).toContain('[REDACTED]');
      expect(JSON.stringify(input)).toBe(before);
    },
  );

  it.each([
    {
      error: new BrowserRunnerError('browser_destination_blocked', 'blocked'),
      code: 'policy_blocked',
    },
    {
      error: new BrowserWaitError('wait_timeout', 'timed out'),
      code: 'environment_blocked',
      environmentReason: 'timeout',
    },
  ])(
    'leaves $code classification in the executor facade',
    async ({ error, code, environmentReason }) => {
      const executor = new BrowserAuditTestExecutor(
        {
          execute: async () => ({
            type: 'run_dom_rules',
            results: domResults(),
          }),
          close: async () => {},
        },
        {
          ...options,
          createFindingId: () => 'finding_recorder',
          createEvidenceStore: () => ({
            persist: async () => {
              throw error;
            },
          }),
        },
      );
      await expect(
        executor.execute({
          runId: context.runId,
          sequence: 1,
          targetUrl: 'https://store.example/',
          protocol,
          journey: protocol.journey,
          test: {
            ...test,
            executor: { type: 'scripted_browser', actions: [domAction] },
          },
        }),
      ).rejects.toMatchObject({
        code,
        cause: error,
        ...(environmentReason === undefined ? {} : { environmentReason }),
      });
    },
  );

  it('does not reclassify store errors in the executor facade', async () => {
    const error = new EvidenceStoreError(
      'evidence_store_persistence_failed',
      'disk full',
    );
    const executor = new BrowserAuditTestExecutor(
      {
        execute: async () => ({ type: 'run_dom_rules', results: domResults() }),
        close: async () => {},
      },
      {
        ...options,
        createFindingId: () => 'finding_recorder',
        createEvidenceStore: () => ({
          persist: async () => {
            throw error;
          },
        }),
      },
    );
    await expect(
      executor.execute({
        runId: context.runId,
        sequence: 1,
        targetUrl: 'https://store.example/',
        protocol,
        journey: protocol.journey,
        test: {
          ...test,
          executor: { type: 'scripted_browser', actions: [domAction] },
        },
      }),
    ).rejects.toBe(error);
  });

  it.each(['axe', 'dom'] as const)(
    'preserves missing %s persistence configuration errors',
    async (kind) => {
      const executor = new BrowserAuditTestExecutor({
        execute: async () =>
          kind === 'axe'
            ? { type: 'run_axe', results: axeResults(), ownershipContexts: [] }
            : { type: 'run_dom_rules', results: domResults() },
        close: async () => {},
      });
      await expect(
        executor.execute({
          runId: context.runId,
          sequence: 1,
          targetUrl: 'https://store.example/',
          protocol,
          journey: protocol.journey,
          test: {
            ...test,
            executor: {
              type: 'scripted_browser',
              actions: [kind === 'axe' ? axeAction : domAction],
            },
          },
        }),
      ).rejects.toThrow(
        `${kind === 'axe' ? 'Axe' : 'DOM rule'} evidence persistence is not configured`,
      );
    },
  );
});

function rule(
  id: string,
  target: Result['nodes'][number]['target'] = ['#control'],
): Result {
  return {
    id,
    impact: 'serious',
    tags:
      id === 'color-contrast' ? ['wcag2aa', 'wcag143'] : ['wcag2a', 'wcag412'],
    description: 'Ensure controls are accessible',
    help: 'Control is accessible',
    helpUrl: 'https://example.org/rules',
    nodes: [
      {
        any: [],
        all: [],
        none: [],
        impact: 'serious',
        target,
        html: '<input value="Personal name" data-email="buyer@example.com">',
        failureSummary: 'Contact buyer@example.com',
      },
      {
        any: [],
        all: [],
        none: [],
        target: ['#second'],
        html: '<button></button>',
      },
    ],
  };
}

function axeResults(): AxeResults {
  return {
    testEngine: { name: 'axe-core', version: '4.13.0' },
    testRunner: { name: 'axe' },
    testEnvironment: {
      userAgent: 'test',
      windowWidth: 1440,
      windowHeight: 900,
      orientationAngle: 0,
      orientationType: 'landscape-primary',
    },
    timestamp: '2026-10-22T01:00:00.000Z',
    url: 'https://store.example/?token=private-token',
    toolOptions: {},
    passes: [rule('document-title')],
    violations: [rule('button-name'), rule('color-contrast', ['#contrast'])],
    incomplete: [rule('link-name')],
    inapplicable: [rule('image-alt')],
  };
}

function domResults(): DomRuleResults {
  const violation = {
    id: 'aria-controls-reference-exists',
    title: 'ARIA references must exist',
    description: 'References must resolve',
    impact: 'serious' as const,
    wcag: ['4.1.2'],
    recommendation: 'Fix the reference',
    nodes: [
      {
        selector: '#control',
        html: '<input value="Personal name" data-email="buyer@example.com">',
        failureSummary: 'Contact buyer@example.com',
      },
      {
        selector: '#second',
        html: '<button></button>',
        failureSummary: 'Fix the reference',
      },
    ],
  };
  return {
    engine: { name: 'a11y-audit-dom-rules', version: '0.1.0' },
    url: 'https://store.example/?token=private-token',
    violations: [
      violation,
      { ...violation, id: 'outside-scope', wcag: ['2.1.1'] },
      { ...violation, id: 'no-nodes', nodes: [] },
    ],
  };
}

function deepFreeze(value: unknown): void {
  if (value !== null && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
}
