import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { Ajv2020, type ErrorObject } from 'ajv/dist/2020.js';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

const protocolPath = fileURLToPath(
  new URL('../../protocols/ecommerce-desktop.yaml', import.meta.url),
);
const schemaPath = fileURLToPath(
  new URL('../../src/protocol/protocol.schema.json', import.meta.url),
);
const schema: object = JSON.parse(readFileSync(schemaPath, 'utf8'));

const ajv = new Ajv2020({ allErrors: true, strict: true });
const validate = ajv.compile(schema);

function readExampleProtocol(): unknown {
  return parse(readFileSync(protocolPath, 'utf8')) as unknown;
}

function cloneProtocol(): Record<string, unknown> {
  return structuredClone(readExampleProtocol()) as Record<string, unknown>;
}

function validationKeywords(): string[] {
  return (validate.errors ?? []).map((error: ErrorObject) => error.keyword);
}

describe('protocol JSON Schema', () => {
  it('accepts the canonical ecommerce protocol', () => {
    expect(
      validate(readExampleProtocol()),
      JSON.stringify(validate.errors),
    ).toBe(true);
  });

  it('rejects unknown properties', () => {
    const protocol = cloneProtocol();
    protocol['unexpected'] = true;

    expect(validate(protocol)).toBe(false);
    expect(validationKeywords()).toContain('additionalProperties');
  });

  it('rejects an unsupported accessibility category', () => {
    const protocol = cloneProtocol();
    const tests = protocol['tests'] as Array<Record<string, unknown>>;
    tests[0]!['category'] = 'accessibility_score';

    expect(validate(protocol)).toBe(false);
    expect(validationKeywords()).toContain('enum');
  });

  it('rejects actions without an explicit risk', () => {
    const protocol = cloneProtocol();
    const tests = protocol['tests'] as Array<Record<string, unknown>>;
    const executor = tests[0]!['executor'] as Record<string, unknown>;
    const actions = executor['actions'] as Array<Record<string, unknown>>;
    delete actions[0]!['risk'];

    expect(validate(protocol)).toBe(false);
    expect(validationKeywords()).toContain('required');
  });

  it('accepts the closed modal focus test action', () => {
    const protocol = cloneProtocol();
    const tests = protocol['tests'] as Array<Record<string, unknown>>;
    const executor = tests[1]!['executor'] as Record<string, unknown>;
    const actions = executor['actions'] as Array<Record<string, unknown>>;
    actions.push({
      action: 'run_modal_focus_test',
      trigger: '#open-modal',
      modal: '#cart-modal',
      close: '#close-modal',
      max_tab_steps: 4,
      risk: 'safe',
    });

    expect(validate(protocol), JSON.stringify(validate.errors)).toBe(true);
  });

  it('accepts the closed keyboard navigation test action', () => {
    const protocol = cloneProtocol();
    const tests = protocol['tests'] as Array<Record<string, unknown>>;
    const executor = tests[1]!['executor'] as Record<string, unknown>;
    const actions = executor['actions'] as Array<Record<string, unknown>>;
    actions.push({
      action: 'run_keyboard_navigation_test',
      start: '#start',
      navigation: '#main-navigation',
      required_targets: ['#products', '#category'],
      max_tab_steps: 10,
      risk: 'safe',
    });

    expect(validate(protocol), JSON.stringify(validate.errors)).toBe(true);
  });

  it('accepts the closed dynamic content test action', () => {
    const protocol = cloneProtocol();
    const tests = protocol['tests'] as Array<Record<string, unknown>>;
    const executor = tests[1]!['executor'] as Record<string, unknown>;
    const actions = executor['actions'] as Array<Record<string, unknown>>;
    actions.push({
      action: 'run_dynamic_content_test',
      trigger: '#update-status',
      content: '#status',
      risk: 'safe',
    });

    expect(validate(protocol), JSON.stringify(validate.errors)).toBe(true);
  });

  it('accepts the closed product and variant selection action', () => {
    const protocol = cloneProtocol();
    const tests = protocol['tests'] as Array<Record<string, unknown>>;
    const executor = tests[1]!['executor'] as Record<string, unknown>;
    const actions = executor['actions'] as Array<Record<string, unknown>>;
    actions.push({
      action: 'select_product_variants',
      product_input: 'product',
      risk: 'safe',
    });

    expect(validate(protocol), JSON.stringify(validate.errors)).toBe(true);
  });

  it('accepts the closed add-to-cart observation action', () => {
    const protocol = cloneProtocol();
    const tests = protocol['tests'] as Array<Record<string, unknown>>;
    const executor = tests[1]!['executor'] as Record<string, unknown>;
    const actions = executor['actions'] as Array<Record<string, unknown>>;
    actions.push({
      action: 'run_add_to_cart',
      trigger: 'add_to_cart',
      cart: 'cart',
      feedback: 'cart_feedback',
      risk: 'safe',
    });

    expect(validate(protocol), JSON.stringify(validate.errors)).toBe(true);
  });

  it('accepts the closed cart verification action', () => {
    const protocol = cloneProtocol();
    const tests = protocol['tests'] as Array<Record<string, unknown>>;
    const executor = tests[1]!['executor'] as Record<string, unknown>;
    const actions = executor['actions'] as Array<Record<string, unknown>>;
    actions.push({
      action: 'run_cart_test',
      product_input: 'product',
      cart: 'cart_content',
      checkout: 'checkout',
      risk: 'safe',
    });

    expect(validate(protocol), JSON.stringify(validate.errors)).toBe(true);
  });

  it('accepts the closed checkout-start observation action', () => {
    const protocol = cloneProtocol();
    const tests = protocol['tests'] as Array<Record<string, unknown>>;
    const executor = tests[1]!['executor'] as Record<string, unknown>;
    const actions = executor['actions'] as Array<Record<string, unknown>>;
    actions.push({
      action: 'run_checkout_start_test',
      checkout: 'checkout',
      content: 'checkout_content',
      risk: 'safe',
    });

    expect(validate(protocol), JSON.stringify(validate.errors)).toBe(true);
  });

  it('requires every destructive stop point', () => {
    const protocol = cloneProtocol();
    const journey = protocol['journey'] as Record<string, unknown>;
    journey['stop_before'] = ['submit_payment'];

    expect(validate(protocol)).toBe(false);
    expect(validationKeywords()).toContain('minItems');
  });

  it('requires an explicit version for the scientific guide', () => {
    const protocol = cloneProtocol();
    const metadata = protocol['protocol'] as Record<string, unknown>;
    const researchBasis = metadata['research_basis'] as Record<string, unknown>;
    delete researchBasis['version'];

    expect(validate(protocol)).toBe(false);
    expect(validationKeywords()).toContain('required');
  });
});
