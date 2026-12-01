import type { AccessibilityCategory } from '../protocol/index.js';
import {
  createTechnicalRecommendation,
  formatTechnicalRecommendation,
} from './recommendation.js';

export type GuidanceSpecificity = 'contextual' | 'family' | 'fallback';

export interface FindingGuidanceInput {
  readonly detector: 'axe' | 'dom' | 'behavioral';
  readonly ruleId: string;
  readonly title: string;
  readonly description: string;
  readonly category: AccessibilityCategory;
  readonly wcag: readonly string[];
  readonly occurrenceCount: number;
  readonly selector?: string;
  readonly html?: string;
  readonly failureSummaries?: readonly string[];
  readonly detectorRecommendation?: string;
  readonly reference?: string;
}

export interface FindingGuidance {
  readonly expected: string;
  readonly observed: string;
  readonly recommendation: string;
  readonly specificity: GuidanceSpecificity;
  readonly quality: {
    readonly hasLocation: boolean;
    readonly hasObservedCondition: boolean;
    readonly hasImplementationAction: boolean;
    readonly hasVerification: boolean;
  };
}

type GuidanceFamily =
  | 'text_alternative'
  | 'aria_reference'
  | 'list_structure'
  | 'nested_interactive'
  | 'landmark_name'
  | 'accessible_name'
  | 'contrast'
  | 'keyboard_focus'
  | 'dynamic_content'
  | 'fallback';

export function resolveFindingGuidance(
  input: FindingGuidanceInput,
): FindingGuidance {
  const family = classifyFamily(input);
  const location = input.selector ?? input.ruleId;
  const attribute = extractAriaReference(input.html);
  const missingIds = extractMissingIds(input.failureSummaries ?? []);
  const count = formatCount(input.occurrenceCount, 'element', 'elements');
  const summaries = unique(input.failureSummaries ?? []);
  const observedDetail =
    summaries.length === 0 ? input.description : summaries.join(' ');
  const reference =
    input.reference === undefined ? '' : ` Reference: ${input.reference}`;

  let expected: string;
  let observed: string;
  let recommendation: string;
  let specificity: GuidanceSpecificity = 'family';

  switch (family) {
    case 'text_alternative':
      expected =
        'Informative images expose an accurate text alternative, while decorative images are ignored by assistive technology.';
      observed = `${count} at ${location} did not expose an acceptable text alternative. ${observedDetail}`;
      recommendation = `For ${location}, provide a concise alt attribute that conveys the image purpose, or use alt="" when the image is purely decorative. Verification: Inspect the rendered element and accessibility tree, then rerun the text-alternative rule.${reference}`;
      specificity = 'contextual';
      break;
    case 'aria_reference': {
      const referenceDescription =
        attribute === undefined
          ? 'an ARIA ID reference'
          : `${attribute.name}="${attribute.value}"`;
      const missingDescription =
        missingIds.length === 0
          ? 'one or more referenced IDs were absent'
          : `missing IDs: ${missingIds.join(', ')}`;
      expected =
        'Every ARIA ID reference points to an element that exists in the same document while the referencing control is available.';
      observed = `${count} at ${location} declared ${referenceDescription}, but ${missingDescription}.`;
      recommendation = `Create the referenced element with the exact ID, correct the reference, or remove the ARIA relationship when it is not valid. Verification: Exercise the component in each state and confirm that every referenced ID resolves in the DOM and accessibility tree.${reference}`;
      specificity = attribute === undefined ? 'family' : 'contextual';
      break;
    }
    case 'list_structure':
      if (input.ruleId.toLowerCase() === 'list') {
        expected =
          'A ul or ol contains only li elements and permitted script-supporting elements as direct children.';
        observed = `${count} at ${location} contained an invalid direct child. ${observedDetail}`;
        recommendation = `At ${location}, move a nested ul or ol inside the li that owns the sublist, remove it when empty, or wrap other direct content in an appropriate li. Verification: Inspect the list in the accessibility tree and rerun the structural list rule.${reference}`;
      } else {
        expected =
          'List items are owned by a semantic list container such as ul, ol, or an equivalent valid list structure.';
        observed = `${count} at ${location} had list-item semantics without a valid list parent. ${observedDetail}`;
        recommendation = `Wrap the item at ${location} in the appropriate ul or ol, or replace li with an element that matches the actual structure. Verification: Inspect the computed accessibility tree and rerun the structural list rule.${reference}`;
      }
      specificity = 'contextual';
      break;
    case 'nested_interactive':
      expected =
        'Each interactive control has a single operable target and does not contain another focusable or interactive control.';
      observed = `${count} beginning at ${location} contained nested interactive semantics. ${observedDetail}`;
      recommendation = `Refactor the component at ${location} so only one element owns the interactive role and keyboard behavior; move nested actions outside that control when they perform a separate action. Verification: Tab through the component and confirm one logical focus target per action, then rerun the nested-interactive rule.${reference}`;
      specificity = 'contextual';
      break;
    case 'landmark_name': {
      const landmarkRole =
        input.ruleId.match(/duplicate-landmark-name-([a-z-]+)$/)?.[1] ??
        'region';
      expected =
        'When multiple landmarks share a role, each exposes a concise and distinct accessible name, or unnecessary landmark roles are removed.';
      observed = `${count} beginning at ${location} shared a landmark role without a distinct accessible name. ${observedDetail}`;
      recommendation = `Add a distinct aria-label or valid aria-labelledby to each repeated landmark, or remove role="${landmarkRole}" when the container is not a meaningful landmark. Verification: Inspect the landmark list in the accessibility tree and confirm that every repeated role can be distinguished.${reference}`;
      specificity = 'contextual';
      break;
    }
    case 'accessible_name':
      ({ expected, observed, recommendation, specificity } =
        resolveAccessibleNameGuidance({
          input,
          count,
          location,
          observedDetail,
          reference,
        }));
      break;
    case 'contrast':
      expected =
        'Rendered foreground, background, borders, and state indicators meet the applicable WCAG contrast threshold.';
      observed = `${count} beginning at ${location} failed the declared contrast rule. ${observedDetail}`;
      recommendation =
        input.occurrenceCount === 1
          ? `Adjust the rendered color tokens for ${location} while preserving all interaction states. Verification: Measure the actual rendered color pair and rerun the same contrast criterion.${reference}`
          : `Adjust the rendered color tokens for every recorded occurrence, beginning at ${location}, while preserving all interaction states. Verification: Inspect the occurrence list, measure each rendered color pair, and rerun the same contrast criterion.${reference}`;
      specificity = 'contextual';
      break;
    case 'keyboard_focus':
      expected =
        'The control is reachable, operable, and visibly focused using only the keyboard.';
      observed = `${count} beginning at ${location} failed a keyboard or focus requirement. ${observedDetail}`;
      recommendation = `${input.detectorRecommendation ?? 'Use native keyboard-operable controls, preserve logical focus order, and manage focus when context changes.'} Verification: Repeat the recorded interaction using only the keyboard and confirm reachability, operation, focus visibility, containment, and restoration.${reference}`;
      break;
    case 'dynamic_content':
      expected =
        'Meaningful dynamic changes are exposed through state, status, or deliberate focus behavior.';
      observed = `${count} beginning at ${location} failed a dynamic-content requirement. ${observedDetail}`;
      recommendation = `${input.detectorRecommendation ?? 'Expose the state change through appropriate semantics, a live region, or deliberate focus movement.'} Verification: Trigger the update and inspect announcements, focus, and the accessibility tree.${reference}`;
      break;
    case 'fallback': {
      const generic = createTechnicalRecommendation(input.category, {
        ...(input.reference === undefined
          ? {}
          : { reference: input.reference }),
      });
      expected = `The page satisfies ${input.ruleId}: ${input.title}.`;
      observed = `${count} beginning at ${location} failed ${input.ruleId}. ${observedDetail}`;
      recommendation =
        input.detectorRecommendation === undefined
          ? formatTechnicalRecommendation(generic)
          : `${input.detectorRecommendation} Verification: Reproduce the recorded state and rerun ${input.ruleId}.${reference}`;
      specificity = 'fallback';
    }
  }

  return {
    expected,
    observed,
    recommendation,
    specificity,
    quality: {
      hasLocation:
        input.selector !== undefined && input.selector.trim().length > 0,
      hasObservedCondition: observed.trim().length > 0,
      hasImplementationAction: recommendation.trim().length > 0,
      hasVerification: /\bVerification:/i.test(recommendation),
    },
  };
}

