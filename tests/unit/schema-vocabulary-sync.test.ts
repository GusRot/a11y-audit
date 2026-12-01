import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  ACCESSIBILITY_CATEGORIES,
  ACTION_PRIMITIVES,
  EVIDENCE_KINDS,
  JOURNEY_STAGES,
  RESEARCH_PRIORITIES,
} from '../../src/protocol/index.js';

const protocolSchema = readSchema('../../src/protocol/protocol.schema.json');
const evidenceSchema = readSchema('../../src/evidence/evidence.schema.json');
const findingSchema = readSchema('../../src/findings/finding.schema.json');

describe('JSON Schema vocabulary synchronization', () => {
  it('keeps accessibility categories aligned', () => {
    expectEnum(protocolSchema, ['$defs', 'category'], ACCESSIBILITY_CATEGORIES);
    expectEnum(findingSchema, ['$defs', 'category'], ACCESSIBILITY_CATEGORIES);
  });

  it('keeps journey stages aligned', () => {
    expectEnum(
      protocolSchema,
      ['$defs', 'journey', 'properties', 'stages', 'items'],
      JOURNEY_STAGES,
    );
    expectEnum(
      evidenceSchema,
      ['$defs', 'page', 'properties', 'journey_stage'],
      JOURNEY_STAGES,
    );
    expectEnum(findingSchema, ['$defs', 'journey_stage'], JOURNEY_STAGES);
  });

  it('keeps evidence kinds aligned', () => {
    expectEnum(protocolSchema, ['$defs', 'evidence_kind'], EVIDENCE_KINDS);
    expectEnum(evidenceSchema, ['$defs', 'evidence_kind'], EVIDENCE_KINDS);
  });

  it('keeps action primitives aligned with evidence action references', () => {
    expectEnum(
      evidenceSchema,
      ['$defs', 'action', 'properties', 'type'],
      ACTION_PRIMITIVES,
    );
  });

  it('keeps empirical priorities aligned', () => {
    expectEnum(
      protocolSchema,
      ['$defs', 'audit_test', 'properties', 'research_priority'],
      RESEARCH_PRIORITIES,
    );
    expectEnum(
      findingSchema,
      ['$defs', 'scientific_provenance', 'properties', 'empirical_priority'],
      RESEARCH_PRIORITIES,
    );
  });
});

function readSchema(relativePath: string): unknown {
  const path = fileURLToPath(new URL(relativePath, import.meta.url));
  return JSON.parse(readFileSync(path, 'utf8')) as unknown;
}

function expectEnum(
  schema: unknown,
  path: readonly string[],
  expected: readonly string[],
): void {
  const definition = readPath(schema, path);
  if (!isRecord(definition) || !Array.isArray(definition['enum'])) {
    throw new Error(`Schema enum not found at ${path.join('.')}`);
  }

  expect([...definition['enum']].sort()).toEqual([...expected].sort());
}

function readPath(value: unknown, path: readonly string[]): unknown {
  return path.reduce<unknown>((current, segment) => {
    if (!isRecord(current)) return undefined;
    return current[segment];
  }, value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
