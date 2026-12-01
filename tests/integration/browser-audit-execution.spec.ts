import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { PreparedRunConfiguration } from '../../src/cli/run-command.js';
import { parseProtocolYaml } from '../../src/protocol/index.js';
import { executePreparedBrowserAudit } from '../../src/run/index.js';

const chromiumInstalled = existsSync(chromium.executablePath());
const protocolPath = fileURLToPath(
  new URL('../../protocols/ecommerce-desktop.yaml', import.meta.url),
);

describe.skipIf(!chromiumInstalled)('browser audit execution', () => {
  let server: Server;
  let origin: string;
  const temporaryDirectories: string[] = [];

  beforeAll(async () => {
    server = createServer((_request, response) => {
      response.setHeader('content-type', 'text/html; charset=utf-8');
      response.end(
        '<!doctype html><button id="first" onclick="document.querySelector(\'#content\').textContent=\'Updated storefront\';document.querySelector(\'#content\').setAttribute(\'role\',\'status\')">First action</button><a id="second" href="#content">Second action</a><main id="content">Storefront</main>',
      );
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address() as AddressInfo;
    origin = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) =>
        error === undefined ? resolve() : reject(error),
      );
    });
    await Promise.all(
      temporaryDirectories.map((directory) =>
        rm(directory, { recursive: true, force: true }),
      ),
    );
  });

  it('runs a prepared protocol through the real isolated browser', async () => {
    const outputDirectory = await mkdtemp(
      join(tmpdir(), 'a11y-behavioral-evidence-'),
    );
    temporaryDirectories.push(outputDirectory);
    const loaded = parseProtocolYaml(readFileSync(protocolPath, 'utf8'), {
      environment: { AUDIT_BASE_URL: origin },
    });
    const sourceTest = loaded.tests[1]!;
    const configuration: PreparedRunConfiguration = {
      targetUrl: `${origin}/`,
      protocolPath,
      outputDirectory,
      headless: true,
      browserTimeoutMs: 5_000,
      protocol: {
        ...loaded,
        tests: [
          {
            ...sourceTest,
            executor: {
              type: 'scripted_browser',
              actions: [
                {
                  type: 'goto',
                  target: 'homepage',
                  waitUntil: 'load',
                  risk: 'safe',
                },
                { type: 'focus', target: '#first', risk: 'safe' },
                { type: 'capture_focus', risk: 'safe' },
                {
                  type: 'start_dom_observation',
                  target: 'body',
                  risk: 'safe',
                },
                { type: 'click', target: '#first', risk: 'safe' },
                { type: 'capture_dom_changes', risk: 'safe' },
                {
                  type: 'press_repeatedly',
                  key: 'Tab',
                  max: 1,
                  risk: 'safe',
                },
                {
                  type: 'capture_dom',
                  target: '#content',
                  risk: 'safe',
                },
                {
                  type: 'capture_accessibility_tree',
                  target: 'body',
                  risk: 'safe',
                },
                {
                  type: 'take_screenshot',
                  target: '#content',
                  risk: 'safe',
                },
              ],
            },
          },
        ],
      },
    };

    const result = await executePreparedBrowserAudit(configuration, {
      createRunId: () => 'run_integration',
    });

    expect(result).toMatchObject({
      id: 'run_integration',
      status: 'completed',
      tests: [{ status: 'completed' }],
      findings: [],
    });
    expect(result.evidence.map((item) => item.kind)).toEqual([
      'active_element',
      'dom_changes',
      'focus_sequence',
      'dom_snippet',
      'accessibility_tree',
      'screenshot',
    ]);
    expect(result.evidence.map((item) => item.source)).toEqual(
      Array.from({ length: 6 }, () => ({
        type: 'browser',
        tool: 'playwright',
      })),
    );
    expect(result.evidence.map((item) => item.transition?.id)).toEqual(
      Array.from({ length: 6 }, () => `${sourceTest.id}:transition:1`),
    );
    expect(result.evidence[0]?.categories).toEqual(
      expect.arrayContaining([
        sourceTest.category,
        'keyboard_navigation',
        'semantic_labeling',
      ]),
    );
    expect(result.evidence[1]?.categories).toEqual(
      expect.arrayContaining([sourceTest.category, 'dynamic_content']),
    );
    const activeEvidence = result.evidence[0]!;
    const artifact = activeEvidence.artifacts[0]!;
    const activeElement = JSON.parse(
      await readFile(join(outputDirectory, artifact.path), 'utf8'),
    ) as { accessibleName: string; role: string; visible: boolean };
    expect(activeElement).toMatchObject({
      accessibleName: 'First action',
      role: 'button',
      visible: true,
    });
    expect(artifact.sha256).toMatch(/^[a-f0-9]{64}$/);

    const focusSequence = JSON.parse(
      await readFile(
        join(outputDirectory, result.evidence[2]!.artifacts[0]!.path),
        'utf8',
      ),
    ) as { activeElement: { accessibleName: string; role: string } }[];
    expect(focusSequence).toMatchObject([
      {
        sequence: 1,
        key: 'Tab',
        activeElement: {
          accessibleName: 'Second action',
          role: 'link',
          visible: true,
        },
      },
    ]);
    const domChanges = JSON.parse(
      await readFile(
        join(outputDirectory, result.evidence[1]!.artifacts[0]!.path),
        'utf8',
      ),
    ) as {
      changes: { target: string; newValue?: string }[];
      liveRegionsBefore: unknown[];
      liveRegionsAfter: { selector: string; role?: string; text: string }[];
    };
    expect(domChanges.changes).toEqual(
      expect.arrayContaining([expect.objectContaining({ target: '#content' })]),
    );
    expect(domChanges.liveRegionsBefore).toEqual([]);
    expect(domChanges.liveRegionsAfter).toContainEqual({
      selector: '#content',
      role: 'status',
      text: 'Updated storefront',
    });
    const screenshot = await readFile(
      join(outputDirectory, result.evidence[5]!.artifacts[0]!.path),
    );
    expect(screenshot.subarray(0, 8)).toEqual(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    );
  });
});
