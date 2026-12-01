import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { createProgram } from '../../src/cli/program.js';
import {
  prepareRunConfiguration,
  RunConfigurationError,
} from '../../src/cli/run-command.js';

const projectRoot = resolve(import.meta.dirname, '../..');
const protocol = 'protocols/ecommerce-desktop.yaml';

describe('run command configuration', () => {
  it('loads the protocol and applies safe defaults', async () => {
    const prepared = await prepareRunConfiguration(
      {
        url: 'https://store.example',
        protocol,
        output: 'runs',
        headed: false,
        timeout: '30000',
      },
      { cwd: projectRoot, environment: {} },
    );

    expect(prepared).toMatchObject({
      targetUrl: 'https://store.example/',
      protocolPath: resolve(projectRoot, protocol),
      outputDirectory: resolve(projectRoot, 'runs'),
      headless: true,
      browserTimeoutMs: 30000,
    });
    expect(prepared.lighthouseEnabled).toBeUndefined();
    expect(prepared.ai).toEqual({ version: '0.1', provider: 'none' });
    expect(prepared.protocol.journey.inputs['homepage']).toEqual({
      source: 'static',
      value: 'https://store.example/',
    });
  });

  it('accepts explicit versioned OpenAI runtime limits', async () => {
    const prepared = await prepareRunConfiguration(
      {
        url: 'https://store.example',
        protocol,
        output: 'runs',
        headed: false,
        timeout: '30000',
        aiProvider: 'openai',
        aiModel: 'gpt-test',
        aiTimeout: '45000',
        aiAttempts: '3',
        aiMaxOutputTokens: '2048',
      },
      {
        cwd: projectRoot,
        environment: { OPENAI_API_KEY: 'sk-test-secret' },
      },
    );

    expect(prepared.ai).toEqual({
      version: '0.1',
      provider: 'openai',
      model: 'gpt-test',
      timeoutMs: 45_000,
      maxAttempts: 3,
      maxOutputTokens: 2_048,
    });
    expect(JSON.stringify(prepared)).not.toContain('sk-test-secret');
  });

  it('rejects an enabled OpenAI provider without exposing a missing credential', async () => {
    await expect(
      prepareRunConfiguration(
        {
          url: 'https://store.example',
          protocol,
          output: 'runs',
          headed: false,
          timeout: '30000',
          aiProvider: 'openai',
          aiModel: 'gpt-test',
        },
        { cwd: projectRoot, environment: {} },
      ),
    ).rejects.toThrow(
      'OPENAI_API_KEY is required when the OpenAI provider is enabled',
    );
  });

  it('enables Lighthouse only when explicitly requested', async () => {
    const prepared = await prepareRunConfiguration(
      {
        url: 'https://store.example',
        protocol,
        output: 'runs',
        headed: false,
        timeout: '30000',
        lighthouse: true,
      },
      { cwd: projectRoot, environment: {} },
    );

    expect(prepared.lighthouseEnabled).toBe(true);
  });

  it('preserves only known optional journey environment inputs', async () => {
    const prepared = await prepareRunConfiguration(
      {
        url: 'https://store.example',
        protocol,
        output: 'runs',
        headed: true,
        timeout: '45000',
      },
      {
        cwd: projectRoot,
        environment: {
          AUDIT_CATEGORY_URL: '/category',
          SECRET_TOKEN: 'must-not-reach-the-loader',
        },
      },
    );

    expect(prepared.headless).toBe(false);
    expect(prepared.protocol.journey.inputs).toMatchObject({
      homepage: { source: 'static', value: 'https://store.example/' },
      category_url: { source: 'static', value: '/category' },
    });
    expect(JSON.stringify(prepared)).not.toContain('must-not-reach-the-loader');
  });

  it('accepts only a canonical SHA-256 SPKI pin', async () => {
    const pin = '4O+fzdADsxjdxlZEE4ys04Ll9QNqHkp9e2xumCSaXTs=';
    const prepared = await prepareRunConfiguration(
      {
        url: 'https://store.example',
        protocol,
        output: 'runs',
        headed: false,
        timeout: '30000',
        trustedCertificateSpki: pin,
      },
      { cwd: projectRoot, environment: {} },
    );

    expect(prepared.trustedCertificateSpki).toBe(pin);
  });

  it.each(['not-base64', 'YWJjZA==', `${'A'.repeat(43)}-`])(
    'rejects invalid certificate SPKI pin %s',
    async (trustedCertificateSpki) => {
      await expect(
        prepareRunConfiguration(
          {
            url: 'https://store.example',
            protocol,
            output: 'runs',
            headed: false,
            timeout: '30000',
            trustedCertificateSpki,
          },
          { cwd: projectRoot, environment: {} },
        ),
      ).rejects.toBeInstanceOf(RunConfigurationError);
    },
  );

  it.each([
    ['relative URL', 'store.example'],
    ['unsupported protocol', 'file:///tmp/store.html'],
    ['embedded username', 'https://user@store.example'],
    ['embedded password', 'https://user:secret@store.example'],
  ])('rejects %s', async (_case, url) => {
    await expect(
      prepareRunConfiguration(
        {
          url,
          protocol,
          output: 'runs',
          headed: false,
          timeout: '30000',
        },
        { cwd: projectRoot, environment: {} },
      ),
    ).rejects.toBeInstanceOf(RunConfigurationError);
  });

  it.each(['999', '120001', '1.5', 'not-a-number'])(
    'rejects unsafe browser timeout %s',
    async (timeout) => {
      await expect(
        prepareRunConfiguration(
          {
            url: 'https://store.example',
            protocol,
            output: 'runs',
            headed: false,
            timeout,
          },
          { cwd: projectRoot, environment: {} },
        ),
      ).rejects.toBeInstanceOf(RunConfigurationError);
    },
  );

  it('rejects the filesystem root as output directory', async () => {
    await expect(
      prepareRunConfiguration(
        {
          url: 'https://store.example',
          protocol,
          output: '/',
          headed: false,
          timeout: '30000',
        },
        { cwd: projectRoot, environment: {} },
      ),
    ).rejects.toThrow('Filesystem root');
  });

  it('exposes the run command through Commander', async () => {
    const output: string[] = [];
    const program = createProgram({
      writeOutput: (message) => output.push(message),
      executeRun: (configuration) =>
        Promise.resolve({
          id: 'run_cli',
          status: 'completed',
          targetUrl: configuration.targetUrl,
          protocolId: configuration.protocol.metadata.id,
          startedAt: '2026-08-22T12:00:00.000Z',
          finishedAt: '2026-08-22T12:00:01.000Z',
          tests: [],
          evidence: [],
          findings: [],
        }),
      persistManifest: () => Promise.resolve('/runs/test/run.json'),
      persistReports: () =>
        Promise.resolve({
          json: '/runs/buyer@example.com/report.json',
          markdown: '/runs/test/report.md',
          html: '/runs/test/report.html',
          sarif: '/runs/test/report.sarif',
          manualAtJson: '/runs/test/manual-at-verification.json',
          manualAtMarkdown: '/runs/test/manual-at-verification.md',
        }),
      collectInstruments: () =>
        Promise.resolve({
          runtime: { name: 'node', version: '22.0.0' },
          browser: {
            automation: { name: 'playwright', version: '1.2.3' },
            engine: { name: 'chromium', version: '140.0.0.0' },
          },
          axe: { status: 'available_not_used', version: '4.10.0' },
          lighthouse: { status: 'not_configured' },
          journeyAdapters: [],
          aiEvaluator: { status: 'not_configured' },
        }),
    });

    await program.parseAsync([
      'node',
      'a11y-audit',
      'run',
      '--url',
      'https://store.example/?token=must-not-be-printed',
      '--protocol',
      protocol,
      '--output',
      'runs/test',
    ]);

    expect(output.join('\n')).toContain('Execução de auditoria encerrada.');
    expect(output.join('\n')).not.toContain('must-not-be-printed');
    expect(output.join('\n')).toContain(
      'Protocolo: ecommerce-priority-a11y@0.1',
    );
    expect(output.join('\n')).toContain('Manifesto: /runs/test/run.json');
    expect(output.join('\n')).toContain(
      'Prioridades: critical=0, high=0, medium=0, low=0',
    );
    expect(output.join('\n')).toContain(
      'Report JSON: /runs/[REDACTED]/report.json',
    );
    expect(output.join('\n')).not.toContain('buyer@example.com');
    expect(output.join('\n')).toContain(
      'Report Markdown: /runs/test/report.md',
    );
    expect(output.join('\n')).toContain('Report HTML: /runs/test/report.html');
    expect(output.join('\n')).toContain(
      'Report SARIF: /runs/test/report.sarif',
    );
    expect(output.join('\n')).toContain(
      'Manual AT Markdown: /runs/test/manual-at-verification.md',
    );
    expect(output).toContain('Auditoria preparada. Iniciando execução...');
    expect(output).toContain('Execução concluída. Gerando relatórios...');
  });

  it('exposes every explicit AI runtime option through Commander', () => {
    const run = createProgram().commands.find(
      (command) => command.name() === 'run',
    );
    expect(run?.options.map((option) => option.long)).toEqual(
      expect.arrayContaining([
        '--ai-provider',
        '--ai-model',
        '--ai-timeout',
        '--ai-attempts',
        '--ai-max-output-tokens',
      ]),
    );
  });
});
