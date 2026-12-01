import type { ScientificProvenance } from '../research/index.js';
import { createScientificProvenance } from '../research/index.js';
import type {
  AccessibilityCategory,
  AuditTestDefinition,
  ProtocolDefinition,
} from '../protocol/index.js';

export function createRuleScientificProvenance(
  protocol: ProtocolDefinition,
  test: AuditTestDefinition,
  criteria: readonly string[],
): ScientificProvenance {
  const base = createScientificProvenance(protocol, test);
  const wcagCriteria = [...new Set(criteria)].sort();
  if (wcagCriteria.length === 0) return base;
  const categories = wcagCriteria.map(categoryForCriterion);
  return {
    ...base,
    category: categories.includes(test.category)
      ? test.category
      : categories[0]!,
    wcagCriteria,
  };
}

export function extractAxeWcagCriteria(tags: readonly string[]): string[] {
  return tags.flatMap((tag) => {
    const match = /^wcag([1-4])([0-9])([0-9]{1,2})$/.exec(tag);
    return match === null ? [] : [`${match[1]}.${match[2]}.${match[3]}`];
  });
}

export function categoryForCriterion(criterion: string): AccessibilityCategory {
  if (criterion === '1.4.3' || criterion === '1.4.6') {
    return 'color_contrast';
  }
  if (
    criterion === '2.4.7' ||
    criterion === '2.4.11' ||
    criterion === '2.4.12' ||
    criterion === '2.4.13'
  ) {
    return 'focus_visible';
  }
  if (criterion === '2.1.1' || criterion === '2.1.2' || criterion === '2.4.3') {
    return 'keyboard_navigation';
  }
  if (criterion === '4.1.3') return 'dynamic_content';
  return 'semantic_labeling';
}
