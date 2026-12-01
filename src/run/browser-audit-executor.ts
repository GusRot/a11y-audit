import {
  BrowserRunnerError,
  BrowserWaitError,
  StandardBrowserConditionEvaluator,
  type BrowserActionResult,
  BrowserRunner,
} from '../browser/index.js';
import {
  applyAxeRuleSelection,
  convertAxeViolationsToFindings,
  convertDomRuleViolationsToFindings,
  createAxeRuleSelection,
  deduplicateFindings,
  type AxeRuleSelection,
} from '../audit/index.js';
import type { PreparedRunConfiguration } from '../cli/run-command.js';
import {
  createEvidenceId,
  EvidenceStore,
  type EvidenceRecord,
} from '../evidence/index.js';
import {
  createOpenAIResponsesClientFromEnvironment,
  type AccessibilityEvaluator,
  OpenAIAccessibilityEvaluator,
  OpenAIEnvironmentBlockedError,
  type OpenAIResponsesClient,
} from '../evaluation/index.js';
import {
  OpenAIJourneyDecisionProvider,
  type JourneyDecisionProvider,
} from '../journey/index.js';
import { createFindingId, type FindingRecord } from '../findings/index.js';
import type {
  BrowserActionDefinition,
  JourneyStage,
} from '../protocol/types.js';
import {
  orchestrateAudit,
  AuditTestExecutionError,
  type AuditRunResult,
  type AuditTestExecutionContext,
  type AuditTestExecutionOutput,
  type AuditTestExecutor,
} from './orchestrator.js';
import { EnvironmentBlockedError } from './environment-block.js';
import {
  BrowserEvidenceCollector,
  isObservableBrowserValue,
  type BrowserEvidenceCollectorOptions,
} from './browser-evidence-collector.js';
import { AutomaticEvidenceRecorder } from './automatic-evidence-recorder.js';
import { journeyTransitionObserved } from './keyboard-journey-assessment.js';
import { buildBehavioralFindings } from './behavioral-finding-pipeline.js';
import { JourneyTraceTracker } from './journey-trace.js';
import { evaluateContextualFinding } from './contextual-finding-evaluator.js';

// Preserve the existing public helper import.
export { cartKeyboardTransitionFailures } from './keyboard-journey-assessment.js';

export interface ControlledBrowserRunner {
  execute(action: BrowserActionDefinition): Promise<BrowserActionResult>;
  captureFindingScreenshot?(selector: string): Promise<Buffer | undefined>;
  close(): Promise<void>;
}

export interface BrowserAuditExecutionDependencies {
  readonly launchBrowser?: (
    configuration: PreparedRunConfiguration,
  ) => Promise<ControlledBrowserRunner>;
  readonly createRunId?: () => string;
  readonly now?: () => Date;
  readonly createEvidenceId?: () => string;
  readonly createFindingId?: () => string;
  readonly createEvidenceStore?: (
    runDirectory: string,
    runId: string,
  ) => Pick<EvidenceStore, 'persist'>;
  readonly evaluator?: AccessibilityEvaluator;
  readonly openAIClient?: OpenAIResponsesClient;
}

export async function executePreparedBrowserAudit(
  configuration: PreparedRunConfiguration,
  dependencies: BrowserAuditExecutionDependencies = {},
): Promise<AuditRunResult> {
  const openAI = createConfiguredOpenAIProviders(
    configuration,
    dependencies.openAIClient,
  );
  const evaluator = dependencies.evaluator ?? openAI?.evaluator;
  const browser =
    dependencies.launchBrowser === undefined
      ? await launchConfiguredBrowser(configuration, openAI?.journey)
      : await dependencies.launchBrowser(configuration);

  try {
    return await orchestrateAudit(
      {
        targetUrl: configuration.targetUrl,
        protocol: configuration.protocol,
      },
      {
        executor: new BrowserAuditTestExecutor(browser, {
          runDirectory: configuration.outputDirectory,
          now: dependencies.now ?? (() => new Date()),
          createEvidenceId: dependencies.createEvidenceId ?? createEvidenceId,
          createFindingId: dependencies.createFindingId ?? createFindingId,
          createEvidenceStore:
            dependencies.createEvidenceStore ??
            ((runDirectory, runId) => new EvidenceStore(runDirectory, runId)),
          ...(evaluator === undefined ? {} : { evaluator }),
        }),
        ...(dependencies.createRunId === undefined &&
        configuration.runId === undefined
          ? {}
          : {
              createRunId:
                dependencies.createRunId ?? (() => configuration.runId!),
            }),
        ...(dependencies.now === undefined ? {} : { now: dependencies.now }),
      },
    );
  } finally {
    await browser.close();
  }
}

