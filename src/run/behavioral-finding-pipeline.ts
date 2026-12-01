import { convertModalFocusFailureToFinding } from '../audit/modal-focus-finding-converter.js';
import { convertKeyboardNavigationFailureToFinding } from '../audit/keyboard-navigation-finding-converter.js';
import { convertKeyboardJourneyFailureToFinding } from '../audit/keyboard-journey-finding-converter.js';
import { convertTransactionalComponentFailuresToFindings } from '../audit/transactional-component-finding-converter.js';
import { convertVisibleFocusFailureToFinding } from '../audit/visible-focus-finding-converter.js';
import { convertDynamicContentFailureToFinding } from '../audit/dynamic-content-finding-converter.js';
import {
  convertAddToCartAnnouncementFailureToFinding,
  convertCheckoutStartAnnouncementFailureToFinding,
} from '../audit/state-announcement-finding-converter.js';
import type { BrowserActionResult } from '../browser/browser-runner.js';
import type { EvidenceRecord } from '../evidence/types.js';
import type { FindingRecord } from '../findings/types.js';
import type {
  AuditTestDefinition,
  BrowserActionDefinition,
  JourneyStage,
  ProtocolDefinition,
} from '../protocol/types.js';
import { assessKeyboardJourney } from './keyboard-journey-assessment.js';

export interface BehavioralFindingPipelineInput {
  readonly protocol: ProtocolDefinition;
  readonly test: AuditTestDefinition;
  readonly action: BrowserActionDefinition;
  readonly result: BrowserActionResult;
  readonly stageBefore: JourneyStage;
  readonly evidence: EvidenceRecord;
  readonly createFindingId: () => string;
}

export interface BehavioralFindingPipelineResult {
  readonly findings: readonly FindingRecord[];
  // Only signals absence of a deterministic finding for this observation.
  // Evaluator configuration and evidence prerequisites remain with the caller.
  readonly contextualFallback: 'navigation' | 'visible_focus' | undefined;
}

/** Converts recorded observations only; does not collect evidence or evaluate context. */
export function buildBehavioralFindings(
  input: BehavioralFindingPipelineInput,
): BehavioralFindingPipelineResult {
  const { action, result, stageBefore } = input;
  const findingInput = {
    protocol: input.protocol,
    test: input.test,
    evidence: input.evidence,
    createId: input.createFindingId,
  };
  const findings: FindingRecord[] = [];
  let contextualFallback: BehavioralFindingPipelineResult['contextualFallback'];
  const keyboardJourneyFailure = assessKeyboardJourney(
    action,
    result,
    stageBefore,
  );
  if (keyboardJourneyFailure !== undefined) {
    const finding = convertKeyboardJourneyFailureToFinding({
      ...findingInput,
      transition: keyboardJourneyFailure.transition,
      failures: keyboardJourneyFailure.failures,
      disposition: keyboardJourneyFailure.disposition,
    });
    if (finding !== undefined) findings.push(finding);
  }

  if (
    action.type === 'run_transactional_components_test' &&
    result.type === 'run_transactional_components_test'
  ) {
    findings.push(
      ...convertTransactionalComponentFailuresToFindings({
        ...findingInput,
        results: result.results,
      }),
    );
  }

  let finding: FindingRecord | undefined;
  if (
    action.type === 'run_modal_focus_test' &&
    result.type === 'run_modal_focus_test'
  ) {
    finding = convertModalFocusFailureToFinding({
      ...findingInput,
      results: result.results,
    });
  }
  if (
    action.type === 'run_keyboard_navigation_test' &&
    result.type === 'run_keyboard_navigation_test'
  ) {
    finding = convertKeyboardNavigationFailureToFinding({
      ...findingInput,
      results: result.results,
    });
    if (finding === undefined) contextualFallback = 'navigation';
  }
  if (
    action.type === 'run_visible_focus_test' &&
    result.type === 'run_visible_focus_test'
  ) {
    finding = convertVisibleFocusFailureToFinding({
      ...findingInput,
      results: result.results,
    });
    if (finding === undefined) contextualFallback = 'visible_focus';
  }
  if (
    action.type === 'run_dynamic_content_test' &&
    result.type === 'run_dynamic_content_test'
  ) {
    finding = convertDynamicContentFailureToFinding({
      ...findingInput,
      results: result.results,
    });
  }
  if (action.type === 'run_add_to_cart' && result.type === 'run_add_to_cart') {
    finding = convertAddToCartAnnouncementFailureToFinding({
      ...findingInput,
      results: result.results,
    });
  }
  if (
    action.type === 'run_checkout_start_test' &&
    result.type === 'run_checkout_start_test'
  ) {
    finding = convertCheckoutStartAnnouncementFailureToFinding({
      ...findingInput,
      results: result.results,
    });
  }
  if (finding !== undefined) findings.push(finding);

  return { findings, contextualFallback };
}
