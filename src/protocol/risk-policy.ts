import { ProtocolError, type ProtocolErrorDetail } from './errors.js';
import type {
  ActionRisk,
  AuditTestDefinition,
  ProtocolDefinition,
} from './types.js';

export interface ActionRiskPolicy {
  /**
   * Explicit escape hatch for a future controlled execution environment.
   * Public audits and the default loader must leave this disabled.
   */
  readonly allowDestructiveActions?: boolean;
}

export const DEFAULT_ALLOWED_ACTION_RISKS = [
  'safe',
] as const satisfies readonly ActionRisk[];

export interface ClassifiedProtocolAction {
  readonly testId: string;
  readonly testIndex: number;
  readonly actionIndex: number;
  readonly actionId?: string;
  readonly type: string;
  readonly risk: ActionRisk;
  readonly path: string;
}

export function classifyProtocolActions(
  protocol: ProtocolDefinition,
): readonly ClassifiedProtocolAction[] {
  return protocol.tests.flatMap((test, testIndex) =>
    classifyTestActions(test, testIndex),
  );
}

export function assertProtocolRiskPolicy(
  protocol: ProtocolDefinition,
  policy: ActionRiskPolicy = {},
): void {
  const allowedRisks = new Set<ActionRisk>(DEFAULT_ALLOWED_ACTION_RISKS);
  if (policy.allowDestructiveActions === true) {
    allowedRisks.add('destructive');
  }

  const blocked = classifyProtocolActions(protocol).filter(
    (action) => !allowedRisks.has(action.risk),
  );

  if (blocked.length === 0) {
    return;
  }

  throw new ProtocolError(
    'protocol_action_blocked',
    `Protocol contains ${blocked.length} action${blocked.length === 1 ? '' : 's'} blocked by the risk policy`,
    { details: blocked.map(formatBlockedAction) },
  );
}

function classifyTestActions(
  test: AuditTestDefinition,
  testIndex: number,
): readonly ClassifiedProtocolAction[] {
  return test.executor.actions.map((action, actionIndex) => ({
    testId: test.id,
    testIndex,
    actionIndex,
    ...(action.id === undefined ? {} : { actionId: action.id }),
    type: action.type,
    risk: action.risk,
    path: `/tests/${testIndex}/executor/actions/${actionIndex}`,
  }));
}

function formatBlockedAction(
  action: ClassifiedProtocolAction,
): ProtocolErrorDetail {
  const identity =
    action.actionId === undefined ? action.type : action.actionId;

  return {
    path: `${action.path}/risk`,
    message: `Action ${identity} in test ${action.testId} is destructive and is not allowed`,
  };
}
