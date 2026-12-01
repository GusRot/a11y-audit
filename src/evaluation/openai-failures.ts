import { EvaluationValidationError } from './errors.js';
import { OpenAIOperationalError } from './openai-configuration.js';
import { OpenAIResponsesClientError } from './openai-responses-client.js';

export type OpenAIFailureReason =
  | 'authentication'
  | 'rate_limit'
  | 'timeout'
  | 'incomplete_response'
  | 'invalid_response'
  | 'refusal'
  | 'budget_exhausted'
  | 'circuit_open'
  | 'service_unavailable';

export interface OpenAIFailureClassification {
  readonly reason: OpenAIFailureReason;
  readonly disposition: 'human_review' | 'environment_blocked';
}

export class OpenAIResponseStateError extends Error {
  readonly code = 'openai_response_incomplete';

  constructor(message: string) {
    super(message);
    this.name = 'OpenAIResponseStateError';
  }
}

export class OpenAIRefusalError extends Error {
  readonly code = 'openai_response_refused';

  constructor() {
    super('OpenAI declined to produce a response for this request');
    this.name = 'OpenAIRefusalError';
  }
}

export class OpenAIReviewRequiredError extends Error {
  readonly code = 'openai_review_required';
  readonly reason: OpenAIFailureReason;

  constructor(
    reason: OpenAIFailureReason,
    options?: { readonly cause?: unknown },
  ) {
    super(`OpenAI result requires human review (${reason})`, options);
    this.name = 'OpenAIReviewRequiredError';
    this.reason = reason;
  }
}

export class OpenAIEnvironmentBlockedError extends Error {
  readonly code = 'openai_environment_blocked';
  readonly reason: 'authentication_required' | 'external_service_unavailable';

  constructor(
    reason: 'authentication_required' | 'external_service_unavailable',
    options?: { readonly cause?: unknown },
  ) {
    super(`OpenAI execution was blocked (${reason})`, options);
    this.name = 'OpenAIEnvironmentBlockedError';
    this.reason = reason;
  }
}

export function assertOpenAIResponseCompleted(value: unknown): void {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new OpenAIResponseStateError(
      'OpenAI response must be an object before output extraction',
    );
  }
  const response = value as Record<string, unknown>;
  if (response['error'] !== undefined && response['error'] !== null) {
    throw new OpenAIResponseStateError('OpenAI response reported a failure');
  }
  const status = response['status'];
  if (status !== undefined && status !== 'completed') {
    throw new OpenAIResponseStateError(
      `OpenAI response was not completed (${safeResponseStatus(status)})`,
    );
  }
  if (hasRefusal(response)) throw new OpenAIRefusalError();
}

export function classifyOpenAIFailure(
  error: unknown,
): OpenAIFailureClassification {
  if (error instanceof OpenAIEnvironmentBlockedError) {
    return {
      reason:
        error.reason === 'authentication_required'
          ? 'authentication'
          : 'service_unavailable',
      disposition: 'environment_blocked',
    };
  }
  if (error instanceof OpenAIReviewRequiredError) {
    return { reason: error.reason, disposition: 'human_review' };
  }
  if (error instanceof OpenAIResponsesClientError) {
    if (error.status === 401 || error.status === 403) {
      return { reason: 'authentication', disposition: 'environment_blocked' };
    }
    if (error.status === 429) {
      return { reason: 'rate_limit', disposition: 'human_review' };
    }
    return {
      reason: 'service_unavailable',
      disposition:
        error.status !== undefined && error.status >= 400 && error.status < 500
          ? 'environment_blocked'
          : 'human_review',
    };
  }
  if (error instanceof OpenAIOperationalError) {
    return {
      reason:
        error.code === 'openai_call_budget_exhausted'
          ? 'budget_exhausted'
          : 'circuit_open',
      disposition: 'human_review',
    };
  }
  if (error instanceof OpenAIResponseStateError) {
    return { reason: 'incomplete_response', disposition: 'human_review' };
  }
  if (error instanceof OpenAIRefusalError) {
    return { reason: 'refusal', disposition: 'human_review' };
  }
  if (error instanceof EvaluationValidationError || isInvalidResponse(error)) {
    return { reason: 'invalid_response', disposition: 'human_review' };
  }
  if (isTimeout(error)) {
    return { reason: 'timeout', disposition: 'human_review' };
  }
  return { reason: 'service_unavailable', disposition: 'human_review' };
}

function hasRefusal(value: Record<string, unknown>): boolean {
  if (!Array.isArray(value.output)) return false;
  return value.output.some((item) => {
    if (!isRecord(item) || !Array.isArray(item.content)) return false;
    return item.content.some(
      (content) => isRecord(content) && content.type === 'refusal',
    );
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function toOpenAIFailureError(
  error: unknown,
): OpenAIReviewRequiredError | OpenAIEnvironmentBlockedError {
  if (
    error instanceof OpenAIReviewRequiredError ||
    error instanceof OpenAIEnvironmentBlockedError
  ) {
    return error;
  }
  const classified = classifyOpenAIFailure(error);
  return classified.disposition === 'environment_blocked'
    ? new OpenAIEnvironmentBlockedError(
        classified.reason === 'authentication'
          ? 'authentication_required'
          : 'external_service_unavailable',
        { cause: error },
      )
    : new OpenAIReviewRequiredError(classified.reason, { cause: error });
}

function isInvalidResponse(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = (error as { readonly code?: unknown }).code;
  return (
    code === 'openai_evaluator_response_invalid' ||
    code === 'openai_journey_decision_invalid' ||
    code === 'evaluation_result_invalid'
  );
}

function isTimeout(error: unknown): boolean {
  if (error instanceof DOMException) {
    return error.name === 'TimeoutError' || error.name === 'AbortError';
  }
  if (typeof error !== 'object' || error === null) return false;
  const code = (error as { readonly code?: unknown }).code;
  return code === 'evaluator_timeout' || code === 'ETIMEDOUT';
}

function safeResponseStatus(value: unknown): string {
  return typeof value === 'string' && /^[a-z_]{1,32}$/.test(value)
    ? value
    : 'unknown';
}
