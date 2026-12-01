import { CommanderError } from 'commander';
import { describe, expect, it } from 'vitest';

import {
  BrowserRunnerError,
  DestinationPolicyError,
} from '../../src/browser/index.js';
import {
  AuditRunFailedError,
  exitCodeFor,
  formatCliError,
} from '../../src/cli/error-handling.js';
import { createProgram } from '../../src/cli/program.js';
import { ProtocolError } from '../../src/protocol/index.js';

describe('CLI error contract', () => {
  it('maps Commander validation errors to configuration exit code', async () => {
    await expect(
      createProgram().parseAsync([
        'node',
        'a11y-audit',
        'run',
        '--protocol',
        'protocol.yaml',
      ]),
    ).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof CommanderError && exitCodeFor(error) === 2,
    );
  });

  it.each([
    new DestinationPolicyError('origin_not_allowed', 'blocked'),
    new BrowserRunnerError('browser_destination_blocked', 'blocked'),
    new BrowserRunnerError('browser_action_blocked', 'blocked'),
    new AuditRunFailedError(true),
  ])('maps security policy blocks to exit code 3', (error) => {
    expect(exitCodeFor(error)).toBe(3);
  });

  it('maps an ordinary failed run to exit code 1', () => {
    expect(exitCodeFor(new AuditRunFailedError(false))).toBe(1);
  });

  it('includes structured protocol details in the user-facing error', () => {
    const error = new ProtocolError('protocol_action_blocked', 'blocked', {
      details: [
        {
          path: '/tests/0/executor/actions/1/risk',
          message: 'Action checkout is destructive and is not allowed',
        },
      ],
    });

    expect(formatCliError(error)).toContain(
      '/tests/0/executor/actions/1/risk: Action checkout is destructive',
    );
    expect(exitCodeFor(error)).toBe(3);
  });
});
