import { describe, expect, it } from 'vitest';

import { classifyFocusIndicator } from '../../src/browser/index.js';

describe('visible focus indicator classification', () => {
  it.each([
    [['outlineStyle'], 'outline'],
    [['outlineWidth', 'boxShadow'], 'outline'],
    [['boxShadow'], 'shadow'],
    [['borderColor'], 'border'],
    [['backgroundColor'], 'fill'],
    [['color'], 'fill'],
    [[], 'undefined'],
  ] as const)('classifies %j as %s', (changedStyles, expected) => {
    expect(classifyFocusIndicator(changedStyles)).toBe(expected);
  });
});
