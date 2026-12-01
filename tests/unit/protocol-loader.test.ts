import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  loadProtocol,
  parseProtocolYaml,
  ProtocolError,
} from '../../src/protocol/index.js';

const protocolPath = fileURLToPath(
  new URL('../../protocols/ecommerce-desktop.yaml', import.meta.url),
);
const canonicalYaml = readFileSync(protocolPath, 'utf8');
const environment = {
  AUDIT_BASE_URL: 'https://store.example',
  AUDIT_CATEGORY_URL: '/category',
  AUDIT_PRODUCT_URL: '/product',
};

describe('protocol loader', () => {
  it('loads, validates, resolves and normalizes the canonical protocol', async () => {
    const protocol = await loadProtocol(protocolPath, { environment });

    expect(protocol.metadata.id).toBe('ecommerce-priority-a11y');
    expect(protocol.standard.targetLevel).toBe('AA');
    expect(protocol.journey.inputs).toEqual({
      homepage: { source: 'static', value: 'https://store.example' },
      category_url: { source: 'static', value: '/category' },
      product_url: { source: 'static', value: '/product' },
    });
    expect(protocol.journey.stopBefore).toContain('place_order');
    expect(protocol.tests[0]?.researchPriority).toBe('high');
    expect(protocol.tests[0]?.executor.actions[0]).toMatchObject({
      type: 'goto',
      target: 'homepage',
      risk: 'safe',
    });
    expect(protocol.tests[0]?.executor.actions[1]).toMatchObject({
      type: 'run_axe',
      risk: 'safe',
    });
    expect(protocol.tests[1]?.evidence.collect).toContain('screenshot');
    expect(protocol.tests[1]?.executor.actions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'start_dom_observation',
          target: 'body',
          risk: 'safe',
        }),
        expect.objectContaining({
          type: 'capture_dom_changes',
          risk: 'safe',
        }),
      ]),
    );
  });

  it('omits an unresolved optional environment input', () => {
    const protocol = parseProtocolYaml(canonicalYaml, {
      environment: { AUDIT_BASE_URL: 'https://store.example' },
    });

    expect(protocol.journey.inputs).toEqual({
      homepage: { source: 'static', value: 'https://store.example' },
    });
  });

  it('normalizes the modal focus test without executable code', () => {
    const yaml = canonicalYaml.replace(
      '        - action: focus\n          target: document_start\n          risk: safe',
      [
        '        - action: run_modal_focus_test',
        '          trigger: "#open-modal"',
        '          modal: "#cart-modal"',
        '          close: "#close-modal"',
        '          max_tab_steps: 4',
        '          risk: safe',
      ].join('\n'),
    );

    const protocol = parseProtocolYaml(yaml, { environment });
    expect(protocol.tests[1]?.executor.actions).toEqual(
      expect.arrayContaining([
        {
          type: 'run_modal_focus_test',
          trigger: '#open-modal',
          modal: '#cart-modal',
          close: '#close-modal',
          maxTabSteps: 4,
          risk: 'safe',
        },
      ]),
    );
  });

  it('blocks a modal focus scenario declared destructive', () => {
    const yaml = canonicalYaml.replace(
      '        - action: focus\n          target: document_start\n          risk: safe',
      [
        '        - action: run_modal_focus_test',
        '          trigger: "#open-modal"',
        '          modal: "#cart-modal"',
        '          close: "#close-modal"',
        '          max_tab_steps: 4',
        '          risk: destructive',
      ].join('\n'),
    );

    expectProtocolError(
      () => parseProtocolYaml(yaml, { environment }),
      'protocol_action_blocked',
      '/tests/1/executor/actions/1/risk',
    );
  });

  it('rejects a missing required environment input without exposing values', () => {
    expectProtocolError(
      () => parseProtocolYaml(canonicalYaml, { environment: {} }),
      'protocol_environment_missing',
      '/journey/inputs/homepage',
    );
  });

  it('rejects environment variables outside the allowlist', () => {
    const yaml = canonicalYaml.replace('AUDIT_BASE_URL', 'HOME');

    expectProtocolError(
      () =>
        parseProtocolYaml(yaml, {
          environment: { HOME: '/private/path' },
        }),
      'protocol_environment_forbidden',
      '/journey/inputs/homepage/variable',
    );
  });

  it('allows an explicit extension to the environment allowlist', () => {
    const yaml = canonicalYaml.replace('AUDIT_BASE_URL', 'CUSTOM_STORE_URL');
    const protocol = parseProtocolYaml(yaml, {
      environment: { CUSTOM_STORE_URL: 'https://store.example' },
      allowedEnvironmentVariables: ['CUSTOM_STORE_URL'],
    });

    expect(protocol.journey.inputs['homepage']).toEqual({
      source: 'static',
      value: 'https://store.example',
    });
  });

  it('returns schema errors with paths', () => {
    const yaml = canonicalYaml.replace(
      'category: semantic_labeling',
      'category: accessibility_score',
    );

    expectProtocolError(
      () => parseProtocolYaml(yaml, { environment }),
      'protocol_schema_invalid',
      '/tests/0/category',
    );
  });

  it('rejects an arbitrary code action outside the closed catalog', () => {
    const yaml = canonicalYaml.replace('action: run_axe', 'action: evaluate');

    expectProtocolError(
      () => parseProtocolYaml(yaml, { environment }),
      'protocol_schema_invalid',
      '/tests/0/executor/actions/0',
    );
  });

  it('blocks destructive actions by default after schema validation', () => {
    const yaml = canonicalYaml.replace(
      'target: homepage\n          risk: safe',
      'target: homepage\n          risk: destructive',
    );

    expectProtocolError(
      () => parseProtocolYaml(yaml, { environment }),
      'protocol_action_blocked',
      '/tests/1/executor/actions/0/risk',
    );
  });

  it('allows destructive actions only through an explicit override', () => {
    const yaml = canonicalYaml.replace(
      'target: homepage\n          risk: safe',
      'target: homepage\n          risk: destructive',
    );
    const protocol = parseProtocolYaml(yaml, {
      environment,
      allowDestructiveActions: true,
    });

    expect(protocol.tests[1]?.executor.actions[0]?.risk).toBe('destructive');
  });

  it('distinguishes malformed YAML from schema failures', () => {
    expectProtocolError(
      () => parseProtocolYaml('protocol: [unterminated'),
      'protocol_yaml_invalid',
      '<protocol>',
    );
  });

  it('reports a file read failure as a typed protocol error', async () => {
    await expect(
      loadProtocol('/path/that/does/not/exist.yaml'),
    ).rejects.toMatchObject({
      code: 'protocol_read_failed',
    });
  });
});

function expectProtocolError(
  operation: () => unknown,
  code: ProtocolError['code'],
  detailPath: string,
): void {
  try {
    operation();
    throw new Error('Expected operation to throw');
  } catch (error) {
    expect(error).toBeInstanceOf(ProtocolError);
    expect(error).toMatchObject({ code });
    expect((error as ProtocolError).details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: detailPath })]),
    );
  }
}