export class BrowserAuditTestExecutor implements AuditTestExecutor {
  readonly #browser: ControlledBrowserRunner;
  readonly #evidenceOptions: BrowserEvidenceOptions | undefined;
  #journeyStage: JourneyStage | undefined;

  constructor(
    browser: ControlledBrowserRunner,
    evidenceOptions?: BrowserEvidenceOptions,
  ) {
    this.#browser = browser;
    this.#evidenceOptions = evidenceOptions;
  }

  async execute(
    context: AuditTestExecutionContext,
  ): Promise<AuditTestExecutionOutput> {
    const evidence: EvidenceRecord[] = [];
    const findings: FindingRecord[] = [];
    const trace = new JourneyTraceTracker(
      context.test.id,
      this.#journeyStage ?? context.journey.stages[0]!,
    );
    for (const [
      actionIndex,
      action,
    ] of context.test.executor.actions.entries()) {
      try {
        let axeSelection: AxeRuleSelection | undefined;
        let executableAction: BrowserActionDefinition = action;
        if (action.type === 'run_axe') {
          axeSelection = createAxeRuleSelection(
            context.protocol.standard,
            context.test,
            action,
          );
          executableAction = applyAxeRuleSelection(action, axeSelection);
        }
        const result = await this.#browser.execute(executableAction);
        const stageBefore = trace.stage;
        const transition = trace.observe(
          action,
          journeyTransitionObserved(action, result),
        );
        this.#journeyStage = trace.stage;
        const journeyStage = trace.stage;
        if (
          this.#evidenceOptions !== undefined &&
          isObservableBrowserValue(action) &&
          isObservableBrowserValue(result)
        ) {
          const behavioralEvidence = await new BrowserEvidenceCollector(
            this.#evidenceOptions,
          ).collect({
            context,
            action,
            actionIndex,
            journeyStage,
            transition,
            result,
          });
          evidence.push(behavioralEvidence);
          const behavioralFindings = buildBehavioralFindings({
            protocol: context.protocol,
            test: context.test,
            action,
            result,
            stageBefore,
            evidence: behavioralEvidence,
            createFindingId: this.#evidenceOptions.createFindingId,
          });
          findings.push(...behavioralFindings.findings);
          const contextualFinding = await evaluateContextualFinding({
            protocol: context.protocol,
            test: context.test,
            action,
            result,
            evidence: behavioralEvidence,
            contextualFallback: behavioralFindings.contextualFallback,
            ...(this.#evidenceOptions.evaluator === undefined
              ? {}
              : { evaluator: this.#evidenceOptions.evaluator }),
            createFindingId: this.#evidenceOptions.createFindingId,
          });
          if (contextualFinding !== undefined) findings.push(contextualFinding);
        }
        if (
          result.type === 'run_axe' &&
          action.type === 'run_axe' &&
          axeSelection !== undefined
        ) {
          const axeEvidence = await this.#automaticEvidenceRecorder(
            'Axe',
          ).recordAxe({
            runId: context.runId,
            test: context.test,
            action,
            actionIndex,
            journeyStage,
            results: result.results,
            selection: axeSelection,
            ownershipContexts: result.ownershipContexts,
            transition,
          });
          evidence.push(axeEvidence);
          findings.push(
            ...convertAxeViolationsToFindings({
              protocol: context.protocol,
              test: context.test,
              results: result.results,
              evidence: axeEvidence,
              ownershipContexts: result.ownershipContexts,
              ...(this.#evidenceOptions === undefined
                ? {}
                : { createId: this.#evidenceOptions.createFindingId }),
            }),
          );
        }
        if (
          result.type === 'run_dom_rules' &&
          action.type === 'run_dom_rules'
        ) {
          const domEvidence = await this.#automaticEvidenceRecorder(
            'DOM rule',
          ).recordDomRules({
            runId: context.runId,
            test: context.test,
            action,
            actionIndex,
            journeyStage,
            results: result.results,
            transition,
          });
          evidence.push(domEvidence);
          findings.push(
            ...convertDomRuleViolationsToFindings({
              protocol: context.protocol,
              test: context.test,
              results: result.results,
              evidence: domEvidence,
              ...(this.#evidenceOptions === undefined
                ? {}
                : { createId: this.#evidenceOptions.createFindingId }),
            }),
          );
        }
      } catch (cause) {
        if (
          cause instanceof OpenAIEnvironmentBlockedError ||
          cause instanceof EnvironmentBlockedError
        ) {
          throw new AuditTestExecutionError('environment_blocked', {
            cause,
            environmentReason: cause.reason,
          });
        }
        if (
          cause instanceof BrowserRunnerError &&
          cause.code === 'browser_environment_blocked' &&
          cause.environmentReason !== undefined
        ) {
          throw new AuditTestExecutionError('environment_blocked', {
            cause,
            environmentReason: cause.environmentReason,
          });
        }
        if (isTimeoutFailure(cause)) {
          throw new AuditTestExecutionError('environment_blocked', {
            cause,
            environmentReason: 'timeout',
          });
        }
        if (
          cause instanceof BrowserRunnerError &&
          (cause.code === 'browser_destination_blocked' ||
            cause.code === 'browser_action_blocked')
        ) {
          throw new AuditTestExecutionError('policy_blocked', { cause });
        }
        throw cause;
      }
    }

    return { evidence, findings: deduplicateFindings(findings) };
  }

  #automaticEvidenceRecorder(
    kind: 'Axe' | 'DOM rule',
  ): AutomaticEvidenceRecorder {
    if (this.#evidenceOptions === undefined) {
      throw new Error(kind + ' evidence persistence is not configured');
    }
    return new AutomaticEvidenceRecorder({
      runDirectory: this.#evidenceOptions.runDirectory,
      now: this.#evidenceOptions.now,
      createEvidenceId: this.#evidenceOptions.createEvidenceId,
      createEvidenceStore: this.#evidenceOptions.createEvidenceStore,
      ...(this.#browser.captureFindingScreenshot === undefined
        ? {}
        : {
            captureScreenshot: (selector: string) =>
              this.#browser.captureFindingScreenshot!(selector),
          }),
    });
  }
}

interface BrowserEvidenceOptions extends BrowserEvidenceCollectorOptions {
  readonly createFindingId: () => string;
  readonly evaluator?: AccessibilityEvaluator;
}

function isTimeoutFailure(value: unknown): boolean {
  let current = value;
  const visited = new Set<unknown>();
  while (current instanceof Error && !visited.has(current)) {
    visited.add(current);
    if (
      (current instanceof BrowserWaitError &&
        current.code === 'wait_timeout') ||
      current.name === 'TimeoutError'
    ) {
      return true;
    }
    current = current.cause;
  }
  return false;
}

async function launchConfiguredBrowser(
  configuration: PreparedRunConfiguration,
  journeyDecisionProvider?: JourneyDecisionProvider,
): Promise<BrowserRunner> {
  return BrowserRunner.launch({
    headless: configuration.headless,
    timeoutMs: configuration.browserTimeoutMs,
    viewport: configuration.protocol.scope.viewport,
    journeyInputs: configuration.protocol.journey.inputs,
    stopBefore: configuration.protocol.journey.stopBefore,
    authorizedUrl: configuration.targetUrl,
    conditionEvaluator: new StandardBrowserConditionEvaluator(),
    ...(journeyDecisionProvider === undefined
      ? {}
      : { journeyDecisionProvider }),
    ...(configuration.trustedCertificateSpki === undefined
      ? {}
      : {
          trustedCertificateSpki: configuration.trustedCertificateSpki,
        }),
    virtualScreenReaderEnabled: configuration.protocol.tests.some((test) =>
      test.executor.actions.some(
        (action) => action.type === 'capture_screen_reader_announcement',
      ),
    ),
    visibleFocusTestingEnabled: configuration.protocol.tests.some((test) =>
      test.executor.actions.some(
        (action) => action.type === 'run_visible_focus_test',
      ),
    ),
  });
}

export function createConfiguredOpenAIProviders(
  configuration: PreparedRunConfiguration,
  suppliedClient?: OpenAIResponsesClient,
):
  | {
      readonly evaluator: OpenAIAccessibilityEvaluator;
      readonly journey: OpenAIJourneyDecisionProvider;
    }
  | undefined {
  if (configuration.ai?.provider !== 'openai') return undefined;
  const client =
    suppliedClient ??
    createOpenAIResponsesClientFromEnvironment(configuration.ai);
  return {
    evaluator: new OpenAIAccessibilityEvaluator({
      client,
      model: configuration.ai.model,
      maxOutputTokens: configuration.ai.maxOutputTokens,
    }),
    journey: new OpenAIJourneyDecisionProvider({
      client,
      model: configuration.ai.model,
      maxOutputTokens: configuration.ai.maxOutputTokens,
    }),
  };
}
