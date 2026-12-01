import { describe, expect, it } from 'vitest';

import {
  ACTION_PRIMITIVES,
  ACTION_PRIMITIVE_CATALOG,
  getActionPrimitiveDefinition,
  isActionPrimitive,
} from '../../src/protocol/index.js';

describe('safe action primitives', () => {
  it('exposes a unique, closed runtime catalog', () => {
    expect(ACTION_PRIMITIVES).toHaveLength(27);
    expect(new Set(ACTION_PRIMITIVES).size).toBe(ACTION_PRIMITIVES.length);
    expect(ACTION_PRIMITIVES).toEqual(Object.keys(ACTION_PRIMITIVE_CATALOG));
  });

  it.each(ACTION_PRIMITIVES)('describes the %s primitive', (primitive) => {
    expect(getActionPrimitiveDefinition(primitive)).toMatchObject({
      executors: expect.arrayContaining([
        expect.stringMatching(/^(automated|scripted_browser)$/),
      ]),
      kind: expect.any(String),
      description: expect.any(String),
    });
  });

  it('does not expose arbitrary code execution as a primitive', () => {
    expect(isActionPrimitive('evaluate')).toBe(false);
    expect(isActionPrimitive('javascript')).toBe(false);
    expect(isActionPrimitive('execute_script')).toBe(false);
  });

  it('exposes only axe to the automated executor', () => {
    const automated = ACTION_PRIMITIVES.filter((primitive) =>
      getActionPrimitiveDefinition(primitive).executors.includes('automated'),
    );

    expect(automated).toEqual(['run_axe']);
    expect(getActionPrimitiveDefinition('run_axe').executors).toContain(
      'scripted_browser',
    );
  });
});
