import type { AccessibilityCategory } from '../protocol/index.js';

export interface TechnicalRecommendation {
  readonly kind: 'implementation_guidance';
  readonly category: AccessibilityCategory;
  readonly approach: string;
  readonly verification: string;
  readonly reference?: string;
}

const GUIDANCE: Readonly<
  Record<
    AccessibilityCategory,
    Pick<TechnicalRecommendation, 'approach' | 'verification'>
  >
> = {
  semantic_labeling: {
    approach:
      'Use native semantics and programmatic names or relationships that remain accurate in every component state.',
    verification:
      'Inspect the accessibility tree and exercise the control with keyboard and assistive-technology semantics.',
  },
  color_contrast: {
    approach:
      'Adjust foreground, background, border, or state tokens so essential visual information meets the applicable contrast requirement.',
    verification:
      'Measure the rendered color pairs in each relevant state and re-run the declared contrast criterion.',
  },
  keyboard_navigation: {
    approach:
      'Use keyboard-operable controls, preserve logical focus order, and manage focus explicitly when context changes.',
    verification:
      'Repeat the documented journey using only the keyboard and confirm reachability, operation, containment, and restoration.',
  },
  dynamic_content: {
    approach:
      'Expose meaningful updates through an appropriate live region or deliberate focus movement when immediate interaction is required.',
    verification:
      'Trigger the update and confirm that the accessibility tree, announcement behavior, or focus destination reflects the change.',
  },
  focus_visible: {
    approach:
      'Provide a persistent, perceivable focus indicator using a visual treatment that remains distinguishable in every component state.',
    verification:
      'Navigate by keyboard and compare rendered focus styles against the unfocused state and surrounding colors.',
  },
};

export function createTechnicalRecommendation(
  category: AccessibilityCategory,
  options: { readonly reference?: string } = {},
): TechnicalRecommendation {
  if (options.reference !== undefined) validateReference(options.reference);
  return {
    kind: 'implementation_guidance',
    category,
    ...GUIDANCE[category],
    ...(options.reference === undefined
      ? {}
      : { reference: options.reference }),
  };
}

export function formatTechnicalRecommendation(
  recommendation: TechnicalRecommendation,
): string {
  return `${recommendation.approach} Verification: ${recommendation.verification}${recommendation.reference === undefined ? '' : ` Reference: ${recommendation.reference}`}`;
}

function validateReference(value: string): void {
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:')
      throw new Error();
  } catch {
    throw new RangeError('Technical recommendation reference must be HTTP(S)');
  }
}