function resolveAccessibleNameGuidance(context: {
  readonly input: FindingGuidanceInput;
  readonly count: string;
  readonly location: string;
  readonly observedDetail: string;
  readonly reference: string;
}): Pick<
  FindingGuidance,
  'expected' | 'observed' | 'recommendation' | 'specificity'
> {
  const { input, count, location, observedDetail, reference } = context;
  switch (input.ruleId.toLowerCase()) {
    case 'button-name':
      return {
        expected:
          'Every button exposes a name that communicates the action it performs.',
        observed: `${count} at ${location} exposed button semantics without a usable name. ${observedDetail}`,
        recommendation: `Give the button at ${location} visible text describing its action. For an icon-only button, use a concise aria-label or aria-labelledby tied to stable text. Verification: Inspect the computed button name in the accessibility tree and confirm that it still describes the action in every state.${reference}`,
        specificity: 'contextual',
      };
    case 'link-name':
      return {
        expected:
          'Every link exposes descriptive text that identifies its destination or purpose in context.',
        observed: `${count} at ${location} exposed link semantics without a usable destination name. ${observedDetail}`,
        recommendation: `Provide descriptive link text at ${location}; when the link wraps an image, give that image an appropriate alt value. Avoid generic or empty labels. Verification: Inspect the computed link name and review the links list exposed by assistive technology.${reference}`,
        specificity: 'contextual',
      };
    case 'select-name':
      return {
        expected:
          'Every select control is associated with a persistent label that identifies the value being chosen.',
        observed: `${count} at ${location} exposed a select control without an associated label. ${observedDetail}`,
        recommendation: `Associate a visible label with the select at ${location} using label[for] and a matching id, or wrap the select in its label. Use aria-labelledby only when visible label text already exists elsewhere. Verification: Inspect the computed combobox name and focus the select with keyboard and a screen reader.${reference}`,
        specificity: 'contextual',
      };
    case 'aria-command-name':
      return {
        expected:
          'Every ARIA command role exposes a name that describes the command available to the user.',
        observed: `${count} at ${location} exposed an ARIA command role without a usable command name. ${observedDetail}`,
        recommendation: `Prefer a native button or link for the command at ${location}. If a custom ARIA command is necessary, derive its name from visible text or a valid aria-labelledby relationship and keep it synchronized with state changes. Verification: Inspect its role and computed name, then operate the command with keyboard and a screen reader.${reference}`,
        specificity: 'contextual',
      };
    case 'role-control-name':
      return {
        expected:
          'Every custom interactive ARIA control exposes a DOM-resolvable accessible name.',
        observed: `${count} at ${location} used an interactive ARIA role without a DOM-resolvable name. ${observedDetail}`,
        recommendation: `Add visible text or a valid aria-labelledby reference to the custom control at ${location}; use aria-label only when no visible label can be associated. Also confirm that the chosen ARIA role has the required keyboard behavior. Verification: Inspect role and name in the accessibility tree and exercise the control using only the keyboard.${reference}`,
        specificity: 'contextual',
      };
    case 'label-content-name-mismatch':
      return {
        expected:
          'The accessible name of an interactive element contains the visible text users rely on to identify it.',
        observed: `${count} at ${location} exposed an accessible name that omitted or contradicted its visible label. ${observedDetail}`,
        recommendation: `Update aria-label or aria-labelledby at ${location} so the computed accessible name contains the visible control text in the same reading order. Prefer using the visible text as the naming source. Verification: Compare the rendered label with the computed accessible name and rerun the label-content-name-mismatch rule.${reference}`,
        specificity: 'contextual',
      };
    default:
      return {
        expected:
          'Every interactive control exposes an accessible name that describes its visible purpose.',
        observed: `${count} at ${location} did not expose an acceptable accessible name. ${observedDetail}`,
        recommendation: `Prefer a visible native label for ${location}; otherwise use a concise aria-label or a valid aria-labelledby relationship that remains accurate in every state. Verification: Inspect the computed accessible name and operate the control with keyboard and a screen reader.${reference}`,
        specificity: 'family',
      };
  }
}

export function assertActionableGuidance(guidance: FindingGuidance): void {
  if (Object.values(guidance.quality).every(Boolean)) return;
  throw new Error('Finding guidance is not actionable');
}

export function formatCount(
  count: number,
  singular: string,
  plural: string,
): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

function classifyFamily(input: FindingGuidanceInput): GuidanceFamily {
  const signal = [input.ruleId, input.title, input.description]
    .join(' ')
    .toLowerCase();
  if (/image-alt|non-text|text alternative|object-alt|area-alt/.test(signal))
    return 'text_alternative';
  if (/aria-(controls|labelledby|describedby)|id reference/.test(signal))
    return 'aria_reference';
  if (
    input.ruleId.toLowerCase() === 'list' ||
    /listitem|list item|definition-list|dlitem/.test(signal)
  )
    return 'list_structure';
  if (
    /nested-interactive|interactive controls? must not be nested/.test(signal)
  )
    return 'nested_interactive';
  if (/landmark/.test(signal)) return 'landmark_name';
  if (/accessible name|button-name|link-name|label|control-name/.test(signal))
    return 'accessible_name';
  if (/contrast/.test(signal) || input.category === 'color_contrast')
    return 'contrast';
  if (
    input.category === 'keyboard_navigation' ||
    input.category === 'focus_visible'
  )
    return 'keyboard_focus';
  if (input.category === 'dynamic_content') return 'dynamic_content';
  return 'fallback';
}

function extractAriaReference(
  html: string | undefined,
): { readonly name: string; readonly value: string } | undefined {
  if (html === undefined) return undefined;
  const match = html.match(
    /\b(aria-(?:controls|labelledby|describedby))=["']([^"']+)["']/i,
  );
  return match?.[1] === undefined || match[2] === undefined
    ? undefined
    : { name: match[1], value: match[2] };
}

function extractMissingIds(summaries: readonly string[]): readonly string[] {
  return unique(
    summaries.flatMap((summary) => {
      const match = summary.match(/missing ID(?:\(s\))?:\s*([^.;\n]+)/i);
      return match?.[1] === undefined
        ? []
        : match[1]
            .split(',')
            .map((value) => value.trim())
            .filter(Boolean);
    }),
  );
}

function unique(values: readonly string[]): readonly string[] {
  return [...new Set(values.filter((value) => value.trim().length > 0))];
}
